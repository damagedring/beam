// A minimal single-sheet OOXML export. Identifiers and operator text are strings, never formulas.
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
export function physicalReturnsWorkbook(rows, english = false) {
  if (rows.length > 1_048_575) throw Error('Worksheet row limit exceeded');
  const header = english ? ['Store', 'Return Waybill', 'SKU', 'Product Grade', 'Actual Quantity'] :
    ['매장명', '반송장번호', 'SKU', '제품등급', '실물수량'];
  const sheet = [header, ...rows].map((row, i) => '<row r="'+(i+1)+'">' + row.map((value, j) => {
    const ref = String.fromCharCode(65+j)+(i+1);
    return j === 4 && i ? '<c r="'+ref+'" t="n"><v>'+value+'</v></c>' :
      '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
  }).join('') + '</row>').join('');
  return zip({
    '[Content_Types].xml': doc('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    '_rels/.rels': relationship('officeDocument','xl/workbook.xml'),
    'xl/workbook.xml': doc('<workbook xmlns="'+spreadsheet+'" xmlns:r="'+office+'"><sheets><sheet name="Returns" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': relationship('worksheet','worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml': doc('<worksheet xmlns="'+spreadsheet+'"><cols><col min="1" max="3" width="24" customWidth="1"/><col min="4" max="5" width="16" customWidth="1"/></cols><sheetData>'+sheet+'</sheetData></worksheet>'),
  });
}
