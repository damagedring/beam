// The active record owns its events. The projection is disposable and follows
// accepted appends only; replaced/edited input creates a fresh projection.
const displayScope = () => ({ length: 0, tail: [], unknown: [], units: new Map() });
const unitKey = event => event.sku ? 'sku:' + event.sku : 'input:' + event.code;
const groupKey = event => JSON.stringify([event.sku, event.grade, event.sku ? '' : event.code]);

export function createPhysicalScanProjection(events, historyLimit, reference) {
  const ids = new Set(), grades = new Map(), groups = new Map();
  const all = displayScope();
  const planned = reference ? new Map(reference.rows.map(({sku,checked}) => [sku,checked])) : null;
  const comparison = new Map();
  const counts = {matched:0,excess:0,unexpected:0,unverified:0};
  let total = 0, review = 0, canUndo = false;
  function append(event) {
    if (ids.has(event.id)) throw Error('Duplicate active scan');
    ids.add(event.id);
    total += event.qty;
    if (!event.sku || !event.grade) review += event.qty;
    if (!event.source) canUndo = true;
    let verdict;
    if(planned){
      const expected=planned.get(event.sku);
      const before=all.units.get(unitKey(event))||0,actual=before+event.qty;
      const kind=!event.sku?'unknown':expected===undefined?'unexpected':expected===null?'review':
        actual>expected?'excess':actual===expected?'complete':'progress';
      verdict={kind,actual,expected};
      comparison.set(event.id,verdict);
      if(kind==='unknown')counts.unverified+=event.qty;
      else if(kind==='unexpected')counts.unexpected+=event.qty;
      else if(expected!==null){
        const matched=Math.min(expected,actual)-Math.min(expected,before);
        counts.matched+=matched;counts.excess+=event.qty-matched;
      }
    }
    const grade = grades.get(event.grade) ?? displayScope();
    grades.set(event.grade, grade);
    for (const ledger of [all, grade]) {
      ledger.length++;
      if(!event.sku||verdict?.kind==='unexpected'||verdict?.kind==='excess')
        ledger.unknown.push({event,kind:verdict?.kind==='excess'?'excess':'unknown',number:ledger.length});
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
    comparison: event => comparison.get(event.id),
    counts: planned ? counts : null,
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
