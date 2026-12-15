import {createIndexedRecoveryStore} from '../../platform/indexed-recovery.js';
import {validLegacyReference} from './physical-legacy-comparison.js';
import {readLegacyReturnStores} from '../../import/legacy-return-stores.js';

export function bindPhysicalStoreGate({$,l,node,notices,changed,allowAnonymous,live}){
 const file=$('physicalSetupReference'),worker=$('physicalSetupWorker'),overview=$('physicalSetupPlanned');
 const cache=createIndexedRecoveryStore(undefined,'beam-blind-reference-catalog');
 let mode=false, version=0, admission=0, stores=[], key=null, keyScope=null, pending=false, failure=false, continuedFolder=null;
 const norm=s=>s.normalize('NFKC').trim().toLocaleLowerCase('ko');
 const record=name=>stores.find(item=>item.store===name);
 function render(name){
  $('physicalNewSetup').hidden=!mode;
  if(!mode)return;
  worker.closest('label').hidden=allowAnonymous();
  const waiting=!allowAnonymous()&&!worker.value.trim();
  file.closest('label').hidden=waiting;
  $('physicalSetupClearReference').hidden=waiting||!file.files[0];
  const ref=record(name)?.reference;
  overview.replaceChildren();
  if(ref){
   const all=ref.rows.every(row=>row.checked!==null);
   const sum=ref.rows.reduce((n,row)=>n+(row.checked??0),0);
   overview.append(node('strong',all?l('예정수량 ','Expected units: ')+sum.toLocaleString()+' EA':
    l('확인된 예정수량 ','Known expected units: ')+sum.toLocaleString()+' EA · '+l('일부 확인 불가','Some quantities unknown')));
   const dl=node('ul');
   for(const row of ref.rows.slice(0,8))dl.append(node('li',row.sku+' · '+(row.checked===null?l('확인 불가','Unknown'):row.checked+' EA')));
   overview.append(dl);
   if(ref.rows.length>8)overview.append(node('small',l('외 ','Plus ')+(ref.rows.length-8)+l('개 SKU',' SKUs')));
   const tracking=$('physicalWaybill');
   tracking.required=false;
  }
  overview.hidden=!ref;
  $('physicalWaybill').required=false;
  $('physicalStart').disabled=pending||failure||(!allowAnonymous()&&!worker.value.trim());
 }
 function enable(on,{keep=false,folder=null}={}){
  ++admission;
  if(!keep){++version;stores=[];key=null;keyScope=null;pending=false;failure=false;file.value='';worker.value='';}
  mode=on;continuedFolder=folder;
  $('physicalWaybill').required=!on;
  $('physicalStart').disabled=false;
  $('physicalSetupStatus').textContent='';
 }
 worker.oninput=()=>{++admission;changed();};
 file.onchange=async()=>{
  const token=++version;++admission;
  stores=[];key=null;keyScope=null;failure=false;
  const chosen=file.files[0];pending=!!chosen;
  const status=$('physicalSetupStatus');
  status.textContent=chosen?l('엑셀에서 매장별 예정수량을 읽고 있어요…','Reading planned units by store…'):'';
  changed(true);
  if(!chosen)return;
  try{
   const parsed=await readLegacyReturnStores(chosen);
   if(token!==version||!mode||!live())return;
   stores=parsed;status.textContent=l('기준 연결됨 · 매장 ','Reference attached · Stores: ')+stores.length;
  }catch{
   if(token!==version||!mode||!live())return;
   failure=true;status.textContent=l('엑셀에서 매장·SKU·확인수량을 확실히 읽지 못했어요. 파일을 다시 선택하거나 연결을 해제해 주세요.','Could not identify stores, SKUs and checked quantities. Choose another workbook or remove this reference.');
  }finally{
   if(token===version&&mode&&live()){pending=false;changed(true);}
  }
 };
 $('physicalSetupClearReference').onclick=()=>{file.value='';void file.onchange();};
 return {
  enable,render,record,generation:()=>admission,isNew:()=>mode,needsWorker:()=>mode&&!allowAnonymous()&&!worker.value.trim(),folder:()=>continuedFolder,hasReference:()=>stores.length>0,
  known:()=>stores.map(item=>item.store),
  select(query){const key=norm(query);return stores.filter(item=>norm(item.store).includes(key)).map(item=>item.store);},
  async retain(scope) {
   if(!stores.length)return null;
   if(key)return keyScope===scope?key:null;
   const captured=stores,token=version,next=globalThis.crypto.randomUUID();
   const result=await cache.write({key:next,revision:1,scope,stores:captured},null);
   if(!result||version!==token||stores!==captured)return null;
   key=next;keyScope=scope;
   return key;
  },
  async recover(record,scope,current=()=>true) {
   const prior=record.referenceKey?await cache.read(record.referenceKey):null;
   if(!current())return false;
   enable(true);
   worker.value=record.operatorName??'';
   if(!record.referenceKey)return true;
   const matches=prior?.stores?.find(item=>item.store===record.store);
   if(prior?.scope!==scope||!Array.isArray(prior.stores)||prior.stores.length>1000||
     !prior.stores.every(item=>item&&typeof item.store==='string'&&item.store.length>0&&validLegacyReference(item.reference))||
     JSON.stringify(matches?.reference)!==JSON.stringify(record.legacyReference))return false;
   key=record.referenceKey;keyScope=scope;stores=prior.stores;
   $('physicalSetupStatus').textContent=l('저장된 엑셀 기준 · 매장 ','Saved workbook reference · Stores: ')+stores.length;
   return true;
  },
  admit(store){
   const name=worker.value.trim();
   if(pending||failure||!store||stores.length&&!record(store))return null;
   if(!allowAnonymous()&&!name){notices(l('작업자 이름을 입력해 주세요.','Enter your name.'));worker.focus();return null;}
   if(name&&!name.isWellFormed()||/[\u0000-\u001f\u007f]/u.test(name))return null;
   const selected=record(store);
   return {...(name?{operatorName:name}:{}),...(selected?{legacyReference:selected.reference,...(selected.codes?.length?{legacyCodes:selected.codes}:{})}:{})};
  }
 };
}
