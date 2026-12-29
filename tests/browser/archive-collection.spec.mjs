import {expect,test} from '@playwright/test';
import {mkdir,readFile} from 'node:fs/promises';
import {createOrganizationDriveRouter} from '../../server/organization-drive.mjs';
import {createArchiveCollectionService} from '../../server/archive-collection.mjs';
import {createArchiveCollectionStore} from '../../server/archive-collection-store.mjs';
import {digest} from '../../server/organization-drive-provider.mjs';
import {organization,origin,config,profile,workerA,workerB,syntheticProvider} from '../fixtures/organization-drive.mjs';
import {scope} from '../fixtures/master-archive.mjs';
import {zip} from '../fixtures/scan-workload.mjs';
import {chooseInventoryScope,chooseOutboundCarton,clickReceiptAction,enterScan,openCartons,closeScopeReceipt,leaveFinishedLauncher} from './beam-fixture.mjs';
import {combinedWorkbook} from './reference-fixture.mjs';

const enabled=process.env.BEAM_ORGANIZATION_DRIVE==='1';
const prefix='/integrations/organization-drive/';
const entry=origin+'/beam/?organization='+organization;
const keyId='synthetic-warehouse-publisher';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationships='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const barcode='0001234567890';
const columns={receipt:'Location',id:'Carton ID',barcode:'Barcode',sku:'SKU',name:'Product Name',brand:'Brand',qty:'Quantity'};
const workbook=()=>{
  const cells=values=>values.map((row,index)=>'<row r="'+(index+1)+'">'+row.map((value,column)=>
    '<c r="'+String.fromCharCode(65+column)+(index+1)+'" t="inlineStr"><is><t>'+value+'</t></is></c>').join('')+'</row>').join('');
  return {name:'synthetic-shift.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:zip({
    'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+relationships+'"><sheets><sheet name="Inventory Carton" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+relationships+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><sheetData>'+cells([Object.values(columns),...[
      ['LOC-A',12],['LOC-B',3],['LOC-C',4],
    ].map(([location,qty])=>[location,'BOX-1',barcode,'SKU-1','Synthetic garment','Fixture',qty])])+'</sheetData></worksheet>',
  })};
};
const profileText=JSON.stringify({version:1,active:'warehouse',profiles:{warehouse:{name:'Synthetic archive profile',paste:{},file:{},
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
  await page.locator('#dataClose').click();
  await openCartons(page,'Inventory');
  await page.locator('#cartonFile').setInputFiles(workbook());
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

async function trustManager(page,keys,{recipients=null,reading=null}={}){
  const json=(name,value)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  await page.locator('#organizationArchiveTrust').setInputFiles(json('trusted-archive.json',{
    scope,keyId,recipients,verificationKey:await crypto.subtle.exportKey('jwk',keys.publicKey),
  }));
  if(reading)await page.locator('#organizationArchiveReaderKey').setInputFiles({
    name:'synthetic-reading.beam-key',mimeType:'application/octet-stream',buffer:Buffer.from(reading.bytes),
  });
  await page.locator('#organizationArchiveSigningKey').setInputFiles(json('signing-key.json',
    await crypto.subtle.exportKey('jwk',keys.privateKey)));
}

for(const mode of ['plain','encrypted'])test(mode+' configured archive catches up two workers and publishes verified Inventory corrections after restart',async({browser},info)=>{
  test.skip(!enabled,'Configured organization build required');
  test.setTimeout(120_000);
  const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const fixture=syntheticProvider(profileText);
  fixture.allowWrites();
  let time=Date.parse('2026-12-28T00:00:00Z'),lostWorkerReply=false,lostSwitchReply=false,pendingBytes=0;
  await mkdir(info.outputDir,{recursive:true});
  const store=createArchiveCollectionStore(info.outputPath('provider.sqlite'),{now:()=>time});
  const manager={actor:'manager',scope,mode,keyId,inboxes:[workerA.account,workerB.account]};
  const contexts=[];
  let router=()=>Response.json({reason:'expired'},{status:401});
  let overlapping=null;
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
    const approved=new Map([[manager.actor,manager],[workerA.account,grant(workerA,mode,recipients)],[workerB.account,grant(workerB,mode,recipients)]]);
    const archiveCollection=createArchiveCollectionService({
      store,grantFor:({account})=>approved.get(account),
      trustedKey:request=>request.scope===scope&&request.keyId===keyId?keys.publicKey:null,
    });
    router=createOrganizationDriveRouter({...config,...fixture,now:()=>time,archiveCollection});
    const before=[],during=[];
    const a=await syntheticBrowser(browser,workerA.account,router,async(url,response)=>{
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
    await clean.connect();
    await trustManager(clean.page,keys,{recipients,reading:recovery});
    await expect(clean.page.locator('#organizationArchiveManagerStatus')).toContainText('inventory 13');
    await expect(clean.page.locator('#organizationArchiveManagerStatus')).toContainText('검증된 발행 2');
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
    await info.attach('synthetic-shift-measurements',{
      contentType:'application/json',body:JSON.stringify({mode,beforeScanCommandMs:before,duringCollectionScanCommandMs:during,
        catchupMs,pendingBytesAtLostReceipt:pendingBytes,managerHeapBefore:heapBefore,managerHeapDuring:heapDuring,
        currentMasterBytes:store.master(scope,head.checkpoint.record.id).length,
        firstMasterBytes:store.master(scope,old.checkpoint.record.id).length,
        receivedChildBytes:[...workerAReceipts,...store.list(scope,workerB.account,0,25).rows].map(row=>row.size)}),
    });
    expect([a,b,m,clean].flatMap(client=>client.outside)).toEqual([]);
  }finally{
    await Promise.all(contexts.map(context=>context.close()));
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
