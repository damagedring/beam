// Minimal OOXML for return counts and ASN preparation. Identifiers and operator text are strings, never formulas.
const xml = value => String(value).replace(/_x[0-9a-f]{4}_/gi, match => '_x005F_' + match.slice(1))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]);
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relations = 'http://schemas.openxmlformats.org/package/2006/relationships';
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const doc = body => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body;
const relationship = (type, target) => doc('<Relationships xmlns="'+relations+'"><Relationship Id="rId1" Type="'+office+'/'+type+'" Target="'+target+'"/></Relationships>');
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i >>> 0;
});
function zip(files) {
  const encoder = new TextEncoder(), local = [], central = [];
  let offset = 0, size = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = encoder.encode(path), bytes = encoder.encode(content);
    let crc = 0xffffffff;
    for (const b of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ b) & 255];
    crc = (crc ^ 0xffffffff) >>> 0;
    const h = new Uint8Array(30 + name.length), d = new Uint8Array(46 + name.length);
    const a = new DataView(h.buffer), c = new DataView(d.buffer);
    a.setUint32(0, 0x04034b50, true); a.setUint16(4, 20, true); a.setUint16(12, 33, true);
    a.setUint32(14, crc, true); a.setUint32(18, bytes.length, true); a.setUint32(22, bytes.length, true);
    a.setUint16(26, name.length, true); h.set(name, 30);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); d.set(h.subarray(4, 30), 6);
    c.setUint32(42, offset, true); d.set(name, 46);
    local.push(h, bytes); central.push(d); offset += h.length + bytes.length; size += d.length;
  }
  const end = new Uint8Array(22), e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, central.length, true); e.setUint16(10, central.length, true);
  e.setUint32(12, size, true); e.setUint32(16, offset, true);
  return new Blob([...local, ...central, end], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
const columnLetter = index => {
  let label='';
  for(let n=index+1;n>0;n=Math.floor((n-1)/26))label=String.fromCharCode(65+(n-1)%26)+label;
  return label;
};

export function workbook(sheets) {
  const parts={}, slots=[], links=[], overrides=[];
  sheets.forEach(({name,header,rows,numeric},index)=>{
    if (rows.length>1_048_575 || header.length>16_384) throw Error('Worksheet size limit exceeded');
    const id=index+1, path='worksheets/sheet'+id+'.xml';
    slots.push('<sheet name="'+xml(name).replaceAll('"','&quot;')+'" sheetId="'+id+'" r:id="rId'+id+'"/>');
    links.push('<Relationship Id="rId'+id+'" Type="'+office+'/worksheet" Target="'+path+'"/>');
    overrides.push('<Override PartName="/xl/'+path+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
    const letters=header.map((_,i)=>columnLetter(i));
    const sheet=[header,...rows].map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,j)=>{
      const ref=letters[j]+(i+1);
      if(i&&numeric.has(j)){
        if(value==null)return '<c r="'+ref+'"/>';
        if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid exported quantity');
        return '<c r="'+ref+'" t="n"><v>'+value+'</v></c>';
      }
      return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value??'')+'</t></is></c>';
    }).join('')+'</row>').join('');
    parts['xl/'+path]=doc('<worksheet xmlns="'+spreadsheet+'"><cols><col min="1" max="'+header.length+'" width="22" customWidth="1"/></cols><sheetData>'+sheet+'</sheetData></worksheet>');
  });
  return zip({
    '[Content_Types].xml':doc('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+overrides.join('')+'</Types>'),
    '_rels/.rels':relationship('officeDocument','xl/workbook.xml'),
    'xl/workbook.xml':doc('<workbook xmlns="'+spreadsheet+'" xmlns:r="'+office+'"><sheets>'+slots.join('')+'</sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':doc('<Relationships xmlns="'+relations+'">'+links.join('')+'</Relationships>'),
    ...parts,
  });
}

export function physicalReturnsWorkbook(rows, english = false, barcodeColumn = false) {
  const header = english ? ['Store', 'Return Waybill', 'SKU', 'Product Grade', 'Actual Quantity'] :
    ['매장명', '반송장번호', 'SKU', '제품등급', '실물수량'];
  if(barcodeColumn)header.push(english?'Product barcode':'상품바코드');
  return workbook([{name:'Returns',header,rows,numeric:new Set([4])}]);
}

function returnOrderSheet(lines, layout, english, name, draft=false) {
  const columns=layout?.columns,header=layout?.header;
  if(!Array.isArray(header)||!columns||!(draft?['qty']:['sku','qty','returnReasonCode']).every(k=>Number.isInteger(columns[k]))) {
    throw Error(english?'Connect a Return Orders template with SKU, quantity and return reason code.':'SKU·수량·반품 사유 내부 코드 열이 연결된 Return Orders 자료를 불러와 주세요.');
  }
  const allowed=['store','storeCode','waybill','sku','barcode','returnReason','returnReasonCode','expectedInventoryStatus','qty',...(draft?['scannedCode']:[])];
  const byIndex=new Map();
  for(const role of allowed) {
    const i=role==='store'?(columns.seller??columns.company):columns[role==='waybill'?'returnTracking':role];
    if(i===undefined)continue;
    if(!Number.isInteger(i)||i<0||i>=header.length||!header[i]||byIndex.has(i))throw Error('Invalid Return Orders column mapping');
    byIndex.set(i,role);
  }
  const rows=lines.map(line=>header.map((_,i)=>line[byIndex.get(i)]??''));
  return {name,header,rows,numeric:new Set([columns.qty])};
}

export function returnOrderWorkbook(lines, layout, trace, english=false, mix=[]) {
  const sheet=returnOrderSheet(lines,layout,english,'Return Orders');
  const sourceHeader=english?['Physical return waybill','Outer box','Work ID','Scan time','SKU','Return Reason Code','Actual Units','Original inspection ASN','Assigned ASN','Original ASN waybill']:
    ['실물 반송장번호','겉박스번호','작업 ID','스캔 시각','SKU','반품 사유 내부 코드','실물 수량','당시 검수 ASN','배정 ASN','기존 ASN 반송장번호'];
  const sheets=[sheet];
  if(trace?.length)sheets.push({name:'Scan Evidence',header:sourceHeader,rows:trace,numeric:new Set([6])});
  if(mix.length)sheets.push({
    name:english?'Inner Carton Mix':'소박스 혼입',
    header:english?['Physical return waybill','Outer box','Inner carton','Labeled SKU','Marked quantity','Actual labeled SKU quantity','Mixed-in SKU',
      'Mixed-in quantity','ASNs listing the mixed-in SKU']:
      ['실물 반송장번호','겉박스번호','소박스 표기','표기 SKU','표기 수량','표기 SKU 실물 수량','혼입 SKU',
      '혼입 수량','혼입 SKU 등록 ASN (참고)'],
    rows:mix,numeric:new Set([4,5,7]),
  });
  return workbook(sheets);
}


export function workFolderScanWorkbook({lines,layout,workRows,evidence,mix,english,fields=[]}) {
  const name='Scan Totals - Draft';
  const fallback={header:['Store','Store Code','Return Waybill','SKU','Barcode','Return Reason Code','Grading Status','Actual Quantity',english?'Scanned Code (unknown SKU)':'입력값 (SKU 미확인)'],
    columns:{seller:0,storeCode:1,returnTracking:2,sku:3,barcode:4,returnReasonCode:5,expectedInventoryStatus:6,qty:7,scannedCode:8}};
  const workHeader=english?['Work','External Order ID']:['작업','외부 오더 식별자'];
  const hasDetails=workRows.some(row=>row[2]||row[3]);
  if(hasDetails)workHeader.push(...(english?['Work name','Work physical return waybill']:['작업 이름','작업 실물 반송장번호']));
  const sheets=[returnOrderSheet(lines,layout??fallback,english,name,true),
    {name:'Work Orders',header:workHeader,rows:hasDetails?workRows:workRows.map(row=>row.slice(0,2)),numeric:new Set([0])},
    {name:'Scan Evidence',header:[...(english?['Work','Observed External Order ID','Assigned External Order ID','Physical Return Waybill',
      'Outer Box','Scan Time','Scan ID','Source Scan ID','Scanned Code','SKU','Actual Units','Review State','Original ASN','Assigned ASN','Original ASN Waybill','Recorded SKU']:
      ['작업','당시 외부 오더 식별자','배정 외부 오더 식별자','실물 반송장번호','겉박스번호','스캔 시각','스캔 ID','원본 스캔 ID','입력값','SKU',
        '실물 수량','확인 상태','당시 ASN','배정 ASN','기존 ASN 반송장번호','기록 당시 SKU']),...fields],rows:evidence,numeric:new Set([0,10])}];
  if(mix.length)sheets.push({name:english?'Inner Carton Evidence':'소박스 기록',
    header:english?['Work','Physical Return Waybill','Outer Box','Inner Carton','Marked SKU','Marked Quantity','Scan ID','Scanned Code','SKU','Actual Units','Record Status']:
      ['작업','실물 반송장번호','겉박스번호','소박스 표기','표기 SKU','표기 수량','스캔 ID','입력값','SKU','실물 수량','기록 상태'],
    rows:mix,numeric:new Set([0,5,9])});
  return workbook(sheets);
}
