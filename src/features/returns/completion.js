import { attachReturnArchive,capturePortableReturns,returnArchiveMatchesConfirmation } from '../../inspection-archive/returns.js';
import {splitCompletionMatches} from './split-completion.js';
import {savedReturnConfirmation} from './work-session.js';

export function createReturnsCompletion({getState, setState, getLanguage, getReadCache, selectedWorkStoreKey, readScanIndex,
 rawRows, reconcileView, tr, Engine, receiptDisplay, formatReturnReport, MappingUI,
 ReferenceFingerprint, exactLegacyConfirmation, asnStoreKey, esc, beamIcon,
 confirmationFingerprintGuard, audit, changed, draw, focusBeamInput, completionFeedback, delivery, connectedFinish}) {
const finishing = new Set();
let recoveryProbe = null;
function inspectionReportState(summaryOnly=false){
 const receipt=getState().receipt,batch=getState().currentBatch,key=selectedWorkStoreKey();
 const pending=(getState().pending||[]).filter(e=>receipt&&e.holdOrigin===receipt&&e.batch===batch&&key&&e.holdForStore===key);
 const assignedIndex=readScanIndex(getState().scans),pendingIndex=readScanIndex(getState().pending||[]);
 const assigned=assignedIndex.byReceipt.get(receipt)||[];
 const [small,large]=assignedIndex.ids.size<=pendingIndex.ids.size?[assignedIndex.ids,pendingIndex.ids]:[pendingIndex.ids,assignedIndex.ids];
 if(assignedIndex.duplicateIds||pendingIndex.duplicateIds||[...small].some(id=>large.has(id))){
  return {blocked:true,mode:'blocked',message:getLanguage()==='en'?'Duplicate input IDs. Review the work file before copying a report.':'중복 입력 ID가 있습니다. 작업파일을 확인한 뒤 보고서를 복사해 주세요.'};
 }
 if(!receipt||(!assigned.length&&!pending.length))return {blocked:true,mode:'waiting',message:getLanguage()==='en'?'Select a store/order and scan a product first.':'매장 또는 오더를 선택하고 상품을 먼저 스캔해 주세요.'};
 const rows=reconcileView(getState().data,receipt,getState().scans);
 if(assigned.length){
  if(!rawRows(receipt).length)return {blocked:true,mode:'blocked',message:tr('ASN 기준 데이터가 없어 확인할 수 없습니다.')};
  if(rows.some(r=>r.status==='정보 충돌'||r.unresolved))return {blocked:true,mode:'blocked',message:getLanguage()==='en'?'Verify product identifiers before creating the report message.':'상품 식별 정보를 먼저 확인해 주세요. 보고용 메시지는 아직 만들지 않았습니다.'};
  if(!rows.some(r=>r.expected>0))return {blocked:true,mode:'blocked',message:tr('예정 수량이 없어 확인할 수 없습니다.')};
 }
 const mode=pending.length||rows.some(r=>r.unregistered||r.actual!==r.expected)?'report':'matched';
 if(summaryOnly)return {blocked:false,mode,message:''};
 const pendingByCode=new Map();
 for(const event of pending){
  const id=JSON.stringify([event.kind,Engine.eventCode(event)]);
  const previous=pendingByCode.get(id);
  if(previous){previous.actual+=Engine.units(event);continue;}
  const product=Engine.masterInfo(getState().data,event),known=product.found&&!product.conflict;
  pendingByCode.set(id,{name:known?product.name:'',brand:known?product.brand:'',sku:known?product.sku:'',known,actual:Engine.units(event)});
 }
 const orderRows=assigned.length?rows.map(row=>{
  if(!row.unregistered)return {...row,name:row.name==='ASN 상품명 없음'?'':row.name};
  const product=Engine.masterInfo(getState().data,{kind:row.inputKind,barcode:row.barcode,sku:row.inputKind==='sku'?row.sku:''});
  return {...row,outside:true,known:product.found&&!product.conflict,name:product.name||''};
 }):[];
 const message=formatReturnReport({
  rows:orderRows,pending:[...pendingByCode.values()],order:{internal:receipt,external:receiptDisplay(receipt)},
  profile:MappingUI.returnReportProfile(),english:getLanguage()==='en',
 });
 return {blocked:false,mode,message};
}

function referenceFingerprintState(){return ReferenceFingerprint.request();}
function awaitReferenceFingerprint(){return ReferenceFingerprint.wait();}
function confirmationContext(){
 const reference=referenceFingerprintState();if(reference.status!=='ready')return null;
 const key='v107.confirmation.context',cached=getReadCache()?.get(key);
 if(cached&&cached.state===getState()&&cached.reference===reference&&cached.scans===getState().scans&&cached.pending===getState().pending&&cached.rawBatch===getState().currentBatch)return cached;
 const byReceipt=new Map();for(const scan of getState().scans){if(!byReceipt.has(scan.receipt))byReceipt.set(scan.receipt,[]);byReceipt.get(scan.receipt).push(scan);}
 const context={state:getState(),scans:getState().scans,pending:getState().pending,rawBatch:getState().currentBatch,batch:getState().currentBatch||'',reference,byReceipt,currentPending:(getState().pending||[]).filter(e=>e.batch===getState().currentBatch),signatures:new Map()};
 if(getReadCache())getReadCache().set(key,context);return context;
}
function signatureInContext(receipt,context){
 if(!context)throw Error('Reference fingerprint is not ready');
 if(!context.signatures.has(receipt))context.signatures.set(receipt,'v2:sha256-chunks:'+JSON.stringify([context.reference.root,context.batch,receipt,context.byReceipt.get(receipt)||[],context.currentPending]));return context.signatures.get(receipt);
}
function confirmationSignature(receipt){return signatureInContext(receipt,confirmationContext());}
function matchingConfirmation(c,context){
 const signature=c.originalBatch?c.signature:signatureInContext(c.receipt,context);
 if(c.originalBatch){
  if(!splitCompletionMatches(c,context.reference.root,context.byReceipt.get(c.receipt)||[],context.currentPending))return '';
 }else if(c.signature!==signature&&!exactLegacyConfirmation(c.signature,c.receipt,context))return '';
 if(c.outcome){const rows=reconcileView(getState().data,c.receipt,context.byReceipt.get(c.receipt)||[]);
  const different=rows.some(r=>r.unregistered||r.actual!==r.expected)||context.currentPending.some(e=>e.holdOrigin===c.receipt&&e.holdForStore===asnStoreKey(c.receipt));
  if((c.outcome==='difference')!==different)return '';
 }
 return signature;
}
function invalidateConfirmations(){
 if(!getState().confirmations?.some(c=>c.batch===(getState().currentBatch||'')))return;
 const context=confirmationContext();if(!context)return;
 // A changed reference invalidates the *comparison*, not the original sign-off.
 getState().confirmations=getState().confirmations.map(c=>{
  if(c.batch!==context.batch)return c;
  const signature=matchingConfirmation(c,context);
  return signature&&c.signature!==signature&&!c.archive?{...c,signature}:c;
 });
}
function inspectionCompletion(id=getState().receipt){
 const records=(getState().confirmations||[]).filter(c=>c.receipt===id&&c.batch===(getState().currentBatch||''));
 if(!records.length)return null;
 const ctx=confirmationContext();if(!ctx)return null;
 return records.find(c=>!!matchingConfirmation(c,ctx))||null;
}
function isInspectionConfirmed(){return !!inspectionCompletion();}
function isReturnFinishing(batch,id){return finishing.has(JSON.stringify([batch||'',id]));}
function returnReadOnly(id=getState().receipt){
 return !!savedReturnConfirmation(getState(),id)||isReturnFinishing(getState().currentBatch,id);
}
function completionLabel(record){
 return record?.outcome==='difference'?(getLanguage()==='en'?'Physical count confirmed · discrepancies recorded':'실물 확인 완료 · 차이 있음'):(getLanguage()==='en'?'Inspection complete · quantities matched':'검수 완료 · 수량 일치');
}
function completionMark(id){
 const record=inspectionCompletion(id);if(!record)return '';
 const outcome=record.outcome==='difference'?'difference':'matched',label=esc(completionLabel(record));
 return '<span class="asn-tab-mark" data-outcome="'+outcome+'" role="img" aria-label="'+label+'" title="'+label+'">'+beamIcon('check')+'</span>';
}
function completionState(){
 const result=inspectionReportState(true);
 if(result.blocked)return result;
 const raw=rawRows(getState().receipt),rows=reconcileView(getState().data,getState().receipt,getState().scans);
 if(!raw.length||!rows.some(r=>r.expected>0)||rows.some(r=>r.status==='정보 충돌'||r.unresolved))return {blocked:true,mode:'blocked',message:getLanguage()==='en'?'Verify this ASN and its product identifiers first.':'ASN 기준 정보와 상품 식별 정보를 먼저 확인해 주세요.'};
 return result;
}
function captureConfirmationArchive(active,record,reference){
 const receipt=record.receipt,storeKey=selectedWorkStoreKey(),assigned=readScanIndex(active.scans).byReceipt.get(receipt)||[];
 const pending=(active.pending||[]).filter(event=>event.batch===record.batch&&event.holdOrigin===receipt&&event.holdForStore===storeKey);
 const plan=rawRows(receipt),stores=new Set(plan.map(row=>row.seller||row.company).filter(Boolean));
 const asnWaybills=new Set(plan.map(row=>row.returnTracking).filter(Boolean));
 const waybills=active.searchMode==='b2c'?null:{physical:active.workWaybill,asn:asnWaybills.size===1?[...asnWaybills][0]:null};
 const archive=capturePortableReturns({confirmation:record,reference,
  rows:reconcileView(active.data,receipt,active.scans),assigned,pending,audit:active.audit??[],
  store:active.searchMode!=='b2c'&&stores.size===1?[...stores][0]:'',
  waybills,revisionId:crypto.randomUUID()});
 return returnArchiveMatchesConfirmation(record,archive)?archive:null;
}
function completeLocalInspection(outcome){
 if(!confirmationFingerprintGuard())return false;if(returnReadOnly())return isInspectionConfirmed();
 const result=completionState();
 if(result.blocked||(outcome==='difference'?result.mode!=='report':result.mode!=='matched'))return false;
 const record={receipt:getState().receipt,batch:getState().currentBatch||'',signature:confirmationSignature(getState().receipt),at:new Date().toISOString(),outcome};
 const key=JSON.stringify([record.batch,record.receipt]);
 if(finishing.has(key))return false;
 const active=getState(),reference=confirmationContext().reference.root;
 const {routes,onLocalOnly}=delivery?.capture(MappingUI.referenceAdmission?.(active.data.raw),'returns')??{routes:[]};
 const requiresAdmission=routes.some(route=>route.provider==='organization-drive');
 if(!routes.length){
  // Organization fallback and provider payloads keep their existing fields.
  if(!onLocalOnly){
   try{
    const archive=captureConfirmationArchive(active,record,reference);
    if(archive)attachReturnArchive(record,archive);
   }catch{/* Existing completion survives optional archive coverage gaps. */}
  }
  applyConfirmation(record);onLocalOnly?.();return true;
 }
 const store=selectedWorkStoreKey();
 const events=[...(readScanIndex(active.scans).byReceipt.get(record.receipt)||[]),
  ...(active.pending||[]).filter(event=>store&&event.holdForStore===store&&event.holdOrigin===record.receipt&&event.batch===active.currentBatch)];
 finishing.add(key);
 void (async()=>{
  let enrolled=false;
  try{
   const archive=routes.some(route=>route.provider==='archive-inbox')?captureConfirmationArchive(active,record,reference):undefined;
   if(requiresAdmission&&routes.some(route=>route.provider==='archive-inbox')){
    enrolled=await connectedFinish(routes,record,events,reference,archive,()=>isCurrentConfirmation(record));
    if(enrolled)attachReturnArchive(record,archive);
   }else{
    const saved=await delivery.persist(routes,record,events,reference,archive);
    enrolled=saved.enrolled;record.at=saved.at;
   }
  }catch{/* Local work remains usable when the delivery store is unavailable. */}
  finally{finishing.delete(key);}
  if(requiresAdmission&&!enrolled){delivery.queued(false,routes);return;}
  if(isCurrentConfirmation(record)){applyConfirmation(record);onLocalOnly?.();}
  delivery.queued(enrolled,routes);
 })();
 return true;
}
function isCurrentConfirmation(record){
 const context=confirmationContext();
 return !!context&&record.batch===context.batch&&record.receipt===getState().receipt&&record.signature===signatureInContext(record.receipt,context);
}
function applyConfirmation(record,recovered=false){
 setState({...getState(),confirmations:[...(getState().confirmations||[]).filter(c=>!(c.receipt===record.receipt&&c.batch===record.batch)),record]});
 if(!recovered)audit(record.outcome==='difference'?'ASN 검수 완료 · 차이 기록':'ASN 정상 검수 확인',[],record.receipt);
 changed();draw();
 if(!recovered){focusBeamInput('barcode','receiptBarcode');completionFeedback?.(record);}
}
function recoverDelivery(){
 const active=getState(),receipt=active.receipt;
 if(!delivery||!receipt||!active.scans.length||inspectionCompletion(receipt))return;
 const context=confirmationContext();
 if(!context)return;
 if(recoveryProbe?.scans===active.scans&&recoveryProbe?.pending===active.pending&&recoveryProbe?.receipt===receipt&&
    recoveryProbe?.reference===context.reference&&recoveryProbe?.batch===context.batch)return;
 const record={receipt,batch:context.batch,signature:()=>signatureInContext(receipt,context)};
 const probe={scans:active.scans,pending:active.pending,receipt,reference:context.reference,batch:context.batch};
 recoveryProbe=probe;
 void delivery.recover(record).then(saved=>{
  if(saved&&recoveryProbe===probe&&isCurrentConfirmation(saved)&&!inspectionCompletion(receipt))applyConfirmation(saved,true);
 }).catch(()=>{if(recoveryProbe===probe)recoveryProbe=null;});
}
function confirmMatchedInspection(){return completeLocalInspection('matched');}

 return {inspectionReportState, referenceFingerprintState, awaitReferenceFingerprint, confirmationContext,
  confirmationSignature, invalidateConfirmations, inspectionCompletion, isInspectionConfirmed, completionLabel,
  completionMark, completionState, completeLocalInspection, confirmMatchedInspection, recoverDelivery, returnReadOnly,isReturnFinishing};
}
