// Aliases only: never infer roles from sample customer data or from column position.
const key = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\s_./()-]+/gu, '');
const aliases = values => new Set(values.map(key));
const name = aliases(['Customer Name', 'Buyer Name', 'Recipient Name', 'Consignee Name', 'Ship To Name', '고객명', '고객 이름', '구매자명', '주문자명', '수취인명', '수령인명', '받는사람']);
const phone = aliases(['Customer Phone', 'Customer Phone Number', 'Buyer Phone', 'Recipient Phone', 'Ship To Phone', 'Phone', 'Phone Number', 'Mobile Number', '전화번호', '고객 전화번호', '연락처', '고객 연락처', '전화', '휴대폰번호', '핸드폰번호', '주문자 전화번호', '주문자 휴대폰번호', '주문자 연락처', '수취인 전화번호', '수취인 연락처', '휴대전화번호']);
const originalId = aliases(['Original Order ID', 'Original Order Number', 'Original Order No', '원주문번호', '원주문 ID', '원주문식별자', '원 주문 번호', '최초 주문번호']);
const orderId = aliases(['Order ID', 'Order Number', 'Order No', 'Sales Order Number', 'Customer Order Number', '주문번호', '주문 ID', '판매 주문번호']);
const originalTracking = aliases(['Original Tracking', 'Original Tracking Number', 'Original Tracking No', 'Original Waybill', 'Original Waybill Number', 'Original AWB', '원송장', '원송장번호', '원 운송장번호', '원운송장', '원배송 송장번호', '기존 송장번호']);
const outboundTracking = new Set([...originalTracking, ...aliases(['Outbound Tracking', 'Outbound Tracking Number', 'Shipment Tracking Number', 'Tracking Number', 'Tracking No', 'Waybill Number', 'AWB', '출고송장번호', '발송송장번호', '배송송장번호', '택배송장번호', '운송장번호', '송장번호'])]);
const sku = aliases(['SKU', 'Product Code', 'Item Code', 'SKU Code', 'Seller SKU', '상품코드', '제품코드', '품목코드']);
const barcode = aliases(['Barcode', 'Product Barcode', 'Item Barcode', 'Scan Code', 'EAN', 'UPC', '바코드', '상품바코드', '제품바코드']);
const units = aliases(['Shipped Units', 'Shipped Quantity', 'Outbound Quantity', 'Order Quantity', 'Ordered Quantity', '출고수량', '주문수량']);
const itemName = aliases(['Product Name', 'Item Name', '상품명', '제품명', '품목명']);
const sheetNames = aliases(['Original Order', 'Original Orders', 'Original Outbound Orders', 'Original Outbound History', 'Outbound Order', 'Outbound Orders', 'B2C Outbound Orders', 'Sales Order', 'Sales Orders', 'Customer Order', 'Customer Orders', 'B2C Orders', 'B2C Original Outbound', 'Outbound Order Lines', 'Original Order Lines', 'Orders', 'Order History', '원주문', '원주문 시트', '원주문정보 시트', '원주문 내역', '원주문 정보', '원주문 데이터', '출고 주문', 'B2C 출고 주문', 'B2C 주문', '출고 오더', '출고 이력', '판매 주문', '주문 내역']);

function column(header, names, used) {
 const hits = [];
 for (let i = 0; i < header.length; i++) if (names.has(key(header[i]))) hits.push(i);
 return hits.length === 1 && !used.has(hits[0]) ? hits[0] : undefined;
}

export function inferredReturnContacts(header, mapped) {
 const used = new Set(Object.values(mapped));
 return {
  customerName: mapped.customerName ?? column(header, name, used),
  customerPhone: mapped.customerPhone ?? column(header, phone, used),
  originalTracking: mapped.originalTracking ?? column(header, originalTracking, used),
 };
}

export function looksLikeOriginalOrdersSheet(name) { return sheetNames.has(key(name)); }

export function inferOriginalOrderMapping(rows) {
 const found = [];
 for (const [headerRow, header] of rows.entries()) {
  const used = new Set();
  const fields = Object.fromEntries(Object.entries({
   id: column(header, originalId, used) ?? column(header, orderId, used),
   customerName: column(header, name, used), phone: column(header, phone, used),
   originalTracking: column(header, outboundTracking, used),
   sku: column(header, sku, used), barcode: column(header, barcode, used),
   qty: column(header, units, used), name: column(header, itemName, used),
  }).filter(([, col]) => col !== undefined));
  if (fields.id !== undefined && (fields.customerName !== undefined || fields.phone !== undefined) &&
      (fields.sku !== undefined || fields.barcode !== undefined)) found.push({headerRow, columns:fields});
 }
 return found.length === 1 ? found[0] : null;
}
