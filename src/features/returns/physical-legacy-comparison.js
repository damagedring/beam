import {legacyReturnWorkbookRowLimit} from '../../domain/legacy-return-limits.js';
// Historical reference is read-only. It is not a physical scan or a completion.
export function compareLegacyChecks(reference, observations) {
  const expected = new Map();
  const scanned = new Map();
  let unresolvedUnits = 0;
  const add = (a, b) => {
    if (!Number.isSafeInteger(b) || b < 0 || !Number.isSafeInteger(a + b))
      throw new RangeError('Invalid unit count.');
    return a + b;
  };
  for (const {sku, checked, source, name, gradeRows} of reference) {
    if (typeof sku !== 'string' || !sku.trim() || sku !== sku.trim() ||
        expected.has(sku) || !source)
      throw new Error('One confirmed historical row per SKU and source is required.');
    expected.set(sku, {expected:checked === null ? null : add(0, checked), source, name, gradeRows});
  }
  for (const {sku, qty} of observations) {
    if (!sku) unresolvedUnits = add(unresolvedUnits, qty);
    else scanned.set(sku, add(scanned.get(sku) ?? 0, qty));
  }
  const rows = [...new Set([...expected.keys(), ...scanned.keys()])].map(sku => {
    const previous = expected.get(sku);
    const actual = scanned.get(sku) ?? 0;
    const planned = previous?.expected ?? null;
    return {sku,...(previous?.name?{name:previous.name}:{}),...(previous?.gradeRows?{gradeRows:previous.gradeRows}:{}),
      planned,actual,delta:planned===null?null:actual-planned,source:previous?.source??null};
  });
  return {rows, unresolvedUnits};
}

// A missing plan is evidence to report, not zero or excess.
export function summarizeLegacyComparison({rows,unresolvedUnits}){
 const totals={short:0,extra:0,unplanned:0,unknownPlanRows:0,unresolved:unresolvedUnits};
 for(const row of rows){
  if(row.delta===null){
   if(row.source)totals.unknownPlanRows++;
   else totals.unplanned+=row.actual;
  }else if(row.delta<0)totals.short-=row.delta;
  else totals.extra+=row.delta;
 }
 return totals;
}

// Source grades describe the Excel lines only, never the physical events.
export function referenceGradesText(rows,l){
  return rows.map(row=>[row.grade??l('등급 미기재','Grade not recorded'),row.checked===null?l('수량 미확인','Unknown quantity'):row.checked.toLocaleString()+' EA'].join(' ')).join(' · ');
}

function validGradeRows(row,safeGrade){
  if(!Array.isArray(row.gradeRows)||!row.gradeRows.length||row.gradeRows.length>legacyReturnWorkbookRowLimit||
    !row.gradeRows.some(part=>part?.grade!=null))return false;
  let total=0, unknown=false;
  const sources=new Set();
  for(const part of row.gradeRows){
    if(!part||(part.grade!==null&&!safeGrade(part.grade))||typeof part.source!=='string'||!part.source||sources.has(part.source))return false;
    sources.add(part.source);
    if(part.checked===null){unknown=true;continue;}
    if(!Number.isSafeInteger(part.checked)||part.checked<0||!Number.isSafeInteger(total+=part.checked))return false;
  }
  return row.source===[...sources].join(' · ')&&row.checked===(unknown?null:total);
}

export function validLegacyReference(ref) {
  if(!ref || typeof ref.file!=='string'||!ref.file||ref.file.length>255||
    !Array.isArray(ref.rows)||ref.rows.length<1||ref.rows.length>legacyReturnWorkbookRowLimit||
    !ref.rows.some(r=>r?.checked!==null))return false;
  const safeOrderField=value=>typeof value==='string'&&value.length>0&&value.length<=120&&value.trim()===value&&
    value.isWellFormed()&&!/[\u0000-\u001f\u007f]/u.test(value);
  if(ref.order!==undefined&&(!ref.order||(ref.order.id!==undefined&&!safeOrderField(ref.order.id))||!safeOrderField(ref.order.grade)))return false;
  try {
    let sourceRows=0;
    if(!ref.rows.every(r=>r&&(r.gradeRows===undefined||validGradeRows(r,safeOrderField))&&
      (sourceRows+=r.gradeRows?.length??1)<=legacyReturnWorkbookRowLimit))return false;
    if(!ref.rows.every(r=>r&&typeof r.source==='string'&&r.source.length<=80&&(r.name===undefined||typeof r.name==='string'&&r.name.length>0&&r.name.length<=512&&
      r.name.isWellFormed()&&r.name.trim()===r.name&&!/[\u0000-\u001f\u007f]/u.test(r.name))))return false;
    compareLegacyChecks(ref.rows,[]);
    return true;
  } catch {return false;}
}
