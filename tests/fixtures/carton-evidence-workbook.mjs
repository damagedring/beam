import { zip } from './scan-workload.mjs';

export function cartonEvidenceWorkbook({ pack=6, quantity=12, count=2, name='Original jacket', additionalRows=[] } = {}) {
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const row=(number,cells)=>'<row r="'+number+'">'+cells.map((cell,i)=>
  '<c r="'+String.fromCharCode(65+i)+number+'" t="inlineStr"><is><t>'+cell+'</t></is></c>').join('')+'</row>';
 const headers=['Order ID','Carton ID','Barcode','SKU','Product Name','Quantity','Verification Unit','Units Per Case','Case Barcode'];
 const items=Array.from({length:count},(_,i)=>row(i+2,['EVIDENCE-ORDER','CARTON-'+(i+1),'0001234567890','SKU-가',name,quantity,'CASE',pack,'CASE-0006']));
 items.push(...additionalRows.map((cells,i)=>row(count+i+2,cells)));
 return {name:'evidence-outbound.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:zip({
  'xl/workbook.xml':`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Outbound Carton" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  'xl/worksheets/sheet1.xml':`<worksheet xmlns="${ns}"><sheetData>${row(1,headers)}${items.join('')}</sheetData></worksheet>`,
 })};
}
