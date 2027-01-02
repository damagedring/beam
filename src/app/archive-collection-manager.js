import {protectedArchives} from '../inspection-archive/frame.js';
import {createLocalArchiveExchange} from '../inspection-archive/local-exchange.js';
import {archiveRecipientFingerprint} from '../inspection-archive/audience.js';
import {createArchiveCollection} from '../master-archive/collection.js';
import {createArchiveCollectionJournal} from '../master-archive/collection-journal.js';
import {validArchiveCheckpointReference} from '../master-archive/publication.js';
import {guardFocusedAction} from '../ui/action-confirmation.js';

async function configuration(file,limit=16*1024){
  if(!file||!file.size||file.size>limit)throw Error('archive-configuration');
  return JSON.parse(await file.text());
}

async function verifySettings(value,grant){
  if(!protectedArchives&&value?.recipients!=null)throw Error('Archive locked');
  if(!value||value.scope!==grant.scope||value.keyId!==grant.keyId||!value.verificationKey||
    value.verificationKey.d!==undefined||value.checkpoint!=null&&!validArchiveCheckpointReference(value.checkpoint))throw Error();
  const {kty,crv,x}=value.verificationKey;
  const verificationKey={kty,crv,x};
  const approved=await crypto.subtle.importKey('jwk',verificationKey,'Ed25519',false,['verify']);
  let recipients=null;
  if(grant.mode==='encrypted'&&value.recipients){
    const {reader,recovery,generation,fingerprints}=value.recipients;
    if(reader===recovery||!fingerprints)throw Error();
    const audience={scope:grant.scope,generation};
    const confirmed={
      reader:await archiveRecipientFingerprint(reader,{...audience,role:'reader'}),
      recovery:await archiveRecipientFingerprint(recovery,{...audience,role:'recovery'}),
    };
    if(confirmed.reader!==fingerprints.reader||confirmed.recovery!==fingerprints.recovery)throw Error();
    recipients={reader,recovery,generation,fingerprints:confirmed};
  }
  const settings={scope:grant.scope,keyId:grant.keyId,verificationKey,checkpoint:value.checkpoint??null,recipients};
  return {approved,settings};
}

export function attachArchiveCollectionManager({$,window,l}){
  const panel=$('organizationArchiveManager'),status=$('organizationArchiveManagerStatus');
  const results=$('organizationArchiveResults'),query=$('organizationArchiveQuery');
  const check=$('organizationArchiveCollect'),publish=$('organizationArchivePublish');
  const more=$('organizationArchiveMore'),trust=$('organizationArchiveTrust');
  const exportFile=$('organizationArchiveExport'),proof=$('organizationArchiveProof');
  const signer=$('organizationArchiveSigningKey'),reader=$('organizationArchiveReaderKey');
  const {document}=window;
  let client=null,grant=null,journal=null,collection=null,exchange=null,publicKey=null,signingKey=null,key=null;
  let paintVersion=0;
  let stop=null,recipients=null,checkpointReference=null,opening=null,version=0,busy=false,cursor=0,next=null,problem=null;

  function make(tag,text){
    const element=document.createElement(tag);
    element.textContent=text;
    return element;
  }
  function useSettings({approved,settings}){
    publicKey=approved;recipients=settings.recipients;checkpointReference=settings.checkpoint;
  }
  function protect(button){
    guardFocusedAction(button);
    button.title=l('키보드: Ctrl+Enter','Keyboard: Ctrl+Enter');
    return button;
  }
  const grantChanged=result=>['archive-binding-changed','archive-assignment','denied','session-changed','expired'].includes(result?.lastIssue);
  const factsLabel=({facts,work})=>[Object.values(facts.refs).find(Boolean),facts.units+' EA',
    new Date(facts.completedAt).toLocaleString(),work.slice(0,8)].filter(Boolean).join(' · ');

  function announce(result){
    const out=[];
    if(grant?.mode==='plain')out.push(l('파일을 가진 사람은 누구나 읽을 수 있어요.','Anyone with a copy can read it.'));
    if(result?.master){
      out.push(l('검수 '+result.master.accepted+'건','Accepted inspections: '+result.master.accepted));
      for(const [workflow,quantity] of Object.entries(result.master.units))out.push(workflow+' '+quantity);
      if(result.changes.length)out.push(l('발행 대기 '+result.changes.length+'건','Awaiting publication: '+result.changes.length));
      if(result.master.pending)out.push(l('검토 대기 '+result.master.pending+'건','Awaiting review: '+result.master.pending));
      const oldest=result.changes.reduce((time,row)=>Math.min(time,Date.parse(row.receivedAt)),Infinity);
      if(Number.isFinite(oldest))out.push(l('가장 오래된 대기 ','Oldest pending since ')+new Date(oldest).toLocaleString());
    }
    if(result?.lastSync)out.push(l('마지막 확인 ','Last checked ')+new Date(result.lastSync).toLocaleString());
    if(result?.publication)out.push(l('검증된 발행 ','Verified publication ')+result.publication.generation);
    if(grant?.publication===false)out.push(l('보관함 발행 보류','Archive publication on hold'));
    if(result?.freshness==='unknown'&&result.publication)out.push(l('최신 발행 여부 미확인','Publication freshness unknown'));
    if(grantChanged(result))out.push(l('보관 권한이 바뀌었어요. 보관함을 다시 연결하세요.','Archive access changed. Reconnect the archive.'));
    else if(result?.lastIssue&&!result.master)out.push(l('수집 권한과 연결을 확인하세요.','Check collection access and the connection.'));
    if(['publication-signature','invalid-key','locked','locked-or-damaged','archive-locked'].includes(result?.lastIssue)||grant?.mode==='encrypted'&&!key){
      out.push(l('잠긴 보관함 또는 서명 설정을 확인하세요.','Check for a locked archive or invalid signing settings.'));
    }
    if(result?.issues?.length||result?.changes?.some(row=>!['admitted','duplicate'].includes(row.status))){
      out.push(l('인박스에 확인이 필요한 기록이 있어요.','Some inbox records need attention.'));
    }
    const unread=result?.issues?.reduce((total,issue)=>total+(issue.pending??0),0)??0;
    if(unread)out.push(l('수집 한도 이후 미확인 '+unread+'건','Unverified beyond the collection limit: '+unread));
    if(problem)out.push(problem);
    status.textContent=out.join(' · ');
  }

  async function perform(run){
    if(!collection||busy)return;
    const active=collection;
    busy=true;check.disabled=publish.disabled=true;problem=null;
    try{await run(active);}
    catch(error){
      if(active===collection)problem=error?.code==='bounds'?l('보관함의 용량 한도에 도달했어요.','The archive size limit has been reached.'):
        l('권한, 저장 공간과 연결 상태를 확인하고 다시 시도하세요.',
        'Check access, storage and the connection, then retry.');
    }finally{
      if(active===collection){busy=false;paint(active.snapshot());}
    }
  }

  function download(file,name){
    const link=document.createElement('a'),url=URL.createObjectURL(file);
    link.href=url;link.download=name;link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  async function overlapControls(active,relation){
    const section=make('fieldset','');
    section.append(make('legend',l('겹치는 검수','Overlapping inspections')));
    let review;
    try{review=await active.overlapReview(relation.pair);}
    catch(error){
      if(error?.code!=='unresolved-overlap')throw error;
      section.append(make('p',l('각 검수의 결과를 먼저 확인하세요.','Review the results of each inspection first.')));
      return section;
    }
    for(const side of review.sides)section.append(make('p',factsLabel(side)));
    const choiceLabel=make('label',l('검수 범위 판정','Inspection scope decision'));
    const choice=document.createElement('select');
    const words={
      'scope-winner':l('한 기록만 집계','Count one record'),
      duplicate:l('같은 작업의 중복','Duplicate work'),
      'separate-round':l('별도 검수 회차','Separate inspection rounds'),
      split:l('검수 범위 분리','Distinct split scopes'),
    };
    choice.append(new window.Option(l('판정 선택','Choose a decision'),''));
    for(const value of review.choices)choice.append(new window.Option(words[value],value));
    choiceLabel.append(choice);
    const keepLabel=make('label',l('집계할 기록','Record to count'));
    const keep=document.createElement('select');
    keep.append(new window.Option(l('기록 선택','Choose a record'),''));
    for(const side of review.sides)keep.append(new window.Option(factsLabel(side),side.work));
    keepLabel.append(keep);
    const reasonLabel=make('label',l('범위 판정 사유','Scope decision reason'));
    const reason=document.createElement('input');reason.maxLength=400;reasonLabel.append(reason);
    const confirm=protect(make('button',l('범위 판정 저장','Record scope decision')));
    confirm.type='button';
    const picks=()=>['scope-winner','duplicate'].includes(choice.value);
    function ready(){
      keepLabel.hidden=!picks();
      confirm.disabled=!choice.value||!reason.value.trim()||picks()&&!keep.value;
    }
    choice.onchange=keep.onchange=reason.oninput=ready;
    ready();
    confirm.onclick=()=>void perform(current=>current.resolve({pair:relation.pair,choice:choice.value,
      keep:picks()?keep.value:null,reason:reason.value.trim(),expected:review.sides.map(side=>side.chosen)}));
    section.append(choiceLabel,keepLabel,reasonLabel,confirm);
    return section;
  }

  async function detail(active,row){
    const view=await active.detail(row.work);
    const actions=make('div','');
    for(const claim of view.claims){
      for(const hash of claim.files){
        const original=make('button',l('원본 저장 ','Save original ')+hash.slice(0,12));
        original.type='button';
        original.onclick=()=>void perform(async current=>{
          const {file,filename}=await current.extract({hash});
          if(current===collection)download(file,filename);
        });
        actions.append(protect(original));
      }
      if(claim.key!==view.selected&&view.claimable.includes(claim.key)){
        const editor=make('label',l('검토 사유','Review reason'));
        const input=document.createElement('input');input.maxLength=400;
        const approve=make('button',l('이 결과 채택 ','Accept this result ')+claim.facts.units);
        approve.type='button';approve.disabled=true;
        input.oninput=()=>{approve.disabled=!input.value.trim();};
        approve.onclick=()=>void perform(current=>current.select({work:row.work,claim:claim.key,reason:input.value.trim()}));
        editor.append(input);actions.append(editor,protect(approve));
      }
    }
    for(const relation of view.relations.filter(item=>!item.resolution))actions.append(await overlapControls(active,relation));
    const recorded=view.decisions.filter(item=>item.type==='overlap').slice(-5);
    if(recorded.length){
      const history=make('ul','');
      for(const item of recorded)history.append(make('li',item.value.reason));
      actions.append(make('h4',l('범위 판정 기록','Scope decision history')),history);
    }
    if(view.reasons.includes('overlap-density'))actions.append(make('p',l('같은 범위에 검수가 너무 많아요. 관리자에게 범위 배정을 확인해 달라고 요청하세요.',
      'Too many inspections share this scope. Ask an administrator to verify the scope assignments.')));
    return actions;
  }

  async function paint(result){
    const update=++paintVersion;
    if(!client)return;
    announce(result);
    check.disabled=busy||!!opening;
    check.textContent=grantChanged(result)||!collection?l('보관함 다시 연결','Reconnect archive'):l('인박스 확인','Check inboxes');
    publish.disabled=busy||!signingKey||!publicKey||!result?.publicationReady||!result?.canPublish;
    exportFile.disabled=busy||!result?.master?.files;
    proof.disabled=busy||!result?.publication;
    if(!result?.master||!collection){results.replaceChildren();more.hidden=true;return;}
    const active=collection;
    const open=new Set([...results.querySelectorAll('details[open]')].map(entry=>entry.dataset.work));
    let page;
    try{page=await active.search({cursor,query:query.value});}
    catch{
      if(active===collection&&update===paintVersion){
        announce(active.snapshot());results.replaceChildren();more.hidden=true;
        publish.disabled=exportFile.disabled=proof.disabled=true;
      }
      return;
    }
    if(active!==collection||update!==paintVersion)return;
    next=page.next;more.hidden=next===null;
    const rows=page.rows.map(row=>{
      const entry=make('details','');
      entry.dataset.work=row.work;
      entry.open=open.has(row.work);
      const ref=Object.values(row.facts.refs).find(Boolean)??row.work.slice(0,12);
      const overlap=row.reasons.includes('overlap')||row.reasons.includes('overlap-density');
      const review=overlap?l('범위 겹침 검토','Review overlapping scope'):
        row.status==='excluded'?l('집계 제외','Excluded from totals'):row.reasons.length?l('검토 대기','Awaiting review'):'';
      entry.append(make('summary',[ref,row.facts.units,review].filter(Boolean).join(' · ')));
      entry.addEventListener('toggle',()=>{
        if(!entry.open||entry.children.length!==1||collection!==active)return;
        void detail(active,row).then(actions=>{
          if(entry.open&&entry.isConnected&&entry.children.length===1&&collection===active)entry.append(actions);
        }).catch(()=>{
          if(collection===active)void paint(active.snapshot());
        });
      });
      return entry;
    });
    const stalls=result.changes.filter(row=>!['admitted','duplicate'].includes(row.status)).slice(0,25);
    for(const row of stalls){
      const explanation=row.status==='bounds'?l('보관함 한도','Archive limit'):
        ['locked','archive-locked'].includes(row.status)?l('잠김','Locked'):l('확인 후 다시 시도','Check and retry');
      rows.push(make('p',row.inbox+' · '+row.id.slice(0,12)+' · '+explanation));
    }
    results.replaceChildren(...rows);
  }

  async function start(){
    const mine=++version,selected=client,profile=grant;
    stop?.();stop=null;exchange?.clearAudience();exchange=null;collection=null;busy=false;
    if(!selected||!profile)return;
    const canUse=()=>version===mine&&client===selected;
    const nextExchange=createLocalArchiveExchange({origin:window.location.origin,canUse,credentials:window.navigator.credentials});
    if(recipients&&profile.mode==='encrypted'){
      try{await nextExchange.enroll({scope:profile.scope,...recipients});}
      catch{if(canUse())problem=l('보관 설정을 확인하세요.','Check the archive configuration.');}
    }
    if(!canUse()){nextExchange.clearAudience();return;}
    exchange=nextExchange;
    const approved=publicKey;
    collection=createArchiveCollection({client:selected,journal,
      exchange,canUse,grant:profile,key,checkpointReference,trustedKey:({scope,keyId})=>scope===profile.scope&&keyId===profile.keyId?approved:null});
    stop=collection.activate(window,paint);
    paint(collection.snapshot());
  }

  async function connect(selected,{reconnect=false}={}){
    if(selected===client&&!reconnect)return opening;
    disconnect();client=selected;
    if(reconnect){panel.hidden=false;check.disabled=true;}
    opening=(async()=>{
      try{
        const nextGrant=await selected.manager();
        if(selected!==client)return;
        if(!nextGrant){
          if(reconnect)throw Error('archive-unavailable');
          return;
        }
        if(!protectedArchives&&nextGrant.mode!=='plain'){
          panel.hidden=false;problem=l('암호화된 보관함은 잠겨 있어요.','Encrypted archive locked.');return;
        }
        grant=nextGrant;journal=createArchiveCollectionJournal(nextGrant);
        try{
          const saved=await journal.trustedSettings(nextGrant.mode);
          const verified=saved?await verifySettings(saved,nextGrant):null;
          if(selected!==client||grant!==nextGrant)return;
          if(verified)useSettings(verified);
        }catch{
          if(selected!==client||grant!==nextGrant)return;
        }
        panel.hidden=false;
        if(protectedArchives)$('organizationArchiveReaderField').hidden=grant.mode!=='encrypted';
        await start();
      }catch{
        if(selected===client&&reconnect){
          problem=l('보관함에 연결할 수 없어요. 조직 연결과 관리자 배정을 확인하세요.',
            'Could not connect to the archive. Check the organization connection and manager assignment.');
        }
      }finally{
        if(selected===client){opening=null;void paint(collection?.snapshot());}
      }
    })();
    return opening;
  }
  function disconnect(){
    ++version;++paintVersion;stop?.();exchange?.clearAudience();
    stop=exchange=client=grant=journal=collection=publicKey=signingKey=key=recipients=checkpointReference=opening=null;
    trust.value=signer.value=reader.value=query.value='';cursor=0;busy=false;problem=null;
    panel.hidden=true;results.replaceChildren();status.textContent='';
  }
  trust.onchange=async()=>{
    const active=client,profile=grant,selectedJournal=journal,chosen=trust.files[0];
    try{
      if(!profile||!selectedJournal)throw Error();
      const verified=await verifySettings(await configuration(chosen),profile);
      if(active!==client||profile!==grant||chosen!==trust.files[0])return;
      const current=await active.manager();
      if(active!==client||profile!==grant||chosen!==trust.files[0])return;
      if(JSON.stringify(current)!==JSON.stringify(profile))throw Error();
      useSettings(verified);problem=null;cursor=0;
      await selectedJournal.rememberTrustedSettings(profile.mode,verified.settings).catch(()=>{});
      if(active!==client||profile!==grant)return;
      await start();
    }catch{
      if(active===client){problem=l('신뢰 설정 파일을 확인하세요.','Check the trusted configuration file.');paint(collection?.snapshot());}
    }finally{if(active===client&&chosen===trust.files[0])trust.value='';}
  };
  signer.onchange=async()=>{
    const active=client,chosen=signer.files[0];
    try{
      const imported=await crypto.subtle.importKey('jwk',await configuration(chosen),'Ed25519',false,['sign']);
      if(active===client){signingKey=imported;problem=null;paint(collection?.snapshot());}
    }catch{
      if(active===client){signingKey=null;problem=l('서명 키 파일을 확인하세요.','Check the signing key file.');paint(collection?.snapshot());}
    }finally{if(active===client&&chosen===signer.files[0])signer.value='';}
  };
  if(!protectedArchives)$('organizationArchiveReaderField')?.remove();
  else reader.onchange=()=>{key=reader.files[0];void start();};
  let queryTimer;
  query.oninput=()=>{
    cursor=0;window.clearTimeout(queryTimer);
    queryTimer=window.setTimeout(()=>void paint(collection?.snapshot()),180);
  };
  more.onclick=()=>{cursor=next??0;paint(collection?.snapshot());};
  check.onclick=()=>{
    if(client&&(!collection||grantChanged(collection.snapshot()))){void connect(client,{reconnect:true});return;}
    void perform(current=>current.refresh());
  };
  async function downloadResult(current,result){
    const {file,filename}=await result;
    if(current===collection)download(file,filename);
  }
  protect(publish);protect(exportFile);protect(proof);
  publish.onclick=()=>void perform(current=>current.publish({signingKey}));
  exportFile.onclick=()=>void perform(current=>downloadResult(current,current.completeExport()));
  proof.onclick=()=>void perform(current=>downloadResult(current,current.publicationProof()));
  return Object.freeze({connect,disconnect,refresh:()=>collection?.refresh().catch(()=>null).then(paint)});
}
