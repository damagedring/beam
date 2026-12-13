import { units } from '../../domain/reconcile.js';

export function returnHistorySummary(work, party = '') {
 let at=null,quantity=0,recorded=false;
 const observeTime=value=>{
  const time=Date.parse(value);
  if(Number.isFinite(time)&&(at===null||at<time))at=time;
 };
 const seen=new Set();
 for(const events of [work.scans??[],work.pending??[]])for(const event of events){
  if((event.batch&&event.batch!==work.currentBatch)||(event.id&&seen.has(event.id)))continue;
  if(event.id)seen.add(event.id);
  observeTime(event.at);quantity+=units(event);recorded=true;
 }
 const confirmations=(work.confirmations??[]).filter(record=>record.batch===work.currentBatch);
 const latest=new Map();
 for(const record of confirmations){observeTime(record.at);latest.set(record.receipt,record);}
 const outcomes=[...latest.values()].map(record=>record.outcome);
 return {at,party,quantity:recorded?quantity:null,differences:outcomes.filter(value=>value==='difference').length,
  confirmed:outcomes.length>0&&outcomes.every(value=>value==='matched')};
}

export function historyRowText(summary,l){
 const english=l('ko','en')==='en',locale=english?'en':'ko-KR';
 const at=summary.at===null?NaN:new Date(summary.at).valueOf();
 const date=Number.isFinite(at)?new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(at):l('시각 정보 없음','Time unavailable');
 const title=[summary.name,date,summary.workflow,summary.party].filter(Boolean).join(' · ');
 const qty=summary.quantity===null?l('수량 정보 없음','Quantity unavailable'):
  summary.quantityLabel+' '+new Intl.NumberFormat(locale).format(summary.quantity)+' EA';
 const detail=[qty,summary.difference,summary.scope,summary.reference].filter(Boolean).join(' · ');
 return {title,detail};
}

export function returnHistoryRow(job,l){
 const summary=job.history;
 return historyRowText({...summary,name:job.workName,workflow:l('반품검수','Returns inspection')+' '+job.mode,
  quantityLabel:l('기록 수량','Recorded'),
  difference:summary.differences
   ?l('차이 기록 ASN ','ASNs with recorded differences: ')+summary.differences
   :summary.confirmed?l('완료 ASN 일치','Completed ASNs matched'):l('확정 차이 정보 없음','Confirmed discrepancies unavailable'),
  reference:l('작업 ','Work ')+job.number,
 },l);
}
