import { physicalExportRows, physicalReturnOrderLines } from './physical-count-model.js';

export async function downloadPhysicalCounts({ saved, isCurrent, host, getData, language, getIndex }) {
  const rows = physicalExportRows(saved);
  if (!rows.length || !isCurrent()) return null;
  const { physicalReturnsWorkbook, returnOrderWorkbook } = await import('../../export/physical-returns-xlsx.js');
  if (!isCurrent()) return null;
  const data = getData(), layout = data.raw.returnOrderLayout, english = language() === 'en';
  const ordered = layout && ['sku','qty','returnReasonCode'].every(role => Number.isInteger(layout.columns[role]));
  const blob = ordered ? returnOrderWorkbook(physicalReturnOrderLines(saved, getIndex(data)), layout, null, english)
    : physicalReturnsWorkbook(rows, english);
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
