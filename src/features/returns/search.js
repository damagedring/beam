import { bindFolderSwipes, bindReceiptPaging, phoneFolderReel } from '../../components/folder-reel/touch.js';
import { returnTrackingDisplayValues } from '../../domain/search-keys.js';
import { isPostedReturnReceipt } from '../../domain/return-receipt-status.js';
import { referenceKey as beamCode } from '../../domain/reference-search.js';
import { matchingOriginalWaybills, matchingReturnCodes, matchingReturnDescriptions, returnOrderClues } from '../../domain/return-order-search.js';

export function attachReturnsSearch({
 $, document, window, performance, beam, beamL, getState, getLanguage, isImportBusy,
 asnStoreKey, beamEnter, beamInitialKey, beamPhoneUI, customerLookupKey,
 encodeReceiptCode128, Engine, esc, focusBeamInput, folderShellMarkup,
 looksLikeTracking, mergeProductBrands, navigation, openUtilityDialog,
 PhoneOrderUI, placeFolderOnRibbon, productIdentityMarkup, rawRows,
 receiptBarcodeValue, receiptDisplay, returnIntake, summarizeExpectedInventoryStatus,
 trackingMatches, uiIndex, updatePhysicalReturns,
}) {
function beamIndex(){
 const ix=uiIndex();
 if(beam.index?.ix===ix)return beam.index;
 const dateById=new Map(),externalByKey=new Map(),postedReturns=new Set();
 // Preserve order-ID punctuation and leading zeros; waybill cleanup is separate.
 for(const [id,values] of ix.external){
  for(const value of values){
   const key=beamCode(value);if(!key)continue;
   if(!externalByKey.has(key))externalByKey.set(key,new Set());
   externalByKey.get(key).add(id);
  }
 }
 // Index names only once per RAW refresh. Search then ranks orders, not line items.
 const names={b2b:new Map(),b2c:new Map()};
 for(const {name,row,receipts} of ix.stores.values()){
  const label=customerLookupKey(name),joined=customerLookupKey([row.seller,row.company,row.address].filter(Boolean).join(' ')).replace(/\s+/gu,'');
  const initials=beamInitialKey(label);
  for(const id of receipts){const vals=names.b2b.get(id)||[];vals.push([label,joined,initials]);names.b2b.set(id,vals);}
 }
 for(const id of ix.modeIds.b2c)names.b2c.set(id,(ix.orderSearch.get(id)?.nameKeys||[]).map(name=>[name,name.replace(/\s+/gu,''),beamInitialKey(name)]));
 for(const [id,rows] of ix.core.rawByReceipt){
  if(isPostedReturnReceipt(rows))postedReturns.add(id);
  let oldest='';
  for(const row of rows){
   const day=row.date;
   if(typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&(!oldest||day<oldest))oldest=day;
  }
  if(oldest)dateById.set(id,oldest);
 }
 const timeline={},positions={},dated={};
 for(const m of ['b2b','b2c']){
  const source=ix.modeIds[m];dated[m]=source.some(id=>dateById.has(id));
  timeline[m]=dated[m]?source.slice().sort((a,b)=>{
   const x=dateById.get(a),y=dateById.get(b);return x&&y?(x<y?-1:x>y?1:0):x?-1:y?1:0;
  }):source;
  positions[m]=new Map(timeline[m].map((id,i)=>[id,i]));
 }
 const hasPosted=Object.fromEntries(['b2b','b2c'].map(mode=>[mode,timeline[mode].some(id=>postedReturns.has(id))]));
 return beam.index={ix,names,externalByKey,dateById,timeline,positions,dated,postedReturns,hasPosted};
}
function beamQueryMatches(){
 const bi=beamIndex(),{ix}=bi,mode=beam.mode,q=beam.query.trim(),k=customerLookupKey(q),kind=ix.modeSets[mode];
 const reverse=mode==='b2c'?PhoneOrderUI.originalReturnSearch():null;
 if(beam.lookup?.bi===bi&&beam.lookup.mode===mode&&beam.lookup.q===q&&beam.lookup.reverse===reverse)return beam.lookup;
 let phone=beam.phoneQuery;
 if(phone?.reverse!==reverse||phone?.q!==q||phone?.bi!==bi){
  beam.phoneQuery=phone=null;
  const pending=reverse?.phoneSearchToken(q);
  if(pending){
   phone=beam.phoneQuery={reverse,q,bi,ids:null,pending};
   const request=phone;
   const finish=token=>{
    if(beam.phoneQuery!==request||beam.mode!=='b2c'||beam.query.trim()!==q||
       beamIndex()!==bi||PhoneOrderUI.originalReturnSearch()!==reverse)return;
    request.ids=token?reverse.phoneCandidates(token,kind,rawRows):new Set();
    beam.lookup=null;
    if(beam.phase==='search')beamRender(false);
   };
   request.pending=pending.then(finish,()=>finish(null));
  }
 }
 let base,uniqueTrackingId,originalCandidates;
 const initialQuery=q?beamInitialKey(q,true):'';
 if(!q)base=bi.timeline[mode];
 else {
  const tracking=trackingMatches(q,id=>kind.has(id),true);
  const external=[...(bi.externalByKey.get(beamCode(q))||[])].filter(id=>kind.has(id));
  // Keep both candidates if a waybill and an external order ID share a value.
  const clues=returnOrderClues(ix.core);
  const codes=[...matchingReturnCodes(clues,q)].filter(id=>kind.has(id));
  originalCandidates=reverse?.candidates(q,kind,rawRows);
  const direct=new Set([...tracking,...external,...codes]);
  const codeMatches=[...new Set([...direct,...(originalCandidates??[]),...(phone?.ids??[])])];
  if(!originalCandidates?.size&&!phone?.ids?.size&&codeMatches.length===1&&tracking.length===1)uniqueTrackingId=tracking[0];
  if(codeMatches.length)base=codeMatches.sort((a,b)=>bi.positions[mode].get(a)-bi.positions[mode].get(b));
  else if(looksLikeTracking(q))base=[];
  else base=matchReturnParties(bi,mode,q,k,initialQuery,matchingReturnDescriptions(clues,q));
 }
 return beam.lookup={bi,mode,q,base,uniqueTrackingId,originalCandidates,reverse,phone};
}
function matchReturnParties(bi,mode,q,key=customerLookupKey(q),initials=beamInitialKey(q,true),descriptions){
 if(initials)return bi.timeline[mode].filter(id=>(bi.names[mode].get(id)||[]).some(([, , label])=>label.startsWith(initials)));
 const ranked=[],compact=key.replace(/\s+/gu,''),tokens=key.split(/\s+/u);
 for(const id of bi.timeline[mode]){
  let rank=0;
  for(const [name,joined] of bi.names[mode].get(id)||[]){
   rank=Math.max(rank,name===key?4:name.startsWith(key)?3:joined.includes(compact)?2:tokens.every(t=>joined.includes(t))?1:0);
   if(rank===4)break;
  }
  if(rank||descriptions?.has(id))ranked.push([id,rank]);
 }
 return ranked.sort((a,b)=>b[1]-a[1]).map(([id])=>id);
}
function quickReturnMatches(q){
 const bi=beamIndex(),{ix}=bi,key=beamCode(q);
 const tracking=trackingMatches(q,()=>true,true);
 const direct=new Set([...tracking,...(bi.externalByKey.get(key)||[]),...(ix.orderExact.get(q)||[])]);
 const reverse=PhoneOrderUI.originalReturnSearch();
 const original=reverse?.candidates(q,ix.modeSets.b2c,rawRows);
 const clues=returnOrderClues(ix.core);
 for(const id of matchingOriginalWaybills(clues,q))direct.add(id);
 for(const id of original??[])direct.add(id);
 const matches=direct.size?[...direct]:looksLikeTracking(q)?[]:
  ['b2b','b2c'].flatMap(mode=>matchReturnParties(bi,mode,q));
 const ids=[...new Set(matches)].filter(id=>ix.modeSets.b2c.has(id)||ix.modeSets.b2b.has(id));
 return {
  directId:ids.length===1&&tracking.includes(ids[0])&&!original?.size?ids[0]:null,
  matches:ids.map(id=>{
   const mode=ix.modeSets.b2c.has(id)?'b2c':'b2b';
   const external=receiptDisplay(id),party=beamPartyLabel(id,mode);
   const title=party==='—'?beamL(mode.toUpperCase()+' 반품',mode.toUpperCase()+' return'):party;
   return {id,mode,title,detail:external&&external!==id?external+' · '+id:id};
  }),
 };
}
function beamFilterClue(ids,q){
 const scope=new Set(ids), tracking=new Set(trackingMatches(q,id=>scope.has(id)));
 const products=new Set(beamFilterSku(ids,q));
 // If a numeric clue is both a product ID and a waybill, keep all matching ASNs.
 return ids.filter(id=>tracking.has(id)||products.has(id));
}
function beamFilterSku(ids,q){
 const info=Engine.masterInfo(getState().data,{kind:'barcode',barcode:q});
 const alias=info.found&&!info.conflict?beamCode(info.sku):'';
 return ids.filter(id=>rawRows(id).some(r=>{
  const sku=beamCode(r.sku),barcode=beamCode(r.barcode);
  return sku===q||barcode===q||(!barcode&&alias&&sku===alias);
 }));
}
function beamPartyLabel(id,mode){
 const head=rawRows(id)[0]||{},entry=uiIndex().orderSearch.get(id);
 return mode==='b2c'?entry?.names?.join(' / ')||head.seller||'—':head.seller||head.company||'—';
}
function ticketBarcodeSvg(value,search){
 const encoded=encodeReceiptCode128(value);let x=10,rects='';
 encoded.runs.forEach((n,i)=>{if(!(i%2))rects+='<rect x="'+x+'" y="13" width="'+n+'" height="62"/>';x+=n;});
 const label=esc(beamL('내부 주문번호','Internal order ID')+' · Code 128 · '+value);
 const background=search?'':'<rect width="100%" height="100%" fill="#fff"/>';
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+encoded.modules+' 88" width="'+(encoded.modules*2)+'" height="88" role="img" aria-label="'+label+'" preserveAspectRatio="none" shape-rendering="crispEdges">'+background+'<g fill="#000">'+rects+'</g></svg>';
}
const unscannableBarcode='<span class="beam-ticket-code-placeholder" aria-hidden="true"></span>';
function paintIntakeBarcode(slot, confirmed){
 const stub=slot.closest('.beam-paper-ticket')?.querySelector('[data-intake-barcode]');
 if(!stub||stub.dataset.scannable===String(confirmed))return;
 const plate=stub.querySelector('.beam-ticket-code-plate');
 plate.innerHTML=confirmed?ticketBarcodeSvg(stub.dataset.intakeBarcode,true):unscannableBarcode;
 stub.querySelector('.beam-ticket-code-label').textContent=confirmed?'CODE 128':beamL('스캔 불가','Not scannable');
 stub.dataset.scannable=String(confirmed);
}
function beamTicketFace(id,mode,compact=false,{long=false,quick=false,search=false}={}){
 const raw=rawRows(id),entry=uiIndex().orderSearch.get(id),head=raw[0]||{};
 const party=beamPartyLabel(id,mode),ext=receiptDisplay(id)||'—',value=compact?'':receiptBarcodeValue(id),d=beamIndex().dateById.get(id);
 const amount=esc((entry?.expected??0).toLocaleString()),limit=long?200:compact?3:4;
 const rows=raw.slice(0,limit).map(r=>'<span class="beam-line beam-ticket-item"><span title="'+esc(r.name||r.sku||r.barcode||'—')+'">'+productIdentityMarkup(r.name,r.brand,{fallback:r.sku||r.barcode||'—'})+'</span><i>'+esc(r.qty)+'</i></span>').join('');
 const more=raw.length>limit?'<span class="beam-ticket-more">+ '+(raw.length-limit)+' '+beamL('행','lines')+'</span>':'';
 const tracking=head.returnTracking?'<span class="beam-ticket-ref"><span>'+beamL('반송장번호','Return tracking')+'</span><b title="'+esc(head.returnTracking)+'">'+esc(head.returnTracking)+'</b></span>':'';
 const stock=mode==='b2b'?summarizeExpectedInventoryStatus(raw):null;
 const stockMarkup=stock?'<span class="beam-receipt-stock"><span class="beam-receipt-stock-label">'+beamL('입고 예정 상태','Expected inventory status')+'</span>'+[
  ['sellable',beamL('가용','Sellable'),stock.sellable],
  ['non-sellable',beamL('불용','Non-sellable'),stock.nonSellable],
  ['unreported',beamL('미기재','Unreported'),stock.unreported]
 ].filter(([, , n])=>n>0).map(([type,label,n])=>'<span class="beam-receipt-stock-count" data-stock="'+type+'">'+label+' <b>'+esc(n.toLocaleString())+'</b></span>').join('')+'</span>':'';
 const date=d?'<span class="beam-center-date">'+beamL('전달일','Sent on')+' <time datetime="'+esc(d)+'">'+esc(d)+'</time></span>':'';
 const gated=search&&mode==='b2c'&&value;
 const barcode=value?'<span class="beam-ticket-code-scroll"><span class="beam-ticket-code-plate">'+
  (gated?unscannableBarcode:ticketBarcodeSvg(value,search))+'</span></span>':'';
 const policy=gated?' data-intake-barcode="'+esc(value)+'" data-scannable="false"':'';
 const codeLabel=gated?beamL('스캔 불가','Not scannable'):'CODE 128';
 const pda=compact?'':(value?'<span class="beam-ticket-pda"'+policy+'><span class="beam-ticket-pda-caption"><b title="'+esc(value)+'">'+esc(value)+'</b><span class="beam-ticket-code-label">'+codeLabel+'</span></span>'+barcode+'</span>':'<small>'+beamL('바코드로 표시할 수 없는 키','Key unavailable for barcode')+'</small>');
 return '<span class="beam-ticket beam-paper-ticket '+(compact?'beam-side':'beam-center-paper')+(quick?' beam-ticket-quick':'')+'">'
 +'<span class="beam-paper-top"><span class="beam-paper-ref"><span>RETURN ORDER</span><b title="'+esc(ext)+'">'+esc(ext)+'</b></span><span class="beam-paper-party"><b title="'+esc(party)+'">'+esc(party)+'</b>'+(mode==='b2c'?'<span class="beam-intake-stamp" data-intake-stamp="'+esc(id)+'" data-intake-state="checking" hidden></span>':'')+'<b>'+amount+' EA</b></span>'+stockMarkup+(quick?pda:'')+'</span>'
 +'<span class="beam-paper-tear" aria-hidden="true"></span>'
 +'<span class="beam-paper-body">'+(quick?'':pda)+date
 +'<span class="beam-line beam-headline"><span>'+beamL('상품','Items')+'</span><span>'+beamL('수량','Qty')+'</span></span>'+rows+more+tracking+'</span></span>';
}
function beamNode(id){
 const prior=beam.nodes.get(id);if(prior)return prior;
 const entry=uiIndex().orderSearch.get(id),party=beamPartyLabel(id,beam.mode),external=receiptDisplay(id)||id;
 const el=document.createElement('button');el.type='button';el.className='beam-receipt';el.dataset.id=id;
 el.dataset.asnLabel=party+' · '+external+' · '+(entry?.expected??0)+' EA';el.setAttribute('aria-label',el.dataset.asnLabel);el.title=party+' · '+external;
 beam.nodes.set(id,el);return el;
}
function beamPartyKey(id){const k=beam.mode==='b2b'?asnStoreKey(id):'';return k?'store:'+k:'order:'+id;}
function beamGroups(filtered){
 if(beam.groupCache?.filtered===filtered&&beam.groupCache.mode===beam.mode&&beam.groupCache.bi===beam.index)return beam.groupCache;
 const byKey=new Map(),byId=new Map();
 for(const id of filtered){
  const key=beamPartyKey(id);let group=byKey.get(key);
  if(!group){group={key,rep:id,ids:[],at:byKey.size};byKey.set(key,group);}
  group.ids.push(id);byId.set(id,group);
 }
 const groups=[...byKey.values()];
 return beam.groupCache={filtered,mode:beam.mode,bi:beam.index,groups,byKey,byId,reps:groups.map(g=>g.rep)};
}
const beamFolderItemCache=new WeakMap();
function beamFolderItems(raw){
 const cached=beamFolderItemCache.get(raw);if(cached)return cached;
 const keys=new Map(),items=[];let total=0;
 for(const row of raw){
  const key=row.barcode?'B:'+row.barcode:row.sku?'S:'+row.sku:'';
  const qty=Number(row.qty)||0;total+=qty;
  const previous=key&&keys.get(key);
  if(previous){previous.qty+=qty;previous.brand=mergeProductBrands([previous.brand,row.brand]);continue;}
  const item={name:row.name||row.sku||row.barcode||'—',brand:row.brand,code:row.sku||row.barcode||'',qty};
  if(key)keys.set(key,item);items.push(item);
 }
 const summary={items,total};beamFolderItemCache.set(raw,summary);return summary;
}
const beamFolderCount=n=>n.toLocaleString()+beamL('종',' items');
const beamFolderTotal=n=>n.toLocaleString()+' EA';
function beamFolderQuick(group){
 return beam.mode==='b2c'&&!!beam.lookup?.q&&group.rep===beam.browseAnchor;
}
function beamFolderFace(el,group,preview=false){
 const at=beam.folderPeek.get(group.key)||0,id=group.ids[at],label=beamPartyLabel(id,beam.mode);
 const {items,total}=beamFolderItems(rawRows(id)),ext=receiptDisplay(id)||id;
 const position=(at+1)+' / '+group.ids.length,long=beam.openFolderPreview===group.key,quick=beamFolderQuick(group);
 const internal=quick?receiptBarcodeValue(id):'';
 el.dataset.quick=String(quick);el.dataset.folderIndex=String(at);
 el.dataset.peek=String(preview);el.dataset.longPeek=String(long);
 el.innerHTML=folderShellMarkup(at,group.ids.length,beamTicketFace(id,beam.mode,false,{long,quick,search:true}))
 +'<span class="beam-file-caption"><strong title="'+esc(label)+'">'+esc(label)+'</strong><span>'+beamL('주문 ','Orders: ')+group.ids.length.toLocaleString()+beamL('건','')+'</span></span>';
 el.setAttribute('aria-label',label+beamL(' · 주문 ',' · Orders: ')+group.ids.length+(preview||quick?' · '+position+' · '+ext+' · '+beamFolderCount(items.length)+' · '+beamL('합계 ','Total ')+beamFolderTotal(total):'')+(internal?' · '+beamL('내부 주문번호 ','Internal order ID ')+internal:''));
 el.title=label+beamL(' · 주문 ',' · Orders: ')+group.ids.length+(group.ids.length>1?' · '+beamL('휠 또는 Page ↑/↓로 영수증 미리보기','Wheel or Page ↑/↓ to preview receipts'):'');
}
let beamLongReceipt=null;
function beamAppendReceiptItems(){
 if(!beamLongReceipt)return;
 const sheet=beamLongReceipt,part=sheet.items.slice(sheet.next,sheet.next+200);
 $('beamFolderReceiptRows').insertAdjacentHTML('beforeend',part.map(item=>'<tr><td>'+productIdentityMarkup(item.name,item.brand)+(item.code&&item.code!==item.name?'<small>'+esc(item.code)+'</small>':'')+'</td><td>'+esc(item.qty.toLocaleString())+'</td></tr>').join(''));
 sheet.next+=part.length;
 const remaining=sheet.items.length-sheet.next,more=$('beamFolderReceiptMore');
 more.hidden=remaining<=0;
 more.textContent=beamL('다음 '+Math.min(remaining,200).toLocaleString()+'종 보기','Show next '+Math.min(remaining,200).toLocaleString()+' items');
}
function beamDrawFolderReceipt(group,at){
 const id=group.ids[at],raw=rawRows(id),sheet=beamFolderItems(raw);
 beamLongReceipt={group,at,items:sheet.items,next:0};
 const preview=group.source==='inspection',meta=$('beamFolderReceiptMeta');
 PhoneOrderUI.launchAt('returnOriginalFolder',id);
 meta.hidden=!preview;
 if(preview){
  const tracking=returnTrackingDisplayValues(raw);
  meta.textContent=[beamL('내부 주문번호','Internal order ID')+' '+receiptBarcodeValue(id),
   ...(tracking.length?[beamL('반송장번호','Return tracking')+' '+tracking.join(' / ')]:[])].join(' · ');
 }
 const title=receiptDisplay(id)||id;
 $('beamFolderReceiptTitle').textContent=title;
 $('beamFolderReceiptStore').textContent=beamPartyLabel(id,group.mode||beam.mode);
 $('beamFolderReceiptTotal').textContent=beamL('합계','Total')+' · '+beamFolderCount(sheet.items.length)+' · '+beamFolderTotal(sheet.total);
 $('beamFolderReceiptNav').hidden=group.ids.length<2;
 $('beamFolderReceiptPosition').textContent=(at+1)+' / '+group.ids.length;
 $('beamFolderReceiptPosition').setAttribute('aria-label',title+' · '+(at+1)+' / '+group.ids.length);
 const more=$('beamFolderReceiptMore'),hadMoreFocus=document.activeElement===more;
 $('beamFolderReceiptRows').replaceChildren();beamAppendReceiptItems();
 if(hadMoreFocus&&more.hidden)$('beamFolderReceiptScroll').focus({preventScroll:true});
 $('beamFolderReceiptScroll').scrollTop=0;
}
function beamOpenFolderReceipt(){
 const group=beam.phase!=='asn'&&beam.groups?.byId.get(beam.browseAnchor);
 if(!group||isImportBusy())return;
 beamDrawFolderReceipt(group,beam.folderPeek.get(group.key)||0);
 openUtilityDialog('beamFolderReceiptDialog','beamFolderReceiptOpen','beamFolderReceiptClose');
}
function beamOpenWorkStoreReceipts(){
 const trigger=$('receiptToggle');
 if(trigger.getAttribute('aria-haspopup')!=='dialog')return false;
 if(isImportBusy()||!navigation.isInspection()||$('beamFolderReceiptDialog').open)return true;
 const id=getState().receipt,key=asnStoreKey(id),{ix,positions}=beamIndex();
 if(!id)return true;
 const mode=beam.mode;
 const store=mode==='b2b'&&key?(ix.core.storeReceipts.get(key)||[]).filter(order=>ix.modeSets.b2b.has(order))
  .sort((a,b)=>positions.b2b.get(a)-positions.b2b.get(b)):[];
 const ids=store.includes(id)?store:[id];
 beamDrawFolderReceipt({ids,mode,source:'inspection'},ids.indexOf(id));
 openUtilityDialog('beamFolderReceiptDialog','receiptToggle','beamFolderReceiptClose');
 return true;
}
function beamStepFolderReceipt(step){
 if(!beamLongReceipt||isImportBusy())return false;
 const {group,at}=beamLongReceipt,count=group.ids.length;
 if(count<2)return false;
 beamDrawFolderReceipt(group,(at+step+count)%count);
 return true;
}
function beamSizeLongFolder(){
 const stage=$('beamStage'),el=beam.nodes.get(beam.browseAnchor);
 const paper=el?.dataset.longPeek==='true'?el.querySelector('.beam-file-paper'):null;
 if(!beam.openFolderPreview||!paper?.getBoundingClientRect||!stage.clientHeight){
  delete stage.dataset.longPeek;beam.folderStageHeight=null;return;
 }
 const base=beam.folderStageHeight??stage.clientHeight;
 beam.folderStageHeight=base;
 stage.style.setProperty('--beam-peek-anchor',Math.round(base*.47)+'px');
 stage.style.setProperty('--beam-peek-height',base+'px');
 stage.dataset.longPeek='true';
 const needed=paper.getBoundingClientRect().bottom-stage.getBoundingClientRect().top+22;
 stage.style.setProperty('--beam-peek-height',Math.ceil(Math.max(base,needed))+'px');
}
function paintSearchIntakeStamps(stage){
 if(beam.mode==='b2c')returnIntake.paintStamps(stage,paintIntakeBarcode);
}
function beamPeekFolder(el,step,{wrap=false,reveal=true}={}){
 const group=beam.phase!=='asn'&&beam.groups?.byId.get(el?.dataset.id);
 if(!group||isImportBusy())return false;
 const from=beam.folderPeek.get(group.key)||0,count=group.ids.length;
 const to=wrap?(from+step+count)%count:Math.max(0,Math.min(count-1,from+step));
 const center=el.dataset.id===beam.browseAnchor,firstPull=reveal&&center&&beam.openFolderPreview!==group.key;
 if(to===from&&!firstPull)return false;
 if(reveal&&center)beam.openFolderPreview=group.key;
 beam.folderPeek.set(group.key,to);beamFolderFace(el,group,true);
 paintSearchIntakeStamps($('beamStage'));
 beamSizeLongFolder();if(center)beamPositionReceiptAction();
 if(center)$('beamFolderPage').textContent=(to+1)+' / '+count;
 const paper=el.querySelector('.beam-file-paper');
 if(paper?.animate&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
  paper.animate([{translate:'0 '+(step>0?26:-12)+'px',opacity:.4},{translate:'0 0',opacity:1}],{duration:475,easing:'cubic-bezier(.28,.08,.22,1)'});
 }
 return true;
}
function beamResetSelection(){beam.phase='search';beam.party='';beam.picked='';beam.openFolderPreview='';}
function beamFocusCard(){beam.nodes.get(beam.browseAnchor)?.focus({preventScroll:true});}
function beamAdvance(){
 if(isImportBusy()||!beam.candidate)return;
 if(beam.phase==='search'){
  if(!beam.query.trim()&&!beam.picked)return;
  const group=beam.groups.byId.get(beam.candidate);if(!group)return;
  beam.party=group.key;beam.picked=beam.candidate;
  beam.phase=beamPhoneUI()&&group.ids.length===1?'asn':'party';
  const previewAt=group.ids.indexOf(beam.picked);if(previewAt>0&&!beam.folderPeek.has(group.key))beam.folderPeek.set(group.key,previewAt);
 }else if(beam.phase==='party'){
  const group=beam.groups.byKey.get(beam.party);if(!group)return;
  if(beam.folderPeek?.has(group.key))beam.picked=group.ids[beam.folderPeek.get(group.key)];
  beam.phase='asn';
 }else{beamEnter();return;}
 beamRender(beam.phase==='asn'?'open-folder':true);beamFocusCard();
}
function beamBackStep(edit=false){
 if(!edit&&beam.phase==='asn'&&!(beamPhoneUI()&&beam.groups.byKey.get(beam.party)?.ids.length===1)){beam.phase='party';beam.ribbonAxis='x';beamRender(true);beamFocusCard();return;}
 beamResetSelection();beamRender(true);focusBeamInput('beamQuery','beamSearch');
}
function beamStep(direction,axis='x',touch=false){
 const ids=beam.browseIds||[],at=ids.indexOf(beam.browseAnchor);
 if(ids.length<2||at<0||isImportBusy())return;
 const wrap=axis==='x'&&(beam.phase==='asn'||touch);
 const id=ids[wrap?(at+direction+ids.length)%ids.length:at+direction];
 if(!id)return;
 beam.ribbonAxis=axis;beam.railStepDirection=direction;beamPick(id,'step');if(!touch)beamFocusCard();
}
function beamPlaceOnRibbon(el,slot,slide=0,tucked=false){
 placeFolderOnRibbon(el,slot,slide,beam.ribbonAxis,beam.phase==='asn'?'paper':'folder',tucked);
}
function beamTurnPaper(phase,axis,direction){
 const el=[...beam.nodes.values()].find(node=>node.dataset.ribbonSlot==='0');
 const paper=el?.firstElementChild;
 if(!paper?.animate)return;
 beam.paperTurns??=new WeakMap();
 const existing=beam.paperTurns.get(paper);
 if(existing?.playState==='running')return;
 const searching=phase==='query',vertical=axis==='y';
 // Let the reel carry the translation. A shallow turn of the new face reads as
 // the same sheet settling, rather than a separate pop or a second full flip.
 const pitch=direction*(vertical?(searching?34:22):searching?16:4);
 const yaw=direction*(vertical?3:searching?32:11);
 const frame=(factor,opacity)=>({
  transform:`perspective(850px) rotateX(${pitch*factor}deg) rotateY(${yaw*factor}deg)`,opacity
 });
 beam.paperTurns.set(paper,paper.animate([
  {...frame(1,.90),offset:0,easing:'cubic-bezier(.25,.12,.22,1)'},
  {...frame(.12,.99),offset:.76,easing:'cubic-bezier(.28,.02,.2,1)'},
  {...frame(0,1),offset:1}
 ],{duration:searching?540:480}));
}
function beamRender(animate=false){
 if(navigation.isInspection())return;
 const q=$('beamQuery'),originalSearch=beam.mode==='b2c'&&PhoneOrderUI.originalReturnSearch();
 const qLabel=originalSearch
  ? beamL('고객명 / 전화번호 / 반송장번호 / 원송장번호 / 원주문번호 / 외부 주문 ID','Customer / phone / return or original tracking / original or external order ID')
  : beam.mode==='b2c'
   ? beamL('고객명 / 반송장번호 / 외부 주문 ID','Customer / return tracking / external order ID')
   : beamL('매장명 / 반송장번호 / 외부 주문 ID','Store / return tracking / external order ID');
 q.placeholder=originalSearch?beamL('고객명·전화번호·송장·원주문','Name · phone · tracking · order'):beam.mode==='b2c'?beamL('고객명·송장·주문','Customer · tracking · ID'):beamL('매장명·송장·주문','Store · tracking · ID');
 $('beamQueryLabel').textContent=qLabel;
 for(const b of $('beamReturnChannels').querySelectorAll('[data-beam-mode]'))b.setAttribute('aria-pressed',String(beam.mode===b.dataset.beamMode));if(returnIntake.update())return;
 const lookup=beamQueryMatches(),{base,bi}=lookup;
 const includeReceived=$('beamIncludeReceivedInput');
 const narrowing=!!lookup.q&&base.length>1;
 $('beamNarrow').hidden=!narrowing;
 $('beamSku').placeholder=beamL('SKU / 반송장번호','SKU / return tracking');
 const matches=narrowing&&beam.sku?(beam.filtered?.lookup===lookup&&beam.filtered?.value===beam.sku?beam.filtered.ids:(beam.filtered={lookup,value:beam.sku,ids:beamFilterClue(base,beam.sku)}).ids):base;
 const visible=beam.receiptVisibility;
 const filtered=includeReceived.checked||!bi.hasPosted[beam.mode]?matches:
  visible?.matches===matches&&visible.bi===bi?visible.filtered:
   (beam.receiptVisibility={matches,bi,filtered:matches.filter(id=>!bi.postedReturns.has(id))}).filtered;
 const onlyReceived=!includeReceived.checked&&matches.length>0&&filtered.length===0;
 if(beam.nodeContext!==lookup.bi||beam.nodeMode!==beam.mode||beam.nodeLang!==getLanguage()){beam.nodes.clear();$('beamStage').replaceChildren($('beamFolderReceiptOpen'));beam.nodeContext=lookup.bi;beam.nodeMode=beam.mode;beam.nodeLang=getLanguage();}
 const groups=beam.groups=beamGroups(filtered);
 if(beam.folderGroup!==groups){beam.folderGroup=groups;beam.folderPeek=new Map();}
 let selectedGroup=groups.byKey.get(beam.party);
 if(beam.phase!=='search'&&!selectedGroup){beamResetSelection();selectedGroup=null;}
 const phase=beam.phase,fold=phase!=='search',partyMode=phase==='party',asnMode=phase==='asn';
 updatePhysicalReturns?.(phase);
 const folders=!asnMode;
 const browse=folders?groups.reps:selectedGroup.ids;
 const chosen=selectedGroup&&groups.byId.get(beam.picked)===selectedGroup?beam.picked:selectedGroup?.rep;
 const browseAnchor=partyMode?selectedGroup.rep:asnMode?chosen:(groups.byId.get(beam.picked)?.rep??browse[0]);
 const at=Math.max(0,browse.indexOf(browseAnchor));
 if(!folders||groups.byId.get(browseAnchor)?.key!==beam.openFolderPreview)beam.openFolderPreview='';
 beam.filteredIds=filtered;beam.browseIds=browse;beam.browseAnchor=browseAnchor;beam.candidate=partyMode?chosen||selectedGroup.rep:browse[at]||'';
 const root=$('beamSearch'),find=$('beamFindFold'),edit=$('beamEditSearch'),start=$('beamStart'),stage=$('beamStage'),rail=$('beamRailLabel');
 root.dataset.pickPhase=phase;root.dataset.returnMode=beam.mode;stage.dataset.folders=String(folders);find.inert=fold;find.setAttribute('aria-hidden',String(fold));edit.hidden=!fold;
 $('beamIncludeReceived').hidden=fold||!bi.hasPosted[beam.mode];
 includeReceived.disabled=isImportBusy();
 edit.querySelector('span').textContent=beamL('다시 검색','Edit search');
 const noun=beam.mode==='b2c'?beamL('고객','customer'):beamL('매장','store');
 const partyLabel=selectedGroup?beamPartyLabel(selectedGroup.rep,beam.mode):'';
 const originalMatch=filtered.some(id=>lookup.originalCandidates?.has(id));
 const matched=originalMatch?beamL('원주문·원송장 검색 · ASN 후보 ','Original order or tracking · ASN candidates: ')+filtered.length.toLocaleString()+(getLanguage()==='en'?'':'건'):lookup.q?beamL('검색 결과 ','Matching return orders · ')+filtered.length.toLocaleString()+(getLanguage()==='en'?'':'건'):(bi.hasPosted[beam.mode]&&!includeReceived.checked
  ? beamL('반품 주문 · 입고 완료 제외 · ','Return orders · received excluded · ')
  : beamL('전체 반품 주문 · ','All return orders · '))+filtered.length.toLocaleString();
 $('beamSearchStatus').textContent=partyMode?partyLabel+beamL(' · 주문 ',' · Orders: ')+selectedGroup.ids.length.toLocaleString()+beamL('건',''):asnMode?partyLabel+beamL(' · 주문 ',' · Orders: ')+selectedGroup.ids.length.toLocaleString()+beamL('건','')+' · '+(at+1)+' / '+selectedGroup.ids.length:filtered.length?matched:'';
 $('beamEmpty').hidden=!!filtered.length||(!getState().data.raw.length&&isImportBusy());$('beamConnect').hidden=!!getState().data.raw.length||isImportBusy();
 $('beamEmptyTitle').textContent=!getState().data.raw.length?beamL('연결된 기준 자료가 없어요','No reference data loaded'):onlyReceived?beamL('입고 완료된 주문만 있어요','Only received orders match'):lookup.q||beam.sku?beamL('일치하는 반품 주문이 없어요','No matching return order'):beamL('이 모드에 반품 주문이 없어요','No return orders in this mode');
 $('beamEmptyText').textContent=!getState().data.raw.length?beamL('반품 예정 자료를 불러오면 매장·고객, 반송장번호, 외부 주문 ID로 검색할 수 있어요.','Load expected returns to search by store, customer, return tracking, or external order ID.'):onlyReceived?beamL('‘입고 완료 포함’을 선택하면 볼 수 있어요.','Select “Include received” to show these orders.'):!lookup.q&&!beam.sku?beamL('다른 검색 모드로 전환하거나 기준 자료를 확인해 주세요.','Switch search modes or check the loaded reference data.'):narrowing&&beam.sku?beamL('이 SKU나 반송장번호와 일치하는 오더가 없어요.','No order matches this SKU or return tracking number.'):beamL('다른 '+(beam.mode==='b2c'?'고객명':'매장명')+'·반송장번호·외부 주문 ID로 찾아보세요.','Try another name, return tracking number, or external order ID.');
 $('beamStartArea').hidden=!filtered.length;$('beamBrowse').hidden=browse.length<=1;
 const previewGroup=folders?groups.byId.get(browseAnchor):null;
 PhoneOrderUI.launchAt('returnOriginalSearch',asnMode?beam.candidate:'');
 $('beamFolderActions').hidden=!folders;
 const folderCount=previewGroup?.ids.length||0;
 stage.dataset.folderSwipe=String((browse.length>1||folderCount>1)&&!isImportBusy());
 $('beamFolderActions').dataset.multiple=String(folderCount>1);
 $('beamFolderPage').textContent=folderCount>1?((beam.folderPeek.get(previewGroup.key)||0)+1)+' / '+folderCount:'';
 $('beamFolderPeekPrev').disabled=$('beamFolderPeekNext').disabled=isImportBusy()||folderCount<2;
 $('beamFolderReceiptOpen').hidden=!previewGroup;$('beamFolderReceiptOpen').disabled=isImportBusy();
 start.disabled=isImportBusy()||!beam.candidate||(!fold&&!lookup.q&&!beam.picked);
 const chooseOrder=partyMode;
 const action=!fold?beamL(noun+' 선택','Choose '+noun):chooseOrder?beamL('파일 열기','Open folder'):beamL('검수 시작','Start inspection');
 start.querySelector('span').textContent=action;
 start.setAttribute('aria-label',fold&&!chooseOrder?beamL('선택한 주문 검수 시작','Inspect selected return order'):action);
 $('beamPrev').setAttribute('aria-label',partyMode?beamL('이전 '+noun,'Previous '+noun):beamL('이전 주문','Previous return order'));
 $('beamNext').setAttribute('aria-label',partyMode?beamL('다음 '+noun,'Next '+noun):beamL('다음 주문','Next return order'));
 $('beamPage').textContent=browse.length?(at+1)+' / '+browse.length:'';
 $('beamPrev').disabled=asnMode?browse.length<2:at<=0;$('beamNext').disabled=asnMode?browse.length<2:at>=browse.length-1;
 const ring=browse,count=ring.length;
 root.dataset.hasReceipts=String(!!count);root.dataset.rail=String(count>1);
 stage.dataset.axis=beam.ribbonAxis||'x';stage.dataset.browsable=String(browse.length>1&&!isImportBusy());
 stage.setAttribute('aria-label',folders?beamL(noun+' 후보',noun+' results'):beamL('반품 주문 후보','Return order results'));
 rail.hidden=fold||count<2;
 rail.textContent=lookup.bi.dated[beam.mode]?beamL('전달일 빠른 순 · 날짜 없는 주문은 뒤에','Oldest sent date first · undated orders last'):beamL('원본 순서','Source order');
 const active=partyMode?selectedGroup.rep:beam.candidate;
 const anchor=at;
 const shown=new Map();
 const add=(offset)=>{
  if(!count)return;
  const i=anchor+offset;
  const wraps=(asnMode||window.matchMedia(phoneFolderReel).matches)&&count>2;
  const id=ring[wraps?(i%count+count)%count:i];
  if(id&&!shown.has(id))shown.set(id,offset);
 };
 if(active)add(0);
 for(let i=1;i<=4;i++){add(-i);add(i);}
 for(const [id,el] of beam.nodes)if(!shown.has(id)){el.remove();beam.nodes.delete(id);}
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const changedResult=beam.revealedReceipt!==active||beam.hadQuery!==!!lookup.q;
 const travel=anchor-(beam.railAnchor??anchor);
 const moved=beam.railMode===beam.mode&&beam.railPhase===phase&&Number.isInteger(beam.railAnchor)&&beam.railAnchor!==anchor;
 beam.railMode=beam.mode;beam.railPhase=phase;beam.railAnchor=anchor;
 for(const [id,slot] of shown){
  const el=beamNode(id),newNode=!el.isConnected,dist=Math.abs(slot);
  const previousSlot=Number(el.dataset.ribbonSlot);
  const rebase=!newNode&&(Math.abs(previousSlot-slot)>1||(!moved&&changedResult));
  const group=groups.byId.get(id);
  const face=folders?'folder':'paper';
  if(folders){
   el.dataset.folder='true';
   if(el.dataset.face!==face||el.beamFolderGroup!==group||el.dataset.quick!==String(beamFolderQuick(group))||el.dataset.folderIndex!==String(beam.folderPeek.get(group.key)||0)||(el.dataset.longPeek==='true')!==(beam.openFolderPreview===group.key))beamFolderFace(el,group,beam.folderPeek.has(group.key));
   el.beamFolderGroup=group;
  }else{
   delete el.dataset.folder;delete el.dataset.quick;delete el.dataset.folderIndex;delete el.dataset.peek;delete el.dataset.longPeek;el.removeAttribute('title');
   if(el.dataset.face!==face)el.innerHTML=beamTicketFace(id,beam.mode,false,{search:true});
   if(slot===0&&animate==='open-folder'&&!reduced){
    el.insertAdjacentHTML('beforeend','<span class="beam-file-opening" aria-hidden="true"></span>');
    el.firstElementChild?.animate?.([
     {transform:'translateY(54px) scale(.94)',clipPath:'inset(0 0 74% 0)',opacity:.5,offset:0},
     {transform:'translateY(11px) scale(.98)',clipPath:'inset(0 0 18% 0)',opacity:1,offset:.65},
     {transform:'translateY(0) scale(1)',clipPath:'inset(0 0 0 0)',opacity:1,offset:1}
    ],{duration:455,easing:'cubic-bezier(.19,.75,.25,1)'});
   }
  }
  el.dataset.face=face;
  if(newNode)stage.append(el);
  el.dataset.center=String(slot===0);el.dataset.distance=String(dist);
  el.setAttribute('aria-pressed',String(id===browseAnchor&&(fold||!!beam.picked)));
  el.tabIndex=slot===0?0:-1;
  if(!folders)el.setAttribute('aria-label',el.dataset.asnLabel);
  el.dataset.ribbonSlot=String(slot);
  const enterFromBack=!folders&&!reduced&&animate==='step'&&moved&&slot!==0&&(newNode||rebase)&&el.animate;
  const interrupted=el.beamReelEntry?.playState==='running';
  const current=interrupted&&!rebase&&!reduced?window.getComputedStyle(el).transform:null;
  if(rebase||enterFromBack||current)el.dataset.rebasing='';
  if(interrupted)el.beamReelEntry.cancel();
  let origin=current;
  if(enterFromBack){
   // Start a recycled paper on its entering side, behind the reel, never across the active sheet.
   beamPlaceOnRibbon(el,slot+Math.sign(slot)*.7,0,true);
   origin=window.getComputedStyle(el).transform;
  }
  beamPlaceOnRibbon(el,slot);
  el.style.opacity=String(folders&&dist>0?.94:1);
  const target=origin?window.getComputedStyle(el).transform:null;
  if(rebase||enterFromBack||current){void el.offsetWidth;delete el.dataset.rebasing;}
  if(target&&el.animate){
   const motion=el.animate([{transform:origin},{transform:target}],{duration:520,easing:'cubic-bezier(.28,.08,.22,1)'});
   motion.id='beam-reel-entry';el.beamReelEntry=motion;
  }
  if(folders&&(rebase||newNode&&moved)&&animate&&!reduced&&typeof el.animate==='function')el.animate(
   [{opacity:0},{opacity:Number(el.style.opacity)}],{duration:200,easing:'ease-out'});
 }
 const turnDirection=animate==='step'&&beam.railStepDirection?beam.railStepDirection:Math.sign(travel)||1;
 beam.railStepDirection=0;
 // Standalone receipts move with the reel only; a second turn makes the paper flutter.
 if(folders&&active&&!reduced&&changedResult&&(animate==='query'||animate==='step'))beamTurnPaper(animate,beam.ribbonAxis||'x',turnDirection);
 beam.revealedReceipt=active;beam.hadQuery=!!lookup.q;beamSizeLongFolder();beamPositionReceiptAction();
 paintSearchIntakeStamps(stage);
}
function beamInput(isSku=false){
 if(isSku){const next=beamCode($('beamSku').value);if(next===beam.sku)return;beam.sku=next;}else{const next=$('beamQuery').value;if(next===beam.query)return;beam.query=next;beam.sku='';$('beamSku').value='';}
 beam.ribbonAxis='x';beamResetSelection();beamRender('query');
}
for(const [field,isSku] of [[$('beamQuery'),false],[$('beamSku'),true]]){
 const key=isSku?'skuComposing':'composing';
 field.oncompositionstart=()=>beam[key]=true;
 field.oncompositionend=()=>{beam[key]=false;beamInput(isSku);};
 field.oninput=()=>beamInput(isSku);
 field.onkeydown=async e=>{
  if(e.isComposing||beam[key]||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.key==='Tab'&&!e.shiftKey&&!isSku&&!$('beamNarrow').hidden){e.preventDefault();$('beamSku').focus();return;}
  if((e.key==='ArrowDown'||e.key==='ArrowUp')&&beam.candidate&&beam.query.trim()&&!isImportBusy()){
   e.preventDefault();beamFocusCard();return;
  }
  if(e.key!=='Enter')return;
  e.preventDefault();if(e.repeat)return;
  beamInput(isSku);
  const lookup=!isSku&&beamQueryMatches(), pending=lookup?.phone;
  if(pending&&!pending.ids){
   const phase=beam.phase;
   await pending.pending;
   if(beam.phoneQuery!==pending||!pending.ids||beam.phase!==phase||document.activeElement!==field)return;
  }
  if(!isSku&&beam.phase==='search'&&beam.candidate&&beamQueryMatches().uniqueTrackingId===beam.candidate){beamEnter();return;}
  if(!beam.candidate&&!isSku&&looksLikeTracking(beam.query)&&!beamQueryMatches().base.length)$('beamSearchStatus').textContent=beam.mode==='b2c'?beamL('일치하는 번호가 없어요. 고객명으로 검색해 보세요.','No matching number. Try the customer name.'):beamL('일치하는 번호가 없어요. 매장명으로 검색해 보세요.','No matching number. Try the store name.');
  else beamAdvance();
 };
}
$('beamIncludeReceivedInput').onchange=()=>{
 beam.ribbonAxis='x';beamResetSelection();beamRender('query');
};
$('beamReturnChannels').onclick=e=>{
 const m=e.target.closest('[data-beam-mode]')?.dataset.beamMode;
 if(!m||m===beam.mode)return;
 const leavingIntake=returnIntake.current();
 beam.mode=m;beam.sku='';$('beamSku').value='';$('beamIncludeReceivedInput').checked=false;beamResetSelection();if(leavingIntake)returnIntake.leave();else{beamRender(true);focusBeamInput('beamQuery','beamSearch');}
};
function beamPick(id,animate=true){
 if(!id||!beam.groups?.byId.has(id)||isImportBusy())return;
 if(beam.phase==='asn'&&!beam.browseIds.includes(id))return;
 beam.picked=id;if(beam.phase==='party')beam.party=beam.groups.byId.get(id).key;beamRender(animate);
}
const beamRibbon=$('beamStage');
function beamPositionReceiptAction(){
 const trigger=$('beamFolderReceiptOpen');
 if(trigger.hidden)return;
 const folder=beam.nodes.get(beam.browseAnchor);
 const windowRect=folder?.querySelector('.beam-file-window')?.getBoundingClientRect?.();
 const glass=folder?.querySelector('.beam-file-glass')?.getBoundingClientRect?.();
 const paper=folder?.querySelector('.beam-file-paper')?.getBoundingClientRect?.();
 const stage=$('beamStage').getBoundingClientRect?.();
 if(!windowRect||!glass||!paper||!stage||!windowRect.width)return;
 // Pin to the paper edge above the sleeve, not to the card or caption.
 trigger.style.setProperty('--receipt-action-x',Math.round(windowRect.right-stage.left-22)+'px');
 trigger.style.setProperty('--receipt-action-y',Math.round(Math.min(glass.top,paper.bottom)-stage.top-17)+'px');
}
window.addEventListener?.('resize',()=>{
 if(beam.openFolderPreview){delete beamRibbon.dataset.longPeek;beam.folderStageHeight=null;beamSizeLongFolder();}
 beamPositionReceiptAction();
});
beamRibbon.addEventListener('transitionend',e=>{
 if(e.propertyName==='transform'&&e.target.closest?.('.beam-receipt[data-center=true]'))beamPositionReceiptAction();
});

let ribbonPointer=null,ribbonClickUntil=0;
function beamDrawRibbonDrag(n){
 for(const el of beam.nodes.values())beamPlaceOnRibbon(el,Number(el.dataset.ribbonSlot),n);
}
const mobileFolderSwipe=bindFolderSwipes(beamRibbon,{
 window,
 canStart:e=>beamRibbon.dataset.folderSwipe==='true'&&!!e.target.closest?.('.beam-receipt'),
 step:(axis,step)=>axis==='x'?beamStep(step,'x',true):beam.phase!=='asn'&&beamPeekFolder(beam.nodes.get(beam.browseAnchor),step,{wrap:true,reveal:false}),
 onDrag:(axis,offset)=>{
  if(axis!=='x'||beam.browseIds.length<2||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  beam.ribbonAxis='x';beamRibbon.dataset.axis='x';
  if(offset)beamRibbon.dataset.dragging='true';else delete beamRibbon.dataset.dragging;
  beamDrawRibbonDrag(-Math.max(-115,Math.min(115,offset))/145);
 }
});
beamRibbon.addEventListener('pointerdown',e=>{
 if(e.pointerType==='touch'&&mobileFolderSwipe())return;
 if(e.target?.closest?.('#beamFolderReceiptOpen')||!e.isPrimary||e.button!==0||isImportBusy()||!beam.candidate||(!beam.browseIds.length))return;
 ribbonClickUntil=0;
 ribbonPointer={id:e.pointerId,x:e.clientX,y:e.clientY,axis:null,offset:0,reduced:window.matchMedia('(prefers-reduced-motion: reduce)').matches};
});
beamRibbon.addEventListener('pointermove',e=>{
 const g=ribbonPointer;if(!g||e.pointerId!==g.id)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(!g.axis){
  if(Math.max(Math.abs(dx),Math.abs(dy))<9)return;
  g.axis=Math.abs(dy)>Math.abs(dx)?'y':'x';
  if(e.pointerType==='touch'&&g.axis==='y'){ribbonPointer=null;return;}
  beam.ribbonAxis=g.axis;beamRibbon.dataset.axis=g.axis;
  beamRibbon.dataset.dragging='true';beamRibbon.setPointerCapture(e.pointerId);
 }
 g.offset=g.axis==='y'?dy:dx;
 const at=beam.browseIds.indexOf(beam.browseAnchor);
 const wraps=beam.phase==='asn'&&g.axis==='x';
 const bound=!wraps&&((g.offset>0&&at<=0)||(g.offset<0&&at>=beam.browseIds.length-1));
 // Elastic at either end. A drag previews the reel; selection only changes on release.
 if(!g.reduced){
  beamDrawRibbonDrag(-Math.max(-122,Math.min(122,g.offset))/(bound?420:140));
 }
});
function beamEndRibbon(e,commit){
 const g=ribbonPointer;if(!g||e.pointerId!==g.id)return;
 ribbonPointer=null;
 if(!g.axis)return;
 delete beamRibbon.dataset.dragging;
 ribbonClickUntil=performance.now()+400;
 if(commit&&Math.abs(g.offset)>=30){
  const step=g.offset<0?1:-1;
  beamStep(step,g.axis);
 }
 beamDrawRibbonDrag(0);
}
beamRibbon.addEventListener('pointerup',e=>beamEndRibbon(e,true));
beamRibbon.addEventListener('pointercancel',e=>beamEndRibbon(e,false));
beamRibbon.addEventListener('lostpointercapture',e=>beamEndRibbon(e,false));
let folderWheel={id:'',delta:0,at:0};
beamRibbon.addEventListener('wheel',e=>{
 const el=e.target.closest?.('[data-folder=true]');
 if(!el||e.ctrlKey||e.metaKey||Math.abs(e.deltaY)<=Math.abs(e.deltaX)||!e.deltaY)return;
 const group=beam.groups.byId.get(el.dataset.id);if(!group)return;
 const from=beam.folderPeek.get(group.key)||0,step=Math.sign(e.deltaY);
 const atEnd=from+step<0||from+step>=group.ids.length;
 const canPull=el.dataset.id===beam.browseAnchor&&beam.openFolderPreview!==group.key;
 if(atEnd&&!canPull)return;
 e.preventDefault();
 const now=performance.now();
 if(folderWheel.id!==el.dataset.id||now-folderWheel.at>280||Math.sign(folderWheel.delta)!==step)folderWheel={id:el.dataset.id,delta:0,at:now-145};
 folderWheel.delta+=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?100:1);
 if(Math.abs(folderWheel.delta)<26||now-folderWheel.at<140)return;
 if(beamPeekFolder(el,step)){folderWheel.at=now;folderWheel.delta=step;}
},{passive:false});
beamRibbon.onclick=e=>{
 if(e.detail&&performance.now()<ribbonClickUntil)return;
 const el=e.target.closest('.beam-receipt');
 if(el?.dataset.folder==='true'&&el.dataset.center==='true'){
  if(beam.phase==='search'&&!beam.query.trim())beam.picked=el.dataset.id;
  beamAdvance();return;
 }
 beamPick(el?.dataset.id);
 if(beam.phase!=='search')beamFocusCard();
};
for(const [id,step] of [['beamFolderPeekPrev',-1],['beamFolderPeekNext',1]]){
 $(id).onclick=()=>beamPeekFolder(beam.nodes.get(beam.browseAnchor),step,{wrap:true,reveal:false});
}
$('beamFolderReceiptOpen').onclick=e=>{e.stopPropagation();beamOpenFolderReceipt();};
$('beamFolderReceiptMore').onclick=beamAppendReceiptItems;
$('beamFolderReceiptClose').onclick=()=>$('beamFolderReceiptDialog').close();
$('beamFolderReceiptPrev').onclick=()=>beamStepFolderReceipt(-1);
$('beamFolderReceiptNext').onclick=()=>beamStepFolderReceipt(1);
bindReceiptPaging($('beamFolderReceiptDialog'),$('beamFolderReceiptScroll'),{
 window,canPage:()=>!isImportBusy()&&(beamLongReceipt?.group.ids.length??0)>1,step:beamStepFolderReceipt
});
$('beamFolderReceiptDialog').onclose=()=>{
 const viewed=beamLongReceipt;
 beamLongReceipt=null;$('beamFolderReceiptRows').replaceChildren();
 if(viewed?.group.source==='inspection'){$('receiptToggle').focus({preventScroll:true});return;}
 if(viewed&&beam.groups?.byKey.get(viewed.group.key)===viewed.group&&(beam.folderPeek.get(viewed.group.key)||0)!==viewed.at){
  beam.folderPeek.set(viewed.group.key,viewed.at);beamRender();
 }
 const trigger=$('beamFolderReceiptOpen');
 if(!trigger.hidden)trigger.focus({preventScroll:true});else beamFocusCard();
};
$('beamPrev').onclick=()=>beamStep(-1);
$('beamNext').onclick=()=>beamStep(1);
$('beamEditSearch').onclick=()=>beamBackStep(true);
$('beamSearch').addEventListener('keydown',e=>{
 if(returnIntake.current()||$('returnAddDialog').open||(beam.phase==='search'&&!e.target.closest?.('.beam-receipt'))||e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
 if(e.key==='Escape'){e.preventDefault();if(beam.openFolderPreview){beam.openFolderPreview='';beamRender();beamFocusCard();return;}beamBackStep();return;}
 const folder=beam.phase!=='asn'&&(e.target.closest?.('[data-folder=true]')||beam.nodes.get(beam.browseAnchor));
 if(folder&&['ArrowDown','ArrowUp','PageDown','PageUp'].includes(e.key)){
  e.preventDefault();beamPeekFolder(folder,e.key.endsWith('Down')?1:-1,{wrap:e.key.startsWith('Arrow')});return;
 }
 const direction={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key];
 if(direction){e.preventDefault();beamStep(direction,/Up|Down/.test(e.key)?'y':'x');}
 else if(e.key==='Enter'&&(e.target===$('beamStart')||e.target.closest?.('.beam-receipt'))){
  e.preventDefault();if(e.repeat)return;
  if(beam.phase==='search'&&!beam.query.trim()&&e.target.closest?.('[data-folder=true]'))beam.picked=beam.browseAnchor;
  beamAdvance();
 }
});
 return {beamRender, beamResetSelection, beamAdvance, quickReturnMatches, beamTicketFace, beamFolderItems, beamOpenFolderReceipt, beamOpenWorkStoreReceipts};
}
