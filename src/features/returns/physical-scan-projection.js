// The active record owns its events. The projection is disposable and follows
// accepted appends only; replaced/edited input creates a fresh projection.
const displayScope = () => ({ length: 0, tail: [], unknown: [], units: new Map() });
const unitKey = event => event.sku ? 'sku:' + event.sku : 'input:' + event.code;
const groupKey = event => JSON.stringify([event.sku, event.grade, event.sku ? '' : event.code]);

export function createPhysicalScanProjection(events, historyLimit) {
  const ids = new Set(), grades = new Map(), groups = new Map();
  const all = displayScope();
  let total = 0, review = 0, canUndo = false;
  function append(event) {
    if (ids.has(event.id)) throw Error('Duplicate active scan');
    ids.add(event.id);
    total += event.qty;
    if (!event.sku || !event.grade) review += event.qty;
    if (!event.source) canUndo = true;
    const grade = grades.get(event.grade) ?? displayScope();
    grades.set(event.grade, grade);
    for (const ledger of [all, grade]) {
      ledger.length++;
      if(!event.sku)ledger.unknown.push({event,kind:'unknown',number:ledger.length});
      ledger.tail.push(event);
      if (ledger.tail.length > historyLimit) ledger.tail.shift();
      const key = unitKey(event);
      ledger.units.set(key, (ledger.units.get(key) || 0) + event.qty);
    }
    const key = groupKey(event);
    const row = groups.get(key) ?? { sku: event.sku, grade: event.grade, code: event.code, qty: 0, ids: [] };
    row.qty += event.qty;
    row.ids.push(event.id);
    groups.set(key, row);
  }
  for (const event of events) append(event);
  return {
    append,
    has: id => ids.has(id),
    get total() { return total; },
    get review() { return review; },
    get canUndo() { return canUndo; },
    rows: grade => [...groups.values()].filter(row => !grade || row.grade === grade),
    history(grade) {
      const selected = grade ? grades.get(grade) ?? displayScope() : all;
      return { length: selected.length, tail: [...selected.tail],unknown:selected.unknown, units: event => selected.units.get(unitKey(event)) || 0 };
    },
  };
}
