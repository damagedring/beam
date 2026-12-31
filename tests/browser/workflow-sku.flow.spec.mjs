import {expect} from '@playwright/test';
import {references} from '../fixtures/editor-workbook.mjs';
import {test,chooseInventoryScope,chooseOutboundCarton,enterScan,goBeamHome,openCartons} from './beam-fixture.mjs';
import {openReference,chooseReference,confirmProfileImport} from './examples-fixture.mjs';

const code='00012345678901234567',sku='000017';
const master={kind:'sku',name:'SKU Master',columns:{sku:'SKU',barcode:'Product Barcode',name:'Product Name',unitsPerCase:'Units per Case'},
 rows:[[sku,code,'Synthetic piece','6']]};
const returns={kind:'raw',name:'Return Orders',columns:{receipt:'ID',sku:'SKU',qty:'Units',returnTracking:'Tracking',returnChannel:'Channel'},
 rows:[['R1',sku,'2','0000-1111-2222','B2B'],['R2',sku,'2','0000-1111-2223','B2C']]};
const picking={name:'Picking Results',columns:{order:'Order ID',box:'Carton ID',sku:'SKU',name:'Product Name',qty:'Picked Units'},
 rows:[['OUT','BOX',sku,'Synthetic piece','2']]};
const inventory={name:'Inventory Cartons',columns:{location:'Location',box:'Carton ID',sku:'SKU',name:'Product Name',qty:'Expected Units'},
 rows:[['LOC','BOX',sku,'Synthetic piece','2']]};
const blankBarcode={...inventory,columns:{...inventory.columns,barcode:'Product Barcode'},
 rows:inventory.rows.map(row=>[...row,''])};

async function connect(page,sheets){
 await page.locator('#beamCommandBrowse').click();
 await chooseReference(page,await openReference(page),references(sheets));
 await confirmProfileImport(page);
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
}

for(const [channel,tracking] of [['b2b','0000-1111-2222'],['b2c','0000-1111-2223']]){
 test(channel+' Returns resolves a SKU-only ASN through the connected master',async({beam:page})=>{
  await connect(page,[returns,master]);
  await page.locator('[data-beam-mode='+channel+']').click();
  await enterScan(page.locator('#beamQuery'),tracking);
  await enterScan(page.locator('#barcode'),code);
  await expect(page.locator('#returnInspectionCount')).toHaveText('1 / 2 EA');
 });
}

test('without ASN or comparison, the master identifies a piece without adding a plan',async({beam:page})=>{
 await connect(page,[master]);
 await page.locator('#physicalReturnsLaunch').click();
 await page.locator('#physicalReturnsChoose').click();
 await page.locator('#physicalStore').fill('Synthetic store');
 await page.getByRole('button',{name:/Synthetic store/}).click();
 await page.locator('#physicalWaybill').fill('00001234567890');
 await page.locator('#physicalWaybillForm button[type=submit]').click();
 await page.locator('#physicalAddGrade').click();
 await page.locator('#physicalCondition').selectOption('SELLABLE');
 await page.locator('#physicalGrade').fill('A');
 await page.locator('#physicalGradeForm button').click();
 await enterScan(page.locator('#physicalScan'),code);
 await expect(page.locator('#physicalTotal')).toHaveText('실물 1개');
 await expect(page.locator('#physicalLastSku')).toContainText(sku);
 await expect(page.locator('#physicalLastProduct')).toHaveText('Synthetic piece');
 await expect(page.locator('#physicalReferenceBar')).toBeHidden();
});

for(const [workflow,direct,box,sheet] of [
 ['Outbound',true,'BOX',picking],['Outbound',false,'BOX',picking],
 ['Inventory',true,'BOX',inventory],['Inventory',false,'BOX',inventory],['Inventory',false,'',inventory],
 ['Inventory',true,'BOX',blankBarcode],['Inventory',false,'',blankBarcode],
]){
 const source=sheet===blankBarcode?'blank barcode':'no barcode column';
 test(workflow+' '+(direct?'direct':'combined')+' '+(box||'Location')+' '+source+' counts one catalog piece',async({beam:page},info)=>{
  if(direct){
   await page.setViewportSize({width:390,height:844});
   await page.locator('#theme').click();
  }
  const outbound=workflow==='Outbound';
  await connect(page,direct?[returns,master]:[returns,master,sheet]);
  await goBeamHome(page);
  await openCartons(page,workflow);
  if(direct){
   await page.locator('#cartonFile').setInputFiles(references([sheet])[1]);
   await expect(page.locator('#cartonQuery')).toBeEnabled();
   await expect(page.locator('#cartonImportDialog')).toBeHidden();
   await expect(page.locator('#beamNoticeStrip')).not.toContainText('이 작업의 시트가 없어요');
  }
  if(outbound)await chooseOutboundCarton(page,'OUT',box);
  else await chooseInventoryScope(page,'LOC',box);
  const scan=page.locator('#cartonScan'),count=page.locator('#cartonCount');
  await enterScan(scan,code);
  await page.screenshot({path:info.outputPath('scan.png')});
  await expect(count).toContainText(outbound?'정상 1 / 전체 예정 2':'1 / 2 EA');
  await expect(scan).toBeFocused();
  await page.locator('#cartonUndo').click();
  await expect(count).toContainText(outbound?'정상 0 / 전체 예정 2':'0 / 2 EA');
 });
}

async function checkpoints(page){
 return page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
  const store=createIndexedRecoveryStore(undefined,'beam-inspection-completions');
  return store.transact('readonly',(records,finish)=>{
   const request=records.getAll();
   request.onsuccess=()=>finish(request.result.filter(row=>row.kind==='inventory-checkpoint'));
  });
 });
}

test('Workspace retains the unresolved inventory verdict while the same RAW gains a distinct live reference',async({beam:page})=>{
 const file=references([inventory])[1];
 async function start(){
  await openCartons(page,'Inventory');
  await page.locator('#cartonFile').setInputFiles(file);
  await chooseInventoryScope(page,'LOC','BOX');
  await expect(page.locator('#cartonScan')).toBeEnabled();
 }
 const count=page.locator('#cartonCount');
 await start();
 await enterScan(page.locator('#cartonScan'),code);
 await expect(count).toContainText('0 / 2 EA');
 await expect.poll(async()=>(await checkpoints(page)).length).toBe(1);
 const [older]=await checkpoints(page);
 expect(older.reference.rows[0].barcode).toBe('');
 await page.reload();
 await connect(page,[returns,master]);
 await goBeamHome(page);
 await start();
 await expect(page.locator('#cartonHistory .inspection-scan-ordinal')).toHaveCount(0);
 await enterScan(page.locator('#cartonScan'),code);
 await expect(count).toContainText('1 / 2 EA');
 await expect.poll(async()=>(await checkpoints(page)).length).toBe(2);
 const records=await checkpoints(page);
 expect(records).toContainEqual(older);
 const current=records.find(row=>row.key!==older.key);
 expect(current.reference.rows[0].barcode).toBe(code);
 expect(JSON.parse(current.key)[2]).not.toBe(JSON.parse(older.key)[2]);
 expect(current.events).toHaveLength(1);
 await page.reload();
 await page.locator('#beamUnfinishedWork').click();
 const entries=page.locator('#beamUnfinishedDialog li').filter({hasText:'BOX'});
 await expect(entries).toHaveCount(2);
 const pinned=page.getByRole('region',{name:'고정된 스캔',exact:true})
  .getByRole('button',{name:'스캔 1 · 미확인',exact:true});
 const accepted=page.locator('#cartonHistory .product-name-inline').filter({hasText:'Synthetic piece'});
 const restored=[];
 for(let i=0;i<2;i++){
  await entries.nth(i).getByRole('button',{name:'이어서 작업'}).click();
  await expect(page.locator('#cartonScan')).toBeEnabled();
  await expect(page.locator('#cartonUndo')).toBeEnabled();
  await expect(pinned.or(accepted)).toBeVisible();
  if(await pinned.isVisible()){
   await expect(page.getByRole('region',{name:'고정된 스캔',exact:true})).toContainText(code);
   await expect(count).toHaveText('0 / 2 EA · 0%');
   restored.push('unresolved');
  }else{
   await expect(accepted).toBeVisible();
   await expect(page.locator('#cartonHistory .inspection-scan-ordinal')).toHaveText(['1']);
   await expect(count).toHaveText('1 / 2 EA · 50%');
   restored.push('accepted');
  }
  expect(await checkpoints(page)).toEqual(records);
  if(!i){
   await page.reload();
   await page.locator('#beamUnfinishedWork').click();
  }
 }
 expect(restored.sort()).toEqual(['accepted','unresolved']);
});

test('ambiguous picking columns require review and cancellation saves nothing',async({beam:page})=>{
 await openCartons(page,'Outbound');
 const file=references([{...picking,extraHeaders:['Picked Qty']}])[1];
 await page.locator('#cartonFile').setInputFiles(file);
 await expect(page.locator('#cartonImportDialog .mapping-fields')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.locator('#cartonMapButton')).toBeEnabled();
 await expect(page.locator('#cartonQuery')).toBeDisabled();
 await page.locator('#cartonFile').setInputFiles(references([picking])[1]);
 await expect(page.locator('#cartonQuery')).toBeEnabled();
 await chooseOutboundCarton(page,'OUT','BOX');
 await enterScan(page.locator('#cartonScan'),code);
 await expect(page.locator('#cartonCount')).toContainText('정상 0 + 확인 필요 1 / 전체 예정 2');
});

test('same profile newer mapping from another window survives direct review',async({beam:page})=>{
 await connect(page,[returns,master]);
 await goBeamHome(page);
 await openCartons(page,'Outbound');
 const file=references([{...picking,name:'Manual Sheet'}])[1];
 await page.locator('#cartonFile').setInputFiles(file);
 await page.locator('#cartonImportApply').click();
 await expect(page.locator('#cartonImportDialog .mapping-fields')).toBeVisible();
 const changed=await page.evaluate(()=>{
  const key='logistics-local-mapping-v1',data=JSON.parse(localStorage.getItem(key));
  data.profiles[data.active].cartonMappings={outbound:{sheet:'Newer',headers:{receipt:'ID',id:'Box',sku:'SKU',qty:'Qty',name:'Product'}}};
  localStorage.setItem(key,JSON.stringify(data));return data;
 });
 await page.locator('#cartonImportApply').click();
 await expect(page.locator('#cartonMapButton')).toBeEnabled();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('logistics-local-mapping-v1')))).toEqual(changed);
 await expect(page.locator('#cartonQuery')).toBeDisabled();
});

for(const workflow of ['Inventory','Outbound'])for(const route of ['combined','direct']){
 test(workflow+' '+route+' requires mapping a newly populated product barcode',async({beam:page})=>{
  const outbound=workflow==='Outbound',plan=outbound?picking:inventory;
  const updated={...plan,columns:{...plan.columns,barcode:'Product Barcode'},
   rows:[['NEXT',...plan.rows[0].slice(1),'000777']]};
  await connect(page,[returns,master,plan]);
  if(route==='combined'){
   await page.reload();
   await page.locator('#beamCommandBrowse').click();
   await chooseReference(page,await openReference(page),references([returns,master,updated])[1]);
   await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  }
  await goBeamHome(page);
  await openCartons(page,workflow);
  const review=async()=>{
   await expect(page.locator('#cartonMapButton')).toBeEnabled();
   if(route==='direct')await page.locator('#cartonFile').setInputFiles({...references([updated])[1],name:'next.xlsx'});
   else await page.locator('#cartonMapButton').click();
   await expect(page.locator('#cartonImportDialog .mapping-fields')).toBeVisible();
  };
  const barcode=page.getByRole('combobox',{name:'상품 바코드',exact:true});
  await review();
  await expect(barcode).toHaveValue('5');
  await barcode.selectOption('');
  await page.locator('#cartonImportApply').click();
  await expect(page.locator('#cartonImportError')).toContainText('상품 바코드');
  await page.locator('#cartonImportCancel').click();
  await expect(page.locator('#cartonImportDialog')).toBeHidden();
  await review();
  await expect(barcode).toHaveValue('5');
  await page.locator('#cartonImportApply').click();
  if(outbound)await chooseOutboundCarton(page,'NEXT','BOX');
  else await chooseInventoryScope(page,'NEXT','BOX');
  const scan=page.locator('#cartonScan'),count=page.locator('#cartonCount');
  await enterScan(scan,code);
  await expect(page.getByRole('region',{name:'고정된 스캔',exact:true})).toContainText(code);
  await expect(count).toContainText(outbound?'정상 0 + 확인 필요 1 / 전체 예정 2':'0 / 2 EA');
  await enterScan(scan,'000777');
  await expect(count).toContainText(outbound?'정상 1 + 확인 필요 1 / 전체 예정 2':'1 / 2 EA');
 });
}

test('saved Inventory mapping checks beyond the preview and requires a choice for competing barcodes',async({beam:page})=>{
 await connect(page,[returns,master,inventory]);
 await goBeamHome(page);
 await openCartons(page,'Inventory');
 const rows=Array.from({length:150},(_,i)=>['LOC'+i,...inventory.rows[0].slice(1),'','']);
 const sheet={...inventory,columns:{...inventory.columns,barcode:'Product Barcode',other:'Scan Code'},rows};
 const upload=()=>page.locator('#cartonFile').setInputFiles(references([sheet])[1]);
 await upload();
 await chooseInventoryScope(page,'LOC149','BOX');
 await enterScan(page.locator('#cartonScan'),code);
 await expect(page.locator('#cartonCount')).toContainText('1 / 2 EA');
 await page.locator('#cartonUndo').click();
 await page.locator('#cartonBack').click();
 rows[149].splice(5,2,'000777','000888');
 await upload();
 const barcode=page.getByRole('combobox',{name:'상품 바코드',exact:true});
 await expect(barcode).toHaveValue('');
 await page.locator('#cartonImportApply').click();
 await expect(page.locator('#cartonImportError')).toContainText('상품 바코드');
 await barcode.selectOption('5');
 await page.locator('#cartonImportApply').click();
 await chooseInventoryScope(page,'LOC149','BOX');
 await enterScan(page.locator('#cartonScan'),'000777');
 await expect(page.locator('#cartonCount')).toContainText('1 / 2 EA');
});

test('fresh competing barcode columns cannot hide a late value behind an empty alternative',async({beam:page})=>{
 await connect(page,[returns,master]);
 await goBeamHome(page);
 await openCartons(page,'Outbound');
 const rows=Array.from({length:150},(_,i)=>['ORDER'+i,...picking.rows[0].slice(1),i===149?'000777':'','']);
 const sheet={...picking,columns:{...picking.columns,barcode:'Product Barcode',other:'Scan Code'},rows};
 await page.locator('#cartonFile').setInputFiles(references([sheet])[1]);
 const barcode=page.getByRole('combobox',{name:'상품 바코드',exact:true});
 await expect(barcode).toHaveValue('');
 for(const choice of ['','6']){
  await barcode.selectOption(choice);
  await page.locator('#cartonImportApply').click();
  await expect(page.locator('#cartonImportError')).toContainText('상품 바코드');
  await expect(barcode).toBeVisible();
 }
 await barcode.selectOption('5');
 await page.locator('#cartonImportApply').click();
 await chooseOutboundCarton(page,'ORDER149','BOX');
 await enterScan(page.locator('#cartonScan'),'000777');
 await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 2');
});

for(const [workflow,plan] of [['Inventory',inventory],['Outbound',picking]]){
 test(workflow+' uses an equivalent connection from another tab without writing the profile',async({beam:page,context})=>{
  const other=await context.newPage();
  await other.goto(page.url());
  await openCartons(other,workflow);
  await openCartons(page,workflow);
  const file=references([plan])[1];
  await page.locator('#cartonFile').setInputFiles(file);
  await expect(page.locator('#cartonQuery')).toBeEnabled();
  const key='logistics-local-mapping-v1';
  const durable=await page.evaluate(key=>{
   const db=JSON.parse(localStorage.getItem(key));
   db.profiles.extra={name:'Unrelated',file:{},paste:{}};
   db.profiles[db.active].workPreferences={primary:'outbound',recovery:'ask'};
   const text=JSON.stringify(db);
   localStorage.setItem(key,text);
   return text;
  },key);
  await other.evaluate(key=>{
   const write=Storage.prototype.setItem;
   window.profileWrites=0;
   Storage.prototype.setItem=function(name,value){
    if(this===localStorage&&name===key)window.profileWrites++;
    return write.call(this,name,value);
   };
  },key);
  await other.locator('#cartonFile').setInputFiles(file);
  await expect(other.locator('#cartonQuery')).toBeEnabled();
  await expect(other.locator('#cartonMapButton')).toBeEnabled();
  await expect(other.locator('#cartonImportDialog')).toBeHidden();
  expect(await other.evaluate(key=>[window.profileWrites,localStorage.getItem(key)],key)).toEqual([0,durable]);
 });
}

test('a different active profile refuses the same Outbound mapping and restores retry focus',async({beam:page},info)=>{
 await page.setViewportSize({width:390,height:844});
 await openCartons(page,'Outbound');
 const dialog=await openReference(page);
 await dialog.locator('#dataManualDetails > summary').click();
 const button=dialog.locator('#outboundPickingButton');
 const newer=await page.evaluate(()=>{
  const outbound={sheet:'Picking Results',headers:{receipt:'Order ID',id:'Carton ID',sku:'SKU',name:'Product Name',qty:'Picked Units'}};
  const raw=JSON.stringify({version:1,active:'newer',profiles:{newer:{name:'New',file:{},paste:{},cartonMappings:{outbound}}}});
  localStorage.setItem('logistics-local-mapping-v1',raw);
  return raw;
 });
 const chooser=page.waitForEvent('filechooser');
 await button.click();
 await (await chooser).setFiles(references([picking])[1]);
 const error=dialog.locator('.beam-notice-strip[data-tone=error]');
 await expect(error).toBeVisible();
 await expect(error).toContainText('작업이 변경되었습니다');
 await expect(button).toBeFocused();
 await page.screenshot({path:info.outputPath('stale-profile.png')});
 await expect(page.locator('#cartonQuery')).toBeDisabled();
 expect(await page.evaluate(()=>localStorage.getItem('logistics-local-mapping-v1'))).toBe(newer);
});
