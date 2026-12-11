import {expect} from '@playwright/test';
import {buffer} from 'node:stream/consumers';
import {clickReceiptAction,openWorkFolderManager,test} from './beam-fixture.mjs';

const at='2026-04-20T02:30:00Z';
const raw=['A','B'].map(receipt=>({receipt,external:'REF-'+receipt,seller:'Store '+receipt,
  barcode:'001234567890'+(receipt==='A'?1:2),sku:'SKU-'+receipt,name:'Product '+receipt,qty:5,returnChannel:'b2b'}));
const scans=[['one','A',1,1],['two','B',2,2],['three','B',3,1]].map(([id,receipt,sequence,qty])=>({
  id,receipt,sequence,qty,at,batch:'legacy-first',barcode:raw.find(row=>row.receipt===receipt).barcode,
}));
const fixture={version:1,workNumber:1,currentBatch:'legacy-first',searchMode:'b2b',receipt:'A',store:'Store A',
  workName:'Original work',workWaybill:'000042',orderTabs:['A','B'],data:{raw,sku:[],loc:[]},scans,
  audit:scans.map(event=>({id:'audit-'+event.id,receipt:event.receipt,at,action:'스캔',events:[event]})),
};
const asFile=work=>({name:'mixed-stores.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(work))});
const buttons=(page,name)=>page.locator('#workFolderDialog').getByRole('button',{name,exact:typeof name==='string'});

async function start(page,work=fixture,prepare){
  await page.locator('#backup').setInputFiles(asFile(work));
  await expect(page.locator('#barcode')).toBeEnabled();
  if(prepare)await prepare();
  await page.locator('#beamHomeBack').click();
  if(!await page.locator('#beamHome').isVisible())await page.locator('#beamHomeBack').click();
  await openWorkFolderManager(page);
  await buttons(page,/미분류 작업/).click();
  await buttons(page,/Original work/).click();
  await buttons(page,'ASN을 새 작업으로 분리').click();
  await expect(buttons(page,/REF-A.*Store A.*1 EA/)).toBeVisible();
  await expect(buttons(page,/REF-B.*Store B.*3 EA/)).toBeVisible();
}

for(const phone of [false,true])test.describe(phone?'phone':'desktop',()=>{
  if(phone)test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
  test('split another store into new work, preserving counted evidence through export/import',async({beam:page},info)=>{
    await start(page);
    await page.screenshot({path:info.outputPath('split-selection.png')});
    const select=buttons(page,/REF-B.*Store B.*3 EA/),confirm=page.locator('#beamActionConfirmation');
    await select.click();
    await expect(confirm).toContainText('Store B · REF-B (3 EA)');
    await confirm.getByRole('button',{name:'확인',exact:true}).press('Enter');
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button',{name:'취소',exact:true}).click();
    await expect(select).toBeVisible();
    await select.click();
    await confirm.getByRole('button',{name:'확인',exact:true}).click();
    const folder=page.locator('#workFolderDialog');
    await expect(folder.getByRole('heading')).toHaveText('작업 2 · Store B');
    await expect(buttons(page,/REF-B/)).toBeVisible();
    await expect(buttons(page,/REF-A/)).toHaveCount(0);
    await buttons(page,'뒤로').click();
    const downloaded=page.waitForEvent('download');
    await buttons(page,'변경사항 저장').click();
    const work=JSON.parse(await buffer(await (await downloaded).createReadStream(),{encoding:'utf8'}));
    expect(work.scans).toEqual([scans[0]]);
    expect(work.workWaybill).toBe('000042');
    expect(work.workSheets).toHaveLength(1);
    const child=work.workSheets[0];
    expect(child.scans).toEqual(scans.slice(1).map(event=>({...event,batch:child.currentBatch})));
    expect(child.workWaybill).toBeUndefined();
    await page.reload();
    await page.locator('#backup').setInputFiles(asFile(work));
    await expect(page.locator('#barcode')).toBeEnabled();
    await page.locator('#beamHomeBack').click();
    if(!await page.locator('#beamHome').isVisible())await page.locator('#beamHomeBack').click();
    await openWorkFolderManager(page);
    await buttons(page,/미분류 작업/).click();
    await buttons(page,/작업 2 · Store B/).click();
    await buttons(page,/REF-B/).click();
    await expect(page.locator('#barcode')).toBeEnabled();
    await expect(page.locator('#lastScannedProgress')).toHaveText(/3\s*\/\s*5/);
  });
});

test('a finished ASN stays locked and keeps the reported discrepancy after splitting and restore',async({beam:page})=>{
  await start(page,{...fixture,receipt:'B',store:'Store B'},async()=>{
    await clickReceiptAction(page,'#confirmInspection');
    await page.locator('#confirmDifferenceAccept').click();
    await expect(page.locator('#barcode')).toBeDisabled();
    await clickReceiptAction(page,'#returnReview');
    await page.getByRole('button',{name:'고객사에 전달했어요',exact:true}).click();
    await page.locator('#discrepancyReviewClose').click();
  });
  await buttons(page,/REF-B.*Store B.*3 EA/).click();
  await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
  await expect(page.locator('#workFolderDialog').getByRole('heading')).toHaveText('작업 2 · Store B');
  await expect(buttons(page,/REF-B.*고객사 답변 대기/)).toBeVisible();
  await buttons(page,'뒤로').click();
  const downloaded=page.waitForEvent('download');
  await buttons(page,'변경사항 저장').click();
  const work=JSON.parse(await buffer(await (await downloaded).createReadStream(),{encoding:'utf8'}));
  expect(work.confirmations).toEqual([]);
  const [child]=work.workSheets,[record]=child.confirmations;
  expect(record).toMatchObject({batch:child.currentBatch,originalBatch:'legacy-first',at:new Date(at).toISOString(),outcome:'difference'});
  expect(JSON.parse(record.signature.split('v2:sha256-chunks:')[1]).slice(1,3)).toEqual(['legacy-first','B']);
  await page.reload();
  await page.locator('#backup').setInputFiles(asFile(work));
  await expect(page.locator('#barcode')).toBeEnabled();
  await page.locator('#beamHomeBack').click();
  if(!await page.locator('#beamHome').isVisible())await page.locator('#beamHomeBack').click();
  await openWorkFolderManager(page);
  await buttons(page,/미분류 작업/).click();
  await buttons(page,/작업 2 · Store B/).click();
  await buttons(page,/REF-B.*고객사 답변 대기/).click();
  await expect(page.locator('#barcode')).toBeDisabled();
  await expect(page.locator('#activeAsnMark .asn-tab-mark')).toHaveAttribute('data-outcome','difference');
  await expect(page.locator('#confirmInspection')).toBeHidden();
});
