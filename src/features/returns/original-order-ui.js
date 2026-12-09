export function createOriginalOrderUI(PhoneOrderCore) {
 let api,cache={returns:null,orders:null},bound=null,generation=0,lastContext='',busy=false;
 const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const[k,v]of Object.entries(attrs))n.setAttribute(k,v);return n;};
 const same=(a,b)=>a&&b&&a.data===b.data&&a.batch===b.batch;
 const context=()=>api.getContext();
 function clear(){clearLinks();cache={returns:null,orders:null};bound=null;generation++;lastContext='';if(api){api.result.replaceChildren();api.paste.value='';api.error.textContent='';api.status.textContent='조회 자료는 작업파일에 저장되지 않습니다. 다시 열면 재불러오세요.';}}
 function sync(){if(!api)return;const c=context();if(bound&&!same(bound,c)){if(bound.data===c.data){bound=c;generation++;lastContext='';}else clear();}if(bound&&bound.catalog!==c.catalog){clearLinks();bound=c;generation++;lastContext='';}const key=String(c.batch)+'\0'+String(c.b2c)+'\0'+c.receipt+'\0'+(c.store||'');if(key!==lastContext){lastContext=key;if(!api.lookup.open)api.result.replaceChildren();}}
 async function install(kind,records,capture=context()){
  const gen=generation,prepared=await PhoneOrderCore.build(kind,records,kind==='returns'?new Set(capture.raw.map(r=>r.receipt)):null);
  if(gen!==generation||!same(capture,context()))throw Error('작업이나 기준 자료가 바뀌었습니다. 다시 불러오세요.');
  if(bound&&!same(bound,capture))clear();clearLinks();bound=capture;cache[kind]=prepared;refreshLaunchers();api.result.replaceChildren();api.status.textContent='반품 전화 '+(cache.returns?.count||0)+'행 · 원주문 '+(cache.orders?.count||0)+'행 · 현재 세션 전용';return prepared.count;
 }
 function originalReturnSearch(){
  if(!api||!bound||bound.data!==context().data)return null;
  return cache.reverse??null;
 }
 const links=new Map(),evaluated=new Set();
 let target=null,lookupLauncher=null,searchVersion=0;
 const l=(ko,en)=>api.isEnglish()?en:ko,link=(receipt,id,reason)=>links.set(receipt,{id,reason,coverage:PhoneOrderCore.itemCoverage(cache.orders?.byId.get(id)||[],api.getRows(receipt))});
 const launchers=['returnOriginalSearch','returnOriginalBarcode','returnOriginalFolder'];
 function labelButton(node,id){
  if(!node)return;
  node.dataset.returnReceipt=id||'';node.hidden=!id;
  const linked=id&&links.get(id),partial=linked&&PhoneOrderCore.partialReturnLabel(linked.coverage,api.isEnglish());
  node.textContent=linked?l('원주문 ','Original order ')+linked.id+(partial?' · '+partial:''):l('원주문 찾기','Find original order');
 }
 function ensureLink(receipt){
  if(receipt&&cache.returns&&cache.orders&&same(bound,context())&&!evaluated.has(receipt)){
   evaluated.add(receipt);
   if(!links.has(receipt)){
    const result=PhoneOrderCore.automaticMatch(cache.returns,cache.orders,receipt,api.getRows(receipt));
    if(result){link(receipt,result.id,result.reason);paintLaunchers();}
   }
  }
 }
 function intakeDetails(receipt){
  if(!api||!same(bound,context()))return {};
  // This readout uses the same verified order match as Returns. It does not change the inspection link.
  const result=links.get(receipt)||PhoneOrderCore.automaticMatch(cache.returns,cache.orders,receipt,api.getRows(receipt));
  const customer=PhoneOrderCore.displayDetails(cache.returns,receipt);
  const original=result?.id?PhoneOrderCore.displayDetails(cache.orders,result.id):{};
  return {phone:customer.phone,address:customer.address,orderId:result?.id,originalTracking:original.originalTracking};
 }
 function launchAt(id,receipt){
  if(!api)return;
  if(receipt)ensureLink(receipt);
  labelButton(document.getElementById(id),receipt);
 }
 function refreshLaunchers(){
  for(const id of launchers)launchAt(id,document.getElementById(id)?.dataset.returnReceipt);
 }
 function paintLaunchers(){
  for(const id of launchers){
   const node=document.getElementById(id);
   labelButton(node,node?.dataset.returnReceipt);
  }
 }
 function clearLinks(){links.clear();evaluated.clear();target=null;searchVersion++;if(api){api.lookup.close();paintLaunchers();}}
 function openLookup(button){
  sync();const id=button.dataset.returnReceipt;if(!id||!api.getRows(id).length)return;
  lookupLauncher=button;target={...context(),id};
  api.form.reset();api.extra.open=false;api.lookup.showModal();
  if(!matchMedia('(pointer:coarse)').matches)api.tracking.focus({preventScroll:true});
  void query();
 }
 async function query(event,{showAlternatives=false}={}){
  event?.preventDefault();
  const selection=target,epoch=generation,version=++searchVersion;
  if(!selection)return;
  const typed=api.tracking.value,manual={originalTracking:typed,phone:api.phone.value,address:api.address.value};
  const linked=links.get(selection.id);
  api.unlink.hidden=!linked;
  const auto=({tracking:l('원운송장','original tracking'),phoneItems:l('전화번호·고객명·상품 수량','phone, customer name and item quantities')})[linked?.reason],partial=PhoneOrderCore.partialReturnLabel(linked?.coverage,api.isEnglish());
  api.linked.textContent=linked?l('연결된 원주문: ','Linked original order: ')+linked.id+(partial?' · '+partial:'')+(auto?l(' · '+auto+' 일치로 자동 연결',' · Linked automatically: '+auto+' match'):''):'';
  if(linked&&!showAlternatives&&!Object.values(manual).some(value=>value.trim())){
   const review=el('button',l('다른 원주문 후보 보기','Show other original order candidates'),{type:'button'});
   review.onclick=()=>void query(undefined,{showAlternatives:true});
   api.result.replaceChildren(review);
   return;
  }
  api.result.replaceChildren(el('p',l('찾는 중…','Searching…')));
  let answer;
  try{answer=await PhoneOrderCore.find(cache.returns,cache.orders,selection.id,api.getRows(selection.id),manual);}
  catch{answer={status:'error',candidates:[]};}
  const current=()=>target===selection&&epoch===generation&&version===searchVersion&&same(selection,context())&&api.lookup.open;
  if(!current())return;
  const states={
   'not-loaded':l('기준 데이터에서 원주문 출고 이력 시트와 조회 열을 연결해 주세요.','Connect the original outbound history sheet and its lookup columns in Reference data.'),
   'no-evidence':l('원운송장번호를 입력하거나, 반품 자료의 전화번호·배송 주소·원운송장 열을 연결해 주세요.','Enter the original tracking number or map phone, shipping address, or original tracking on the return sheet.'),
   'no-match':typed?l('이 원운송장번호와 일치하는 출고 이력이 없어요.','No outbound shipment matches this original tracking number.'):l('연결된 조회 정보와 일치하는 원주문 후보가 없어요.','No original orders match the available lookup data.'),
   'invalid-tracking':l('원운송장번호 형식을 확인해 주세요.','Check the original tracking number format.'),
   'invalid-phone':l('전화번호 형식을 확인해 주세요.','Check the phone number format.'),
   'invalid-address':l('건물과 호수를 포함한 배송 주소를 입력해 주세요.','Enter the shipping address, including the building or unit.'),
   error:l('조회하지 못했어요. 다시 시도해 주세요.','Lookup failed. Try again.'),
  };
  if(linked)answer={...answer,candidates:answer.candidates.filter(item=>item.id!==linked.id)};
  if(linked&&answer.status==='found'&&!answer.candidates.length){
   api.result.replaceChildren(el('p',l('다른 원주문 후보가 없어요.','No other original order candidates.')));
   return;
  }
  api.result.replaceChildren(el('p',states[answer.status]??l('후보 '+answer.candidates.length+'건 · 원주문을 직접 확인해 주세요.','Candidates: '+answer.candidates.length+' · Review before linking.')));
  if(!answer.candidates.length)return;
  const evidence={customerName:l('고객명','Customer name'),tracking:l('원운송장','Original tracking'),phone:l('전화번호','Phone'),address:l('배송 주소','Shipping address')};
  const list=el('ol',undefined,{class:'phone-order-candidates'}),more=el('button',l('후보 더 보기','Show more candidates'),{type:'button'});
  let offset=0;
  const append=()=>{
   if(!current())return;
   for(const item of answer.candidates.slice(offset,offset+30)){
    const li=el('li'),head=el('div'),pick=el('button',l('연결','Link'),{type:'button','aria-label':l('원주문 연결: ','Link original order: ')+item.id});
    head.append(el('strong',item.id),pick);
    li.append(head,el('p',['tracking','phone','address','customerName'].filter(key=>item.evidence.includes(key)).map(key=>evidence[key]).join(' · ')+(item.total?l(' · 상품 ',' · Items ')+item.matched+' / '+item.total:'')+(item.date?' · '+item.date:'')));
    if(item.items.length)li.append(el('p',item.items.join(' · '),{class:'small'}));
    if(item.conflict||item.contradictsTracking)li.append(el('p',l('일부 정보가 달라요. 원본을 확인해 주세요.','Some details differ. Check the original record.'),{class:'notice'}));
    pick.onclick=()=>{if(!current())return;link(selection.id,item.id);paintLaunchers();api.lookup.close();};
    list.append(li);
   }
   offset+=30;more.hidden=offset>=answer.candidates.length;
  };
  more.onclick=append;api.result.append(list,more);append();
 }

 function ask(title,render){return new Promise((resolve,reject)=>{const d=el('dialog',undefined,{class:'phone-mapping-dialog'}),h=el('h2',title),body=el('div'),error=el('p','',{role:'alert'}),actions=el('div',undefined,{class:'phone-actions'}),ok=el('button','연결'),cancel=el('button','취소');ok.type=cancel.type='button';const get=render(body);actions.append(cancel,ok);d.append(h,body,error,actions);document.body.append(d);const done=(value,fail)=>{d.close();d.remove();fail?reject(new Error('조회 자료 연결을 취소했습니다.')):resolve(value);};ok.onclick=()=>{try{done(get());}catch(e){error.textContent=e.message;}};cancel.onclick=()=>done(null,true);d.addEventListener('cancel',e=>{e.preventDefault();done(null,true);});d.showModal();});}
 async function mapping(kind,rows){return ask('조회 자료 열 연결',body=>{const rowSelect=el('select',undefined,{'aria-label':'열 제목 행'}),fields=el('div'),selects={};for(let i=0;i<Math.min(100,rows.length);i++){const o=el('option',(i+1)+'행');o.value=i;rowSelect.append(o);}body.append(el('label','열 제목 행'),rowSelect,fields);const draw=()=>{fields.replaceChildren();for(const[k,label,required]of PhoneOrderCore.fields[kind]){const sel=el('select',undefined,{'aria-label':label}),none=el('option','연결 안 함');none.value='';sel.append(none);(rows[+rowSelect.value]||[]).forEach((v,i)=>{if(v==null||String(v)==='')return;const o=el('option',String(v));o.value=i;sel.append(o);});selects[k]=sel;fields.append(el('label',label+(required?' *':'')),sel);}};draw();rowSelect.onchange=draw;return()=>{const headerRow=+rowSelect.value,columns={};for(const[k,n]of Object.entries(selects))if(n.value!=='')columns[k]=+n.value;return {headerRow,columns:PhoneOrderCore.validate(kind,rows[headerRow],columns)};};});}
 async function importData(file){if(busy)return;busy=true;api.importButton.disabled=api.fileButton.disabled=true;const capture=context(),epoch=generation;try{const kind=api.kind.value;if(file&&file.size>30*1024*1024)throw Error('조회 파일은 최대 30MB입니다.');let records;
  if(file&&/\.xls[xm]$/i.test(file.name)){
   const adapter={kinds:['phoneReturns','phoneOrders'],phoneField:'phone',identifierFields:['id','sku','barcode'],validateColumns:(k,h,c)=>PhoneOrderCore.validate(k==='phoneReturns'?'returns':'orders',h,c),table:(k,r,m)=>PhoneOrderCore.table(k==='phoneReturns'?'returns':'orders',r,m)};
   const wanted=kind==='returns'?'phoneReturns':'phoneOrders';const parsed=await api.readWorkbook(file,wanted,null,{referenceAdapter:adapter,selectSheets:({sheets})=>ask('조회 시트 선택',body=>{const s=el('select',undefined,{'aria-label':'조회 시트'});for(const sh of sheets){const o=el('option',sh.name);o.value=sh.index;s.append(o);}body.append(s);return()=>[{kind:wanted,sheetIndex:+s.value}];}),selectColumns:({rows})=>mapping(kind,rows)});records=parsed[wanted];
  }else{const text=file?await file.text():api.paste.value;if(text.length>16*1024*1024)throw Error('조회 텍스트는 최대 16MB입니다.');const rows=api.parseDelimited(text,api.delimiter.value==='csv'?',':'\t');const map=await mapping(kind,rows);records=PhoneOrderCore.table(kind,rows,map);}
  if(epoch!==generation)throw Error('조회 자료 연결이 취소되었습니다.');await install(kind,records,capture);records.length=0;api.paste.value='';api.error.textContent='불러왔습니다. 조회 자료는 현재 세션에서만 사용합니다.';
 }catch(e){api.error.textContent=e.message;}finally{busy=false;api.importButton.disabled=api.fileButton.disabled=false;api.file.value='';}}
 function init(options){
  const dialog=el('dialog',undefined,{id:'phoneLookupSettings',class:'phone-mapping-dialog'}),close=el('button','닫기'),kind=el('select',undefined,{'aria-label':'조회 자료 역할'});for(const[v,label]of [['returns','반품 오더 · 전화번호'],['orders','원주문 · 전화번호 · 상품']]){const o=el('option',label);o.value=v;kind.append(o);}
  close.type='button';close.onclick=()=>dialog.close();const paste=el('textarea',undefined,{rows:'5','aria-label':'조회 자료 붙여넣기',placeholder:'열 제목을 포함해 붙여넣으세요.'}),delimiter=el('select',undefined,{'aria-label':'텍스트 구분 방식'});for(const[v,t]of [['tsv','탭으로 구분'],['csv','쉼표로 구분']]){const o=el('option',t);o.value=v;delimiter.append(o);}const file=el('input',undefined,{type:'file',accept:'.xlsx,.xlsm,.csv,.tsv,.txt',hidden:''}),fileButton=el('button','파일 불러오기'),importButton=el('button','붙여넣기 연결'),clearButton=el('button','조회 자료 비우기'),error=el('p','',{role:'status'}),status=el('p','조회 자료는 작업파일에 저장되지 않습니다. 다시 열면 재불러오세요.',{class:'small'}),actions=el('div',undefined,{class:'phone-actions'});for(const b of[fileButton,importButton,clearButton])b.type='button';actions.append(fileButton,importButton,clearButton);dialog.append(el('h2','원주문 전화 조회 자료'),close,el('label','조회 자료 역할'),kind,status,el('p','전화번호는 구분기호만 제거합니다. +·선행 0은 유지하며 국가번호를 추정하지 않습니다.',{class:'small'}),el('p','엑셀 숫자 셀은 사용할 수 없습니다. 원본 전화번호를 텍스트로 준비하세요.',{class:'small'}),delimiter,paste,actions,file,error);document.body.append(dialog);dialog.addEventListener('close',()=>{paste.value='';error.textContent='';generation++;});
  const launcher=el('button','원주문 조회 자료',{id:'phoneLookupLauncher',type:'button'});launcher.onclick=()=>{sync();dialog.showModal();};launcher.hidden=true;document.getElementById('fileMenuPanel').append(launcher);
  const lookup=document.getElementById('returnOriginalDialog'),tracking=document.getElementById('returnOriginalTracking'),result=document.getElementById('phoneOrderResults');
  api={...options,dialog,kind,paste,delimiter,file,fileButton,importButton,error,status,result,lookup,tracking,form:document.getElementById('returnOriginalForm'),extra:document.getElementById('returnOriginalExtra'),phone:document.getElementById('returnOriginalPhone'),address:document.getElementById('returnOriginalAddress'),linked:document.getElementById('returnOriginalLinked'),unlink:document.getElementById('returnOriginalUnlink')};
  for(const id of launchers)document.getElementById(id).onclick=e=>openLookup(e.currentTarget);
  document.getElementById('returnOriginalForm').onsubmit=query;
  document.getElementById('returnOriginalClose').onclick=()=>lookup.close();
  api.unlink.onclick=()=>{if(target&&same(target,context())){links.delete(target.id);evaluated.add(target.id);paintLaunchers();lookup.close();}};
  lookup.addEventListener('close',()=>{
   target=null;searchVersion++;api.form.reset();result.replaceChildren();api.linked.textContent='';
   if(lookupLauncher?.isConnected&&!lookupLauncher.hidden)lookupLauncher.focus({preventScroll:true});lookupLauncher=null;
  });
  fileButton.onclick=()=>file.click();file.onchange=()=>{if(file.files[0])importData(file.files[0]);};importButton.onclick=()=>importData();clearButton.onclick=()=>{clear();paste.value='';error.textContent='조회 자료를 비웠습니다.';};sync();

 }
 function commitPrepared(prepared){clearLinks();const next=context();if(!same(bound,next))cache={returns:null,orders:null};bound=next;generation++;for(const [kind,value] of Object.entries(prepared))cache[kind]=value;api.result.replaceChildren();api.status.textContent='현재 세션 전용';sync();refreshLaunchers();}
 function count(kind){return cache[kind]?.count||0;}
 function rebindCategoryOnly(previous){if(!api||!bound||bound.data!==previous)return;const now=context();if(now.batch!==bound.batch)return;bound=now;generation++;lastContext='';if(!api.lookup.open)api.result.replaceChildren();}
 return {init,sync,clear,install,query,commitPrepared,count,rebindCategoryOnly,launchAt,originalReturnSearch,intakeDetails};
}
