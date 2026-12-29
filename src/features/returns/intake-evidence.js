// The product plan is written once per run, with the first accepted event.
// It has the same owner and expiry as its shipment, but does not enter list rows.
export const intakeEvidenceVersion = 1;
const planBudget = 1_500_000;
const valid = (value, max) => typeof value === 'string' && value.length <= max;
export const intakePlanKey = shipmentKey => JSON.stringify(['intake-plan', shipmentKey]);

export function captureIntakePlan(plan, key, runId) {
  const identities = new Map(JSON.parse(plan.signature).map(([code, sku]) => [code, sku]));
  const products = [];
  let remaining = planBudget;
  for (const [code, expected] of plan.scannable) {
    const { sku = identities.get(code) || '', name = '', brand = '' } = plan.products?.get(code) || {};
    if (!code || !valid(code, 200) || !valid(sku, 200) || !valid(name, 1000) || !valid(brand, 1000)) return null;
    remaining -= code.length + sku.length + name.length + brand.length + 32;
    if (remaining < 0) return null;
    products.push({ code, sku, name, brand, expected });
  }
  const packageCodes = [...plan.packageCodes ?? []], packageAliases = [...plan.packageAliases ?? []];
  for (const value of [...packageCodes, ...packageAliases]) {
    if (!value || !valid(value, 200) || (remaining -= value.length + 16) < 0) return null;
  }
  return { key: intakePlanKey(key), version: intakeEvidenceVersion, runId, products, packageCodes, packageAliases };
}

export function readIntakePlan(raw, shipment) {
  if (shipment.evidenceVersion === undefined) return { status: 'legacy' };
  if (shipment.evidenceVersion !== intakeEvidenceVersion || (raw && raw.version !== intakeEvidenceVersion)) {
    return { status: 'unsupported' };
  }
  if (shipment.planOmitted) return { status: 'omitted' };
  if (!raw || raw.key !== intakePlanKey(shipment.key) || raw.runId !== shipment.runId || !Array.isArray(raw.products)) {
    return { status: 'missing' };
  }
  const expected = new Map(JSON.parse(shipment.signature).map(([code, sku, qty]) => [code, { sku, qty }]));
  const products = new Map();
  let remaining = planBudget;
  if (raw.products.length !== expected.size) return { status: 'missing' };
  for (const item of raw.products) {
    const plan = item && expected.get(item.code);
    if (!plan || item.sku !== plan.sku || item.expected !== plan.qty || products.has(item.code) ||
        !valid(item.code, 200) || !valid(item.sku, 200) || !valid(item.name, 1000) || !valid(item.brand, 1000)) return { status: 'missing' };
    remaining -= item.code.length + item.sku.length + item.name.length + item.brand.length + 32;
    if (remaining < 0) return { status: 'omitted' };
    products.set(item.code, item);
  }
  const checkedPackages = values => {
    if (!Array.isArray(values) || values.length > planBudget / 16) return null;
    for (const value of values) {
      if (!value || !valid(value, 200) || (remaining -= value.length + 16) < 0) return null;
    }
    return new Set(values);
  };
  const packageCodes = checkedPackages(raw.packageCodes ?? []), packageAliases = checkedPackages(raw.packageAliases ?? []);
  if (!packageCodes || !packageAliases || [...packageCodes].some(code => products.has(code))) return { status: 'missing' };
  return { status: 'ready', products, packageCodes, packageAliases };
}

export function intakeEventEvidence(runId, sequence, code, input, sku) {
  const evidence = { id: JSON.stringify([runId, sequence]), unit: 'each', quantity: 1, outcome: 'accepted' };
  if (input?.value && input.value !== code) {
    if (input.value === sku && valid(input.value, 200)) evidence.input = input.value;
    else evidence.inputOmitted = true;
  }
  if (input?.source === 'camera') evidence.inputSource = 'camera';
  return evidence;
}

export function validIntakeEventEvidence(event) {
  return event.id === JSON.stringify([event.runId, event.sequence]) && event.unit === 'each' &&
    event.quantity === 1 && event.outcome === 'accepted' &&
    (event.input === undefined || (event.input && valid(event.input, 200))) &&
    (event.inputSource === undefined || event.inputSource === 'camera') &&
    (event.inputOmitted === undefined || event.inputOmitted === true);
}
