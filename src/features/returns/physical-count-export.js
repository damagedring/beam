import { fieldProductBarcodes } from './work-folder-sources.js';
import { physicalExportRows, physicalReturnOrderLines } from './physical-count-model.js';

export async function downloadPhysicalCounts({ saved, isCurrent, host, getData, language, getIndex }) {
  const rows = physicalExportRows(saved);
  if (!rows.length || !isCurrent()) return null;
  const { physicalReturnsWorkbook, returnOrderWorkbook } = await import('../../export/physical-returns-xlsx.js');
  if (!isCurrent()) return null;
  const data = getData(), layout = data.raw.returnOrderLayout, english = language() === 'en';
  const ordered = layout && ['sku','qty','returnReasonCode'].every(role => Number.isInteger(layout.columns[role]));
  const isBlindField=record=>record.fieldInspection||record.untracked;
  const barcodes=!ordered&&saved.some(isBlindField);
  const fallbackRows=barcodes?saved.flatMap(record=>{
    const bySku=isBlindField(record)?fieldProductBarcodes(record,getIndex(data)):new Map();
    return physicalExportRows([record]).map(row=>[...row,bySku.get(row[2])??'']);
  }):rows;
  const orderedLines=()=>{
    const index=getIndex(data);
    if(!Number.isInteger(layout.columns.barcode)||!saved.some(isBlindField))return physicalReturnOrderLines(saved,index);
    return saved.flatMap(record=>{
      const lines=physicalReturnOrderLines([record],index);
      if(!isBlindField(record))return lines;
      const bySku=fieldProductBarcodes(record,index);
      return lines.map(line=>({...line,barcode:bySku.get(line.sku)??''}));
    });
  };
  const blob = ordered ? returnOrderWorkbook(orderedLines(), layout, null, english)
    : physicalReturnsWorkbook(fallbackRows, english, barcodes);
  const document = host.ownerDocument, window = document.defaultView;
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'beam-return-counts-' + new Date().toISOString().slice(0,10) + '.xlsx';
  host.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 30000);
  return { fallback: layout && !ordered };
}
