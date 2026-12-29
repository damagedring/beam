import { intakeRecordMatches, intakeRetentionMs } from './intake-model.js';

const formatters = new Map();

function dateParts(record) {
  const zone = record.timezone || 'UTC';
  if (formatters.size > 32) formatters.clear();
  if (!formatters.has(zone)) {
    const opts = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
    try { formatters.set(zone, new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: zone })); }
    catch { formatters.set(zone, new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' })); }
  }
  return Object.fromEntries(formatters.get(zone).formatToParts(new Date(record.at)).map(({ type, value }) => [type, value]));
}

export function createIntakeStamps({ storeFor, scope, planFor, current, document }) {
  let epoch = 0, sequence = 0, lastScope;
  const same = (a, b) => !!a && a.raw === b.raw && a.catalog === b.catalog && a.profile === b.profile &&
    storeFor(a)===storeFor(b);
  function describe(slot, visible) {
    const owner = slot.closest('button');
    if (!owner) return;
    const ids = (owner.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== slot.id);
    if (visible) ids.push(slot.id);
    if (ids.length) owner.setAttribute('aria-describedby', ids.join(' '));
    else owner.removeAttribute('aria-describedby');
  }
  function clear(slot) {
    describe(slot, false);
    slot.hidden = true;
    delete slot.dataset.intakeState;
    slot.replaceChildren();
  }
  function paint(root, paintBarcode) {
    const version = ++epoch, context = scope(), slots = [...root.querySelectorAll('[data-intake-stamp]')];
    if (!same(lastScope, context)) for (const slot of slots) {
      clear(slot);
      slot.dataset.intakeState = 'checking';
      paintBarcode(slot, false);
    }
    lastScope = context;
    const jobs = new Map();
    for (const slot of slots) {
      const receipt = slot.dataset.intakeStamp;
      if (!jobs.has(receipt)) {
        const plan = planFor(receipt, context);
        jobs.set(receipt, plan?.status === 'ready' ? storeFor(context).read(context.profile, plan).then(record =>
          intakeRecordMatches(plan, record) && record.recorded === plan.expected ? record : null)
          .catch(() => undefined) : Promise.resolve(undefined));
      }
      void jobs.get(receipt).then(record => {
        const latest = scope();
        if (epoch !== version || current() || !slot.isConnected || !same(context, latest)) return;
        const old = slot.querySelector('time');
        slot.id ||= 'beam-intake-stamp-' + ++sequence;
        if (!record || Date.parse(record.at) <= Date.now() - intakeRetentionMs) {
          clear(slot);
          paintBarcode(slot, false);
          // An unsuccessful read or unusable plan is not proof of an unrecorded intake.
          if (record !== undefined) {
            slot.dataset.intakeState = 'pending';
            slot.textContent = document.documentElement.lang === 'en' ? 'Intake not confirmed' : '입고 미확인';
            describe(slot, true);
          }
          return;
        }
        delete slot.dataset.intakeState;
        if (old?.dateTime !== record.at) {
          const { year, month, day, hour, minute, second } = dateParts(record);
          const label = document.createElement('small'), time = document.createElement('time');
          const date = document.createElement('strong'), clock = document.createElement('span');
          label.textContent = 'INTAKE RECORDED'; label.lang = 'en';
          time.dateTime = record.at; time.title = record.timezone || 'UTC';
          date.textContent = year + '.' + month + '.' + day;
          clock.textContent = hour + ':' + minute + ':' + second;
          time.append(date, clock); slot.replaceChildren(time, label);
        }
        slot.hidden = false;
        paintBarcode(slot, true);
        describe(slot, true);
      });
    }
  }
  return { paint };
}
