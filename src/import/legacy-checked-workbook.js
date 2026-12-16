import {identifierValue, quantityValue} from './cell-values.js';
import {createWorkbookSource} from './workbook-source.js';
import {workbookNodes as nodes, relationshipNamespaces, packageRelationshipNamespace} from './workbook-xml.js';

export const legacyRowLimit=1000;
const coordinate=/^([A-Z]{1,3})([1-9][0-9]{0,6})$/;
function colNumber(col) {
  return /^[A-Z]{1,3}$/.test(col) ? [...col].reduce((val, c)=>val*26+c.charCodeAt(0)-64,0) : 0;
}
export const legacyBuiltinNumberFormats = new Map([
  [0,'General'], [1,'0'], [2,'0.00'], [3,'#,##0'], [4,'#,##0.00'],
  [37,'#,##0;(#,##0)'], [38,'#,##0;[Red](#,##0)'],
  [39,'#,##0.00;(#,##0.00)'], [40,'#,##0.00;[Red](#,##0.00)'],
]);
const cellProblem=(issue,message)=>Object.assign(Error(message),{legacyCellIssue:issue});
// Presentation alone must not turn a stored integer into a fractional count.
// Reject masks that change its meaning (dates, percent, currency or scaling).
function plainQuantityFormat(format,{singleIntegerDigit=false}={}){
  if(format==='General')return true;
  const positive=(format??'').split(';',1)[0].replace(/^\[(?:black|blue|cyan|green|magenta|red|white|yellow)\]/i,'')
    .replace(/[_*][() .-]/g,'').trim();
  return (singleIntegerDigit?/^(?:0|#,##0)(?:\.[0#]+)?$/:/^(?:0+|#,##0)(?:\.[0#]+)?$/).test(positive);
}
export function readCell(cell, strings, formats, isQty, { numericBarcode=false }={}) {
  if (!cell) return '';
  const {type,formula,s}=cell;
  if(formula)throw cellProblem('formula','Use a value, not a formula.');
  if(![null,'n','s','inlineStr','str'].includes(type))throw cellProblem('cell-type','Use a plain cell value.');
  const raw=cell.v?.value??'';
  if (type==='s' && (!/^\d+$/.test(raw) || !(+raw in strings))) throw Error('Invalid shared string.');
  const value=type==='s' ? strings[+raw] : type==='inlineStr' ? (cell.ts??[]).map(t=>t.value).join('') : raw;
  if (!value.trim()) return '';
  const numeric=type===null || type==='n';
  const format=formats[Number(s||0)];
  if(numeric && !(isQty?plainQuantityFormat(format):format==='General'||/^0+$/.test(format)||numericBarcode&&plainQuantityFormat(format,{singleIntegerDigit:true})))
    throw cellProblem('number-format','Unsupported Excel display format.');
  return isQty ? quantityValue(value,numeric) : identifierValue(value,numeric,format);
}
export async function readLegacyCheckedWorkbook(file, selection, MetadataParser=globalThis.DOMParser) {
  const source=createWorkbookSource(file);
  try {
    const reader=await source.openRead({language:'ko',MetadataParser});
    const wb=await reader.xml('xl/workbook.xml');
    const rels=await reader.xml('xl/_rels/workbook.xml.rels');
    if(!wb||!rels) throw Error('Missing workbook metadata.');
    const sheets=nodes(wb,'sheet').filter(s=>!['hidden','veryHidden'].includes(s.getAttribute('state')));
    if(!selection)return sheets.map(s=>s.getAttribute('name'));
    const {sheet,first,last,skuColumn,qtyColumn}=selection;
    if(![first,last].every(Number.isSafeInteger) || first<1 || last<first || last>1048576 ||
      last-first+1>legacyRowLimit || skuColumn===qtyColumn ||
      ![skuColumn,qtyColumn].every(c=>colNumber(c)>0&&colNumber(c)<=16384)) throw Error('Invalid sheet range.');
    const chosen=sheets.filter(s=>s.getAttribute('name')===sheet);
    if(chosen.length!==1) throw Error('Choose one detail sheet.');
    const id=[...relationshipNamespaces].map(ns=>chosen[0].getAttributeNS(ns,'id')).find(Boolean);
    const matches=nodes(rels,'Relationship',new Set([packageRelationshipNamespace])).filter(r=>
      r.getAttribute('Id')===id&&r.getAttribute('TargetMode')!=='External'&&r.getAttribute('Type')?.endsWith('/worksheet'));
    if(matches.length!==1)throw Error('The worksheet link is unavailable.');
    const path=matches[0].getAttribute('Target').replace(/^\//,'');
    const part=path.startsWith('xl/')?path:'xl/'+path.replace(/^\.\//,'');
    if(!/^xl\/worksheets\/[\w.-]+\.xml$/.test(part)||!reader.has(part))throw Error('Invalid worksheet path.');
    const styleDoc=await reader.xml('xl/styles.xml');
    const codes=new Map(legacyBuiltinNumberFormats);
    for(const f of nodes(styleDoc,'numFmt'))codes.set(Number(f.getAttribute('numFmtId')),f.getAttribute('formatCode'));
    const formats=nodes(nodes(styleDoc,'cellXfs')[0],'xf').map(f=>codes.get(Number(f.getAttribute('numFmtId'))));
    if(!formats.length)formats.push('General');
    const strings=await reader.strings(), rows=[], skus=new Set(), seenRows=new Set();
    await reader.visit(part,'row',cells=>{
      const n=cells.rowNumber;
      if(!Number.isSafeInteger(n)||n<1)throw Error('Missing row number.');
      if(n<first||n>last){
        if(cells.some(c=>{const p=coordinate.exec(c.r);return p&&+p[2]>=first&&+p[2]<=last;}))
          throw Error('Ambiguous row number.');
        return;
      }
      if(seenRows.has(n))throw Error('Ambiguous row number.');
      seenRows.add(n);
      if(cells.some(c=>{const p=coordinate.exec(c.r);return !p||+p[2]!==n;}))
        throw Error('Missing or ambiguous cell coordinate.');
      const at = col => {
        const found=cells.filter(c=>c.r===col+n);
        if(found.length>1)throw Error('Ambiguous cell.');
        return found[0];
      };
      const sku=readCell(at(skuColumn),strings,formats,false), qty=readCell(at(qtyColumn),strings,formats,true);
      if(sku===''&&qty==='')return;
      if(!sku||sku.length>160||skus.has(sku))throw Error('Missing or duplicate SKU at '+sheet+'!'+skuColumn+n);
      skus.add(sku);
      rows.push({sku,checked:qty===''?null:qty,source:sheet+'!'+qtyColumn+n});
    },sheet);
    if(!rows.some(row=>row.checked!==null))throw Error('No checked quantities selected.');
    return rows;
  } finally { source.dispose(); }
}
