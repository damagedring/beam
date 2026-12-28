import {leaveFinishedLauncher} from './beam-fixture.mjs';
import { fileURLToPath } from 'node:url';
import { expect,test } from '@playwright/test';

const modulePath=fileURLToPath(new URL('../../src/platform/carton-reinspection.js',import.meta.url));

for(const workflow of ['inventory','outbound']){
 test(workflow+' correction draft is local, resumable, and fenced against stale edits',async({context,page})=>{
  // The prototype is not connected to the product asset graph. Serve only
  // this source file to the Chromium test, never to the shipped application.
  await context.route('**/platform/carton-reinspection.js',route=>route.fulfill({path:modulePath,contentType:'application/javascript'}));
  const other=await context.newPage();
  for(const tab of [page,other])await tab.goto('./');
  const scope={workspaceId:'reinspection-test',workflow,referenceId:'test-ref',workbookId:'test-book',runId:'run-A',generation:'gen-A',groupId:'store-a',box:'001'};
  const sibling={...scope,box:'002'};
  const original={schemaVersion:2,id:'original',revision:'A',completedAt:'2026-12-13T00:00:00Z',status:'complete',outcome:'matched',events:[
   {id:'old',value:'000123',at:17,unit:workflow==='outbound'?'case':'each',...(workflow==='outbound'?{caseUnitsOverride:10}:{})},
  ],archive:{version:1,external:'A',items:[['S','000123','Demo',10,10,'']]}};
  const storageFixture=async ({scope,sibling,original})=>{
   const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
   const {completionSummary}=await import('./platform/inspection-completion-record.js');
   const {actionSize,writeInspectionActionPages}=await import('./platform/inspection-action-history.js');
   const storage=createIndexedRecoveryStore(undefined,'carton-correction-test');
   await storage.transact('readwrite',(records,finish)=>{
    records.put({key:JSON.stringify(['inspection-run',scope.workspaceId,scope.workflow,scope.referenceId]),kind:'run',run:scope});
    for(const s of [scope,sibling]){
     const key=JSON.stringify(['inspection-record',s.workspaceId,s.workflow,s.referenceId,s.runId,s.groupId,s.box]);
     const summaryKey=JSON.stringify(['inspection-summary',s.workspaceId,s.workflow,s.referenceId,s.runId,s.groupId,s.box]);
     records.put(completionSummary(summaryKey,s,original,{covered:10,excess:0,unverified:0}));
     if(s.workflow==='inventory'){records.put({...original,key});continue;}
     const actions=[{id:'a1',kind:'scan',sequence:1,scanId:'old',input:'000123',unit:'case',quantity:10,at:17,
      product:{sku:'S',barcode:'000123',name:'Demo',known:true},outcome:'accepted'}];
     const evidence={workId:'A',version:1,count:1,bytes:actionSize(actions[0]),partial:false,capped:false,lastId:'a1'};
     records.put({...original,key,evidence});
     writeInspectionActionPages(records,key,original.revision,original.completedAt,{evidence,actions});
    }
    finish(null);
   });
  };
  await page.evaluate(storageFixture,{scope,sibling,original});
  const operate=({scope,method,operation='begin',predecessor='A',allowed=true,draft,events,alterBaseline=false})=>
   Promise.all([import('./platform/indexed-recovery.js'),import('./platform/carton-reinspection.js')]).then(([db,repo])=>{
    const storage=db.createIndexedRecoveryStore(undefined,'carton-correction-test');
    const service=repo.createCartonReinspectionDrafts({storage,now:()=>Date.parse('2026-12-14T00:00:00Z'),isLocal:()=>allowed});
    if(operation==='read')return service.read(scope);
    if(operation==='original')return storage.read(JSON.stringify(['inspection-record',scope.workspaceId,scope.workflow,scope.referenceId,scope.runId,scope.groupId,scope.box]));
    if(operation==='drop-proof')return storage.transact('readwrite',(records,finish)=>{
     const sourceKey=JSON.stringify(['inspection-record',scope.workspaceId,scope.workflow,scope.referenceId,scope.runId,scope.groupId,scope.box]);
     records.delete(JSON.stringify(['inspection-action-page',sourceKey,'A',0]));
     finish(null);
    });
    if(operation==='native-read')return import('./platform/inspection-completions.js').then(repo=>
     repo.createInspectionCompletionStore({store:storage,now:()=>Date.parse('2026-12-14T00:00:00Z')}).inspect(scope));
    if(operation==='native-history')return import('./platform/inspection-history.js').then(async repo=>{
     const history=repo.createInspectionHistory(scope.workspaceId,{store:storage,now:()=>Date.parse('2026-12-14T00:00:00Z')});
     const entries=await history.list({effectiveOnly:!!events});
     return Promise.all(entries.map(async entry=>({entry,record:await history.read(entry)})));
    });
    if(operation==='effective')return service.effective(scope);
    if(operation==='publish')return service.publish(scope,{attempt:draft.attempt,revision:draft.revision,
     build:({baseline,events})=>{
      if(alterBaseline)baseline.items[0][3]=42;
      baseline.items[0][4]=events.reduce((sum,event)=>sum+(event.caseUnitsOverride??1),0);
      return {archive:baseline,outcome:'difference'};
     }});
    if(operation==='save'){
     const action={id:'a2',kind:'adjust',sequence:2,scanId:'old',at:22,before:10,quantity:6};
     const appended=scope.workflow==='outbound'?{
      evidence:{workId:'B',version:1,count:2,bytes:768+6*('000123'.length*2+'S'.length+'Demo'.length),partial:false,capped:false,lastId:'a2'},
      actions:[action],
     }:undefined;
     return service.save(scope,{attempt:draft.attempt,revision:draft.revision,events,appended});
    }
    return service.begin(scope,{predecessor,method});
   });
  expect(await page.evaluate(operate,{scope,allowed:false})).toEqual({status:'denied'});
  expect(await page.evaluate(operate,{scope,predecessor:'old'})).toEqual({status:'stale'});
  const results=await Promise.all([page.evaluate(operate,{scope}),other.evaluate(operate,{scope})]);
  expect(results.map(result=>result.status).sort()).toEqual(['resumed','started']);
  const draft=results[0].draft;
  expect(results[1].draft).toEqual(draft);
  expect(draft.events).toEqual(original.events);
  expect((await other.evaluate(operate,{scope,method:workflow==='inventory'?'recount':'seed'})).draft).toEqual(draft);
  await other.reload();
  expect((await other.evaluate(operate,{scope,operation:'read'})).draft).toEqual(draft);
  expect(await other.evaluate(operate,{scope:{...scope,generation:'old'},operation:'read'})).toEqual({status:'stale'});
  expect((await page.evaluate(operate,{scope,operation:'effective'})).result.revision).toBe('A');
  const updated=scope.workflow==='outbound'?[{...draft.events[0],caseUnitsOverride:6}]:
   [...draft.events,{id:'new',value:'000123',at:22,unit:'each'}];
  const edits=await Promise.all([page,other].map(tab=>tab.evaluate(operate,{scope,operation:'save',draft,events:updated})));
  expect(edits.map(result=>result.status).sort()).toEqual(['saved','stale']);
  const edited=edits.find(result=>result.status==='saved').draft;
  expect(await page.evaluate(operate,{scope,operation:'publish',draft:edited,alterBaseline:true})).toEqual({status:'invalid'});
  expect((await page.evaluate(operate,{scope,operation:'effective'})).result.revision).toBe('A');
  const finishes=await Promise.all([page,other].map(tab=>tab.evaluate(operate,{scope,operation:'publish',draft:edited})));
  expect(finishes[0].status).toBe('published');
  expect(finishes[1]).toEqual(finishes[0]);
  const effective=await other.evaluate(operate,{scope,operation:'effective'});
  expect(effective.result.revision).not.toBe('A');
  expect(effective.result.predecessor.revision).toBe('A');
  const actual=workflow==='outbound'?6:2;
  expect(effective.result.archive.items[0][4]).toBe(actual);
  const native=await page.evaluate(operate,{scope,operation:'native-read'});
  expect(native.issue).toBeNull();
  expect(native.record.revision).toBe(effective.result.revision);
  expect(native.summaries).toHaveLength(2);
  expect(native.summaries.find(row=>row.box==='001').progress.covered).toBe(actual);
  expect(native.summaries.find(row=>row.box==='002').revision).toBe('A');
  const archive=await page.evaluate(operate,{scope,operation:'native-history'});
  const corrections=archive.filter(({entry})=>entry.box==='001');
  expect(corrections.map(({entry})=>entry.revision)).toEqual([effective.result.revision,'A']);
  expect(corrections.map(({record})=>record.snapshot.items[0][4])).toEqual([actual,10]);
  const exported=await page.evaluate(operate,{scope,operation:'native-history',events:true});
  expect(exported.map(({entry})=>[entry.box,entry.revision])).toEqual([['001',effective.result.revision],['002','A']]);
  expect(await page.evaluate(operate,{scope,operation:'original'})).toMatchObject(original);
  expect(await page.evaluate(operate,{scope,predecessor:'A'})).toEqual({status:'stale'});
  expect((await page.evaluate(operate,{scope,predecessor:effective.result.revision})).draft.events).toEqual(updated);

  expect(await page.evaluate(operate,{scope:sibling,operation:'read'})).toEqual({status:'missing-draft'});
  if(workflow==='outbound'){
   await other.evaluate(operate,{scope:sibling,operation:'drop-proof'});
   expect(await page.evaluate(operate,{scope:sibling,method:'seed'})).toEqual({status:'missing-evidence'});
   expect(await page.evaluate(operate,{scope:sibling,operation:'read'})).toEqual({status:'missing-draft'});
  }else{
   expect((await page.evaluate(operate,{scope:sibling,method:'recount'})).draft.events).toEqual([]);
  }
  expect(await page.evaluate(operate,{scope:sibling,operation:'original'})).toMatchObject(original);
 });
}

test('configured correction drafts require the original verified grant for summaries and resume',async({page})=>{
 await page.goto('./');
 const result=await page.evaluate(async()=>{
  const {createCartonReinspectionDrafts}=await import('./platform/carton-reinspection.js');
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  const storage=createIndexedRecoveryStore(undefined,'beam-correction-recovery-scope-test');
  const scope={workspaceId:'reinspection-scope-test',workflow:'inventory',referenceId:'ref',workbookId:'book',
   runId:'run',generation:'generation',groupId:'Synthetic Location',box:null};
  const binding='a'.repeat(64),other='b'.repeat(64);
  const {workspaceId,workflow,referenceId,runId,groupId,box}=scope;
  await storage.transact('readwrite',(records,finish)=>{
   records.put({key:JSON.stringify(['inspection-run',workspaceId,workflow,referenceId]),kind:'run',run:scope});
   records.put({key:JSON.stringify(['inspection-record',workspaceId,workflow,referenceId,runId,groupId,box]),
    schemaVersion:2,id:'orig',revision:'A',completedAt:'2026-12-13T00:00:00Z',status:'complete',outcome:'matched',
    events:[{id:'old',value:'000123',at:17,unit:'each'}],
    archive:{version:1,external:'',items:[['S','000123','Demo',1,1,'']]},
    archiveDelivery:{destination:'fixture',generation:binding}});
   finish();
  });
  let current=binding;
  const corrections=createCartonReinspectionDrafts({storage,now:()=>Date.parse('2026-12-14T00:00:00Z'),
   isLocal:()=>true,recoveryAuthority:()=>current});
  const started=await corrections.begin(scope,{predecessor:'A',method:'recount'});
  const own=await corrections.directory(workspaceId,workflow);
  current=other;
  const switched=await corrections.directory(workspaceId,workflow);
  const wrong=await corrections.read(scope,other);
  current=null;
  const local=await corrections.directory(workspaceId,workflow);
  const localRead=await corrections.read(scope);
  current=binding;
  const resumed=await corrections.read(scope,binding);
  await storage.transact('readwrite',(records,finish)=>{
   records.delete(JSON.stringify(['inspection-correction-draft-summary',workspaceId,workflow,referenceId,runId,groupId,box]));
   finish();
  });
  const unknown=await corrections.directory(workspaceId,workflow);
  current=null;
  const attachedLocal=await corrections.directory(workspaceId,workflow,{legacyAttached:()=>true});
  const attachedRead=await corrections.readLegacy(scope,()=>true);
  return {started:started.status,own:own.entries.length,switched:switched.entries.length,wrong:wrong.status,
   local:local.entries.length,localRead:localRead.status,resumed:resumed.draft?.events,unknown:unknown.entries.length,
   attachedLocal:attachedLocal.entries.length,attachedRead:attachedRead.status};
 });
 expect(result).toEqual({started:'started',own:1,switched:0,wrong:'denied',local:0,localRead:'denied',resumed:[],unknown:0,
  attachedLocal:0,attachedRead:'denied'});
});

test('Home offers an earlier local correction after the exact original reference is connected',async({page})=>{
 const {loadCartons,chooseInventoryScope,enterScan,clickReceiptAction,goBeamHome}=await import('./beam-fixture.mjs');
 await page.goto('./');
 await loadCartons(page,'Inventory');
 await chooseInventoryScope(page,'LOC-1','BOX-1');
 for(let i=0;i<3;i++)await enterScan(page.locator('#cartonScan'),'0001234567890');
 await clickReceiptAction(page,'#cartonFinish');
 await leaveFinishedLauncher(page,{receipt:'BOX-1'});
 await clickReceiptAction(page,'#inventoryReinspect');
 await page.locator('#beamActionConfirmation').getByRole('button',{name:'처음부터 다시 세기'}).click();
 await expect(page.locator('#cartonCount')).toContainText('0 / 3');
 await page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  const storage=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
  await storage.transact('readwrite',(records,finish)=>{
   const request=records.getAll();
   request.onsuccess=()=>{
    for(const row of request.result){
     if(row.kind==='inspection-correction-draft-summary')records.delete(row.key);
     if(row.kind==='inspection-correction-draft'){
      delete row.recoveryBinding;
      records.put(row);
     }
    }
    finish();
   };
  });
 });
 await page.reload();
 const dialog=page.locator('#beamUnfinishedDialog');
 const recovery=dialog.locator('section').filter({has:page.getByRole('heading',{name:'재고 재검수',exact:true})});
 await page.locator('#beamUnfinishedWork').click();
 await expect(page.locator('#beamUnfinishedStatus')).toHaveText('미완료 작업 없음');
 await page.locator('#beamUnfinishedClose').click();
 await loadCartons(page,'Inventory');
 await goBeamHome(page);
 await page.locator('#beamUnfinishedWork').click();
 const row=recovery.locator('li').filter({hasText:'이전 재검수'});
 await expect(row).toBeVisible();
 await expect(row).toContainText('LOC-1 · BOX-1');
 await row.getByRole('button',{name:'이어서 작업'}).click();
 await expect(page.locator('#cartonCurrent')).toHaveText('BOX-1');
 await expect(page.locator('#cartonScan')).toBeEnabled();
 await expect(page.locator('#cartonCount')).toContainText('0 / 3');
});

test('v2 writers cannot open the revised completion database',async({page})=>{
 await page.goto('./');
 const result=await page.evaluate(async()=>{
  const {createInspectionCompletionStore}=await import('./platform/inspection-completions.js');
  await createInspectionCompletionStore().enableCapture();
  return new Promise(resolve=>{
   const request=indexedDB.open('beam-inspection-completions',2);
   request.onerror=()=>resolve(request.error.name);
   request.onsuccess=()=>{request.result.close();resolve('opened');};
  });
 });
 expect(result).toBe('VersionError');
});

test('Inventory reinspection seeds, resumes after reload, finishes, and downloads one effective result',async({page,context})=>{
 const { loadCartons,chooseInventoryScope,enterScan,clickReceiptAction,openWorkFolderManager,closeScopeReceipt }=await import('./beam-fixture.mjs');
 const { readFile }=await import('node:fs/promises');
 await page.goto('./');
 await loadCartons(page,'Inventory');
 await chooseInventoryScope(page,'LOC-1','BOX-1');
 for(let index=0;index<3;index++)await enterScan(page.locator('#cartonScan'),'0001234567890');
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
 await leaveFinishedLauncher(page,{receipt:'BOX-1'});
 const stale=await context.newPage();
 await stale.goto('./');
 await loadCartons(stale,'Inventory');
 await chooseInventoryScope(stale,'LOC-1','BOX-1');
 await expect(stale.locator('#cartonCount')).toContainText('3 / 3');
 await expect(stale.locator('#cartonScan')).toBeDisabled();
 await stale.evaluate(()=>{
  window.prints=0;window.print=()=>window.prints++;
  Object.defineProperty(document.fonts,'ready',{value:new Promise(resolve=>{window.releasePrintFonts=resolve;})});
 });
 await clickReceiptAction(stale,'#cartonReport');
 const confirmation=page.locator('#beamActionConfirmation');
 await clickReceiptAction(page,'#inventoryReinspect');
 await expect(confirmation).toContainText('LOC-1 · BOX-1');
 await confirmation.getByRole('button',{name:'이전 스캔 이어서 수정'}).focus();
 await page.keyboard.press('Enter');
 await expect(confirmation).toBeVisible();
 await confirmation.getByRole('button',{name:'이전 스캔 이어서 수정'}).click();
 await closeScopeReceipt(page,'inventory');
 await expect(page.locator('#cartonScan')).toBeEnabled();
 await expect(page.locator('#cartonCount')).toContainText('3 / 3');
 await page.locator('#cartonUndo').click();
 await expect(page.locator('#cartonCount')).toContainText('2 / 3');
 await expect.poll(()=>page.evaluate(async()=>{
  const { createIndexedRecoveryStore }=await import('./platform/indexed-recovery.js');
  const db=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
  return db.transact('readonly',(store,finish)=>{
   const request=store.getAll();request.onsuccess=()=>finish(request.result.find(row=>row.kind==='inspection-correction-draft')?.events.length);
  });
 })).toBe(2);
 await page.reload();
 await loadCartons(page,'Inventory');
 await chooseInventoryScope(page,'LOC-1','BOX-1');
 await expect(page.locator('#cartonCount')).toContainText('2 / 3');
 await expect(page.locator('#cartonScan')).toBeEnabled();
 await expect(page.locator('#cartonReport')).toBeDisabled();
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toContainText('실물 확인 완료');
 await stale.evaluate(()=>window.releasePrintFonts());
 await expect(stale.locator('#cartonFeedback')).toContainText('저장된 검수 기록이 바뀌었어요');
 expect(await stale.evaluate(()=>window.prints)).toBe(0);
 await stale.close();
 await expect(page.locator('#cartonScan')).toBeDisabled();
 await page.reload();
 await loadCartons(page,'Inventory');
 await chooseInventoryScope(page,'LOC-1','BOX-1');
 await expect(page.locator('#cartonCount')).toContainText('2 / 3');
 await page.reload();
 await openWorkFolderManager(page);
 const button=page.locator('#workFolderDialog').getByRole('button',{name:'검수 기록 내보내기'});
 const [file]=await Promise.all([page.waitForEvent('download'),button.click()]);
 const payload=JSON.parse(await readFile(await file.path(),'utf8'));
 expect(payload.unavailableSources).toEqual([]);
 expect(payload.records.completedInventory).toHaveLength(1);
 expect(payload.records.completedInventory[0].scans).toHaveLength(2);
});

test('Inventory recount on touch starts at zero only after explicit consent',async({page})=>{
 const {loadCartons,chooseInventoryScope,enterScan,clickReceiptAction}=await import('./beam-fixture.mjs');
 const {fileURLToPath}=await import('node:url');
 await page.setViewportSize({width:390,height:840});
 await page.goto('./');
 await loadCartons(page,'Inventory');
 await chooseInventoryScope(page,'LOC-1','BOX-1');
 for(let i=0;i<3;i++)await enterScan(page.locator('#cartonScan'),'0001234567890');
 await clickReceiptAction(page,'#cartonFinish');
 await leaveFinishedLauncher(page,{receipt:'BOX-1'});
 const confirm=page.locator('#beamActionConfirmation');
 await clickReceiptAction(page,'#inventoryReinspect');
 await confirm.getByRole('button',{name:'취소'}).click();
 await expect(page.locator('#cartonCount')).toContainText('3 / 3');
 await expect(page.locator('#cartonScan')).toBeDisabled();
 await page.locator('#inventoryReinspect').click();
 await confirm.getByRole('button',{name:'처음부터 다시 세기'}).click();
 await expect(page.locator('#cartonScan')).toBeEnabled();
 await expect(page.locator('#cartonCount')).toContainText('0 / 3');
 await page.reload();
 await page.locator('#beamUnfinishedWork').click();
 const row=page.locator('#beamUnfinishedDialog li').filter({hasText:'LOC-1'}).filter({hasText:'BOX-1'});
 const chooser=page.waitForEvent('filechooser');
 await row.getByRole('button',{name:'기준 자료 연결'}).click();
 await (await chooser).setFiles(fileURLToPath(new URL('../fixtures/cartons.xlsx',import.meta.url)));
 await expect(page.locator('#cartonCurrent')).toHaveText('BOX-1');
 await expect(page.locator('#cartonImportDialog')).toBeHidden();
 await expect(page.locator('#cartonScan')).toBeEnabled();
 await expect(page.locator('#cartonCount')).toContainText('0 / 3');
});

for(const width of [390,1440])test('Outbound correction preserves FULL quantity and archive evidence at '+width,async({page})=>{
 await page.setViewportSize({width,height:840});
 const {readFile}=await import('node:fs/promises');
 const {clickReceiptAction,chooseOutboundCarton,enterScan,loadCartons,openWorkFolderManager}=await import('./beam-fixture.mjs');
 const {combinedWorkbook}=await import('./reference-fixture.mjs');
 const workbook=combinedWorkbook({pickingName:'Outbound Carton',picking:[
  ['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units','Destination Store','Verification Unit','Units per Case','Case Barcode'],
  ['OUT-CORR','BOX-1','0001234567890','SKU-A','Fictional article','10','Gamma Annex','CASE','10','CASE-TEN'],
 ]});
 const open=async()=>{
  await loadCartons(page,'Outbound',workbook);
  await chooseOutboundCarton(page,'OUT-CORR','BOX-1');
 };
 await page.goto('./');
 await open();
 await page.locator('#cartonScanCase').click();
 await enterScan(page.locator('#cartonScan'),'CASE-TEN');
 await expect(page.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
 await leaveFinishedLauncher(page);
 const confirmation=page.locator('#beamActionConfirmation');
 await clickReceiptAction(page,'#inventoryReinspect');
 await expect(confirmation).toContainText('OUT-CORR · BOX-1');
 await confirmation.getByRole('button',{name:'이전 스캔 이어서 수정'}).click();
 await expect(page.locator('#cartonScan')).toBeEnabled();
 await expect(page.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
 const recent=page.locator('#cartonHistory');
 await recent.getByRole('button',{name:/박스당 수량 수정/}).click();
 const units=recent.getByRole('textbox',{name:/박스당 수량/});
 await units.fill('6');
 await units.press('Enter');
 await expect(page.locator('#cartonLastDetail')).toContainText('FULL +6 EA');
 await expect.poll(()=>page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import('./platform/indexed-recovery.js');
  const storage=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
  return storage.transact('readonly',(store,finish)=>{
   const request=store.getAll();
   request.onsuccess=()=>finish(request.result.find(row=>row.kind==='inspection-correction-draft')?.appended?.actions.length);
  });
 })).toBe(1);
 await page.reload();
 await open();
 await expect(page.locator('#cartonLastDetail')).toContainText('FULL +6 EA');
 await expect(page.locator('#cartonScan')).toBeEnabled();
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toContainText('실물 확인 완료');
 await leaveFinishedLauncher(page,{receipt:'BOX-1',result:'실물 확인 완료'});
 const history=await page.evaluate(async()=>{
  const {createInspectionHistory}=await import('./platform/inspection-history.js');
  const {defaultInspectionWorkspace}=await import('./platform/inspection-completion-record.js');
  const repo=createInspectionHistory(defaultInspectionWorkspace);
  return Promise.all((await repo.list()).map(async entry=>{
   const record=await repo.read(entry);
   const actions=await repo.readActions(entry,record.evidence,0);
   return {events:record.events,actions:actions.actions};
  }));
 });
 expect(history).toHaveLength(2);
 expect(history[0].events[0].id).toBe(history[1].events[0].id);
 expect(history.map(result=>result.events[0].caseUnitsOverride??result.events[0].recordedCaseQuantity)).toEqual([6,10]);
 expect(history[0].actions[0]).toEqual(history[1].actions[0]);
 expect(history[0].actions[1]).toMatchObject({kind:'adjust',before:10,quantity:6,scanId:history[0].events[0].id});
 await page.evaluate(()=>{
  window.print=()=>{window.checkedQty=document.querySelector('#printReport .pr-checked dd').textContent;};
 });
 await clickReceiptAction(page,'#cartonReport');
 await expect.poll(()=>page.evaluate(()=>window.checkedQty)).toBe('6 / 10');
 await page.reload();
 await openWorkFolderManager(page);
 const button=page.locator('#workFolderDialog').getByRole('button',{name:'검수 기록 내보내기'});
 const [download]=await Promise.all([page.waitForEvent('download'),button.click()]);
 const exported=JSON.parse(await readFile(await download.path(),'utf8'));
 expect(exported.unavailableSources).toEqual([]);
 expect(exported.records.completedOutbound).toHaveLength(1);
 expect(exported.records.completedOutbound[0].scans.map(scan=>scan.quantity)).toEqual([6]);
 expect(exported.records.completedOutbound[0].comparison[0].actual).toBe(6);
});
