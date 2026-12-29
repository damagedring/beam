import { createIndexedRecoveryStore } from '../../platform/indexed-recovery.js';
import { defaultInspectionWorkspace } from '../../platform/inspection-completion-record.js';
import { applyIntakeScan, intakeLocalDay, intakeRetentionMs } from './intake-model.js';
import { createScopedHistoryDirectory } from './scoped-history-directory.js';
import { decodeIntakeRecord, intakeEvidenceSchemaVersion, intakeKey, intakeSchemaVersion } from './intake-record.js';
import { captureIntakePlan, intakeEventEvidence, intakeEvidenceVersion, intakePlanKey, readIntakePlan } from './intake-evidence.js';
import { intakePortableEvent, intakePortableRecord, maxPortableIntakeEvents, readPortableIntake, validatePortableIntake } from './intake-portable.js';
import { completionDelivery, writeCompletionDeliveries } from '../../platform/completion-deliveries.js';

export function createIntakeStore({
  storage = createIndexedRecoveryStore(undefined, 'beam-b2c-return-intake'),
  workspaceId = defaultInspectionWorkspace,
  now = () => new Date(),
  newId = () => crypto.randomUUID(),
  archive = null,
} = {}) {
  if (typeof workspaceId !== 'string' || !workspaceId) throw Error('Invalid intake workspace.');
  const key = (kind, profile, ...parts) => intakeKey(workspaceId, kind, profile, ...parts);
  const scope = plan => [plan.waybill, plan.receipt];
  const shipmentKey = (profile, plan) => key('shipment', profile, ...scope(plan));
  const live = record => Date.parse(record.at) > now().getTime() - intakeRetentionMs;
  const ports = new Map();
  let timezone;
  function directory(profile) {
    if (!ports.has(profile)) ports.set(profile, createScopedHistoryDirectory({
      db: storage, namespace: 'intake:' + profile, workspace: workspaceId,
      rawPrefix: key('shipment', profile).slice(0, -1) + ',',
      summarize(entry) {
        const { key:id, revision, at, timezone, waybill, receipt, runId, expected, recorded, evidenceVersion, planOmitted } =
          checked(entry, profile, 'shipment');
        return { id, revision, updatedAt:at, at, timezone, waybill, receipt, runId, expected, recorded,
          offlineReady:evidenceVersion===intakeEvidenceVersion&&!planOmitted };
      },
      validate(entry) { return !!checked(entry, profile, 'shipment'); },
    }));
    return ports.get(profile);
  }

  function checked(value, profile, kind, plan) {
    const decoded = decodeIntakeRecord(value);
    if (!decoded || decoded.owner.workspaceId !== workspaceId || decoded.owner.profileId !== profile ||
        decoded.owner.kind !== kind || (plan && (decoded.owner.waybill !== plan.waybill || decoded.owner.receipt !== plan.receipt))) {
      throw Error('Invalid or unsupported intake record.');
    }
    return decoded.record;
  }

  function inTransaction(store, action) {
    try { action(); }
    catch { store.transaction.abort(); }
  }

  async function read(profile, plan) {
    const entry = await storage.read(shipmentKey(profile, plan));
    if (!entry) return null;
    const record = checked(entry, profile, 'shipment', plan);
    return live(record) ? record : null;
  }

  function append(profile, plan, code, { expected, input } = {}) {
    const target = shipmentKey(profile, plan), index = directory(profile);
    const at = now().toISOString();
    timezone ??= Intl.DateTimeFormat().resolvedOptions().timeZone;
    return storage.transact('readwrite', (store, finish) => {
      const previous = store.get(target);
      previous.onsuccess = () => inTransaction(store, () => {
        const decoded = previous.result ? checked(previous.result, profile, 'shipment', plan) : null;
        const current = decoded && live(decoded) ? decoded : null;
        // A scope re-open or retry cannot consume a second unit after another tab
        // or a lost reply advances the durable revision.
        if (expected && ((current?.runId ?? null) !== expected.runId || (current?.revision ?? 0) !== expected.revision)) {
          finish({ status: 'advanced', record: current });
          return;
        }
        const result = applyIntakeScan(current, plan, code, { at, timezone });
        if (result.status === 'recorded') {
          const runId = current?.runId || newId();
          const schemaVersion = current ? current.schemaVersion ?? intakeSchemaVersion : intakeEvidenceSchemaVersion;
          const metadata = { schemaVersion, workspaceId, profileId: profile, runId };
          const snapshot = !current ? captureIntakePlan(plan, target, runId) : null;
          const evidence = !current ? { evidenceVersion: intakeEvidenceVersion, planOmitted: !snapshot } :
            current.evidenceVersion === undefined ? {} :
            { evidenceVersion: current.evidenceVersion, planOmitted: current.planOmitted };
          const record = {
            ...result.record, ...metadata, ...evidence, key: target, kind: 'shipment', revision: result.record.recorded,
          };
          const event = {
            ...result.event, ...metadata, ...intakeEventEvidence(runId, result.event.sequence, code, input, plan.products?.get(code)?.sku),
            kind: 'event', revision: result.record.startedAt,
            recordRevision: result.event.sequence,
            key: key('event', profile, ...scope(plan), String(result.event.sequence).padStart(16, '0')),
          };
          checked(record, profile, 'shipment', plan);
          checked(event, profile, 'event', plan);
          const commit = () => {
            if (snapshot) store.put(snapshot);
            else if (!current && decoded) store.delete(intakePlanKey(target));
            store.put(record);
            store.put(event);
            index.put(store, record, decoded);
            result.record = record;
            finish(result);
          };
          if(archive && record.recorded===record.expected){
            finishWithArchive(store,profile,current,record,event,snapshot,finish,commit);
            return;
          }
          commit();
          return;
        }
        finish(result);
      });
    });
  }

  function finishWithArchive(store,profile,current,record,event,snapshot,finish,commit){
    const fail=()=>finish({status:'delivery-unavailable'});
    if(!archive.current()||record.recorded>maxPortableIntakeEvents){fail();return;}
    const events=[intakePortableEvent(event)];
    function enroll(rawPlan){
      const plan=readIntakePlan(rawPlan,record);
      if(!archive.current()||plan.status!=='ready'){fail();return;}
      const projection=intakePortableRecord(record,plan.products,events.reverse(),new Map(record.counts));
      if(!validatePortableIntake(projection)){fail();return;}
      const owner={workspaceId,workflow:'b2c-intake',runId:record.runId,revision:record.runId};
      const entry=completionDelivery(archive.route,owner,record.at,JSON.stringify({version:1,record:projection}));
      writeCompletionDeliveries(store,[entry],enrolled=>{
        if(!enrolled){finish({status:'delivery-full'});return;}
        if(!archive.current()){store.transaction.abort();return;}
        commit();
      });
    }
    if(!current){enroll(snapshot);return;}
    const request=store.get(intakePlanKey(record.key));
    request.onsuccess=()=>inTransaction(store,()=>readPrevious(null));
    function readPrevious(before){
      scanPage(store,profile,current,before,100,page=>{
        if(page.integrity!=='complete'){fail();return;}
        for(const row of page.rows)events.push(intakePortableEvent(row));
        if(page.next===null)enroll(request.result);
        else readPrevious(page.next);
      });
    }
  }

  function historyPage(profile, { after = null, limit = 40, matches = () => true } = {}) {
    return directory(profile).page({ after, limit, matches: record => live(record) && matches(record) });
  }

  async function historyDayCounts(profile, relevant = () => true) {
    const counts = new Map();
    let after = null;
    do {
      const batch = await historyPage(profile, { after, limit: 100 });
      if (!relevant()) return counts;
      for (const record of batch.rows) {
        const day = intakeLocalDay(record.at);
        counts.set(day, (counts.get(day) || 0) + 1);
      }
      after = batch.next;
    } while (after !== null);
    return counts;
  }

  function readHistoryPage(profile, summary, { before = null, limit = 100, portable = false } = {}) {
    return storage.transact('readonly', (store, finish) => {
      // Read the owner and its pages in the same snapshot. Interleaved writes
      // cannot contribute events from another run or a later revision.
      const request = store.get(shipmentKey(profile, summary));
      request.onsuccess = () => inTransaction(store, () => {
        const current = request.result ? checked(request.result, profile, 'shipment', summary) : null;
        if (!current || current.key !== summary.id) { finish({issue:'missing'}); return; }
        if (!live(current)) { finish({issue:'expired'}); return; }
        if (current.revision !== summary.revision || current.runId !== summary.runId) {
          finish({issue:'changed',repair:current.key}); return;
        }
        if (portable && (current.recorded!==current.expected || current.schemaVersion!==intakeEvidenceSchemaVersion)) {
          finish({issue:'unsupported'}); return;
        }
        function page(plan) {
          const selected = portable ? {runId:current.runId,revision:current.revision,at:current.at,
            recorded:current.recorded,expected:current.expected,receipt:current.receipt} : null;
          scanPage(store, profile, current, before, limit, result => finish({ ...result, plan, ...(selected?{selected}:{}) }));
        }
        if (before !== null) { page(undefined); return; }
        const snapshot = store.get(intakePlanKey(current.key));
        snapshot.onsuccess = () => inTransaction(store, () => page(readIntakePlan(snapshot.result, current)));
      });
    });
  }

  async function historyEvents(profile, summary, paging) {
    const result=await readHistoryPage(profile,summary,paging);
    if (result.issue) {
      if (result.repair) await directory(profile).repair(result.repair);
      throw Object.assign(Error('Intake history '+result.issue), {code:result.issue});
    }
    return result;
  }

  async function recoverySelection(profile, summary, still) {
    const record = await read(profile, summary);
    if (!still() || !record || record.runId !== summary.runId || record.revision !== summary.revision ||
        record.recorded >= record.expected) return null;
    let before = null, sequence = record.recorded, plan, lastCode;
    const counts = new Map();
    do {
      const page = await readHistoryPage(profile, summary, {before});
      if (!still() || page.issue || page.integrity !== 'complete') return null;
      if (before === null) {
        plan = page.plan;
        lastCode = page.rows[0]?.code;
      }
      for (const row of page.rows) {
        if (row.sequence !== sequence--) return null;
        counts.set(row.code, 1 + (counts.get(row.code) ?? 0));
      }
      before = page.next;
    } while (before !== null);
    if (sequence || counts.size !== record.counts.length || record.counts.some(([code, total]) => counts.get(code) !== total)) return null;
    const latest = await read(profile, summary);
    if (!still() || latest?.runId !== record.runId || latest.revision !== record.revision) return null;
    return {record, plan, lastCode};
  }

  async function editableCopy(profile,summary,still){
    if(workspaceId!==defaultInspectionWorkspace)return null;
    const saved=await recoverySelection(profile,summary,still);
    if(saved?.plan?.status!=='ready'||!still())return null;
    const record=saved.record, [plan,rows]=await Promise.all([
      storage.read(intakePlanKey(record.key)),events(profile,record),
    ]);
    const current=await read(profile,summary);
    if(!still()||current?.runId!==record.runId||current.revision!==record.revision)return null;
    return {profile,record,plan,events:rows.reverse()};
  }

  async function restoreCopy(profile,copy,still){
    if(workspaceId!==defaultInspectionWorkspace||copy?.profile!==profile||!still())return false;
    const restoreFields=(record,keys)=>Object.fromEntries(keys.filter(key=>Object.hasOwn(record,key)).map(key=>[key,record[key]]));
    const ownerFields=['schemaVersion','workspaceId','profileId','runId','key','kind','revision','at','timezone','waybill','receipt'];
    const entry=restoreFields(checked(copy.record,profile,'shipment'),
      [...ownerFields,'signature','counts','recorded','expected','startedAt','evidenceVersion','planOmitted']);
    const plan=readIntakePlan(copy.plan,entry);
    if(!live(entry)||Date.parse(entry.at)>now().getTime()||entry.recorded>=entry.expected||
       plan.status!=='ready'||entry.schemaVersion!==intakeEvidenceSchemaVersion||!Array.isArray(copy.events)||
       copy.events.length!==entry.recorded||copy.events.length>maxPortableIntakeEvents)return false;
    const counts=new Map();
    const rows=copy.events.map((raw,index)=>{
      const event=checked(raw,profile,'event',entry);
      if(event.schemaVersion!==intakeEvidenceSchemaVersion||event.runId!==entry.runId||
         event.sequence!==index+1||event.revision!==entry.startedAt||!live(event)||
         event.at<entry.startedAt||event.at>entry.at||!plan.products.has(event.code)||
         event.input!==undefined&&event.input!==plan.products.get(event.code).sku)throw Error('Invalid intake work event');
      counts.set(event.code,(counts.get(event.code)??0)+1);
      return restoreFields(event,[...ownerFields,'code','sequence','recordRevision','id','unit','quantity','outcome','input','inputSource','inputOmitted']);
    });
    if(counts.size!==entry.counts.length||entry.counts.some(([code,amount])=>counts.get(code)!==amount))return false;
    return storage.transact('readwrite',(store,finish)=>{
      const existing=store.get(entry.key);
      existing.onsuccess=()=>inTransaction(store,()=>{
        if(existing.result||!still()){finish(false);return;}
        store.add(entry);
        store.add({key:intakePlanKey(entry.key),runId:entry.runId,version:intakeEvidenceVersion,
          products:[...plan.products].map(([code,{sku,name,brand,expected}])=>({code,sku,name,brand,expected})),
          packageCodes:[...plan.packageCodes],packageAliases:[...plan.packageAliases]});
        for(const row of rows)store.add(row);
        directory(profile).put(store,entry);
        finish(true);
      });
    });
  }

  function portableSelection(profile,summary,options) {
    // This route never repairs the directory, prunes expired pages, or opens a
    // work in the UI. It reads only a selected completed run and its pages.
    return readPortableIntake({
      readPage:before=>readHistoryPage(profile,summary,{before,portable:true}),
      readSelection:()=>read(profile,summary),
      summary,
    },options);
  }

  function scanPage(store, profile, current, before, limit, finish) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
        (before !== null && (!Number.isSafeInteger(before) || before < 1 || before > current.recorded))) {
      throw Error('Invalid intake history page.');
    }
    const parts = scope(current);
    const after = before === null ? current.recorded + 1 : before;
    const low = Math.max(1, after - limit);
    const eventKey = sequence => key('event', profile, ...parts, String(sequence).padStart(16, '0'));
    const request = store.openCursor(IDBKeyRange.bound(eventKey(low), eventKey(after), false, true), 'prev');
    const rows = [];
    const products = new Map(JSON.parse(current.signature).map(([code, sku]) => [code, sku]));
    let integrity = 'complete';
    request.onsuccess = () => inTransaction(store, () => {
      const cursor = request.result;
      if (!cursor) {
        if (rows.length !== after - low && integrity === 'complete') integrity = 'partial';
        finish({ rows, next: low > 1 ? low : null, integrity });
        return;
      }
      const record = checked(cursor.value, profile, 'event', current);
      const compatibleLegacy = record.revision === current.startedAt &&
        (record.schemaVersion === undefined || current.runId.startsWith('legacy:'));
      if (cursor.primaryKey !== record.key || (record.runId !== current.runId && !compatibleLegacy) ||
          record.revision !== current.startedAt || !products.has(record.code) ||
          (record.input !== undefined && record.input !== products.get(record.code))) integrity = 'partial';
      else if (!live(record)) integrity = 'expired';
      else rows.push(record);
      cursor.continue();
    });
  }

  function eventPage(profile, shipment, { before = null, limit = 100 } = {}) {
    const current = checked(shipment, profile, 'shipment');
    return storage.transact('readonly', (store, finish) => scanPage(store, profile, current, before, limit, finish));
  }

  async function events(profile, shipment) {
    const rows = [];
    let before = null;
    do {
      const page = await eventPage(profile, shipment, { before });
      rows.push(...page.rows);
      before = page.next;
    } while (before !== null);
    return rows;
  }

  const pruning = new Map();
  function prune(profile) {
    if(pruning.has(profile))return pruning.get(profile);
    const cutoff=now().getTime()-intakeRetentionMs, index=directory(profile);
    const task=(async()=>{
      // The scoped summary lookup never clones live shipment data here.
      const candidates=await index.list(row=>Date.parse(row.at)<=cutoff);
      for(const day of candidates){
        await storage.transact('readwrite',(store,finish)=>{
          const request=store.get(day.id);
          request.onsuccess=()=>inTransaction(store,()=>{
            const decoded=decodeIntakeRecord(request.result);
            if(decoded?.owner.workspaceId===workspaceId&&decoded.owner.profileId===profile&&
               decoded.owner.kind==='shipment'&&Date.parse(decoded.record.at)<=cutoff){
              index.remove(store,decoded.record);
              store.delete(day.id);
              store.delete(intakePlanKey(day.id));
            }
            finish();
          });
        });
      }
      const events=key('event',profile).slice(0,-1)+',';
      let after=null;
      do {
        const cursorAfter=after;
        after=await storage.transact('readwrite',(store,finish)=>{
          const all=IDBKeyRange.bound(cursorAfter??events,events+'\uffff',!!cursorAfter);
          const request=store.openCursor(all);
          let scanned=0;
          request.onsuccess=()=>inTransaction(store,()=>{
            const cursor=request.result;
            if(!cursor){finish(null);return;}
            const decoded=decodeIntakeRecord(cursor.value);
            if(decoded?.owner.workspaceId===workspaceId&&decoded.owner.profileId===profile&&
               decoded.owner.kind==='event'&&Date.parse(decoded.record.at)<=cutoff)cursor.delete();
            if(++scanned>=100){finish(cursor.key);return;}
            cursor.continue();
          });
        });
        if(after!==null)await new Promise(resolve=>setTimeout(resolve,0));
      }while(after!==null);
    })().finally(()=>pruning.delete(profile));
    pruning.set(profile,task);
    return task;
  }

  return { read, append, historyPage, historyDayCounts, historyEvents, recoverySelection, editableCopy, restoreCopy,
    portableSelection, eventPage, events, prune };
}
