import { workbook } from '../../export/physical-returns-xlsx.js';
import { compareLegacyChecks } from './physical-legacy-comparison.js';

const add=(a,b)=>{
  const sum=a+b;
  if(!Number.isSafeInteger(sum)||sum<0)throw Error('Invalid inspection total');
  return sum;
};

export function projectBlindFolder(selection, selected) {
  const checks=(selection.blindChecks??[]).filter(check=>selected.has(check.batch));
  const events=new Map(checks.map(check=>[check.batch,[]]));
  for(const event of selection.observations)events.get(event.batch)?.push(event);
  const columns=new Map();
  for(const list of events.values())for(const event of list)
    for(const [id,cell] of Object.entries(event.entries??{}))columns.set(id,cell.name);
  const stores=[], skuTotals=new Map(), scans=[];
  for(const {batch,store,waybill:tracking,reference,untracked,productBarcodes} of checks){
    const waybill=untracked?'':tracking;
    const recorded=events.get(batch), {rows}=compareLegacyChecks(reference?.rows??[],recorded);
    const barcodes=new Map();
    const capture=(sku,barcode)=>{
      if(!sku||!barcode)return;
      const distinct=barcodes.get(sku)??new Set();
      distinct.add(barcode);barcodes.set(sku,distinct);
    };
    for(const [sku,barcode] of productBarcodes??[])capture(sku,barcode);
    for(const event of recorded)capture(event.sku,event.barcode);
    const barcodeFor=sku=>barcodes.get(sku)?.size===1?[...barcodes.get(sku)][0]:'';
    for(const {sku,planned,actual,delta,source} of rows){
      const short=delta===null?null:Math.max(0,-delta), excess=delta===null?null:Math.max(0,delta);
      stores.push([store,waybill,sku,planned,actual,short,excess,reference?.file??'',source??'',barcodeFor(sku),reference?.order?.grade??'']);
      const total=skuTotals.get(sku)??{planned:0,actual:0,short:0,excess:0,uncompared:0,unknown:false,barcodes:new Set()};
      for(const barcode of barcodes.get(sku)??[])total.barcodes.add(barcode);
      total.actual=add(total.actual,actual);
      if(delta===null){
        total.unknown=true;
        total.uncompared=add(total.uncompared,actual);
      }else{
        total.planned=add(total.planned,planned);
        total.short=add(total.short,short);
        total.excess=add(total.excess,excess);
      }
      skuTotals.set(sku,total);
    }
    recorded.forEach((e,i)=>{
      scans.push([store,waybill,i+1,e.at,e.code,e.sku??'',e.qty,e.id,e.sourceScanId??'',barcodeFor(e.sku),reference?.order?.grade??'',e.physicalGrade?.code??'',...Array.from(columns.keys(),id=>e.entries?.[id]?.value??'')]);
      if(!e.sku)stores.push([store,waybill,'',null,e.qty,null,null,reference?.file??'','','',reference?.order?.grade??'']);
    });
  }
  return {...(columns.size?{fields:[...columns.values()]}:{}),stores,sku:[...skuTotals].map(([sku,t])=>[sku,t.unknown?null:t.planned,t.actual,t.short,t.excess,t.uncompared,t.barcodes.size===1?[...t.barcodes][0]:'']),scans};
}

export function exportBlindFolderXlsx(selection, selected, english=false) {
  const data=projectBlindFolder(selection,selected);
  return workbook([
    {name:english?'Stores':'매장별 대조',
      header:english?['Store','Waybill','SKU','Reference Qty','Actual Qty','Short','Excess','Workbook','Source cell','Product barcode','Source Grade']:
        ['매장','반송장','SKU','예정수량','실물수량','부족','초과','기준 파일','기준 셀','상품바코드','기준 등급'],
      rows:data.stores,numeric:new Set([3,4,5,6])},
    {name:english?'SKU totals':'SKU별 합산',
      header:english?['SKU','Reference Qty','Actual Qty','Short','Excess','Uncompared Qty','Product barcode']:
        ['SKU','예정수량','실물수량','부족','초과','미대조 수량','상품바코드'],
      rows:data.sku,numeric:new Set([1,2,3,4,5])},
    {name:english?'Scans':'개별 스캔 기록',
      header:[...(english?['Store','Waybill','Sequence','Scanned At','Scanned Code','SKU','Actual Qty','Scan ID','Source Scan ID','Product barcode','Source Grade', 'Physical Grade']:
        ['매장','반송장','스캔 순서','스캔 시간','스캔 코드','SKU','실물수량','스캔 ID','원본 스캔 ID','상품바코드','기준 등급', '실물 등급']),...data.fields??[]],
      rows:data.scans,numeric:new Set([2,6])},
  ]);
}
