import {archiveCanonicalBytes} from '../inspection-archive/canonical-json.js';
import {hashBytes,maxMasterFileBytes} from './master-frame.js';
import {maxArchiveBodyBytes} from '../inspection-archive/frame.js';

export const archiveBindingDigest = binding => hashBytes(archiveCanonicalBytes(binding));

export function createArchiveCollectionClient({organization,generation,fetch,signal}){
  const request=async (route,{params={},json,body,headers={},missing=false,fileLimit}={})=>{
    const url='/integrations/organization-drive/archive-'+route+'?'+new URLSearchParams({organization,...params});
    const lifetime=signal?AbortSignal.any([signal,AbortSignal.timeout(30_000)]):AbortSignal.timeout(30_000);
    const response=await fetch(url,{
      method:json!==undefined||body?'POST':'GET',credentials:'same-origin',cache:'no-store',
      redirect:'error',signal:lifetime,headers:{
        'X-Beam-Organization-Session':generation,
        ...(json!==undefined?{'Content-Type':'application/json'}:{}),...headers,
      },body:json===undefined?body:JSON.stringify(json),
    });
    if(missing&&response.status===404)return null;
    if(!response.ok){
      const data=await response.json().catch(()=>null);
      throw Object.assign(Error(data?.reason??'collection-unavailable'),{status:response.status,code:data?.reason});
    }
    if(!fileLimit)return response.json();
    const size=Number(response.headers.get('Content-Length'));
    if(!Number.isSafeInteger(size)||size<1||size>fileLimit||!response.body)throw Error('invalid-archive-size');
    const reader=response.body.getReader(), parts=[];
    let received=0;
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        received+=value.byteLength;
        if(received>size)throw Error('invalid-archive-size');
        parts.push(value);
      }
      if(received!==size)throw Error('invalid-archive-size');
      return new Blob(parts);
    }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  };
  return Object.freeze({
    binding:()=>request('binding',{missing:true}),
    lookup:id=>request('lookup',{params:{id},missing:true}),
    async submit({binding,id,workflow,revision,digest,body,authorize}){
      const generation=await archiveBindingDigest(binding);
      if(authorize&&authorize()!==true)throw Error('archive-binding-changed');
      return request('submit',{params:{id,workflow,revision,digest,binding:generation},body});
    },
    manager:()=>request('manager',{missing:true}),
    changes:(inbox,cursor)=>request('changes',{params:{inbox,cursor}}),
    inventory:(inbox,cursor)=>request('inventory',{params:{inbox,cursor}}),
    child:(inbox,id)=>request('child',{params:{inbox,id},fileLimit:maxArchiveBodyBytes+32}),
    head:()=>request('head'),
    checkpoint:id=>request('checkpoint',{params:{id}}),
    master:id=>request('master',{params:{id},fileLimit:maxMasterFileBytes}),
    lease:()=>request('lease',{json:{}}),
    stage:(id,body)=>request('stage',{params:{id},body}),
    staged:id=>request('staged',{params:{id},fileLimit:maxMasterFileBytes}),
    switchHead:(checkpoint,writer)=>request('switch',{json:{checkpoint,writer}}),
  });
}
