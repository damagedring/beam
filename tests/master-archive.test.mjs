import {protectedArchives} from '../src/inspection-archive/frame.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMasterManager} from '../src/master-archive/manager.js';
import {readMasterContainer} from '../src/master-archive/container.js';
import {readMasterFrame} from '../src/master-archive/master-frame.js';
import {stageInspectionBatch} from '../src/master-archive/admission.js';
import {archiveWorkFacts} from '../src/master-archive/reconcile.js';
import {maxMasterBytes,maxMasterMembers,maxMasterMetadata} from '../src/master-archive/master-frame.js';
import {readStoredZip,storedZipSize,writeStoredZip} from '../src/master-archive/zip-stored.js';
import {metadataBlob} from '../src/master-archive/journal.js';
import {archiveCanonicalBytes} from '../src/inspection-archive/canonical-json.js';
import {createHybridAgeSuite} from '../src/inspection-archive/age-suite.js';
import {createInspectionFileCodec} from '../src/inspection-archive/protected-file.js';
import {validatePortableReturns} from '../src/inspection-archive/returns.js';
import {bech32} from '@scure/base';
import {identityToRecipient} from 'age-encryption';
import {createHash} from 'node:crypto';
import {fixtureBlobs,records,exchange,saveRecord,scope,otherScope,examples,correctionOf} from './fixtures/master-archive.mjs';

const approve=()=>true;
const master=(ex=exchange(),canUse=approve)=>createMasterManager({exchange:ex,canUse});
const start=(what,{mode='plain',workspace=scope}={})=>what.newArchive({scope:workspace,mode});
const add=(what,files,extra)=>what.importFiles({files,assignPlain:true,...extra});
const equal=async(one,two)=>assert.deepEqual(Buffer.from(await one.arrayBuffer()),Buffer.from(await two.arrayBuffer()));
const sha=blob=>blob.arrayBuffer().then(bytes=>createHash('sha256').update(Buffer.from(bytes)).digest('hex'));

test('single readable master, offline projection and original bytes for all five S2 workflows',async()=>{
 const files=fixtureBlobs(),m=master();
 start(m);
 const missing=await m.importFiles({files:[files[0]]});
 assert.equal(missing.results[0].status,'plain-assignment-required');
 const added=await add(m,files);
 assert.equal(added.summary.accepted,5);
 assert.deepEqual(added.summary.units,{'outbound':12,'inventory':2,'returns':1,'blind-returns':2,'b2c-intake':3});
 const first=await m.save(),cold=master();
 await cold.reopen({file:first.file});
 assert.equal(cold.summary().indexRebuilt,false);
 assert.equal(cold.summary().accepted,0);assert.equal(cold.summary().provisional,5);
 assert.equal(cold.search({query:'000123'}).total,1);
 assert.equal(cold.search({query:'가상 블라인드점',workflow:'blind-returns'}).total,1);
 assert.equal(cold.search({query:'00123'}).total,1); // literal substring; zeroes are never rewritten
 assert.equal(cold.search({query:'000124'}).total,0);
 assert.equal(cold.search({from:'2026-04-21'}).total,0);
 const page=cold.search({limit:1});
 assert.equal(page.next,1);assert.equal(cold.search({cursor:1,limit:1}).rows.length,1);
 for(const [index,row] of examples.entries()){
  const hash=added.results[index].hash;
  const result=await cold.extract({hash,view:true});
  assert.equal(result.record.workflow,row.workflow);
  assert.equal(await sha(result.file),row.fileSHA256);
  await equal(result.file,files[index]);
 }
 const reimport=await add(cold,files.slice().reverse());
 assert.equal(reimport.summary.accepted,5);assert.equal(reimport.summary.files,5);
 assert.equal(reimport.results.every(x=>x.status==='duplicate'),true);
 const one=await cold.save();
 assert.equal(one.generation,2);assert.equal((await readMasterFrame(one.file)).mode,'plain');
 await m.reopen({file:first.file});assert.equal(m.summary().generation,1);
});

test('two FULL events count twice; repackaging counts once; confirmed correction preserves both bytes',async()=>{
 const [base]=fixtureBlobs(),[original]=await records();
 const fresh=await saveRecord(original),correction=await saveRecord(correctionOf(original));
 const m=master();start(m);
 const before=await add(m,[base,fresh,base]);assert.equal(before.summary.units.outbound,12);
 assert.equal(before.summary.duplicates,1);assert.equal(before.summary.files,2);
 await add(m,[correction]);assert.equal(m.summary().units.outbound,12);
 const cell=m.search().rows[0],data=m.detail(cell.work);
 assert.equal(data.claims.length,2);assert.ok(data.reasons.includes('correction'));
 const corrected=data.claims.find(c=>c.facts.units===6);
 m.select({work:data.work,claim:corrected.key,reason:'One recorded box scan removed after recount'});
 assert.equal(m.summary().units.outbound,6);
 const file=await m.save(),cold=master();
 await cold.reopen(file);
 assert.equal(cold.summary().provisional,1);assert.equal(cold.summary().accepted,0);
 await cold.verify();
 assert.equal(cold.summary().units.outbound,6);
 const old=await cold.extract({hash:before.results[0].hash,view:true});
 assert.equal(old.record.effective.length,2);
 assert.deepEqual(old.record.effective.map(e=>e.recordedCaseQuantity),[6,6]);
 await equal(old.file,base);
 await equal((await cold.extract({hash:corrected.files[0]})).file,correction);
 const reversed=master();start(reversed);
 await add(reversed,[correction,base,fresh]);
 const row=reversed.search().rows[0];
 reversed.select({work:row.work,claim:corrected.key,reason:'Same explicit decision for reverse arrival test'});
 assert.equal(reversed.summary().units.outbound,6);
 assert.equal((await add(reversed,[file.file])).summary.units.outbound,6);
});

test('same revision conflict and missing parents never displace trusted evidence',async()=>{
 const [base]=fixtureBlobs(),[record]=await records();
 const changed=structuredClone(record);changed.rules[0][3]=8;
 const conflict=await saveRecord(changed),correct=await saveRecord(correctionOf(record));
 const sibling=correctionOf(record);sibling.revisionId='revision-0001-sibling';
 const siblingFile=await saveRecord(sibling);
 const m=master();start(m);
 await add(m,[correct]);assert.equal(m.summary().accepted,0);
 assert.ok(m.search().rows[0].reasons.includes('missing-parent'));
 await add(m,[base]);assert.equal(m.summary().units.outbound,12);
 await add(m,[conflict,siblingFile]);assert.equal(m.summary().units.outbound,12);
 const reasons=m.search().rows[0].reasons;
 assert.ok(reasons.includes('revision-conflict'));assert.ok(reasons.includes('fork'));
 const cold=master();start(cold);
 await add(cold,[conflict,base]);
 assert.equal(cold.summary().accepted,0);
});

test('confirmed correction pins exact ancestral evidence despite a later conflicting parent',async()=>{
 const [base]=fixtureBlobs(),[record]=await records();
 const corrected=await saveRecord(correctionOf(record));
 const changed=structuredClone(record);changed.rules[0][3]=8;
 const conflict=await saveRecord(changed);
 const m=master();start(m);await add(m,[base,corrected]);
 const [row]=m.search().rows,data=m.detail(row.work),revision=data.claims.find(c=>c.facts.units===6);
 m.select({work:row.work,claim:revision.key,reason:'Verified child and parent'});
 assert.equal(m.summary().units.outbound,6);
 await add(m,[conflict]);
 assert.equal(m.summary().units.outbound,6);
 assert.ok(m.search().rows[0].reasons.includes('revision-conflict'));
 const saved=await m.save(),cold=master();await cold.reopen(saved);
 assert.equal(cold.summary().provisional,1);await cold.verify();assert.equal(cold.summary().units.outbound,6);
 const reimport=await add(cold,[conflict,corrected,base]);
 assert.equal(reimport.summary.units.outbound,6);
 assert.equal(cold.detail(row.work).decisions[0].value.lineage.length,2);
});

test('batch results retain input name and exact observed versus unprocessed counts',async()=>{
 const m=master();start(m);
 const [base]=fixtureBlobs();
 const a=new File([base],'first submitted.beam'),b=new File(['unreadable'],'second submitted.beam');
 const result=await add(m,[a,b]);
 assert.deepEqual(result.results.map(r=>r.source.name),[a.name,b.name]);
 assert.equal(result.batch.rejected,1);
 assert.equal(result.batch.checked,2);
 assert.equal(result.batch.notReadFiles,0);
 const inner=await m.save(),other=master();start(other);
 const nested=await add(other,[new File([inner.file],'outer submission.beam')]);
 assert.equal(nested.results[0].source.name,'outer submission.beam');
 assert.equal(nested.results[0].source.member,1);
 assert.equal(nested.batch.notReadMembers,0);
 assert.equal(nested.summary.accepted,1);
});

test('near-cap replacement does not consume the last distinct representation slot',async()=>{
 const files=fixtureBlobs(),ex=exchange(),before=await ex.open({file:files[0],representation:true,verified:true});
 const hash=before.representation.fileHash;
 const entries=new Map(Array.from({length:maxMasterMembers-2},(_,i)=>{
  const h=i.toString(16).padStart(64,'0');
  return [h,{hash:h,mode:'encrypted',admission:'locked',facts:null,packageId:null,source:null}];
 }));
 entries.set(hash,{hash,mode:'plain',admission:'operator-assigned',facts:await archiveWorkFacts(before),
  packageId:before.representation.packageId,source:null});
 const s={entries,scope,mode:'plain',bytes:1_000_000,files:new Map([[hash,files[0]]]),
  damage:new Set([hash]),unverified:new Set()};
 const update=await stageInspectionBatch({s,session:{exchange:ex,authorize:approve},files:files.slice(0,3),
  assignPlain:true,retry:[],member:async()=>null});
 assert.deepEqual(update.results.map(r=>r.status),['duplicate','admitted','bounds']);
 assert.equal(update.pending.size,2);
 assert.equal(new Set([...entries.keys(),...update.pending.keys()]).size,maxMasterMembers);
});

test('same location whole and carton do not double count; explicit winner survives reopening',async()=>{
 const [,part]=fixtureBlobs(),[,record]=await records();
 const all=structuredClone(record);all.workId='2'.repeat(64);all.carton=null;all.method='location';
 const whole=await saveRecord(all),m=master();start(m);
 await add(m,[part]);await add(m,[whole]);
 assert.equal(m.summary().accepted,1);assert.equal(m.summary().units.inventory,2);
 const rows=m.search().rows;
 const relation=rows[0].relations[0];
 assert.equal(relation.kind,'whole-and-carton');
 assert.throws(()=>m.resolve({pair:relation.pair,choice:'split',keep:null,reason:'not valid'}),{code:'unresolved-overlap'});
 const keep=rows.find(row=>row.facts.refs.carton===null).work;
 m.resolve({pair:relation.pair,choice:'scope-winner',keep,reason:'Count the entire location once'});
 assert.equal(m.summary().accepted,1);
 const s=await m.save(),c=master();await c.reopen(s);await c.verify();
 assert.equal(c.summary().units.inventory,2);
 assert.equal(c.search().rows.find(row=>row.work===keep).status,'accepted');
 assert.ok(c.search().rows.some(row=>row.status==='excluded'));
});

test('case-sensitive original identifiers and equal-time Intake scan ordering are not normalized away',async()=>{
 const record=(await records())[4],other=structuredClone(record);
 other.events[1][2]='0000001';other.events[2][2]='0000003';
 const m=master();start(m);
 const results=await add(m,[fixtureBlobs()[4],await saveRecord(other)]);
 assert.equal(results.summary.accepted,0);
 const [row]=m.search().rows;
 assert.ok(row.reasons.includes('revision-conflict'));
 const histories=m.detail(row.work).claims;
 assert.equal(new Set(histories.map(c=>c.facts.evidence)).size,2);
 assert.deepEqual((await m.extract({hash:results.results[1].hash,view:true})).record.events.map(e=>e[2]),
  ['0000001','0000001','0000003']);
});

test('valid bytes survive corrupt catalog or individual member; cancellation and failed save preserve predecessor',async()=>{
 const [one,two]=fixtureBlobs(),m=master();start(m);
 const imported=await add(m,[one,two]),saved=await m.save();
 const originalHash=await sha(saved.file),bytes=Buffer.from(await saved.file.arrayBuffer());
 const {body}=await readMasterFrame(saved.file);
 const zip=await readStoredZip(body);
 const metadata=Buffer.from(await (await zip.member('catalog.json')).arrayBuffer());
 const at=bytes.indexOf(metadata);assert.ok(at>=16);
 const damagedIndex=Buffer.from(bytes);damagedIndex[at+8]^=1;
 const c=master();await c.reopen({file:new Blob([damagedIndex])});
 assert.equal(c.summary().indexRebuilt,true);
 assert.equal(c.summary().accepted,2);
 const damagedMember=Buffer.from(bytes);
 const memberPos=bytes.indexOf(Buffer.from(await one.arrayBuffer()));
 assert.ok(memberPos>=16);damagedMember[memberPos+100]^=1;
 await c.reopen({file:new Blob([damagedMember])});
 assert.equal(c.summary().accepted,0);assert.equal(c.summary().provisional,2);
 await assert.rejects(()=>c.extract({hash:imported.results[0].hash}),{code:'damaged-member'});
 assert.equal(c.summary().damaged,1);assert.equal(c.summary().provisional,1);
 assert.equal((await c.verify()).damaged,1);
 assert.equal(c.summary().accepted,1);
 await assert.rejects(()=>c.extract({hash:imported.results[0].hash}),{code:'damaged-member'});
 await equal((await c.extract({hash:imported.results[1].hash})).file,two);
 const rebuilt=await c.save(),other=master();await other.reopen(rebuilt);await other.verify();
 assert.equal(other.summary().damaged,1);assert.equal(other.summary().accepted,1);
 await assert.rejects(()=>c.reopen({file:new Blob([bytes.subarray(0,-20)])}),{code:'damaged-master'});
 assert.equal(c.summary().accepted,1);
 const abort=new AbortController();
 await assert.rejects(()=>add(c,[one,two],{signal:abort.signal,onResult:()=>abort.abort()}),{name:'AbortError'});
 assert.equal(c.summary().accepted,1);
 await assert.rejects(()=>c.save({signal:abort.signal}),{name:'AbortError'});
 assert.equal(await sha(saved.file),originalHash);
 const wrong=master();start(wrong,{workspace:otherScope});
 assert.equal((await add(wrong,[saved.file])).results[0].status,'wrong-scope');
});

test('a plain mixed catalog hides all protected identifiers and stores only the exact opaque member',async()=>{
 const plain=fixtureBlobs()[1],record=(await records())[2];
 const example=role=>bech32.encodeFromBytes('AGE-SECRET-KEY-PQ-',
  createHash('sha256').update('Master suite synthetic recipient '+role).digest()).toUpperCase();
 const reader=await identityToRecipient(example('reader')),recovery=await identityToRecipient(example('recovery'));
 const codec=createInspectionFileCodec({validateProjection:validatePortableReturns,
  suite:createHybridAgeSuite({readAudience:()=>({reader,recovery})})});
 const protectedBytes=await codec.seal(record,{mode:'encrypted',scope,authorize:approve});
 const m=master();start(m);
 const batch=await add(m,[plain,new Blob([protectedBytes.file])]);
 assert.equal(batch.summary.locked,1);assert.equal(batch.summary.accepted,1);
 if(!protectedArchives){
  await assert.rejects(()=>m.save(),{code:'locked'});
  await assert.rejects(()=>m.extract({hash:batch.results[1].hash}),{code:'locked'});
  assert.equal(m.summary().locked,1);
  assert.equal(m.search({query:record.receipt}).total,0);
  return;
 }
 const saved=await m.save(),wire=Buffer.from(await saved.file.arrayBuffer());
 assert.equal(wire.includes(record.receipt),false);
 assert.equal(wire.includes(record.workId),false);
 assert.equal(wire.includes(protectedBytes.packageId),false);
 assert.ok(wire.includes(Buffer.from(protectedBytes.file)));
 assert.equal(m.search({query:record.receipt}).total,0);
 await assert.rejects(()=>m.extract({hash:batch.results[1].hash}),{code:'invalid-key'});
});

test('bounded cold screen contents and directory lookup do not read child payload',async()=>{
 const m=master();start(m);
 const [record]=await records();
 const expanded=structuredClone(record);
 for(let i=0;i<500;i++){
  const title=createHash('sha256').update('synthetic product '+i).digest('hex');
  expanded.items.push(['unused-'+i,'unused-'+i,title,0,0,'']);expanded.rules.push(null);
 }
 const file=await saveRecord(expanded);
 await add(m,[file]);const saved=await m.save();
 let bytes=0;
 const result=await readMasterContainer({file:saved.file,exchange:exchange(),authorize:approve,observe:n=>bytes+=n});
 assert.equal(result.entries.size,1);assert.ok(bytes<file.size);
 const before=bytes;
 await result.member([...result.entries.keys()][0]);
 assert.ok(bytes>=before+file.size);
});

test('lock during admission leaves no returned or accepted state',async()=>{
 const m=master();start(m);
 const files=fixtureBlobs().slice(0,2);
 await assert.rejects(()=>add(m,files,{onResult:()=>m.lock()}),{code:'locked'});
 assert.throws(()=>m.summary(),{code:'no-master'});
});


test('ZIP preflight uses exact metadata and double name overhead at the format limits',async()=>{
 const files=new Map([['catalog.json',new Blob(['a'])],['objects/'+'1'.repeat(64)+'.beam',new Blob(['two'])]]);
 const sizes=new Map([...files].map(([name,blob])=>[name,blob.size]));
 assert.equal(storedZipSize(sizes),(await writeStoredZip(files)).size);
 const name='objects/'+'1'.repeat(64)+'.beam';
 sizes.set(name,maxMasterBytes-storedZipSize(sizes)+sizes.get(name));
 assert.equal(storedZipSize(sizes),maxMasterBytes);
 sizes.set(name,sizes.get(name)+1);
 assert.throws(()=>storedZipSize(sizes),{code:'bounds'});
 const chunk='a'.repeat(2048);
 const count=Math.floor((maxMasterMetadata-4)/2051);
 const last='a'.repeat(maxMasterMetadata-count*2051-4);
 const values=[...Array(count).fill(chunk),last];
 assert.equal(metadataBlob(values).size,maxMasterMetadata);
 values[values.length-1]+='a';
 assert.throws(()=>metadataBlob(values),{code:'bounds'});
});
