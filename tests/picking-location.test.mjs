import assert from 'node:assert/strict';
import test from 'node:test';
import { createPickingLocationView } from '../src/features/returns/picking-location.js';
import { getIndex } from '../src/domain/reconcile.js';

const node = tag => ({
  tag, children: [], textContent: '', className: '', attributes: {},
  append(...nodes) { this.children.push(...nodes); },
  replaceChildren(...nodes) { this.children = nodes; },
  setAttribute(key, value) { this.attributes[key] = value; },
});

function fixture({ locations = ['A01-01-A01'], packs = ['4'], pending = false,
  assignedReceipt = 'ASN-1', locationEnabled = true, unknownType = false } = {}) {
  const document = { createElement: node, createElementNS: (_, tag) => node(tag) };
  const rackNode = {...node('section'), ownerDocument:document};
  const aside = node('aside');
  const data = {
    raw: [],
    sku: packs.map(unitsPerCase => ({ sku: 'SKU-1', barcode: 'BAR-1', unitsPerCase })),
    loc: locations.map((loc, i) => ({ sku: 'SKU-1', barcode: 'BAR-1', loc,
      zone: 'A01', warehouse: 'DC-1', locationType: unknownType && i > 0 ? '' : 'PICK' })),
  };
  const view = createPickingLocationView({
    $: id => id === 'lastScannedPicking' ? rackNode : aside,
    document,
    getState: () => ({ data, receipt: 'ASN-1', availabilityEnabled: locationEnabled }),
    getLocationRules: () => ({ eligibleTypes: ['PICK'], zoneSeparator: '-' }),
    getIndex, isEnglish: () => true, tr: key => key,
  });
  view.drawPickingLocation({ sku: 'SKU-1', barcode: 'BAR-1', qty: 1, assignedReceipt, pending });
  return { rackNode, aside };
}

test('one verified rack uses the catalog case pack, independently of scan quantity', () => {
  const { rackNode } = fixture({ packs: ['4', '4'] });
  const [route] = rackNode.children;
  assert.equal(route.className, 'picking-route');
  assert.equal(route.children[0].textContent, '[4 / FULL]');
  assert.equal(route.children[1].tag, 'svg');
  assert.equal(route.children[2].children[1].textContent, 'A01-01-A01');
});

test('two racks in the same zone retain both codes without a directional cue', () => {
  const { rackNode } = fixture({ locations: ['A01-01-A01', 'A01-01-A02'] });
  const [group, warning] = rackNode.children;
  assert.equal(group.className, 'picking-zone-group');
  assert.deepEqual(group.children.map(n => n.textContent), ['A01', 'A01-01-A01', 'A01-01-A02']);
  assert.equal(warning.textContent, 'Multiple locations · destination not selected');
});

test('unknown rack type and conflicting or missing pack size never fabricate a route', () => {
  for (const options of [{ packs: ['4', '6'] }, { packs: [] }, { packs: ['1'] },
    { locations: ['A01-01-A01', 'A01-01-A02'], unknownType: true }]) {
    const { rackNode } = fixture(options);
    assert.equal(rackNode.children[0].children[1].textContent, 'A01-01-A01');
    assert.equal(rackNode.children.some(n => n.className === 'picking-route'), false);
  }
});

test('pending and different-ASN inputs keep verification warnings and Location off is silent', () => {
  for (const options of [{ pending: true }, { assignedReceipt: 'ASN-2' }]) {
    const { rackNode } = fixture(options);
    assert.deepEqual(rackNode.children.map(n => n.className), ['picking-note']);
  }
  const { rackNode, aside } = fixture({ locationEnabled: false });
  assert.equal(aside.hidden, true);
  assert.equal(rackNode.children.length, 0);
});
