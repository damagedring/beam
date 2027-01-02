import {protectedArchives} from '../../src/inspection-archive/frame.js';
import {expect,test} from '@playwright/test';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createOrganizationDriveRouter} from '../../server/organization-drive.mjs';
import {createOrganizationDriveHost} from '../../server/organization-drive-host.mjs';
import {createArchiveCollectionService} from '../../server/archive-collection.mjs';
import {createArchiveCollectionStore} from '../../server/archive-collection-store.mjs';
import {createArchiveDriveJournal} from '../../server/archive-drive-journal.mjs';
import {publicationHead} from '../../src/master-archive/publication.js';
import {digest} from '../../server/organization-drive-provider.mjs';
import {archiveHostRoster,forwardArchiveHost,syntheticArchiveDrive} from '../fixtures/archive-drive.mjs';
import {organization,origin,config,profile,workerA,workerB,syntheticProvider} from '../fixtures/organization-drive.mjs';
import {scope} from '../fixtures/master-archive.mjs';
import {references} from '../fixtures/editor-workbook.mjs';
import {chooseInventoryScope,chooseOutboundCarton,clickReceiptAction,enterScan,goBeamHome,openCartons,closeScopeReceipt,leaveFinishedLauncher,openLegacyReturnsSearch} from './beam-fixture.mjs';
import {combinedWorkbook} from './reference-fixture.mjs';

const enabled=process.env.BEAM_ORGANIZATION_DRIVE==='1';
const prefix='/integrations/organization-drive/';
const entry=origin+'/beam/?organization='+organization;
const keyId='synthetic-warehouse-publisher';
const barcode='0001234567890';
const columns={receipt:'Location',id:'Carton ID',sku:'SKU',name:'Product Name',brand:'Brand',qty:'Quantity'};
const catalog={kind:'sku',name:'SKU Master',columns:{sku:'SKU',barcode:'Product Barcode',name:'Product Name'},
  rows:[['SKU-1',barcode,'Synthetic garment']]};
const planned=[['LOC-A',12],['LOC-B',3],['LOC-C',4]];
const workbook=(explicit=false)=>({...references([catalog,{
  name:'Inventory Carton',columns:explicit?{...columns,barcode:'Barcode'}:columns,
  rows:planned.map(([location,qty])=>[location,'BOX-1','SKU-1','Synthetic garment','Fixture',qty,
    ...(explicit?['000777']:[])]),
}])[1],name:explicit?'synthetic-barcode-change.xlsx':'synthetic-sku-shift.xlsx'});
const profileText=JSON.stringify({version:1,active:'warehouse',profiles:{warehouse:{name:'Synthetic archive profile',paste:{},file:{
  sku:{version:1,kind:'sku',sheetName:catalog.name,signature:Object.values(catalog.columns),headerNames:catalog.columns},
},
  cartonMappings:{inventory:{sheet:'Inventory Carton',headers:columns}},
}}});
const grant=(worker,mode,recipients)=>({
  actor:worker.account,inbox:worker.account,scope,mode,assignPlain:mode==='plain',consent:1,projection:'beam-inspection-v1',recipients,
  profile:{fileId:profile.fileId,revision:digest(profileText)},workflows:['inventory'],
  destination:{driveId:worker.driveId,folderId:worker.folderId,writer:'synthetic-inbox-service'},
});

async function syntheticBrowser(browser,actor,router,onResponse=(_url,response)=>response,{defer=false}={}){
  const context=await browser.newContext({serviceWorkers:'block',locale:'ko-KR'});
  const outside=[],page=await context.newPage();
  const navigate=url=>'<script>location.replace('+JSON.stringify(url)+')</script>';
  await context.route('**/*',async route=>{
    const source=route.request(),url=new URL(source.url());
    if(url.origin==='https://accounts.google.com'){
      const callback=new URL(url.searchParams.get('redirect_uri'));
      callback.searchParams.set('state',url.searchParams.get('state'));
      callback.searchParams.set('code',actor);
      return route.fulfill({contentType:'text/html',body:navigate(callback.href)});
    }
    if(url.origin!==origin){outside.push(url.origin);return route.abort();}
    if(url.pathname.startsWith(prefix)){
      const body=source.postDataBuffer(),headers=await source.allHeaders();
      const supplied=new Request(url,{method:source.method(),headers,...(body?{body}:{})});
      const response=await onResponse(url,await router(supplied),source);
      if(!response)return route.abort();
      const output=Object.fromEntries(response.headers),cookies=response.headers.getSetCookie();
      if(cookies.length)output['set-cookie']=cookies.join('\n');
      if(response.status===303)return route.fulfill({contentType:'text/html',headers:output,body:navigate(output.location)});
      return route.fulfill({status:response.status,headers:output,body:Buffer.from(await response.arrayBuffer())});
    }
    const path=url.pathname.slice('/beam/'.length)+(url.pathname.endsWith('/')?'index.html':'');
    if(!url.pathname.startsWith('/beam/')||!/^[a-z0-9_/-]+\.[a-z0-9]+$/i.test(path))return route.abort();
    const data=await readFile(new URL('../../dist/'+path,import.meta.url)).catch(()=>null);
    const type={js:'text/javascript',html:'text/html',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml',json:'application/json'};
    return route.fulfill(data?{body:data,contentType:type[path.split('.').at(-1)]??'application/octet-stream'}:{status:404});
  });
  const connect=async()=>{
    await page.goto(entry);
    await page.locator('#organizationDriveConnect button').click();
    await expect(page.locator('[data-reference-kind=profile] strong')).toHaveText('Synthetic archive profile');
  };
  if(!defer)await connect();
  return {context,page,outside,connect};
}
async function prepareInventory(page){
  const chooser=page.waitForEvent('filechooser');
  await page.locator('#dataDialog').getByRole('button',{name:'RAW 불러오기',exact:true}).click();
  await (await chooser).setFiles(workbook());
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  if(!await page.locator('#beamHome').isVisible())await goBeamHome(page);
  await openCartons(page,'Inventory');
  await expect(page.locator('#cartonQuery')).toBeEnabled();
  await expect(page.locator('#cartonImportDialog')).toBeHidden();
}
async function scans(page,count,samples=[]){
  for(let i=0;i<count;i++){
    const at=performance.now();
    await enterScan(page.locator('#cartonScan'),barcode);
    samples.push(performance.now()-at);
  }
}
async function durableDraft(page){
  return page.evaluate(async()=>{
    const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
    const db=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
    return db.transact('readonly',(rows,finish)=>{
      const query=rows.getAll();
      query.onsuccess=()=>finish(query.result.some(row=>row.kind==='inventory-checkpoint'&&
        JSON.parse(row.key)[4]==='LOC-C'&&row.events?.length===2&&typeof row.recoveryBinding==='string'));
    });
  });
}
async function pendingArchiveBytes(page){
  return page.evaluate(async()=>{
    const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
    return createIndexedRecoveryStore(undefined,'beam-inspection-completions').transact('readonly',(rows,finish)=>{
      const query=rows.getAll();
      query.onsuccess=()=>finish(query.result.filter(row=>row.route?.provider==='archive-inbox').reduce(
        (bytes,row)=>bytes+row.bytes,0));
    });
  });
}
async function reconnectDraft(page){
  await page.locator('#dataClose').click();
  await page.locator('#beamUnfinishedWork').click();
  const selected=page.locator('#beamUnfinishedDialog li').filter({hasText:'LOC-C'});
  await expect(selected).toContainText('스캔 2건');
  const choice=page.waitForEvent('filechooser');
  await selected.getByRole('button',{name:'기준 자료 연결',exact:true}).click();
  await (await choice).setFiles(workbook());
  await expect(page.locator('#cartonInspectionTitle')).toHaveText('LOC-C');
  await expect(page.locator('#cartonCount')).toContainText('2 / 4');
}
async function finish(page,location,count){
  await chooseInventoryScope(page,location);
  await scans(page,count);
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonScan')).toBeDisabled();
}
async function provisionReadingKey({context,page},role){
  await page.goto(origin+'/beam/archive-reader/');
  const cdp=await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',ctap2Version:'ctap2_1',
    transport:role==='recovery'?'usb':'internal',hasPrf:true,hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await page.locator('#portableReaderSettings').click();
  const modal=page.locator('dialog[aria-labelledby=beamPortableTitle]');
  await modal.getByLabel('보관 작업공간 코드').fill(scope);
  await modal.getByRole('combobox',{name:'만들 키'}).selectOption(role);
  await modal.getByRole('button',{name:'이 기기에서 키 만들기'}).click();
  const publicKey=modal.getByLabel('공개 열람 정보',{exact:true});
  await expect(publicKey).toBeVisible();
  const recipient=await publicKey.inputValue();
  const fingerprint=await modal.getByLabel('다른 경로로 확인할 지문').inputValue();
  const downloading=page.waitForEvent('download',{timeout:10_000});
  await modal.getByRole('button',{name:'보호된 키 파일 저장'}).click();
  const bytes=await readFile(await (await downloading).path());
  const result={recipient,fingerprint,bytes};
  await page.goto('about:blank');
  return result;
}

async function trustManager(page,keys,{recipients=null,reading=null,checkpoint=null}={}){
  const json=(name,value)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  await page.locator('#organizationArchiveTrust').setInputFiles(json('trusted-archive.json',{
    scope,keyId,recipients,checkpoint,verificationKey:await crypto.subtle.exportKey('jwk',keys.publicKey),
  }));
  if(reading)await page.locator('#organizationArchiveReaderKey').setInputFiles({
    name:'synthetic-reading.beam-key',mimeType:'application/octet-stream',buffer:Buffer.from(reading.bytes),
  });
  await page.locator('#organizationArchiveSigningKey').setInputFiles(json('signing-key.json',
    await crypto.subtle.exportKey('jwk',keys.privateKey)));
}

for(const scheme of protectedArchives?['plain','encrypted']:['plain','plain-owner'])test(scheme+' configured archive catches up two workers and publishes verified Inventory corrections after restart',async({browser},info)=>{
  test.skip(!enabled,'Configured organization build required');
  const mode=scheme==='plain-owner'?'plain':scheme;
  test.setTimeout(120_000);
  const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  await mkdir(info.outputDir,{recursive:true});
  await test.step('Returns correction on an assigned '+(scheme==='plain'?'Shared Drive':'My Drive')+' folder',
    ()=>verifyReturnsCorrection(browser,info,scheme==='plain'?undefined:'assigned-owner'));
  const ownerId=scheme==='plain-owner'?'assigned-owner':undefined;
  const fixture=syntheticArchiveDrive(profileText,{ownerId});
  let time=Date.parse('2026-12-28T00:00:00Z'),lostWorkerReply=false,lostSwitchReply=false,pendingBytes=0;
  const archiveDbPath=info.outputPath('provider.sqlite');
  const store=createArchiveDriveJournal(archiveDbPath,{now:()=>time});
  const manager={actor:'manager',scope,mode,keyId,inboxes:[workerA.account,workerB.account]};
  const contexts=[];
  let router=()=>Response.json({reason:'expired'},{status:401});
  let overlapping=null,server;
  const respondAsManager=async(url,response)=>{
    if(url.pathname.endsWith('archive-switch')&&response.ok&&!lostSwitchReply){lostSwitchReply=true;return null;}
    if(url.pathname.endsWith('archive-child')&&overlapping&&!overlapping.seen){
      overlapping.seen=true;overlapping.started.resolve();
      await overlapping.release.promise;
    }
    return response;
  };
  try{
    const m=await syntheticBrowser(browser,manager.actor,req=>router(req),respondAsManager,{defer:true});
    const clean=await syntheticBrowser(browser,manager.actor,req=>router(req),undefined,{defer:true});
    contexts.push(m.context,clean.context);
    const [reading,recovery]=mode==='encrypted'?
      [await provisionReadingKey(m,'reader'),await provisionReadingKey(clean,'recovery')]:[null,null];
    const recipients=reading?{generation:1,reader:reading.recipient,recovery:recovery.recipient,
      fingerprints:{reader:reading.fingerprint,recovery:recovery.fingerprint}}:null;
    const {kty,crv,x}=await crypto.subtle.exportKey('jwk',keys.publicKey);
    const rosterPath=info.outputPath('roster.json');
    const roster=archiveHostRoster(profileText,{scope,mode,keyId,ownerId,recipients,verificationKey:{kty,crv,x}});
    roster.members.find(member=>member.account===workerA.account).manages=[];
    await writeFile(rosterPath,JSON.stringify(roster));
    server=await createOrganizationDriveHost({...config,rosterPath,archiveDbPath,getArchiveWriterToken:fixture.writerToken,
      request:fixture.request,now:()=>time});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    router=req=>forwardArchiveHost(server,req);
    const before=[],during=[];
    let dualRoleObserved=false;
    const a=await syntheticBrowser(browser,workerA.account,router,async(url,response)=>{
      if(url.pathname.endsWith("/session")&&response.ok){
        const session=await response.clone().json();
        dualRoleObserved=session.manager===true&&!!session.destination;
      }
      if(url.pathname.endsWith('archive-submit')&&response.ok&&!lostWorkerReply){
        pendingBytes=await pendingArchiveBytes(a.page);
        lostWorkerReply=true;
        return null;
      }
      return response;
    });
    contexts.push(a.context);
    const b=await syntheticBrowser(browser,workerB.account,router);
    contexts.push(b.context);
    await prepareInventory(a.page);await prepareInventory(b.page);
    expect(dualRoleObserved).toBe(true);
    await a.page.locator('#cartonFile').setInputFiles(workbook(true));
    await expect(a.page.locator('#beamNoticeStrip')).toContainText('조직 프로필과 자료 열이 일치하지 않아요');
    await expect(a.page.locator('#cartonQuery')).toBeEnabled();
    expect(fixture.attempts).toHaveLength(0);
    fixture.faults.loseUpload=true;
    await finish(a.page,'LOC-A',12);
    await finish(b.page,'LOC-B',3);
    await leaveFinishedLauncher(b.page,{receipt:'LOC-B'});
    await chooseInventoryScope(b.page,'LOC-C');
    await scans(b.page,2,before);
    await expect(b.page.locator('#cartonCount')).toContainText('2 / 4');
    await expect.poll(()=>durableDraft(b.page)).toBe(true);
    await expect.poll(()=>store.list(scope,workerA.account,0,25).latest).toBe(1);
    await expect.poll(()=>store.list(scope,workerB.account,0,25).latest).toBe(1);
    expect(lostWorkerReply).toBe(true);
    expect(fixture.faults.loseUpload).toBe(false);
    expect(fixture.attempts).toHaveLength(2);
    await expect(a.page.locator("#organizationArchiveManager")).toBeHidden();
    await b.page.reload();
    await expect(b.page.locator('#dataDialog')).toBeVisible();
    expect(store.list(scope,workerB.account,0,25).latest).toBe(1);
    time+=3*86_400_000;
    const local=await b.context.newPage();
    await local.goto(origin+'/beam/');
    await local.locator('#beamUnfinishedWork').click();
    await expect(local.locator('#beamUnfinishedDialog')).toBeVisible();
    await expect(local.locator('#beamUnfinishedDialog li').filter({hasText:'LOC-C'})).toHaveCount(0);
    await local.close();
    await m.connect();
    const status=m.page.locator('#organizationArchiveManagerStatus');
    await trustManager(m.page,keys,{recipients,reading});
    await expect(status).toContainText('검수 2건');
    await expect(status).toContainText('inventory 15');
    await m.page.locator('#organizationArchivePublish').click();
    await expect(status).toContainText('검증된 발행 1');
    expect(lostSwitchReply).toBe(true);
    const old=store.head(scope);
    expect(old.checkpoint.record.cutoff).toEqual([[workerA.account,1],[workerB.account,1]]);

    for(const client of [a,b]){
      await client.page.reload();
      const connect=client.page.locator('#organizationDriveConnect button');
      await expect(connect).toBeVisible();
      await connect.click();
      await expect(client.page.locator('[data-reference-kind=profile] strong')).toHaveText('Synthetic archive profile');
      if(client===a)await prepareInventory(client.page);
      else await reconnectDraft(client.page);
    }
    await chooseInventoryScope(a.page,'LOC-A');
    await clickReceiptAction(a.page,'#inventoryReinspect');
    await a.page.locator('#beamActionConfirmation').getByRole('button',{name:'이전 스캔 이어서 수정'}).click();
    await closeScopeReceipt(a.page,'inventory');
    for(let i=0;i<6;i++)await a.page.locator('#cartonUndo').click();
    await clickReceiptAction(a.page,'#cartonFinish');
    await expect.poll(()=>store.list(scope,workerA.account,0,25).latest).toBe(2);
    await expect(b.page.locator('#cartonCount')).toContainText('2 / 4');
    overlapping={started:Promise.withResolvers(),release:Promise.withResolvers(),seen:false};
    const managerRuntime=await m.context.newCDPSession(m.page);
    const heapBefore=await managerRuntime.send('Runtime.getHeapUsage');
    const started=performance.now();
    await m.page.locator('#organizationArchiveCollect').click();
    let heapDuring;
    try{
      await expect.poll(()=>overlapping.seen).toBe(true);
      heapDuring=await managerRuntime.send('Runtime.getHeapUsage');
      await scans(b.page,2,during);
    }finally{overlapping.release.resolve();}
    await expect(status).toContainText('검토 대기 1건');
    const catchupMs=performance.now()-started;
    const correction=m.page.locator('#organizationArchiveResults').getByText(/LOC-A/).first();
    await correction.click();
    const review=m.page.locator('#organizationArchiveResults details[open]');
    await review.getByLabel('검토 사유').fill('Synthetic correction to six observed units');
    await review.getByRole('button',{name:'이 결과 채택 6'}).click();
    await expect(status).toContainText('inventory 9');
    await expect.poll(()=>store.list(scope,workerB.account,0,25).latest).toBe(1);

    await expect(b.page.locator('#cartonCount')).toContainText('4 / 4');
    await clickReceiptAction(b.page,'#cartonFinish');
    await expect.poll(()=>store.list(scope,workerB.account,0,25).latest).toBe(2);
    await m.page.locator('#organizationArchiveCollect').click();
    await expect(status).toContainText('inventory 13');
    await m.page.locator('#organizationArchivePublish').click();
    await expect(status).toContainText('검증된 발행 2');
    await m.page.reload();
    if(reading)await m.page.locator('#organizationArchiveReaderKey').setInputFiles({
      name:'synthetic-reading.beam-key',mimeType:'application/octet-stream',buffer:Buffer.from(reading.bytes),
    });
    await expect(status).toContainText('inventory 13');
    await expect(status).toContainText('검증된 발행 2');
    await clean.connect();
    const handoff=store.head(scope);
    await trustManager(clean.page,keys,{recipients,reading:recovery,
      checkpoint:publicationHead(handoff.checkpoint.record,handoff.commitment)});
    await expect(clean.page.locator('#organizationArchiveManagerStatus')).toContainText('inventory 13');
    await expect(clean.page.locator('#organizationArchiveManagerStatus')).toContainText('검증된 발행 2');
    await expect(clean.page.locator('#organizationArchiveManagerStatus')).not.toContainText('최신 발행 여부 미확인');
    await clean.page.locator('#organizationArchiveResults').getByText(/LOC-A/).first().click();
    const originals=clean.page.locator('#organizationArchiveResults details[open] button').filter({hasText:'원본 저장'});
    await expect(originals).toHaveCount(2);
    const extracted=[];
    for(let i=0;i<2;i++){
      const download=clean.page.waitForEvent('download',{timeout:10_000});
      await originals.nth(i).click({timeout:10_000});
      extracted.push(await readFile(await (await download).path()));
    }
    const workerAReceipts=store.list(scope,workerA.account,0,25).rows;
    expect(extracted.map(digest).sort()).toEqual(workerAReceipts.map(row=>row.digest).sort());
    const original=extracted.find(bytes=>digest(bytes)===workerAReceipts[0].digest);
    await clean.page.goto(origin+'/beam/archive-reader/');
    await clean.page.locator('#portableReaderOpen').click();
    const s2=clean.page.locator('dialog[aria-labelledby=beamPortableTitle]');
    const binary=(name,buffer)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(buffer)});
    await s2.getByLabel('검수 파일 (.beam)',{exact:true}).setInputFiles(binary('worker-a-original.beam',original));
    if(recovery)await s2.getByLabel('보호된 키 파일 (.beam-key)',{exact:true}).setInputFiles(binary('recovery.beam-key',recovery.bytes));
    await s2.getByRole('button',{name:recovery?'잠금 해제하고 보기':'검증하고 보기',exact:true}).click();
    await expect(s2.locator('article')).toContainText('LOC-A · Location 전체');
    await expect(s2.locator('article')).toContainText('12 / 12 EA');
    const head=store.head(scope);
    expect(head.checkpoint.record.previous.commitment).toBe(old.commitment);
    const initialObject=store.object(scope,'',old.checkpoint.record.id);
    const currentObject=store.object(scope,'',head.checkpoint.record.id);
    expect(fixture.downloads).toContain(currentObject.fileId);
    expect(fixture.attempts).toHaveLength(6);
    await info.attach('synthetic-shift-measurements',{
      contentType:'application/json',body:JSON.stringify({mode,beforeScanCommandMs:before,duringCollectionScanCommandMs:during,
        catchupMs,pendingBytesAtLostReceipt:pendingBytes,managerHeapBefore:heapBefore,managerHeapDuring:heapDuring,
        currentMasterBytes:fixture.files.get(currentObject.fileId).bytes.length,
        firstMasterBytes:fixture.files.get(initialObject.fileId).bytes.length,
        receivedChildBytes:[...workerAReceipts,...store.list(scope,workerB.account,0,25).rows].map(row=>row.size)}),
    });
    expect([a,b,m,clean].flatMap(client=>client.outside)).toEqual([]);
  }finally{
    await Promise.all(contexts.map(context=>context.close()));
    if(server)await new Promise(resolve=>server.close(resolve));
    store.close();
  }
});

test('configured Outbound exposes a saved carton only under its verified binding and reconnects the exact workbook',async({browser},info)=>{
  test.skip(!enabled,'Configured organization build required');
  const headers={receipt:'Order ID',id:'Carton Label ID',barcode:'Product Barcode',sku:'SKU',
    name:'Product Name',qty:'Picked Units',store:'Destination Store',verificationUnit:'Verification Unit',
    unitsPerCase:'Units per Case',caseBarcode:'Case Barcode'};
  const profileBody=JSON.stringify({version:1,active:'warehouse',profiles:{warehouse:{name:'Synthetic archive profile',paste:{},file:{},
    cartonMappings:{outbound:{sheet:'Outbound Carton',headers}},
  }}});
  const picking=combinedWorkbook({pickingName:'Outbound Carton',picking:[
    Object.values(headers),
    ['OUT-SCOPE','BOX-SCOPE',barcode,'SKU-1','Synthetic garment','12','Fixture','CASE','6','CASE-SIX'],
  ]});
  const fixture=syntheticProvider(profileBody);
  fixture.allowWrites();
  await mkdir(info.outputDir,{recursive:true});
  const store=createArchiveCollectionStore(info.outputPath('outbound-recovery.sqlite'));
  const routeGrant={...grant(workerA,'plain',null),workflows:['outbound'],
    profile:{fileId:profile.fileId,revision:digest(profileBody)}};
  const archiveCollection=createArchiveCollectionService({
    store,grantFor:({account})=>account===workerA.account?routeGrant:null,
  });
  const router=createOrganizationDriveRouter({...config,...fixture,archiveCollection});
  const worker=await syntheticBrowser(browser,workerA.account,router);
  const {page}=worker;
  try{
    await page.locator('#dataClose').click();
    await openCartons(page,'Outbound');
    await page.locator('#cartonFile').setInputFiles(picking);
    await expect(page.locator('#beamNoticeAnnounce')).toHaveText('검수 기준 연결 완료');
    await chooseOutboundCarton(page,'OUT-SCOPE','BOX-SCOPE');
    await page.locator('#cartonScanCase').click();
    await enterScan(page.locator('#cartonScan'),'CASE-SIX');
    await expect.poll(()=>page.evaluate(async()=>{
      const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
      return createIndexedRecoveryStore(undefined,'beam-outbound-drafts').hasDraft(row=>row.order==='OUT-SCOPE'&&
        row.events?.length===1&&typeof row.recoveryBinding==='string');
    })).toBe(true);
    const local=await worker.context.newPage();
    await local.goto(origin+'/beam/');
    await local.locator('#beamUnfinishedWork').click();
    await expect(local.locator('#beamUnfinishedStatus')).toHaveText('미완료 작업 없음');
    await expect(local.locator('#beamUnfinishedDialog li').filter({hasText:'BOX-SCOPE'})).toHaveCount(0);
    await local.close();
    await page.reload();
    await expect(page.locator('[data-reference-kind=profile] strong')).toHaveText('Synthetic archive profile');
    await page.locator('#dataClose').click();
    await page.locator('#beamUnfinishedWork').click();
    const row=page.locator('#beamUnfinishedDialog li').filter({hasText:'BOX-SCOPE'});
    await expect(row).toContainText('OUT-SCOPE');
    await expect(row.getByRole('button',{name:'작업 사본 저장'})).toHaveCount(0);
    const choice=page.waitForEvent('filechooser');
    await row.getByRole('button',{name:'기준 자료 연결',exact:true}).click();
    await (await choice).setFiles(picking);
    await expect(page.locator('#cartonCurrent')).toHaveText('BOX-SCOPE');
    await expect(page.locator('#cartonScanCase')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#cartonLastDetail')).toContainText('FULL +6 EA');
    expect(store.list(scope,workerA.account,0,25).latest).toBe(0);
    await clickReceiptAction(page,'#cartonFinish');
    await expect.poll(()=>store.list(scope,workerA.account,0,25).latest).toBe(1);
    expect(worker.outside).toEqual([]);
  }finally{
    await worker.context.close();
    store.close();
  }
});

for(const denial of [403,404])test('connected ASN retains its open predecessor and drains independent summaries on inbox '+denial,async({browser},info)=>{
  test.skip(!enabled,'Configured organization build required');
  await verifyReturnsCorrection(browser,info,undefined,denial);
});

test('connected ASN requires exact explicit retry after session replacement and a late ACK',async({browser},info)=>{
  test.skip(!enabled,'Configured organization build required');
  await verifyReturnsCorrection(browser,info,undefined,'replace');
});

async function checkActiveJournal(page,inspect,originalAt){
  const expiry=Date.parse(originalAt)+30*86400000;
  await page.clock.setFixedTime(expiry-86400000);
  await page.evaluate(async expiry=>{
    const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
    const {createInspectionCompletionStore}=await import('./platform/inspection-completions.js');
    const {activeReturnJournals}=await import('./features/returns/reinspection-storage.js');
    const db=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
    window.sweep=now=>createInspectionCompletionStore({store:db,now:()=>now,activeReturnJournals}).prune();
    await db.transact('readwrite',(records,done)=>{
      const all=records.getAll();
      all.onsuccess=()=>{
        const proof=all.result.find(row=>row.archiveAck);
        records.add({...proof,key:JSON.stringify(['return-proof','inactive']),revision:'inactive'});
        done(true);
      };
    });
    await window.sweep(expiry-86400000);
    // Queue a competing sweep while the transaction opening the draft owns the store.
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,...args){
      if(value.kind==='returns-recovery'&&value.correction){
        IDBObjectStore.prototype.put=put;
        window.swept=window.sweep(expiry);
      }
      return put.call(this,value,...args);
    };
  },expiry);
  expect((await inspect()).filter(row=>row.packed)).toHaveLength(2);
  await clickReceiptAction(page,'#returnRecheck');
  await page.locator('#returnRecheckStart').click();
  await expect(page.locator('#returnCorrectionTotal')).toHaveText('3 EA');
  expect(await page.evaluate(async()=>{await window.swept;return !!window.swept;})).toBe(true);
  await page.locator('#undo').click();
  await expect(page.locator('#returnCorrectionTotal')).toHaveText('2 EA');
  await page.clock.setFixedTime(expiry);
  await page.evaluate(now=>window.sweep(now),expiry);
  const checks=await page.evaluate(async()=>{
    const {linkedParent}=await import('./features/returns/reinspection-storage.js');
    const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
    const db=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
    const rows=await db.transact('readonly',(records,done)=>{
      const request=records.getAll();
      request.onsuccess=()=>done(request.result);
    });
    const owner=rows.find(row=>row.correction), entry=rows.find(row=>row.lineage);
    const proof=rows.find(row=>row.packed), head=rows.find(row=>row.kind==='return-completion-journal'&&row.proofKey);
    const inactive={...entry,lineage:{...entry.lineage,draft:null}};
    return {
      live:linkedParent(owner,entry,head,proof),
      expiredOpen:linkedParent({...owner,correction:null},inactive,head,proof),
      stale:linkedParent({...owner,correction:{...owner.correction,revision:0}},entry,head,proof),
      wrongKey:linkedParent({...owner,key:'other'},entry,head,proof),
      wrongKind:linkedParent(owner,entry,head,{...proof,kind:'other'}),
      changedAck:linkedParent(owner,entry,head,{...proof,summaryAck:{...proof.summaryAck,confirmedAt:1}}),
      changedReceipt:linkedParent(owner,entry,head,{...proof,archiveAck:{...proof.archiveAck,receivedAt:'2025-01-01T00:00:00.000Z'}}),
    };
  });
  expect(checks).toEqual({live:true,expiredOpen:false,stale:false,wrongKey:false,wrongKind:false,changedAck:false,changedReceipt:false});
  const live=await inspect();
  expect(live.filter(row=>row.packed)).toHaveLength(1);
  expect(live.find(row=>row.packed).key).toBe(live.find(row=>row.lineage).proofKey);
  await page.reload();
  await expect(page.locator('[data-reference-kind=profile] strong')).toHaveText('Synthetic archive profile');
  await page.locator('#dataClose').click();
  await page.locator('#beamRecoverDraft').click();
  await expect(page.locator('#returnCorrectionTotal')).toHaveText('2 EA');
}

async function queueBehindParent(page,originalAt){
  return page.evaluate(async originalAt=>{
    const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
    const {createInspectionCompletionStore}=await import('./platform/inspection-completions.js');
    const {activeReturnJournals}=await import('./features/returns/reinspection-storage.js');
    const {completionDelivery,writeCompletionDeliveries}=await import('./platform/completion-deliveries.js');
    const db=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
    await createInspectionCompletionStore({store:db,now:()=>Date.parse(originalAt)+30*86400000,activeReturnJournals}).prune();
    return db.transact('readwrite',(records,done)=>{
      const all=records.getAll();
      all.onsuccess=()=>{
        const parent=all.result.find(row=>row.route?.provider==='organization-drive');
        const event=JSON.parse(parent.text);
        const enqueue=(runId,previousRevision)=>{
          const id=crypto.randomUUID();
          return completionDelivery(parent.route,{...parent.owner,revision:id,runId},event.at,
            JSON.stringify({...event,id,runId,previousRevision}));
        };
        const child=enqueue(event.runId,event.id),independent=enqueue('independent',null);
        writeCompletionDeliveries(records,[child,independent],ok=>done(ok&&{parent,child,independent}));
      };
    });
  },originalAt);
}

async function verifyReturnsCorrection(browser,info,ownerId,scenario='standard'){
  const columns={receipt:'Intake ID',external:'Public Ref',returnChannel:'Segment',returnTracking:'Waybill',
    barcode:'Item barcode',sku:'Item code',name:'Item title',qty:'Units planned',seller:'Shop'};
  const codes=['0012345678901','0012345678902'];
  const [profileFile,raw]=references([{kind:'raw',name:'Fictional Returns',columns,
    rows:codes.map((code,i)=>['ASN-1','REF-1','WHOLE','0011-2233-4455',code,'SKU-'+i,'Item '+i,i+1,'Fixture'])}]);
  const document=JSON.parse(profileFile.buffer);
  document.profiles.fixture.name='Synthetic archive profile';
  document.profiles.fixture.file.raw.returnChannelValues={b2b:['WHOLE'],b2c:['HOME'],exact:true};
  const text=JSON.stringify(document);
  const fixture=syntheticProvider(text,[workerA],{ownerId});
  fixture.allowWrites();
  const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const store=createArchiveCollectionStore(info.outputPath('asn-'+(ownerId??'shared')+'.sqlite'));
  const workerGrant={...grant(workerA,'plain',null),workflows:['returns'],profile:{fileId:profile.fileId,revision:digest(text)}};
  if(ownerId){
    delete workerGrant.destination.driveId;
    workerGrant.destination.ownerId=ownerId;
  }
  const manager={actor:'manager',scope,mode:'plain',keyId,inboxes:[workerA.account]};
  let withheld=false;
  const inboxDenials=[];
  const grantForWorker=()=>withheld?(scenario===403?{...workerGrant,inbox:'wrong-inbox'}:null):workerGrant;
  const archiveCollection=createArchiveCollectionService({store,
    grantFor:({account})=>account===workerA.account?grantForWorker():account==='manager'?manager:null,
    trustedKey:value=>value.scope===scope&&value.keyId===keyId?keys.publicKey:null});
  const router=createOrganizationDriveRouter({...config,...fixture,archiveCollection});
  let lose=false,offline=false;
  const serve=req=>offline&&/\/(publish|archive-lookup|archive-submit)$/.test(new URL(req.url).pathname)
    ?Response.json({reason:'offline'},{status:503}):router(req);
  const late=Promise.withResolvers();
  const attempts=[];
  const worker=await syntheticBrowser(browser,workerA.account,serve,async(url,response)=>{
    if(url.pathname.endsWith('/archive-binding')&&!response.ok)inboxDenials.push(response.status);
    if(url.pathname.endsWith('/publish')&&response.ok){
      attempts.push((await response.clone().json()).id);
      if(scenario==='replace')await late.promise;
    }
    if(lose&&url.pathname.endsWith('archive-submit')&&response.ok){lose=false;return null;}
    return response;
  });
  const {page}=worker;
  const rows=()=>store.list(scope,workerA.account,0,25).rows;
  const published=()=>fixture.rows(workerA);
  const inspect=()=>page.evaluate(async()=>{
    const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
    return createIndexedRecoveryStore(undefined,'beam-inspection-completions').transact('readonly',(records,finish)=>{
      const request=records.getAll();
      request.onsuccess=()=>finish(request.result.filter(row=>row.lineage||row.proofKey||row.packed));
    });
  });
  let m;
  try{
    await page.setViewportSize(ownerId?{width:1440,height:900}:{width:390,height:844});
    if(ownerId)await page.emulateMedia({colorScheme:'dark'});
    await page.locator('#workbookFile').setInputFiles(raw);
    await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
    await enterScan(page.locator('#beamQuery'),'0011-2233-4455');
    const finish=async()=>{
      for(const code of [codes[0],codes[1],codes[1]])await enterScan(page.locator('#barcode'),code);
      await clickReceiptAction(page,'#confirmInspection');
      await page.locator('#confirmDifferenceAccept').click();
      await leaveFinishedLauncher(page);
    };
    await finish();
    await expect.poll(()=>published().length).toBe(1);
    if(scenario==='replace'){
      const pending=async()=>(await inspect()).find(row=>row.route?.provider==='organization-drive');
      const sent=await pending();
      await worker.context.clearCookies();
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await expect(page.locator('#organizationDriveStatus')).toContainText('Google 계정으로 연결');
      late.resolve();
      await worker.connect();
      await expect(page.locator('#organizationDriveStatus')).toContainText('대기 이력');
      expect(await pending()).toEqual(sent);
      expect(attempts).toEqual([sent.owner.revision]);
      expect((await inspect()).some(row=>row.summaryAck)).toBe(false);
      await expect.poll(async()=>(await inspect()).some(row=>row.archiveAck)).toBe(true);
      const before=(await inspect()).find(row=>row.archiveAck);
      const retry=page.locator('#organizationDriveRetry');
      const binding=page.waitForResponse(response=>response.url().includes('/archive-binding?')&&response.ok());
      workerGrant.consent++;
      await retry.click();
      const changed=await binding;
      expect((await changed.json()).consent).toBe(workerGrant.consent);
      await expect(page.locator('#organizationDriveStatus')).toContainText('대기 이력');
      expect(await pending()).toEqual(sent);
      expect(attempts).toEqual([sent.owner.revision]);
      workerGrant.consent--;
      await retry.click();
      await expect.poll(pending).toBeUndefined();
      expect(attempts).toEqual([sent.owner.revision,sent.owner.revision]);
      const after=(await inspect()).find(row=>row.archiveAck);
      expect(after.summaryAck.id).toBe(sent.owner.revision);
      expect(after.summary).toBe(sent.text);
      expect(after.archiveAck).toEqual(before.archiveAck);
      expect(after.packed.digest).toBe(before.packed.digest);
      expect(rows()).toHaveLength(1);
      expect(published()).toHaveLength(1);
      expect(worker.outside).toEqual([]);
      return;
    }
    await expect.poll(()=>rows().length).toBe(1);
    const original=rows()[0];
    if([403,404].includes(scenario)){
      await expect.poll(async()=>(await inspect()).filter(row=>row.summaryAck&&row.archiveAck).length).toBe(1);
      const at=published()[0].at;
      await checkActiveJournal(page,inspect,at);
      offline=true;
      await page.locator('#returnCorrectionFinish').click();
      await leaveFinishedLauncher(page);
      await expect(page.locator('#organizationArchiveStatus')).toContainText('인박스 전송 대기 1건');
      const {parent,child,independent}=await queueBehindParent(page,at);
      expect((await inspect()).some(row=>row.at===at&&row.packed)).toBe(false);
      withheld=true;
      offline=false;
      const refresh=()=>page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await refresh();
      await expect.poll(()=>published().map(row=>row.id)).toEqual([original.id,independent.owner.revision]);
      await expect(page.locator('#organizationDriveStatus')).toContainText('대기 이력');
      const held=(await inspect()).find(row=>row.key===parent.key);
      expect(held).toEqual(parent);
      expect(inboxDenials).toContain(scenario);
      withheld=false;
      await refresh();
      await expect.poll(()=>published().map(row=>row.id)).toEqual([
        original.id,independent.owner.revision,parent.owner.revision,child.owner.revision]);
      await expect.poll(()=>rows().length).toBe(2);
      await expect.poll(async()=>(await inspect()).filter(row=>row.summaryAck&&row.archiveAck).length).toBe(1);
      expect(rows()[1].id).toBe(parent.owner.revision);
      expect(attempts).toEqual(published().map(row=>row.id));
      expect(worker.outside).toEqual([]);
      return;
    }
    if(ownerId){
      const second=await worker.context.newPage();
      await second.goto(entry);
      await expect(second.locator('[data-reference-kind=profile] strong')).toHaveText('Synthetic archive profile');
      await second.locator('#dataClose').click();
      await second.locator('#beamRecoverDraft').click();
      await clickReceiptAction(second,'#returnRecheck');
      await expect(second.locator('#returnRecheckStart')).toBeVisible();
      await page.bringToFront();
      await clickReceiptAction(page,'#returnRecheck');
      await page.locator('#returnRecheckStart').click();
      await expect(page.locator('#returnCorrectionTotal')).toHaveText('3 EA');
      await page.locator('#undo').click();
      await expect(page.locator('#returnCorrectionTotal')).toHaveText('2 EA');
      await second.bringToFront();
      await second.locator('#returnRecheckStart').click();
      await expect(second.locator('#returnCorrectionNotice')).toContainText('저장된 검수');
      await second.close();
      await page.bringToFront();
      offline=true;
      await page.screenshot({path:info.outputPath('asn-desktop.png')});
      await page.locator('#returnCorrectionFinish').click();
      await leaveFinishedLauncher(page);
      await expect(page.locator('#organizationArchiveStatus')).toContainText('인박스 전송 대기 1건');
      await expect(page.locator('#organizationDriveStatus')).toContainText('대기');
      expect(rows()).toHaveLength(1);
      expect(published()).toHaveLength(1);
      await clickReceiptAction(page,'#returnRecheck');
      await expect(page.locator('#returnCorrectionNotice')).toContainText('전송 영수증');
      await page.locator('#returnRecheckClose').click();
      const queued=(await inspect()).filter(row=>row.kind==='completion-delivery');
      expect(queued).toHaveLength(2);
      const digest=queued.find(row=>row.archivePackage).archivePackage.digest;
      offline=false;
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await expect.poll(()=>rows().length).toBe(2);
      expect(rows()[1].digest).toBe(digest);
      await expect.poll(()=>published().length).toBe(2);
      expect(published()[1].previousRevision).toBe(published()[0].id);
      await page.locator('#fileMenuButton').click();
      await page.locator('#newWork').click();
      await page.locator('#startNewWork').click();
      if(!await page.locator('#beamQuery').isVisible())await openLegacyReturnsSearch(page);
      await enterScan(page.locator('#beamQuery'),'0011-2233-4455');
      await expect(page.locator('#barcode')).toBeVisible();
      await finish();
      await expect.poll(()=>published().length).toBe(3);
      expect(published()[2].runId).not.toBe(published()[0].runId);
      expect(published()[2].previousRevision).toBeNull();
      await expect.poll(()=>rows().length).toBe(3);
      expect(worker.outside).toEqual([]);
      return;
    }
    m=await syntheticBrowser(browser,'manager',router);
    const status=m.page.locator('#organizationArchiveManagerStatus');
    await trustManager(m.page,keys);
    await expect(status).toContainText('returns 3');
    await m.page.locator('#organizationArchivePublish').click();
    await expect(status).toContainText('검증된 발행 1');
    const first=store.head(scope);
    await expect.poll(async()=>(await inspect()).filter(row=>row.archiveAck&&row.summaryAck).length).toBe(1);
    const damage=async kind=>page.evaluate(async kind=>{
      const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
      const db=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
      await db.transact('readwrite',(records,finish)=>{
        const request=records.getAll();
        request.onsuccess=()=>{
          const proof=request.result.find(row=>row.archiveAck);
          if(kind==='restore')records.put(window.originalProof);
          else{
            window.originalProof=structuredClone(proof);
            if(kind==='file')proof.summaryAck.fileId='another-stream';
            if(kind==='receipt')delete proof.archiveAck;
            if(kind==='profile')proof.binding.profile.revision='0'.repeat(64);
            if(kind==='plan')proof.baseline.rows[0].qty++;
            if(kind==='inbox')proof.archiveAck.binding.inbox='another-inbox';
            records.put(proof);
          }
          finish(true);
        };
      });
    },kind);
    for(const kind of ['file','receipt','profile','plan','inbox']){
      await damage(kind);
      await clickReceiptAction(page,'#returnRecheck');
      await expect(page.locator('#returnCorrectionNotice')).toContainText('전송 영수증');
      await expect(page.locator('#returnRecheckStart')).toBeHidden();
      await page.locator('#returnRecheckClose').click();
      await damage('restore');
    }
    await clickReceiptAction(page,'#returnRecheck');
    await expect(page.locator('#returnRecheckStart')).toBeVisible();
    await page.locator('#returnRecheckClose').click();
    expect((await inspect()).find(row=>row.lineage).lineage.draft).toBeNull();
    await clickReceiptAction(page,'#returnRecheck');
    await page.locator('#returnRecheckStart').press('Enter');
    await expect(page.locator('#returnCorrectionDraft')).toBeHidden();
    await page.locator('#returnRecheckStart').click();
    await expect(page.locator('#returnCorrectionTotal')).toHaveText('3 EA');
    await page.locator('#returnCorrectionFinish').click();
    await expect(page.locator('#returnCorrectionNotice')).toContainText('이전 완료본과 같아요');
    await page.locator('#undo').click();
    await expect(page.locator('#returnCorrectionTotal')).toHaveText('2 EA');
    await page.locator('#returnRecheckClose').click();
    await clickReceiptAction(page,'#returnRecheck');
    await expect(page.locator('#returnCorrectionTotal')).toHaveText('2 EA');
    await page.screenshot({path:info.outputPath('asn-mobile.png')});
    const budget=async count=>page.evaluate(async count=>{
      const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
      const db=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
      await db.transact('readwrite',(records,finish)=>{
        const request=records.get(JSON.stringify(['completion-delivery-budget']));
        request.onsuccess=()=>{records.put({...request.result,count});finish(true);};
      });
    },count);
    await budget(149);
    await page.locator('#returnCorrectionFinish').click();
    await expect(page.locator('#returnCorrectionNotice')).toContainText('전송 공간');
    expect((await inspect()).find(row=>row.lineage).lineage.history).toHaveLength(1);
    expect(rows()).toHaveLength(1);
    await budget(0);
    await page.evaluate(()=>{
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(value,...args){
        if(value.kind==='returns-recovery'){
          IDBObjectStore.prototype.put=put;
          this.transaction.abort();
          return;
        }
        return put.call(this,value,...args);
      };
    });
    await page.locator('#returnCorrectionFinish').click();
    await expect(page.locator('#returnCorrectionNotice')).toContainText('저장된 검수');
    expect((await inspect()).find(row=>row.lineage).lineage.history).toHaveLength(1);
    expect(published()).toHaveLength(1);
    expect(rows()).toHaveLength(1);
    lose=true;
    await page.locator('#returnCorrectionFinish').click();
    await leaveFinishedLauncher(page);
    await expect.poll(()=>rows().length).toBe(2);
    await expect.poll(()=>published().length).toBe(2);
    expect(published()[1]).toMatchObject({runId:published()[0].runId,previousRevision:published()[0].id,scanCount:2});
    expect(rows()[0]).toEqual(original);
    expect(rows().map(item=>item.id)).toEqual(published().map(item=>item.id));
    const records=await inspect();
    const [prior,child]=records.find(row=>row.lineage).lineage.history;
    expect(child.events).toEqual(prior.events.slice(0,2));
    expect(child.completion.archive.parentRevisionIds).toEqual([prior.completion.archive.revisionId]);
    expect(child.completion.archive.workId).toBe(prior.completion.archive.workId);
    expect(lose).toBe(false);
    await page.reload();
    await expect.poll(async()=>(await inspect()).filter(row=>row.archiveAck).length).toBe(2);
    expect(rows()).toHaveLength(2);
    const committed=await inspect();
    const proofs=committed.filter(row=>row.packed);
    expect(proofs.map(item=>item.packed.digest).sort()).toEqual(rows().map(item=>item.digest).sort());
    await m.page.locator('#organizationArchiveCollect').click();
    await expect(status).toContainText('검토 대기 1건');
    await expect(status).toContainText('returns 3');
    await m.page.locator('#organizationArchiveResults summary').first().click();
    const review=m.page.locator('#organizationArchiveResults details[open]');
    await review.getByLabel('검토 사유').fill('Synthetic correction');
    await review.getByRole('button',{name:'이 결과 채택 2'}).click();
    await expect(status).toContainText('returns 2');
    await m.page.locator('#organizationArchivePublish').click();
    await expect(status).toContainText('검증된 발행 2');
    await m.page.reload();
    await expect(status).toContainText('returns 2');
    expect(store.head(scope).checkpoint.record.previous.commitment).toBe(first.commitment);
    const restore=async()=>{
      await expect(page.locator('[data-reference-kind=profile] strong')).toHaveText('Synthetic archive profile');
      await page.locator('#dataClose').click();
      await page.locator('#beamRecoverDraft').click();
    };
    await restore();
    await clickReceiptAction(page,'#returnRecheck');
    await page.locator('#returnRecountStart').click();
    await expect(page.locator('#returnCorrectionTotal')).toHaveText('0 EA');
    await page.reload();
    await restore();
    await expect(page.locator('#returnCorrectionTotal')).toHaveText('0 EA');
    for(const code of codes)await enterScan(page.locator('#barcode'),code);
    await page.locator('#returnCorrectionFinish').click();
    await leaveFinishedLauncher(page);
    await expect.poll(()=>published().length).toBe(3);
    await expect.poll(()=>rows().length).toBe(3);
    expect(published()[2]).toMatchObject({previousRevision:published()[1].id,scanCount:2});
    expect([...worker.outside,...m.outside]).toEqual([]);
  }finally{
    late.resolve();
    await worker.context.close();
    await m?.context.close();
    store.close();
  }
}

if(!protectedArchives)test('previous grants and mandatory encrypted assignments stay visibly held without writer access',async({browser},info)=>{
  test.skip(!enabled,'Configured organization build required');
  const {publicKey}=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const {kty,crv,x}=await crypto.subtle.exportKey('jwk',publicKey);
  const legacy=JSON.parse(await readFile(new URL('../fixtures/inspection-archive-reference.v1.json',import.meta.url)));
  await mkdir(info.outputDir,{recursive:true});
  for(const mode of ['encrypted','plain']){
    const fixture=syntheticArchiveDrive(profileText),rosterPath=info.outputPath(mode+'.json');
    const roster=archiveHostRoster(profileText,{scope,mode,keyId,verificationKey:{kty,crv,x},
      recipients:mode==='plain'?null:{generation:1}});
    await writeFile(rosterPath,JSON.stringify(roster));
    const server=await createOrganizationDriveHost({...config,rosterPath,request:fixture.request,
      ...(mode==='plain'?{archiveDbPath:info.outputPath('plain.sqlite'),getArchiveWriterToken:fixture.writerToken}:{})});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    let worker,binding;
    const transfers=[];
    try{
      worker=await syntheticBrowser(browser,workerA.account,req=>forwardArchiveHost(server,req),async(url,response)=>{
        if(url.pathname.endsWith('archive-binding')&&response.ok)binding=await response.clone().json();
        if(/\/(archive-submit|archive-lookup|publish)$/.test(url.pathname))transfers.push(url.pathname);
        return response;
      });
      const {page}=worker,status=page.locator('#organizationArchiveStatus');
      if(mode==='encrypted'){
        await expect(status).toContainText('암호화된 보관 작업은 전송하지 않고 보류');
      }else{
        await expect.poll(()=>binding?.mode).toBe('plain');
        const retained=await page.evaluate(async({binding,organization,example})=>{
          const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
          const {completionDelivery,writeCompletionDeliveries}=await import('./platform/completion-deliveries.js');
          const {verifiedArchiveRoute}=await import('./app/archive-delivery.js');
          const {archiveBindingDigest}=await import('./master-archive/collection-client.js');
          const {hashBlob}=await import('./master-archive/master-frame.js');
          const active=await verifiedArchiveRoute(organization,binding,binding.profile);
          const generation=await archiveBindingDigest({...binding,mode:'encrypted',assignPlain:false,recipients:{generation:1}});
          const route={...active,generation},body=new Blob([Uint8Array.from(atob(example.wireBase64),v=>v.charCodeAt(0))]);
          const digest=await hashBlob(body);
          const entries=[false,true].map(packed=>{
            const owner={workflow:'inventory',workspaceId:'workspace',revision:crypto.randomUUID(),runId:'run'};
            const row=completionDelivery(route,owner,new Date().toISOString(),packed?'':'original evidence');
            if(packed){
              row.archivePackage={body,digest,workflow:'inventory',revision:example.expected.revisionId};
              row.bytes=body.size;
            }
            return row;
          });
          const db=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
          await db.transact('readwrite',(store,finish)=>writeCompletionDeliveries(store,entries,finish));
          return {generation,digest,keys:entries.map(row=>row.key)};
        },{binding,organization,example:legacy.examples[1]});
        await page.reload();
        await expect(status).toContainText('이전 권한 또는 보호 설정으로 전송 보류 2건');
        await expect(status).not.toContainText('암호화된');
        const observed=await page.evaluate(async keys=>{
          const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
          const {hashBlob}=await import('./master-archive/master-frame.js');
          const db=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
          const [pre,post]=await Promise.all(keys.map(key=>db.read(key)));
          return [pre.text,pre.route.generation,post.route.generation,post.archivePackage.digest,await hashBlob(post.archivePackage.body)];
        },retained.keys);
        expect(observed).toEqual(['original evidence',retained.generation,retained.generation,retained.digest,retained.digest]);
      }
      expect(transfers).toEqual([]);
      expect(fixture.attempts).toEqual([]);
    }finally{
      await worker?.context.close();
      await new Promise(resolve=>server.close(resolve));
    }
  }
});
