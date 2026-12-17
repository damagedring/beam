import {coverageReadout,inspectionResultsUnits,paintInspectionCapsule} from '../../components/inspection-progress/view.js';

// Use the Returns presentation for a source-backed scope without minting an
// ASN or changing the Physical Returns store, grade or save commands.
export function bindReferenceReturnsConsole({$,screen,l}) {
 const capsule=$('physicalScopeCapsule'), percent=$('physicalReferencePercent'), bar=$('physicalReferenceBar');
 const results=$('physicalResultsTrigger'), last=$('physicalLastQuantity').parentElement;
 const comparison=$('physicalLegacyReference'), counted=$('physicalReview'), heading=$('physicalRecentStatusHeading');
 const lastClasses=last.classList;
 bar.remove();
 let reference=null, key=null;

 function scope(record) {
  const next=record?.legacyReference??null;
  screen.toggleAttribute('data-reference-returns',!!next);
  const ko=next?'상태':'등급',en=next?'Status':'Grade';
  if(heading.dataset.ko!==ko){heading.dataset.ko=ko;heading.dataset.en=en;}
  if(heading.textContent!==l(ko,en))heading.textContent=l(ko,en);
  percent.hidden=!next;
  if(next&&!bar.isConnected){percent.after(bar);bar.hidden=false;}
  else if(!next)bar.remove();
  lastClasses.toggle('last-scanned-progress-group',!!next);
  if(!next){
   delete last.dataset.phase;
   if(reference){
    paintInspectionCapsule(capsule,{fill:0,percent:'—'},'');
    results.removeAttribute('data-results-receipt');
    results.setAttribute('aria-describedby','physicalRecentScopeName physicalTotal');
    if(comparison.previousElementSibling!==counted)counted.after(comparison);
    counted.open=true;
   }
  }else{
   results.setAttribute('data-results-receipt','');
   results.setAttribute('aria-describedby','physicalRecentScopeName physicalReferencePercent physicalTotal');
   if(comparison.nextElementSibling!==counted)counted.before(comparison);
   if(!reference||key!==record.key)counted.open=!!record.fieldInspection;
  }
  reference=next;key=record?.key??null;
 }

 function quantity(comparisonState) {
  if(!reference||!comparisonState){delete last.dataset.phase;return;}
  last.dataset.phase=comparisonState.kind;
 }

 function coverage(expected,counts,finished,total){
  if(!reference)return inspectionResultsUnits(total);
  const english=l('ko','en')==='en', covered=counts.matched;
  const excess=counts.excess+counts.unexpected, pending=counts.unverified;
  const remaining=expected===null?null:Math.max(0,expected-covered);
  const complete=remaining===0&&!excess&&!pending;
  const value=expected===null?null:expected===0?(complete?100:0):Math.floor(100*covered/expected);
  const phase=excess?'excess':pending?'warning':complete?'complete':covered?'progress':'idle';
  const readout=coverageReadout({covered,expected:expected??0,excess,remaining,complete,percent:value,phase},english,{unverified:pending,locked:finished});
  if(expected===0&&complete)readout.fill=100;
  paintInspectionCapsule(capsule,readout,phase,{completed:finished,matchReady:complete});
  if(expected===null)bar.removeAttribute('value');
  else bar.value=value;
  return expected===null?inspectionResultsUnits(total):inspectionResultsUnits(covered,expected);
 }

 function showResults(field){if(reference){if(field)counted.open=true;else comparison.open=true;}}
 function hideResults(){if(reference)comparison.open=false;}
 return {scope,quantity,coverage,showResults,hideResults};
}
