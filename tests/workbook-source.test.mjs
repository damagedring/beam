import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorkbookSource, readWorkbook } from '../src/import/workbook.js';
import { openWorkbookArchive } from '../src/import/workbook-archive.js';
import { zip } from './fixtures/scan-workload.mjs';

const namespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const fixture = () => zip({
  'xl/workbook.xml': '<workbook/>',
  'xl/sharedStrings.xml': `<sst xmlns="${namespace}"><si><t>000123</t></si><si><r><t>one</t></r><r><t>two</t></r></si></sst>`,
  'xl/worksheets/sheet1.xml': `<worksheet xmlns="${namespace}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>`,
});

function trackedFile(bytes) {
  let reads = 0;
  return {
    size: bytes.length,
    get reads() { return reads; },
    async arrayBuffer() {
      reads++;
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
}

test('one source shares file bytes, metadata and strings without caching worksheet rows', async () => {
  const file = trackedFile(fixture());
  const progress = [];
  let metadataParses = 0;
  class MetadataParser {
    parseFromString() {
      metadataParses++;
      return { doctype: null, getElementsByTagNameNS: () => [] };
    }
  }
  const source = createWorkbookSource(file);
  const options = { language: 'en', MetadataParser, onProgress: event => progress.push(event) };
  const first = await source.openRead(options);
  const second = await source.openRead(options);
  assert.equal(await first.xml('xl/workbook.xml'), await second.xml('xl/workbook.xml'));
  assert.deepEqual(await first.strings(), ['000123', 'onetwo']);
  assert.deepEqual(await second.strings(), ['000123', 'onetwo']);
  let rows = 0;
  await first.visit('xl/worksheets/sheet1.xml', 'row', () => rows++, 'Sheet');
  await second.visit('xl/worksheets/sheet1.xml', 'row', () => rows++, 'Sheet');
  assert.equal(rows, 2);
  assert.equal(file.reads, 1);
  assert.equal(metadataParses, 1);
  assert.equal(progress.filter(event => event.phase === 'sharedStrings').length, 1);
  source.dispose();
  source.dispose();
  await assert.rejects(source.openRead(options), { name: 'AbortError' });
  await assert.rejects(first.strings(), { name: 'AbortError' });
});

test('disposing while the file is loading cancels every waiting reader', async () => {
  const bytes = fixture();
  let release;
  let reads = 0;
  const file = {
    size: bytes.length,
    arrayBuffer() {
      reads++;
      return new Promise(resolve => { release = () => resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); });
    },
  };
  const source = createWorkbookSource(file);
  const a = source.openRead({});
  const b = source.openRead({});
  assert.equal(reads, 1);
  source.dispose();
  release();
  await assert.rejects(a, { name: 'AbortError' });
  await assert.rejects(b, { name: 'AbortError' });
});

test('a source cannot be reused for a different selected file', async () => {
  const first = trackedFile(fixture());
  const second = trackedFile(fixture());
  const source = createWorkbookSource(first);
  const hooks = { selectSheets() {}, selectColumns() {} };
  await assert.rejects(readWorkbook(second, null, null, hooks, {
    Engine: {}, MappingCore: {}, workbookSource: source,
  }), /does not match file/);
  assert.equal(first.reads, 0);
  assert.equal(second.reads, 0);
  source.dispose();
  await assert.rejects(readWorkbook(first, null, null, hooks, {
    Engine: {}, MappingCore: {}, workbookSource: source,
  }), { name: 'AbortError' });
});

test('a temporary file read failure can retry with the same source', async () => {
  const bytes = fixture();
  let reads = 0;
  const file = {
    size: bytes.length,
    async arrayBuffer() {
      reads++;
      if (reads === 1) throw Error('Temporary read failure');
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
  const source = createWorkbookSource(file);
  await assert.rejects(source.openRead({}), /Temporary read failure/);
  const reader = await source.openRead({});
  assert.equal(reader.has('xl/workbook.xml'), true);
  assert.equal(reads, 2);
  source.dispose();
});

test('mapping cancellation can retry on the same source without retaining rows', async () => {
  const relationshipNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const bytes = zip({
    'xl/workbook.xml': '<workbook/>',
    'xl/_rels/workbook.xml.rels': '<relationships/>',
    'xl/sharedStrings.xml': `<sst xmlns="${namespace}"><si><t>000123</t></si></sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${namespace}"><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Identifier</t></is></c><c r="B1" t="inlineStr"><is><t>Qty</t></is></c></row>
      <row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2"><v>4</v></c></row>
    </sheetData></worksheet>`,
  });
  const sheet = {
    namespaceURI: namespace,
    getAttribute: name => name === 'name' ? 'Sheet' : null,
    getAttributeNS: (uri, name) => uri === relationshipNamespace && name === 'id' ? 'r1' : null,
  };
  const relationship = {
    namespaceURI: packageNamespace,
    getAttribute: name => ({ Id: 'r1', Target: 'worksheets/sheet1.xml' })[name] ?? null,
  };
  let metadataParses = 0;
  class MetadataParser {
    parseFromString(text) {
      metadataParses++;
      return {
        doctype: null,
        getElementsByTagNameNS: (_ns, name) => {
          if (text.includes('<workbook') && name === 'sheet') return [sheet];
          if (text.includes('<relationships') && name === 'Relationship') return [relationship];
          return [];
        },
      };
    }
  }
  const file = trackedFile(bytes);
  const source = createWorkbookSource(file);
  const adapter = {
    validateColumns: (_kind, _header, columns) => columns,
    table: (_kind, rows, { columns }) => rows.slice(1).map(row => ({ id: row[columns.id], qty: row[columns.qty] })),
  };
  const hooks = {
    cartonAdapter: adapter,
    selectSheets: () => [{ kind: 'cartonLines', sheetIndex: 0 }],
    selectColumns: () => { throw new DOMException('Cancelled', 'AbortError'); },
  };
  const options = {
    Engine: { identifierValue: value => value, quantityValue: value => Number(value) },
    MetadataParser,
    workbookSource: source,
  };
  await assert.rejects(readWorkbook(file, 'cartonLines', null, hooks, options), { name: 'AbortError' });
  hooks.selectColumns = () => ({ headerRow: 0, columns: { id: 0, qty: 1 } });
  const result = await readWorkbook(file, 'cartonLines', null, hooks, options);
  assert.deepEqual(result.cartonLines, [{ id: '000123', qty: '4' }]);
  assert.equal(file.reads, 1);
  assert.equal(metadataParses, 2);
  source.dispose();
});

test('disposing while sheet selection is pending prevents applying the selection', async () => {
  const file = trackedFile(zip({
    'xl/workbook.xml': '<workbook/>',
    'xl/_rels/workbook.xml.rels': '<relationships/>',
  }));
  class MetadataParser {
    parseFromString() {
      return { doctype: null, getElementsByTagNameNS: () => [] };
    }
  }
  let resolveSelection;
  let selectionStarted;
  const waiting = new Promise(resolve => { selectionStarted = resolve; });
  const source = createWorkbookSource(file);
  const hooks = {
    selectSheets() {
      selectionStarted();
      return new Promise(resolve => { resolveSelection = resolve; });
    },
    selectColumns() {},
  };
  const read = readWorkbook(file, null, null, hooks, { Engine: {}, MappingCore: {}, MetadataParser, workbookSource: source });
  await waiting;
  source.dispose();
  resolveSelection([]);
  await assert.rejects(read, { name: 'AbortError' });
});

test('decompression limits apply independently to each read even for reused entries', async () => {
  const bytes = fixture();
  const end = bytes.length - 22;
  const firstEntry = bytes.readUInt32LE(end + 16);
  bytes.writeUInt32LE(100_000_000, firstEntry + 24);
  const archive = await openWorkbookArchive(trackedFile(bytes), () => {});
  const a = { total: 0 };
  const b = { total: 0 };
  for (let index = 0; index < 3; index++) archive.charge('xl/workbook.xml', a);
  assert.throws(() => archive.charge('xl/workbook.xml', a), /압축 해제 데이터/);
  archive.charge('xl/workbook.xml', b);
  assert.equal(b.total, 100_000_000);
  archive.dispose();
});

test('ordinary ZIP documents are not workbooks and never reach mapping', async () => {
  const file = trackedFile(zip({ 'notes.txt': 'Warehouse shift notes.' }));
  const hooks = {
    selectSheets() { assert.fail('non-workbook reached sheet mapping'); },
    selectColumns() { assert.fail('non-workbook reached column mapping'); },
  };
  await assert.rejects(readWorkbook(file, null, null, hooks, {
    Engine: {}, MappingCore: {},
  }), /Excel 통합문서를 찾지 못했습니다/);
  assert.equal(file.reads, 1);
});

test('the workbook file size limit is checked without loading file bytes', async () => {
  const file = {
    size: 30 * 1024 * 1024 + 1,
    async arrayBuffer() { assert.fail('file beyond the size limit was read'); },
  };
  await assert.rejects(openWorkbookArchive(file, () => {}), /30MB/);
});

test('a document type reported by the metadata parser is rejected', async () => {
  // Mock the parser's document type classification without providing a DTD.
  class MetadataParser {
    parseFromString() {
      return { doctype: { name: 'workbook' }, getElementsByTagNameNS: () => [] };
    }
  }
  const source = createWorkbookSource(trackedFile(fixture()));
  try {
    const reader = await source.openRead({ language: 'en', MetadataParser });
    await assert.rejects(reader.xml('xl/workbook.xml'), /Invalid metadata XML/);
  } finally {
    source.dispose();
  }
});
