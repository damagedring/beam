import test from 'node:test';
import assert from 'node:assert/strict';
import { applyIntakeScan, intakeWaybill, makeIntakeCatalog, makeIntakePlan, resolveIntakeScan } from '../src/features/returns/intake-model.js';
const product = { sku: 'Product', barcode: '010003001', qty: 2, returnTracking: '1234' };
const pack = { sku: 'Packaging', barcode: '010003002', qty: 1, returnTracking: '1234' };
const when = { at: '2026-11-29T10:55:37.000Z', timezone: 'Asia/Seoul' };
const catalog = makeIntakeCatalog([{ ...product, intakeItemType: 'PRODUCT' }, { ...pack, intakeItemType: '포장재' }]);
const plan = rows => makeIntakePlan('ASN-1', '1234', rows, catalog);

test('B2C Intake logs one EA and exact device timestamp per expected product scan, not packaging', () => {
  const prepared = plan([product, pack]);
  assert.equal(prepared.expected, 2);
  assert.equal(applyIntakeScan(null, prepared, pack.barcode, when).status, 'packaging');
  assert.equal(applyIntakeScan(null, prepared, 'not-expected', when).status, 'unknown');
  const first = applyIntakeScan(null, prepared, product.barcode, when);
  assert.equal(first.status, 'recorded');
  assert.deepEqual(first.event, { code: product.barcode, ...when, sequence: 1 });
  const second = applyIntakeScan(first.record, prepared, product.barcode, { ...when, at: '2026-11-29T10:55:44.000Z' });
  assert.equal(second.record.recorded, 2);
  assert.equal(second.record.startedAt, when.at);
  assert.equal(applyIntakeScan(second.record, prepared, product.barcode, when).status, 'complete');
  assert.equal(applyIntakeScan(first.record, plan([{ ...product, qty: 3 }, pack]), product.barcode, when).status, 'changed');
});

test('explicit ASN packaging wins before master fallback; unknown or inconsistent types need review', () => {
  assert.equal(plan([{...product, intakeItemType:'PACKAGING'}]).status,'empty');
  assert.equal(plan([{...product, intakeItemType:'WRAP'}]).status,'mapping');
  assert.equal(plan([{...product, intakeItemType:'  '}, pack]).expected,2);
  assert.equal(plan([{...product, sku:'Unmapped'}, pack]).status,'mapping');
  assert.equal(plan([{...product, sku:''}, pack]).expected,2);
  assert.equal(plan([product, {...product, barcode:'second-barcode', intakeItemType:'PACKAGING'}]).status,'mapping');
  assert.equal(plan([product, {...pack, returnTracking:'1235'}]).status,'mixed');
  assert.equal(plan([product, {...pack, barcode:product.barcode}]).status,'mapping');
  assert.equal(plan([{...product, barcode:''}]).status,'mapping');
  assert.equal(makeIntakePlan('ASN-1','1234',[product],makeIntakeCatalog([product,{...product,intakeItemType:'PRODUCT'}])).status,'mapping');
  assert.equal(intakeWaybill('00-1234'),'001234');
});

test('shared intake field rejects cross-item and packaging collisions but accepts the same item', () => {
  const literal = { ...product, sku: '0000002' };
  const other = { ...product, sku: 'Product B', barcode: '0000002' };
  const wrap = { ...pack, sku: literal.barcode, intakeItemType: 'AUXILIARY' };
  const prepared = makeIntakePlan('ASN-1', '1234',
    [literal, other, wrap], makeIntakeCatalog([literal, other].map(row => ({ ...row, intakeItemType: 'PRODUCT' }))));
  assert.equal(prepared.status, 'ready');
  assert.deepEqual(resolveIntakeScan(prepared, '0000002'), { status: 'ambiguous' });
  assert.deepEqual(resolveIntakeScan(prepared, literal.barcode), { status: 'ambiguous' });
  assert.deepEqual(resolveIntakeScan(prepared, 'Product B'), { status: 'resolved', code: other.barcode });
  assert.deepEqual(resolveIntakeScan(prepared, wrap.barcode), { status: 'packaging' });
  const same = { ...product, sku: product.barcode, intakeItemType: 'PRODUCT' };
  const samePlan = makeIntakePlan('ASN-1', '1234', [same], makeIntakeCatalog([same]));
  assert.deepEqual(resolveIntakeScan(samePlan, same.barcode), { status: 'resolved', code: same.barcode });
  const multi = [{ ...same, sku: 'ONE' }, { ...same, sku: 'ONE', barcode: '1234568' }];
  const multiPlan = makeIntakePlan('ASN-1', '1234', multi, makeIntakeCatalog(multi));
  assert.deepEqual(resolveIntakeScan(multiPlan, 'ONE'), { status: 'ambiguous' });
});
