import {protectedArchives} from '../../src/inspection-archive/frame.js';
import {expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {bech32} from '@scure/base';
import {identityToRecipient} from 'age-encryption';
import {cartonEvidenceWorkbook} from '../fixtures/carton-evidence-workbook.mjs';
import {chooseOutboundCarton,clickReceiptAction,enterScan,loadCartons,test} from './beam-fixture.mjs';

test('selected portable Outbound stays revision-consistent after a second-tab correction and cancels without a package',async({beam:page,context})=>{
 const workbook=cartonEvidenceWorkbook({quantity:162}),order='EVIDENCE-ORDER',carton='CARTON-1';
 const start=async tab=>{
  await loadCartons(tab,'Outbound',workbook);
  await chooseOutboundCarton(tab,order,carton);
 };
 await start(page);
 await page.locator('#cartonScanCase').click();
 const scan=page.locator('#cartonScan');
 for(let i=0;i<27;i++)await enterScan(scan,'CASE-0006');
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');

 const other=await context.newPage();
 try{
  // The two tabs share native IndexedDB. Only the reader-side response
  // between completed page 0 and page 1 transactions is delayed.
  await page.evaluate(async({order,carton})=>{
   const load=path=>import(new URL(path,document.baseURI));
   const [{createInspectionHistory},{createIndexedRecoveryStore},{defaultInspectionWorkspace},
    {createLocalArchiveExchange},{archiveRecipientFingerprint},{createInspectionFileCodec},{createHybridAgeSuite},
    {validatePortableOutbound}]=await Promise.all([
     load('platform/inspection-history.js'),load('platform/indexed-recovery.js'),
     load('platform/inspection-completion-record.js'),load('inspection-archive/local-exchange.js'),
     load('inspection-archive/audience.js'),load('inspection-archive/protected-file.js'),
     load('inspection-archive/age-suite.js'),load('inspection-archive/outbound.js'),
   ]);
   const native=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
   const repo=createInspectionHistory(defaultInspectionWorkspace,{store:native});
   const select=async()=> (await repo.list({effectiveOnly:true})).find(x=>x.kind==='outbound'&&x.group===order&&x.box===carton);
   const original=await select();
   if(!original)throw Error('Missing committed original inspection');
   // These public example identities never enter a real vault or
   // application storage.
   window.archiveFixture={native,repo,select,original,createInspectionHistory,defaultInspectionWorkspace,
    createLocalArchiveExchange,archiveRecipientFingerprint,createInspectionFileCodec,createHybridAgeSuite,validatePortableOutbound};
  },{order,carton});
  const publicKeys=await testKeys();
  const setup=await page.evaluate(async({reader,recovery,scope,protectedArchives})=>{
   const f=window.archiveFixture;
   f.exchange=f.createLocalArchiveExchange({origin:location.origin,canUse:()=>true});
   f.protectedArchives=protectedArchives;
   if(!protectedArchives)return null;
   f.scope=scope;
   f.reader=reader;
   return f.exchange.enroll({scope,generation:1,reader:reader.recipient,recovery:recovery.recipient,
    fingerprints:{reader:await f.archiveRecipientFingerprint(reader.recipient,{scope,generation:1,role:'reader'}),
     recovery:await f.archiveRecipientFingerprint(recovery.recipient,{scope,generation:1,role:'recovery'})}});
  },{...publicKeys,protectedArchives});
  if(protectedArchives)expect(setup.generation).toBe(1);

  const save=run=>page.evaluate(async run=>{
   const f=window.archiveFixture;
   f.readBarrier={run,reached:false,observedPages:[]};
   const ready=new Promise(resolve=>{f.readBarrier.resume=resolve;});
   f.cancel=new AbortController();
   const gated={...f.native,async transact(mode,fn){
    if(mode!=='readonly')throw Error('Archive attempted a write');
    const result=await f.native.transact(mode,fn);
    if(Array.isArray(result?.actions)){
     f.readBarrier.observedPages.push(result.actions[0]?.sequence);
     if(result.actions[0]?.sequence===1){
      f.readBarrier.reached=true;
      await ready;
     }
    }
    return result;
   }};
   const selected=f.createInspectionHistory(f.defaultInspectionWorkspace,{store:gated});
   try {
    const {file}=await f.exchange.save({mode:f.protectedArchives?'encrypted':'plain',prepare:options=>selected.portableOutboundSelection(f.original,options),
     stillSelected:()=>true,signal:f.cancel.signal});
    if(!f.protectedArchives){
     const {record}=await f.exchange.open({file:new Blob([file])});
     return {status:'opened',pages:f.readBarrier.observedPages,record};
    }
    const suite=f.createHybridAgeSuite({recipient:f.reader.recipient,withIdentity:use=>use(f.reader.identity)});
    const codec=f.createInspectionFileCodec({suite,validateProjection:f.validatePortableOutbound});
    const {record}=await codec.open(new Blob([file]),{scope:f.scope,generation:1,authorize:()=>true});
    return {status:'opened',pages:f.readBarrier.observedPages,record};
   }catch(error){
    return {status:error.name==='AbortError'?'canceled':error.code??error.name,pages:f.readBarrier.observedPages};
   }
  },run);
  const paused=run=>expect.poll(()=>page.evaluate(run=>{
   const barrier=window.archiveFixture.readBarrier;
   return barrier?.run===run&&barrier.reached===true;
  },run)).toBe(true);
  const discarded=save(1).catch(error=>({status:'test-error',message:error.message}));
  await paused(1);
  await page.evaluate(()=>{
   const f=window.archiveFixture;
   f.cancel.abort();f.readBarrier.resume();
  });
  expect(await discarded).toEqual({status:'canceled',pages:[1]});

  // Wait for the second tab to render the original before the raced read,
  // then make and finish its correction only after page 0 is fully read.
  await other.clock.setFixedTime(new Date('2026-04-20T02:31:00.000Z'));
  await other.goto('./');
  await start(other);
  const raced=save(2).catch(error=>({status:'test-error',message:error.message}));
  await paused(2);
  await clickReceiptAction(other,'#inventoryReinspect');
  const correction=other.locator('#beamActionConfirmation');
  await correction.getByRole('button',{name:'이전 스캔 이어서 수정'}).click();
  const recent=other.locator('#cartonHistory');
  await recent.getByRole('button',{name:/박스당 수량 수정/}).first().click();
  const units=recent.getByRole('textbox',{name:'박스당 수량'});
  await units.fill('5');
  await units.press('Enter');
  await expect(other.locator('#cartonCount')).toContainText('161 / 전체 예정 162 EA');
  await clickReceiptAction(other,'#cartonFinish');
  await expect(other.locator('#cartonFeedback')).toHaveText('실물 확인 완료 · 차이 처리 필요');
  const subsequent=await page.evaluate(async()=>{
   const f=window.archiveFixture,latest=await f.select();
   const result=await f.repo.portableOutboundSelection(latest);
   return {original:f.original.revision,latest:latest.revision,status:result.status,record:result.record};
  });
  expect(subsequent.latest).not.toBe(subsequent.original);
  expect(subsequent).toMatchObject({status:'ready',record:{parentRevisionIds:[subsequent.original],items:[
   [expect.any(String),expect.any(String),'Original jacket',162,161,''],
  ]}});
  expect(subsequent.record.actions).toHaveLength(28);
  expect(subsequent.record.actions[27]).toMatchObject({kind:'adjust',before:6,quantity:5});

  await page.evaluate(()=>window.archiveFixture.readBarrier.resume());
  const retained=await raced;
  // An explicitly selected historical record remains readable; do not
  // substitute a current summary or splice its action page into the old one.
  expect(retained).toMatchObject({status:'opened',pages:[1,26],record:{revisionId:subsequent.original,
   workId:subsequent.record.workId,parentRevisionIds:[],items:[[expect.any(String),expect.any(String),'Original jacket',162,162,'']]}});
  expect(retained.record.actions.map(action=>[action.sequence,action.quantity])).toEqual(
   Array.from({length:27},(_,index)=>[index+1,6]));
 }finally{
  await page.evaluate(()=>window.archiveFixture?.readBarrier?.resume()).catch(()=>{});
  await other.close();
 }
});

async function testKeys(){
 const example=role=>bech32.encodeFromBytes('AGE-SECRET-KEY-PQ-',
  createHash('sha256').update('Beam public wire conformance v1 / '+role).digest()).toUpperCase();
 const reader=example('reader'),recovery=example('recovery');
 return {scope:'2d9c8e79-8952-4dbf-945d-c80ef6e882b3',
  reader:{identity:reader,recipient:await identityToRecipient(reader)},
  recovery:{recipient:await identityToRecipient(recovery)}};
}
