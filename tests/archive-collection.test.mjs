import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createArchiveCollectionStore} from '../server/archive-collection-store.mjs';
import {createArchiveCollectionService} from '../server/archive-collection.mjs';
import {createArchiveCollectionClient} from '../src/master-archive/collection-client.js';
import {createArchiveCollection} from '../src/master-archive/collection.js';
import {verifyArchiveCheckpoint} from '../src/master-archive/publication.js';
import {hashBlob} from '../src/master-archive/master-frame.js';
import {archiveRecipientFingerprint} from '../src/inspection-archive/audience.js';
import {createHybridAgeSuite} from '../src/inspection-archive/age-suite.js';
import {createInspectionFileCodec} from '../src/inspection-archive/protected-file.js';
import {validatePortableInventory} from '../src/inspection-archive/inventory.js';
import {bech32} from '@scure/base';
import {identityToRecipient} from 'age-encryption';
import {exchange,fixtureBlobs,records,scope} from './fixtures/master-archive.mjs';

const canUse=()=>true;
const database=async t=>{
  const path=await mkdtemp(join(tmpdir(),'beam-synthetic-archive-'));
  t.after(()=>rm(path,{recursive:true}));
  return join(path,'archive.sqlite');
};

test('independent storage connections enforce writer expiry, replacement and exact predecessor',async t=>{
  const path=await database(t);
  const body=Buffer.from('candidate bytes');
  const master=createHash('sha256').update(body).digest('hex');
  let time=1000;
  const a=createArchiveCollectionStore(path,{now:()=>time,leaseMs:100}),b=createArchiveCollectionStore(path,{now:()=>time,leaseMs:100});
  t.after(()=>{a.close();b.close();});
  const make=(id,generation,previous)=>({record:{scope,id,generation,previous,master}});
  const writer=a.lease(scope,'session-A');
  assert.throws(()=>b.lease(scope,'session-B'),{message:'archive-writer-active'});
  a.stage(scope,'initial-A',body);b.stage(scope,'initial-B',body);
  assert.throws(()=>b.switchHead(scope,'session-B',writer.generation,make('initial-B',1,null),'first-B'),{message:'archive-writer-expired'});
  time+=101;
  const replacement=b.lease(scope,'session-B');
  assert.throws(()=>a.switchHead(scope,'session-A',writer.generation,make('initial-A',1,null),'first-A'),{message:'archive-writer-expired'});
  b.switchHead(scope,'session-B',replacement.generation,make('initial-B',1,null),'first-B');
  assert.throws(()=>a.switchHead(scope,'session-B',replacement.generation,make('initial-A',1,null),'first-A'),{message:'archive-head-conflict'});
  assert.equal(a.head(scope).commitment,'first-B');
  b.stage(scope,'next',body);
  a.switchHead(scope,'session-B',replacement.generation,make('next',2,{id:'initial-B',commitment:'first-B'}),'second');
  assert.equal(b.head(scope).commitment,'second');
  assert.equal(b.checkpoint(scope,'initial-B').commitment,'first-B');
  assert.deepEqual(Buffer.from(b.master(scope,'initial-B')),body);
});

function testJournal(){
  let pending=null,checkpoint=null,anchor=null;
  const pages=new Map(),cursors=new Map(),decisions=[];
  return {
    async cursor(inbox){return cursors.get(inbox)??0;},
    async page(inbox,_expected,next,records,{inventory}){
      const known=pages.get(inbox)??new Map();
      for(const row of records)known.set(row.sequence,row);
      pages.set(inbox,known);if(!inventory)cursors.set(inbox,next);return true;
    },
    async receipts(inbox){return [...(pages.get(inbox)?.values()??[])];},
    async checkpoint(){return checkpoint;},
    async checkpointVerified(value){checkpoint=value;return true;},
    async anchor(){return anchor;},
    async anchorPublication(value){anchor=value;return true;},
    async pending(){return pending;},
    async pendingPublication(value){pending=value;return true;},
    async decisions(){return decisions;},
    async decision(value){decisions.push(value);return true;},
  };
}

function clientFor({handle,context,before=()=>{},tap=(_route,response)=>response}){
  return createArchiveCollectionClient({organization:'example-organization',generation:context.generation,
    async fetch(url,options){
      const req=new Request(new URL(url,'https://archive.example.test'),options);
      const route=new URL(req.url).pathname.split('/').at(-1).slice(8);
      try{await before(route);return await tap(route,await handle(route,req,{...context,signal:req.signal}));}
      catch(error){
        if(!error.status)throw error;
        return Response.json({reason:error.message},{status:error.status});
      }
    }});
}

for(const mode of ['plain','encrypted'])test(mode+' collection reconciles missed pages, unavailable key, and a lost conditional-switch reply',async t=>{
  const path=await database(t),store=createArchiveCollectionStore(path);
  t.after(()=>store.close());
  const keys=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']),keyId='local-publisher';
  const writer={account:'manager',generation:'manager-session',assignment:{streams:[{account:'worker'}]}};
  const staff={account:'worker',generation:'worker-session',assignment:{profile:{fileId:'fixture'},
    worker:{account:'worker',folderId:'worker-folder',driveId:'example-drive'}}};
  for(const context of [staff,writer]){
    context.revalidate=async()=>context.assignment;
    context.readProfile=async()=>({fileId:'fixture',revision:'a'.repeat(64)});
  }
  let recipients=null,suite=null;
  if(mode==='encrypted'){
    const identity=role=>bech32.encodeFromBytes('AGE-SECRET-KEY-PQ-',
      createHash('sha256').update('Synthetic archive test '+role).digest()).toUpperCase();
    const reader=await identityToRecipient(identity('reader')),recovery=await identityToRecipient(identity('recovery'));
    recipients={reader,recovery,generation:1,fingerprints:{
      reader:await archiveRecipientFingerprint(reader,{scope,generation:1,role:'reader'}),
      recovery:await archiveRecipientFingerprint(recovery,{scope,generation:1,role:'recovery'}),
    }};
    suite=createHybridAgeSuite({readAudience:()=>recipients,recipient:reader,withIdentity:callback=>callback(identity('reader'))});
  }
  const binding={actor:'worker',assignPlain:mode==='plain',consent:1,destination:{driveId:'example-drive',folderId:'worker-folder',writer:'separate-writer'},
    inbox:'worker',mode,profile:{fileId:'fixture',revision:'a'.repeat(64)},projection:'beam-inspection-v1',recipients,scope,workflows:['inventory']};
  const manager={actor:'manager',scope,mode,inboxes:['worker'],keyId};
  const trustedKey=({keyId:id,scope:expected})=>id===keyId&&expected===scope?keys.publicKey:null;
  let revoked=false;
  const handle=createArchiveCollectionService({store,grantFor:({account})=>account==='worker'?binding:revoked?null:manager,trustedKey});
  const worker=clientFor({handle,context:staff});
  const record=(await records())[1];
  const codec=createInspectionFileCodec({validateProjection:validatePortableInventory,suite});
  const unlocked=mode==='plain'?exchange():{
    lock(){},audience:()=>({scope,generation:1}),
    async open({file}){return {...await codec.open(file,{mode,scope,generation:1,authorize:canUse,representation:true}),scope,generation:1};},
    async sealMaster({body}){return new Blob([await suite.seal(new Uint8Array(await body.arrayBuffer()))]);},
    async openMaster({body}){return {scope,generation:1,body:new Blob([await suite.open(body)])};},
  };
  const body=mode==='plain'?fixtureBlobs()[1]:new Blob([(await codec.seal(record,{mode,scope,generation:1,authorize:canUse})).file]);
  const packet={binding,id:'one',workflow:'inventory',revision:record.revisionId,digest:await hashBlob(body),body};
  assert.deepEqual(await worker.binding(),binding);
  assert.deepEqual(await worker.submit(packet),await worker.lookup('one'));
  assert.equal((await worker.submit(packet)).sequence,1);
  await assert.rejects(()=>worker.submit({...packet,binding:{...binding,consent:2}}),{message:'archive-assignment'});
  let missed=false,lost=false,interrupt='before',replayed=null;
  const client=clientFor({handle,context:writer,before(route){
    if(route==='stage'&&interrupt==='before'){interrupt='after';throw Error('stopped before upload');}
  },async tap(route,response){
    if(route==='stage'&&response.ok&&interrupt==='after'){interrupt=null;throw Error('upload reply lost');}
    if(route==='changes'&&!missed){missed=true;return Response.json({rows:[],latest:1,next:1});}
    if(route==='switch'&&response.ok&&!lost){lost=true;throw Error('lost switch reply');}
    if(route==='head'&&replayed)return Response.json(replayed);
    return response;
  }});
  await assert.rejects(()=>client.lookup('one'),{message:'archive-assignment'});
  const journal=testJournal(),grant=await client.manager();
  const start=key=>createArchiveCollection({client,journal,exchange:unlocked,canUse,trustedKey,grant,key});
  const current=start(mode==='encrypted'?new Blob(['test identity authorization']):undefined);
  if(mode==='encrypted'){
    const blocked=await start().refresh();
    assert.equal(blocked.master.accepted,0);
    assert.equal(blocked.changes[0].status,'locked');
  }
  assert.equal((await current.refresh()).master.units.inventory,2);
  await assert.rejects(()=>current.publish({signingKey:keys.privateKey}),{message:'stopped before upload'});
  const pending=await journal.pending(),candidate=pending.checkpoint.record.id;
  assert.equal(store.staged(scope,candidate),undefined);
  await assert.rejects(()=>current.publish(),{message:'upload reply lost'});
  assert.equal((await journal.pending()).checkpoint.record.id,candidate);
  assert.equal(await hashBlob(new Blob([store.staged(scope,candidate)])),pending.checkpoint.record.master);
  assert.equal(store.head(scope),null);
  const published=await current.publish();
  assert.equal(published.publication.id,candidate);
  assert.equal(published.publication.generation,1);
  assert.equal(published.master.units.inventory,2);
  assert.equal(missed,true);assert.equal(lost,true);
  const pointer=await client.head();
  assert.equal(await verifyArchiveCheckpoint(pointer.checkpoint,trustedKey),pointer.commitment);
  const invalid=structuredClone(pointer.checkpoint);
  invalid.record.cutoff[0][1]=0;
  await assert.rejects(()=>verifyArchiveCheckpoint(invalid,trustedKey),{code:'publication-signature'});
  const extracted=await current.extract({hash:packet.digest});
  assert.equal(await hashBlob(extracted.file),packet.digest);
  const readingKey=mode==='encrypted'?new Blob(['test identity authorization']):undefined;
  assert.equal((await start(readingKey).refresh()).master.accepted,1);
  await worker.submit({...packet,id:'two'});
  const second=await current.publish({signingKey:keys.privateKey});
  assert.equal(second.publication.generation,2);
  replayed=pointer; // Replayed G1 remains correctly signed.
  const cold=reference=>createArchiveCollection({client,journal:testJournal(),exchange:unlocked,canUse,trustedKey,
    grant,key:readingKey,checkpointReference:reference});
  const withoutAnchor=cold();
  for(let i=0;i<2;i++){
    const replay=await withoutAnchor.refresh();
    assert.equal(replay.publication.generation,1);
    assert.equal(replay.freshness,'unknown');
    assert.equal(replay.publicationReady,false);
  }
  await assert.rejects(()=>cold(second.publication).refresh(),{code:'publication-rollback'});
  replayed=null;
  const anchored=cold(second.publication);
  assert.equal((await anchored.refresh()).freshness,'verified');
  revoked=true;
  await assert.rejects(()=>anchored.refresh(),{code:'archive-binding-changed'});
  assert.equal(anchored.snapshot().master,undefined);
  assert.throws(()=>anchored.search(),{code:'locked'});
});


test('provider quota retains previously committed receipts and rejects retargeted writes',async t=>{
  const store=createArchiveCollectionStore(await database(t),{capacity:7});
  t.after(()=>store.close());
  const make=(id,body,binding={scope,inbox:'worker',actor:'worker'})=>({
    binding,id,revision:id,workflow:'inventory',digest:createHash('sha256').update(body).digest('hex'),body:Buffer.from(body),
  });
  const exact=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const first=make('saved','first');
  const receipt=store.submit(first,exact);
  assert.throws(()=>store.submit(make('next','too large'),exact),{message:'archive-storage-full'});
  assert.throws(()=>store.submit(make('saved','first',{...first.binding,consent:2}),exact),{message:'archive-delivery-conflict'});
  assert.deepEqual(store.receipt(scope,'worker','saved'),receipt);
  assert.equal(store.list(scope,'worker',0,25).latest,1);
});
