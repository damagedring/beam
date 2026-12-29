import {drawPortableInspection} from '../components/inspection-console/portable-view.js';

export const factsLabel=facts=>[...new Set(Object.values(facts.refs).filter(Boolean))].join(' · ');
export function masterWords(l){
 const workflow={
  outbound:l('출고','Outbound'),inventory:l('재고','Inventory'),
  returns:l('ASN 반품','ASN returns'),'blind-returns':l('블라인드 반품','Blind returns'),
  'b2c-intake':l('반품 입고','Returns intake'),
 };
 const status={
  accepted:l('집계 중','Counted'),provisional:l('원본 확인 전','Original not yet verified'),held:l('검토 보류','Held'),excluded:l('집계 제외','Excluded'),
  admitted:l('읽음','Read'),duplicate:l('중복 표현','Duplicate representation'),locked:l('잠김','Locked'),
  'locked-or-damaged':l('키 불일치 또는 손상','Key mismatch or damage'),
  'invalid-key':l('키를 확인해 주세요.','Check the key.'),'wrong-scope':l('다른 작업공간','Different workspace'),
  'plain-assignment-required':l('평문 배정 미확인','Plain assignment not confirmed'),
  'damaged-member':l('원본 손상','Damaged original'),'invalid-directory':l('목록 손상','Damaged directory'),
  'damaged-master':l('파일 손상','Damaged master'),'damaged-metadata':l('기록 손상','Damaged metadata'),
  'invalid-journal':l('판정 기록 손상','Damaged decision journal'),
  'invalid-scope':l('작업공간 코드가 올바르지 않아요.','Enter a valid workspace code.'),
  unsupported:l('지원하지 않는 파일','Unsupported file'),
  'unsupported-master':l('지원하지 않는 통합 버전','Unsupported master version'),
  'not-beam':l('검수 파일 아님','Not an inspection file'),'not-master':l('통합 파일 아님','Not a master file'),
  'missing-parent':l('이전 기록 필요','Missing prior revision'),'revision-conflict':l('같은 버전의 근거가 다름','Conflicting evidence at the same revision'),
  'multiple-roots':l('서로 다른 시작 기록','Multiple originals'),fork:l('두 갈래 수정','Competing corrections'),
  correction:l('수정 승인 필요','Correction awaits review'),overlap:l('검수 범위 겹침','Overlapping inspections'),
  'overlap-density':l('동일 범위 기록이 너무 많아요.','Too many records in the same scope.'),
  'ancestry-conflict':l('수정 관계 미확인','Lineage cannot be confirmed'),damaged:l('손상된 근거','Damaged evidence'),
  bounds:l('파일·기록 한도 초과','File or record limit exceeded'),'no-files':l('먼저 파일을 추가해 주세요.','Add an inspection file first.'),
  'unresolved-claim':l('확인 가능한 버전과 사유가 필요해요.','Select a verified revision and enter a reason.'),
  'unresolved-overlap':l('이 범위에 맞는 판정과 사유가 필요해요.','This overlap needs a supported decision and reason.'),
  storage:l('공간 부족으로 완료하지 못했어요. 이전 파일은 그대로예요.','Not completed. Storage is full; the previous file is unchanged.'),
  invalid:l('파일을 확인할 수 없어요.','Could not verify the file.'),
 };
 return {workflow,label:code=>status[code]??status.invalid};
}

export function makeMasterCatalog({l,ui,manager,key,download,perform,refresh}){
 const {el,field,button,picker}=ui,{workflow,label}=masterWords(l);
 const results=el('ul',undefined,'beam-portable-list'),detail=el('section');
 detail.setAttribute('aria-label',l('기록 상세','Record detail'));
 const box=field(l('주문, 박스, 매장, 송장, 로케이션 검색','Search order, carton, store, waybill, location'),{type:'search'});
 const type=picker(l('작업 종류','Workflow'),[['',l('전체','All')],...Object.entries(workflow)]);
 const date=field(l('완료 날짜','Completion date'),{type:'date'});
 const controls=el('nav',undefined,'work-folder-nav');
 controls.setAttribute('aria-label',l('검색 페이지','Search pages'));
 const count=el('span');count.setAttribute('role','status');
 let cursor=0,next=null;
 const back=button(l('이전','Previous'),()=>{cursor=Math.max(0,cursor-25);render();});
 const more=button(l('다음','Next'),()=>{if(next!==null){cursor=next;render();}});
 controls.append(back,count,more);
 function render(){
  const page=manager.search({cursor,query:box.input.value,workflow:type.input.value,
   from:date.input.value,to:date.input.value});
  next=page.next;back.disabled=!cursor;more.disabled=next===null;
  count.textContent=page.total?String(cursor+1)+'–'+(cursor+page.rows.length)+' / '+page.total:'0';
  results.replaceChildren(...page.rows.map(row=>{
   const li=el('li'),title=workflow[row.facts.workflow]+' · '+factsLabel(row.facts);
   li.append(button(title,()=>showDetail(row.work)),
    el('span',row.facts.completedAt.slice(0,10)+' · '+label(row.status)+' · '+
     (row.status==='accepted'?l('집계 ','Counted '):l('기록 수량 ','Recorded '))+row.facts.units+' EA'));
   return li;
  }));
 }
 function showDetail(work){
  const row=manager.detail(work),section=el('section');
  const title=el('h3',workflow[row.facts.workflow]+' · '+factsLabel(row.facts));
  title.tabIndex=-1;
  section.append(title,
   el('p',[label(row.status),...row.reasons.map(label),row.reason==='unique-root'?l('원본 1건','Single original'):row.reason].filter(Boolean).join(' · ')));
  const decision=field(l('판정 사유','Decision reason'),{area:true,maxLength:400});
  const revision=picker(l('집계할 버전','Count this revision'),
   [['',l('선택하세요','Choose a revision')],...row.claims.filter(c=>row.claimable.includes(c.key)).map(c=>
    [c.key,[c.facts.completedAt,c.facts.units+' EA',c.facts.evidence.slice(0,8)].join(' · ')])]);
  revision.input.value=row.chosen??'';
  const accept=button(l('집계 버전 확정','Confirm counted revision'),()=>perform(async()=>{
   manager.select({work,claim:revision.input.value,reason:decision.input.value});refresh();
   return {focus:showDetail(work)};
  }),true);
  const history=el('ul',undefined,'beam-portable-list');
  for(const claim of row.claims){
   const li=el('li');
   li.append(el('strong',[claim.facts.completedAt,claim.facts.units+' EA',claim.facts.evidence.slice(0,8)].join(' · ')));
   for(const hash of claim.files){
    const controls=el('div',undefined,'work-folder-nav');
    const mode=row.representations.find(x=>x.hash===hash)?.mode;
    const show=button(l('읽기 전용으로 열기','Open read only'),()=>perform(async signal=>{
     const result=await manager.extract({hash,key:key(),signal,view:true});
     refresh();
     if(signal.aborted)return;
     const view=el('section'),returnHere=button(l('목록 상세로 돌아가기','Back to record detail'),()=>showDetail(work));
     drawPortableInspection({root:view,record:result.record,l});
     detail.replaceChildren(returnHere,view);
     return {focus:returnHere};
    }));
    const extract=button(l('제출 원본 저장','Save submitted original'),()=>perform(async signal=>{
     const result=await manager.extract({hash,key:key(),signal});
     refresh();
     if(signal.aborted)return;
     download(result.filename,result.file,'application/octet-stream');
     return result.mode==='plain'?
      l('원래 암호화가 꺼진 파일이에요. 원본 다운로드를 요청했어요.','The original was unencrypted. Download requested.'):
      l('암호화된 제출 원본 다운로드를 요청했어요.','Encrypted original download requested.');
    }),true);
    show.disabled=extract.disabled=!claim.intact.includes(hash);
    controls.append(el('span',hash.slice(0,10)+' · '+(mode==='plain'?l('암호화 꺼짐','Unencrypted'):l('암호화 켜짐','Encrypted'))),show,extract);li.append(controls);
   }
   history.append(li);
  }
  section.append(history);
  if(row.decisions.length){
   const history=el('ol',undefined,'beam-portable-list');
   for(const event of row.decisions.slice(-25))history.append(el('li',event.value.reason));
   section.append(el('h4',l('판정 기록','Decision history')),history);
  }
  if(row.claims.length>1||row.status!=='accepted')section.append(revision.wrap,decision.wrap,accept);
  for(const relation of row.relations.filter(r=>!r.resolution)){
   const other=relation.pair.split(':').find(w=>w!==work);
   const otherRow=manager.detail(other);
   const kind=picker(l('범위 판정','Scope decision'),[
    ['',l('선택하세요','Choose a decision')],
    ['separate-round',l('별도 검수 회차','Separate inspection rounds')],
    ['split',l('검수 범위 분리','Distinct split scopes')],
    ['duplicate',l('같은 작업의 중복','Duplicate work')],
    ['scope-winner',l('겹치는 범위 중 하나만 집계','Count one overlapping scope')],
   ]);
   const winner=picker(l('하나만 집계할 경우','When counting only one'),[[work,factsLabel(row.facts)],[other,factsLabel(otherRow.facts)]]);
   const reason=field(l('범위 판정 사유','Scope decision reason'),{area:true,maxLength:400});
   section.append(el('h4',l('겹치는 기록','Overlapping record')+' · '+factsLabel(otherRow.facts)),kind.wrap,winner.wrap,reason.wrap,
    button(l('범위 판정 저장','Record scope decision'),()=>perform(async()=>{
     manager.resolve({pair:relation.pair,choice:kind.input.value,keep:winner.input.value,reason:reason.input.value});
     refresh();return {focus:showDetail(work)};
    }),true));
  }
  detail.replaceChildren(section);title.focus();return title;
 }
 for(const input of [box.input,type.input,date.input])input.oninput=()=>{cursor=0;detail.replaceChildren();render();};
 return {nodes:[box.wrap,type.wrap,date.wrap,results,controls,detail],render};
}
