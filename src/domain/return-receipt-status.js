// This is the source system's receipt posting status, not Beam sign-off
// or the expected condition of stock awaiting receipt.
const exact = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toUpperCase();

const posted = new Set([
  'RECEIVED', 'FULLY RECEIVED', 'RECEIPT POSTED', 'GOODS RECEIPT POSTED',
  '입고 완료', '입고완료', '입고 확정', '입고확정', '전산 입고 완료', '전산 입고 확정',
]);
const headings = new Set([
  'WMS RECEIPT STATUS', 'RECEIPT STATUS', 'RECEIPT POSTING STATUS', 'GOODS RECEIPT STATUS',
  '전산 입고 상태', '전산입고 상태', '입고 확정 상태', '입고확정 상태', '입고 처리 상태',
]);

export function normalizeReturnReceiptStatus(value) {
  return posted.has(exact(value)) ? 'posted' : '';
}

export function optionalReturnReceiptStatusColumn(header, columns) {
  if (Object.hasOwn(columns, 'returnReceiptStatus')) return columns.returnReceiptStatus;
  const matches = [];
  for (const [i, value] of header.entries()) {
    if (headings.has(exact(value))) matches.push(i);
  }
  return matches.length === 1 && !Object.values(columns).includes(matches[0]) ? matches[0] : undefined;
}

export function isPostedReturnReceipt(rows) {
  // A blank, partial or conflicting line can still represent work to inspect.
  return rows.length > 0 && rows.every(row => row.returnReceiptStatus === 'posted');
}
