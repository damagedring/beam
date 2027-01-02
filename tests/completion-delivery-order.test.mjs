import assert from 'node:assert/strict';
import test from 'node:test';

import {completionDelivery, createCompletionDeliveryStore} from '../src/platform/completion-deliveries.js';
import {historyStream, readOrganizationHistory, sameOrganizationEvent} from '../src/platform/organization-history.js';

const budgetKey = JSON.stringify(['completion-delivery-budget']);
const route = {provider: 'organization-drive', destination: 'synthetic-org-stream', generation: 'generation-a',
  profile: {fileId: 'profile-a', revision: 'a'.repeat(64)}};
const location = {workspaceId: 'workspace', runId: 'run', receipt: 'RECEIPT'};
const later = '2026-11-28T14:00:00.000Z';
const earlier = '2026-11-28T13:00:00.000Z';
const revision = number => 'a0000000-1111-2222-3333-' + String(number).padStart(12, '0');

function queued(number, at, previousRevision = null, authority = route, where = location) {
  const event = {version: 1, id: revision(number), workflow: 'return', runId: where.runId,
    work: where.receipt, carton: null, method: null, previousRevision, reference: 'b'.repeat(64),
    profile: authority.profile, at, outcome: 'matched', scanCount: number};
  return completionDelivery(authority,
    {workspaceId: where.workspaceId, workflow: 'return', runId: where.runId, revision: event.id},
    at, JSON.stringify(event));
}
const confirmation = (signature, at, where = location) =>
  ({signature, at, receipt: where.receipt, batch: where.runId, outcome: 'matched'});

// Model only the sorted cursor and structured cloning boundary the queue adapter uses.
function database(initial = []) {
  const entries = new Map(initial.map(entry => [entry.key, structuredClone(entry)]));
  if (initial.length) entries.set(budgetKey, {
    key: budgetKey, kind: 'completion-delivery-budget', count: initial.length,
    bytes: initial.reduce((total, entry) => total + entry.bytes, 0),
  });
  return {
    transact(_mode, run) {
      return new Promise(resolve => {
        const requestFor = result => {
          const request = {};
          queueMicrotask(() => {
            request.result = result();
            request.onsuccess();
          });
          return request;
        };
        run({
          get: key => requestFor(() => structuredClone(entries.get(key))),
          put: entry => entries.set(entry.key, structuredClone(entry)),
          add(entry) {
            assert.equal(entries.has(entry.key), false);
            entries.set(entry.key, structuredClone(entry));
          },
          delete: key => entries.delete(key),
          openCursor({lower, upper}) {
            const keys = [...entries.keys()].sort().filter(key => lower <= key && key <= upper);
            let index = 0;
            const current = () => index < keys.length
              ? {value: structuredClone(entries.get(keys[index])), continue: advance}
              : null;
            const request = requestFor(current);
            function advance() {
              index++;
              queueMicrotask(() => {
                request.result = current();
                request.onsuccess();
              });
            }
            return request;
          },
        }, resolve);
      });
    },
  };
}

globalThis.IDBKeyRange ??= {bound: (lower, upper) => ({lower, upper})};

test('organization completions survive clock rollback, equal times, reload and lost acknowledgement in causal order', async () => {
  const storage = database();
  const first = createCompletionDeliveryStore(storage);
  await first.saveReturn(location, confirmation('initial', later), [queued(90, later)]);
  await first.saveReturn(location, confirmation('rollback', earlier), [queued(80, earlier)]);
  await first.saveReturn(location, confirmation('same-clock', earlier), [queued(70, earlier)]);
  const remote = [];
  function append(entry) {
    const event = JSON.parse(entry.text);
    const existing = remote.find(row => row.id === event.id);
    if (existing) assert.ok(sameOrganizationEvent(existing, event));
    else {
      assert.doesNotThrow(() => readOrganizationHistory(JSON.stringify(historyStream(route.destination,
        [...remote, event])), route.destination, route.profile.fileId));
      remote.push(event);
    }
    return event.id;
  }
  const sent = await first.next(route);
  assert.equal(append(sent), revision(90)); // Response was lost; no local acknowledgement.
  const restarted = createCompletionDeliveryStore(storage);
  const retry = await restarted.next(route);
  assert.equal(retry.key, sent.key);
  assert.equal(append(retry), revision(90));
  const confirmedAt = Date.parse(later);
  assert.equal(await restarted.acknowledge(retry, confirmedAt), confirmedAt);
  assert.equal(await restarted.acknowledge(retry, confirmedAt), confirmedAt);
  for (const expected of [80, 70]) {
    const event = await restarted.next(route);
    assert.equal(append(event), revision(expected));
    await restarted.acknowledge(event, Date.parse(earlier));
  }
  assert.equal(await restarted.next(route), null);
  assert.equal(await restarted.lastOrganizationAcknowledgement(route.destination), confirmedAt);
  assert.deepEqual(remote.map(event => event.previousRevision), [null, revision(90), revision(80)]);
});

test('an inverted legacy queue remains readable and waits for its original destination and predecessor', async () => {
  const renewed = {...route, generation: 'generation-b'};
  const original = queued(90, later);
  const corrected = queued(80, earlier, revision(90), renewed);
  const storage = database([corrected, original]);
  const store = createCompletionDeliveryStore(storage);
  assert.equal(await store.next(renewed), null);
  assert.equal(await store.next({...renewed, destination: 'different-worker-stream'}, true), null);
  const predecessor = await store.next(renewed, true);
  assert.equal(predecessor.key, original.key);
  assert.equal(predecessor.route.generation, route.generation);
  await store.acknowledge(predecessor, Date.parse(later));
  const successor = await store.next(renewed);
  assert.equal(successor.key, corrected.key);
  assert.equal(successor.route.generation, renewed.generation);
});

test('a competing package and consent change cannot replace in-flight bytes',async()=>{
  const binding={...route,provider:'archive-inbox'};
  const owner={workspaceId:'worker',workflow:'inventory',runId:'run',revision:revision(45)};
  const entry=completionDelivery(binding,owner,later,'immutable evidence');
  const storage=database([entry]),store=createCompletionDeliveryStore(storage);
  const first={body:new Blob(['first bytes']),digest:'a'.repeat(64),revision:'child-1',workflow:'inventory'};
  const second={...first,body:new Blob(['second bytes']),digest:'b'.repeat(64)};
  assert.equal((await store.packArchive(entry,first)).archivePackage.digest,first.digest);
  const reopened=createCompletionDeliveryStore(storage);
  const selected=await reopened.packArchive(entry,second);
  assert.equal(await selected.archivePackage.body.text(),'first bytes');
  assert.equal(await reopened.next({...binding,generation:'new-consent'}),null);
  assert.equal(await reopened.next({...binding,destination:'new-account'}),null);
  assert.deepEqual(await reopened.archiveStatus(binding),{priorGrant:0,pending:1,bytes:first.body.size,oldest:later,lastReceipt:null});
  assert.equal(await reopened.acknowledgeArchive({...selected,archivePackage:second},later),false);
  assert.equal(await reopened.acknowledgeArchive(selected,later),true);
  assert.deepEqual(await reopened.archiveStatus(binding),{priorGrant:0,pending:0,bytes:0,oldest:null,lastReceipt:later});
});

test('enqueue order, not wall clock or revision ID, selects unrelated organization work', async () => {
  const storage = database();
  const store = createCompletionDeliveryStore(storage);
  const separate = {...location, runId: 'different', receipt: 'OTHER'};
  await store.saveReturn(location, confirmation('first', later), [queued(90, later)]);
  await store.saveReturn(separate, confirmation('second', earlier, separate), [queued(80, earlier, null, route, separate)]);
  const first = await store.next(route);
  assert.equal(first.owner.revision, revision(90));
  await store.acknowledge(first, Date.parse(later));
  const second = await store.next(route);
  await store.acknowledge(second, Date.parse(later));
  await store.saveReturn(separate, confirmation('third', earlier, separate), [queued(70, earlier, null, route, separate)]);
  const third = await store.next(route);
  assert.deepEqual([second.enqueueOrder, third.enqueueOrder], [2, 3]);
});

test('held IDs stay pending for successors and expire only from the drain selection', async () => {
  const previous = {...route, generation: 'previous'};
  const parent = queued(1, later, null, previous);
  const child = queued(2, earlier, revision(1));
  const other = queued(3, later, null, route, {...location, runId: 'independent'});
  const queue = createCompletionDeliveryStore(database([child, parent, other]));
  const held = new Set([revision(1)]);
  assert.deepEqual(await queue.next(route), other);
  assert.deepEqual(await queue.next(route, true), parent);
  assert.deepEqual(await queue.next(route, true, held), other);
  await queue.acknowledge(other, Date.now());
  assert.equal(await queue.next(route, true, held), null);
  assert.equal(await queue.next(route), null);
  assert.deepEqual(await queue.next(previous), parent);
  await queue.acknowledge(parent, Date.now());
  assert.deepEqual(await queue.next(route), child);
});

test('plain inbox preserves old queued evidence and ciphertext, including relabeled packages, while draining independent work',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {archiveBindingDigest}=await import('../src/master-archive/collection-client.js');
  const {createArchiveDelivery,verifiedArchiveRoute}=await import('../src/app/archive-delivery.js');
  const {scope,fixtureBlobs,records}=await import('./fixtures/master-archive.mjs');
  const {hashBlob}=await import('../src/master-archive/master-frame.js');
  const binding={mode:'plain',assignPlain:true,recipients:null,scope,actor:'worker',inbox:'worker',
    destination:{driveId:'drive',folderId:'original',writer:'writer'},profile:route.profile,
    projection:'beam-inspection-v1',workflows:['inventory'],consent:1};
  const old={...binding,mode:'encrypted',assignPlain:false,recipients:{generation:1}};
  const active=await verifiedArchiveRoute('org',binding,route.profile);
  const prior={...active,generation:await archiveBindingDigest(old)};
  assert.equal(await verifiedArchiveRoute('org',old,route.profile),null);
  assert.equal(await verifiedArchiveRoute('org',{...binding,recipients:{}},route.profile),null);
  const record=(await records())[1],body=fixtureBlobs()[1];
  const legacy=JSON.parse(await readFile(new URL('fixtures/inspection-archive-reference.v1.json',import.meta.url)));
  const cipher=new Blob([Buffer.from(legacy.examples[1].wireBase64,'base64')]);
  const forged=await cipher.bytes();forged[11]=0;
  async function entry(number,authority,file){
    const value=completionDelivery(authority,{workflow:'inventory',revision:revision(number),workspaceId:'workspace',runId:'run'},
      later,file?'':JSON.stringify({version:1,record}));
    if(file){
      value.bytes=file.size;
      value.archivePackage={body:file,workflow:'inventory',revision:record.revisionId,digest:await hashBlob(file)};
    }
    return value;
  }
  const evidence=await entry(1,prior),packed=await entry(2,prior,cipher);
  const wrong=await entry(3,active,cipher),forgedEntry=await entry(4,active,new Blob([forged]));
  const plain=await entry(5,active,body);
  const storage=database([evidence,packed,wrong,forgedEntry,plain]);
  const store=createCompletionDeliveryStore(storage),effects=[];
  let status;
  const delivery=createArchiveDelivery({store,changed:value=>status=value});
  const client={
    lookup:async id=>{effects.push(['lookup',id]);return null;},
    submit:async ({id,revision,workflow,digest,body})=>{
      effects.push(['submit',id]);
      return {binding,id,revision,workflow,digest,size:body.size,receivedAt:later};
    },
  };
  delivery.configure({route:prior,binding:old,client});
  await delivery.flush();
  assert.equal(status.cause,'locked');
  assert.deepEqual(effects,[]);
  delivery.configure({route:active,binding,client});
  await delivery.flush();
  assert.equal(status.cause,'locked');
  assert.equal(status.pending,4);
  assert.equal(status.priorGrant,2);
  assert.deepEqual(effects,[['lookup',revision(5)],['submit',revision(5)]]);
  const reopened=createCompletionDeliveryStore(storage);
  for(const [authority,expected] of [[prior,[evidence,packed]],[active,[wrong,forgedEntry]]]){
    const held=new Set();
    for(const item of expected){
      const retained=await reopened.next(authority,false,held);
      assert.deepEqual(retained,item);
      if(item.archivePackage)assert.deepEqual(await retained.archivePackage.body.bytes(),await item.archivePackage.body.bytes());
      held.add(item.owner.revision);
    }
  }
});

test('the five completion owner names assemble and submit only their authorized portable workflow',async()=>{
  const {createArchiveDelivery,verifiedArchiveRoute,archiveProjectionEntry}=await import('../src/app/archive-delivery.js');
  const {scope,records}=await import('./fixtures/master-archive.mjs');
  const projections=await records();
  const binding={mode:'plain',assignPlain:true,recipients:null,scope,actor:'worker',inbox:'worker',
    destination:{driveId:'drive',folderId:'approved',writer:'writer'},profile:route.profile,
    projection:'beam-inspection-v1',workflows:projections.map(record=>record.workflow),consent:1};
  const active=await verifiedArchiveRoute('org',binding,route.profile);
  const ownerNames=['outbound','inventory','return','blind-return','b2c-intake'];
  const entries=projections.map((record,index)=>archiveProjectionEntry(active,{
    workspaceId:'worker',runId:record.runId,workflow:ownerNames[index],revision:revision(index+1),
  },later,record));
  const store=createCompletionDeliveryStore(database(entries)),sent=[];
  const client={lookup:async()=>null,submit:async({id,revision,workflow,digest,body})=>{
    sent.push(workflow);
    return {binding,id,revision,workflow,digest,size:body.size,receivedAt:later};
  }};
  const delivery=createArchiveDelivery({store,changed(){}});
  delivery.configure({route:active,binding,client});
  await delivery.flush();
  assert.deepEqual(sent,binding.workflows);
  assert.equal((await store.archiveStatus(active)).pending,0);
});
