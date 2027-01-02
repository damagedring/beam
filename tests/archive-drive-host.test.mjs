import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {archiveDriveDigest} from '../server/archive-drive-transport.mjs';
import {archiveDriveObject,createArchiveDriveJournal} from '../server/archive-drive-journal.mjs';
import {createOrganizationDriveHost} from '../server/organization-drive-host.mjs';
import {createArchiveCollectionClient} from '../src/master-archive/collection-client.js';
import {archiveCanonicalBytes} from '../src/inspection-archive/canonical-json.js';
import {createMasterManager} from '../src/master-archive/manager.js';
import {inspectPublishedArchive,signArchiveCheckpoint,verifyArchiveCheckpoint} from '../src/master-archive/publication.js';
import {archiveHostRoster,masterFolder,syntheticArchiveDrive} from './fixtures/archive-drive.mjs';
import {exchange,fixtureBlobs,records,saveRecord,scope} from './fixtures/master-archive.mjs';
import {config,organization,origin,profile,workerA,workerB} from './fixtures/organization-drive.mjs';

const prefix='/integrations/organization-drive/';
const query='?organization='+organization;
const cookies = response => response.headers.getSetCookie().at(-1).split(';')[0];

async function setup(t, options = {}) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'beam-drive-archive-'));
  const plainProfile = '{"synthetic":"archive test"}';
  const fixture = syntheticArchiveDrive(plainProfile, options);
  const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign','verify']);
  const {kty,crv,x} = await crypto.subtle.exportKey('jwk', keys.publicKey);
  const rosterPath = join(root,'roster.json'), distDirectory = join(root,'dist'), filename = join(root,'archive.sqlite');
  await mkdir(distDirectory);
  await writeFile(join(distDirectory,'index.html'),'<form id="organizationDriveConnect"></form>');
  await writeFile(rosterPath, JSON.stringify(archiveHostRoster(plainProfile, {
    scope, mode:'plain', ...options, keyId:'archive-test-key', verificationKey:{kty,crv,x},
  })));
  let clock = Date.now(), server;
  const advance = ms => { clock += ms; };
  const now = () => clock;
  const journal = createArchiveDriveJournal(filename,{now});
  const stop = () => server?.listening ? new Promise(resolve=>server.close(resolve)) : Promise.resolve();
  t.after(async () => {await stop();journal.close();await rm(root,{recursive:true,force:true});});
  async function start() {
    server = await createOrganizationDriveHost({...config,rosterPath,distDirectory,now,request:fixture.request,
      ...(options.mode==='encrypted'?{}:{archiveDbPath:filename,getArchiveWriterToken:fixture.writerToken})});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
  }
  await start();
  async function connect(actor) {
    const base = 'http://127.0.0.1:'+server.address().port;
    const begin = await fetch(base+prefix+'start'+query,{method:'POST',headers:{Origin:origin}});
    assert.equal(begin.status,200);
    const state = new URL((await begin.json()).authorizeUrl).searchParams.get('state');
    const reply = await fetch(base+prefix+'callback?'+new URLSearchParams({state,code:actor}),{
      redirect:'manual',headers:{Cookie:cookies(begin)},
    });
    assert.match(reply.headers.get('location'),/drive=connected$/);
    const cookie = cookies(reply);
    const session = await (await fetch(base+prefix+'session'+query,{headers:{Cookie:cookie}})).json();
    assert.equal(session.archiveCollection,true);
    if(options.mode==='encrypted')assert.equal(session.archiveHeld,true);
    return createArchiveCollectionClient({organization,generation:session.generation,
      fetch:(path,request)=>fetch(base+path,{...request,headers:{...request.headers,Cookie:cookie,Origin:origin}}),
    });
  }
  return {keys,fixture,journal,start,stop,connect,advance};
}

const packet = async (worker,id) => {
  const body = fixtureBlobs()[1], record = (await records())[1];
  const binding = await worker.binding();
  return {binding,id,workflow:record.workflow,revision:record.revisionId,digest:archiveDriveDigest(await body.bytes()),body};
};

test('the configured host waits for Drive and reuses reserved exact bytes after quota, revocation and an uncertain create', async t => {
  const {fixture,journal,start,stop,connect} = await setup(t);
  let worker = await connect(workerA.account);
  const job = await packet(worker,'finished-location');
  fixture.faults.quota = true;
  await assert.rejects(worker.submit(job),{status:507,code:'archive-storage-full'});
  const pending = journal.object(scope,workerA.account,job.id);
  assert.deepEqual(Buffer.from(pending.body),Buffer.from(await job.body.bytes()));
  assert.equal(pending.receipt,null);
  assert.equal(fixture.files.size,0);
  const replacement = await saveRecord((await records())[1]);
  await assert.rejects(worker.submit({...job,body:replacement,digest:archiveDriveDigest(await replacement.bytes())}),
    {status:409,code:'archive-delivery-conflict'});
  fixture.faults.quota = false;
  fixture.folders.get(workerA.folderId).delete(workerA.account);
  await assert.rejects(worker.submit(job),{status:403,code:'archive-drive-parent'});
  assert.equal(fixture.attempts.length,1);
  fixture.folders.get(workerA.folderId).add(workerA.account);

  const reached = Promise.withResolvers(), release = Promise.withResolvers();
  fixture.faults.beforePut = async () => {reached.resolve();await release.promise;};
  fixture.faults.loseUpload = fixture.faults.hideReadback = true;
  let finished = false;
  const submitting = worker.submit(job).finally(()=>{finished=true;});
  const unconfirmed = assert.rejects(submitting,{status:503});
  try {
    await reached.promise;
    assert.equal(finished,false);
    assert.equal(journal.list(scope,workerA.account,0,25).latest,0);
    assert.equal(fixture.attempts.at(-1).id,pending.fileId);
    assert.deepEqual(fixture.attempts.at(-1).bytes,fixture.attempts[0].bytes);
  } finally { release.resolve(); }
  await unconfirmed;
  assert.equal(journal.list(scope,workerA.account,0,25).latest,0);
  await stop();
  await start();
  worker = await connect(workerA.account);
  const peer = await connect(workerB.account);
  const manager = await connect('manager');
  fixture.faults.hideReadback = false;
  assert.equal(await peer.lookup(job.id),null);
  await assert.rejects(peer.child(workerA.account,job.id),{status:403});
  const uploaded = fixture.files.get(pending.fileId);
  uploaded.metadata.parents = [workerB.folderId];
  await assert.rejects(worker.lookup(job.id),{status:409,code:'archive-drive-object'});
  uploaded.metadata.parents = [workerA.folderId];
  const originalTag = uploaded.metadata.appProperties.beamArchiveObject;
  uploaded.metadata.appProperties.beamArchiveObject = '0'.repeat(64);
  await assert.rejects(worker.lookup(job.id),{status:409,code:'archive-drive-object'});
  uploaded.metadata.appProperties.beamArchiveObject = originalTag;
  uploaded.bytes[0] ^= 1;
  await assert.rejects(worker.lookup(job.id),{status:409,code:'archive-drive-bytes'});
  uploaded.bytes[0] ^= 1;
  assert.equal(journal.list(scope,workerA.account,0,25).latest,0);
  const receipt = await worker.lookup(job.id);
  assert.equal(receipt.sequence,1);
  assert.equal(receipt.digest,job.digest);
  assert.equal(fixture.attempts.length,2);
  assert.equal(fixture.downloads.at(-1),pending.fileId);
  assert.deepEqual(await (await manager.child(workerA.account,job.id)).bytes(),await job.body.bytes());
  fixture.folders.get(workerA.folderId).delete('manager');
  await assert.rejects(manager.changes(workerA.account,0),{status:423,code:'archive-inbox-held'});
  assert.deepEqual((await manager.changes(workerB.account,0)).rows,[]);
});

test('a verified Drive candidate waits for staging and a single durable writer before the signed switch', async t => {
  const {fixture,keys,journal,connect,start,stop,advance} = await setup(t);
  const first = await connect('manager'), second = await connect('manager');
  const writer = await first.lease();
  await assert.rejects(second.lease(),{status:409,code:'archive-writer-active'});
  const archive = createMasterManager({exchange:exchange(),canUse:()=>true});
  archive.newArchive({scope,mode:'plain'});
  await archive.importFiles({files:[fixtureBlobs()[1]],assignPlain:true});
  const {file} = await archive.save();
  const proof = await inspectPublishedArchive({file,scope,authorize:()=>true});
  const hash = archiveDriveDigest(await file.bytes());
  const record = {kind:'beam-archive-publication',version:1,id:'initial',scope,mode:'plain',generation:1,
    previous:null,catalog:proof.catalog,history:proof.history,master:hash,
    members:archiveDriveDigest(archiveCanonicalBytes([...proof.entries].sort())),cutoff:[[workerA.account,0],[workerB.account,0]],
    keyId:'archive-test-key'};
  const signed = await signArchiveCheckpoint(record,keys.privateKey);
  const reached = Promise.withResolvers(), release = Promise.withResolvers();
  fixture.faults.beforePut = async () => { reached.resolve(); await release.promise; };
  let settled = false;
  const staged = first.stage(record.id,file).finally(()=>{settled=true;});
  try {
    await reached.promise;
    assert.equal(settled,false);
    assert.equal(await second.head(),null);
    await assert.rejects(first.switchHead(signed,writer.generation),{status:422,code:'archive-candidate-digest'});
  } finally { release.resolve(); }
  assert.deepEqual(await staged,{id:record.id,digest:hash});
  assert.equal(fixture.attempts.at(-1).parent,masterFolder);
  assert.deepEqual(await (await first.staged(record.id)).bytes(),await file.bytes());
  advance(61_000);
  const replacement = await second.lease();
  await assert.rejects(first.switchHead(signed,writer.generation),{status:409,code:'archive-writer-expired'});
  const wrong = await signArchiveCheckpoint({...record,catalog:hash},keys.privateKey);
  await assert.rejects(second.switchHead(wrong,replacement.generation),{status:422,code:'archive-candidate-format'});
  assert.equal(await second.head(),null);
  await second.switchHead(signed,replacement.generation);
  await assert.rejects(second.switchHead(signed,replacement.generation),{status:409,code:'archive-head-conflict'});
  await stop();await start();
  const independent = await connect('manager');
  const committed = await independent.head();
  assert.equal(committed.checkpoint.record.generation,1);
  assert.equal(await verifyArchiveCheckpoint(committed.checkpoint,()=>keys.publicKey),committed.commitment);
  assert.deepEqual(await (await independent.master(record.id)).bytes(),await file.bytes());
  assert.equal(fixture.downloads.at(-1),journal.object(scope,'',record.id).fileId);
});

test('an explicit My Drive owner can receive while publication is held, and moved files fail readback',async t=>{
  const {fixture,journal,connect}=await setup(t,{ownerId:'synthetic-personal-owner',publication:false});
  const worker=await connect(workerA.account), manager=await connect('manager');
  const job=await packet(worker,'my-drive');
  fixture.faults.editWorker=true;
  await assert.rejects(worker.submit(job),{status:403,code:'archive-drive-parent'});
  fixture.faults.editWorker=false;
  assert.equal((await worker.submit(job)).sequence,1);
  assert.equal((await manager.changes(workerA.account,0)).rows.length,1);
  assert.equal((await manager.manager()).publication,false);
  await assert.rejects(manager.lease(),{status:423,code:'archive-publication-held'});
  const id=journal.object(scope,workerA.account,job.id).fileId;
  fixture.files.get(id).metadata.owners=[{permissionId:'different-owner'}];
  await assert.rejects(manager.child(workerA.account,job.id),{status:409,code:'archive-drive-object'});
});

test('all five completed projections use the pinned inbox and keep their original file bytes',async t=>{
  const {fixture,connect}=await setup(t);
  const worker=await connect(workerA.account), manager=await connect('manager');
  const binding=await worker.binding();
  const originals=fixtureBlobs();
  for(const [index,record] of (await records()).entries()){
    const id='completion-'+index, body=originals[index], bytes=await body.bytes();
    const receipt=await worker.submit({binding,id,workflow:record.workflow,revision:record.revisionId,
      body,digest:archiveDriveDigest(bytes)});
    assert.equal(receipt.sequence,index+1);
    assert.equal(receipt.workflow,record.workflow);
    assert.deepEqual(await (await manager.child(workerA.account,id)).bytes(),bytes);
    assert.equal(fixture.attempts[index].parent,workerA.folderId);
  }
  assert.equal(fixture.attempts.length,5);
});

test('stale client requests cannot submit protected bytes or stage an encrypted or mixed master on a plain host',async t=>{
  const {wrapMasterFrame}=await import('../src/master-archive/master-frame.js');
  const {fixture,connect,journal}=await setup(t);
  const worker=await connect(workerA.account),manager=await connect('manager');
  const job=await packet(worker,'held-child');
  const legacy=JSON.parse(await readFile(new URL('fixtures/inspection-archive-reference.v1.json',import.meta.url)));
  const bytes=Buffer.from(legacy.examples[1].wireBase64,'base64');
  const disguised=Buffer.from(bytes);disguised[11]=0;
  await assert.rejects(worker.submit({...job,binding:{...job.binding,mode:'encrypted',assignPlain:false}}),{status:403});
  for(const value of [bytes,disguised]){
    await assert.rejects(worker.submit({...job,body:new Blob([value]),digest:archiveDriveDigest(value)}),{status:422});
  }
  assert.equal(await worker.lookup(job.id),null);
  await manager.lease();
  const locked=wrapMasterFrame(new Blob([bytes]),'encrypted');
  const held={status:423,code:'archive-locked'};
  await assert.rejects(manager.stage('protected',locked),held);
  const mixed=Buffer.from(await readFile(new URL('fixtures/master-archive-mixed.v1.b64',import.meta.url),'utf8'),'base64');
  await assert.rejects(manager.stage('mixed',new Blob([mixed])),held);
  assert.equal(journal.head(scope),null);
  assert.equal(fixture.attempts.length,0);
});

test('an incompatible encrypted roster holds worker and manager API requests without a new destination',async t=>{
  const {fixture,connect}=await setup(t,{mode:'encrypted',recipients:{generation:1}});
  const worker=await connect(workerA.account),manager=await connect('manager');
  for(const operation of [worker.binding,manager.manager,manager.lease]){
    await assert.rejects(operation(),{status:423,code:'archive-locked'});
  }
  assert.equal(fixture.attempts.length,0);
});

test('a stale manager gets locked responses for prior protected child, committed master and staged bytes under a plain grant',async t=>{
  const {wrapMasterFrame}=await import('../src/master-archive/master-frame.js');
  const {fixture,connect,journal}=await setup(t);
  const worker=await connect(workerA.account),manager=await connect('manager');
  const current=await worker.binding();
  const prior={...current,mode:'encrypted',assignPlain:false,recipients:{generation:1}};
  const legacy=JSON.parse(await readFile(new URL('fixtures/inspection-archive-reference.v1.json',import.meta.url)));
  const cipher=Buffer.from(legacy.examples[1].wireBase64,'base64');
  const master=Buffer.from(await wrapMasterFrame(new Blob([cipher]),'encrypted').bytes());
  function retain(id,bytes,inbox=''){
    const target={driveId:profile.driveId,folderId:inbox?workerA.folderId:masterFolder};
    const object=archiveDriveObject({scope,id,inbox,target,digest:archiveDriveDigest(bytes),size:bytes.length,
      ...(inbox?{binding:prior,revision:'prior-revision',workflow:'inventory'}:{})});
    const fileId='archive-object-'+id;
    const row=journal.reserve(object,fileId,bytes);
    fixture.files.set(fileId,{bytes,metadata:{id:fileId,driveId:target.driveId,parents:[target.folderId],
      appProperties:{beamArchiveObject:object.tag},version:'1',size:String(bytes.length),trashed:false,mimeType:'application/octet-stream'}});
    journal.acknowledge(row);
    return row;
  }
  const original=retain('child',cipher,workerA.account),committed=retain('committed',master),staged=retain('staged',master);
  const lease=journal.lease(scope,'previous');
  journal.switchHead(scope,'previous',lease.generation,{record:{scope,id:committed.id,mode:'encrypted',
    generation:1,previous:null,master:committed.digest,cutoff:[[workerA.account,1]]}},'previous-commitment');
  const held={status:423,code:'archive-locked'};
  assert.equal((await manager.changes(workerA.account,0)).rows[0].binding.mode,'encrypted');
  assert.equal((await manager.head()).checkpoint.record.mode,'encrypted');
  await assert.rejects(manager.child(workerA.account,original.id),held);
  await assert.rejects(manager.master(committed.id),held);
  await assert.rejects(manager.staged(staged.id),held);
  await assert.rejects(manager.lease(),held);
  assert.deepEqual(fixture.downloads,[staged.fileId]);
  for(const row of [original,committed,staged]){
    assert.equal(archiveDriveDigest(fixture.files.get(row.fileId).bytes),row.digest);
    assert.equal(journal.object(scope,row.inbox,row.id).tag,row.tag);
  }
});
