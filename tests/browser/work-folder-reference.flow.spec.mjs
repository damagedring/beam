import { expect } from '@playwright/test';
import { buffer } from 'node:stream/consumers';
import { openWorkFolderManager, test } from './beam-fixture.mjs';

async function seedLegacyFolders(page) {
  return page.evaluate(async()=>{
    const load=path=>import(new URL(path,document.baseURI));
    const [{createIndexedRecoveryStore},{defaultInspectionWorkspace}]=await Promise.all([
      load('platform/indexed-recovery.js'),load('platform/inspection-completion-record.js'),
    ]);
    const store=createIndexedRecoveryStore(undefined,'beam-return-work-management');
    const at='2026-04-20T02:30:00.000Z', workspaceId=defaultInspectionWorkspace;
    const scan=(id,batch,sku,qty,assignedAsn)=>({id,batch,sku,qty,assignedAsn,observedAsn:assignedAsn,
      at,store:'Fictional Store',storeCode:'0007',barcode:'',code:sku,pending:false});
    const a=scan('scan-a','mixed','A',13,'ASN-STORED');
    const c=scan('scan-c','mixed','C',1,'ASN-STORED');
    const z=scan('scan-z','unrelated','C',1,'ASN-UNRELATED');
    const record=(id,name,batches,observations,reference,innerCartons=[])=>({
      id,name,workspaceId,revision:1,updatedAt:at,version:1,key:JSON.stringify(['return-work',workspaceId,id]),
      selection:{batches,observations,reference},
      decisions:new Map(observations.map(event=>[event.id,{grades:[{code:'A',condition:'SELLABLE',qty:event.qty}]}])),
      innerCartons,
    });
    const source=record('source','원본 검수 폴더',['mixed'],[a,c],[{asn:'ASN-STORED',sku:'C'},{asn:'ASN-OTHER',sku:'C'}],
      [{id:'internal-box-key',labeledSku:'A',markedQty:14,outerBox:'0031',waybill:'00001234',confirmed:true,
        entries:[{id:a.id,qty:13},{id:c.id,qty:1}]}]);
    const target=record('target','이동 대상 폴더',['unrelated'],[z],[{asn:'ASN-UNRELATED',sku:'C'}]);
    return await Promise.all([store.write(source,null),store.write(target,null)]);
  });
}

test('moving older carton evidence preserves its comparison in a downloaded folder subset',async({beam:page})=>{
  const modal=page.locator('#workFolderDialog');
  const button=name=>modal.getByRole('button',{name,exact:typeof name==='string'});
  const check=name=>modal.getByRole('checkbox',{name});
  await page.locator('#beamHomeReturns').click();
  await page.getByRole('button',{name:'Settings'}).click();
  await page.locator('#helpLauncher').click();
  const help=page.getByRole('dialog',{name:'도움말 · 예제'});
  await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
  if (await page.locator('#beamActionConfirmation').isVisible()) await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
  await expect(help.getByRole('status')).toContainText('예제를 불러왔습니다');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  await page.locator('#beamHomeBack').click();

  expect(await seedLegacyFolders(page)).toEqual([true,true]);
  await openWorkFolderManager(page);
  await button(/원본 검수 폴더/).click();
  await button('기록 이동').click();
  await check(/ASN-STORED/).check();
  await button('옮길 곳 선택').click();
  await button(/이동 대상 폴더/).click();
  await button('여기로 이동').click();
  await expect(modal.getByRole('heading')).toHaveText('이동 대상 폴더');
  await check(/ASN-UNRELATED/).uncheck();
  await button('합산 확인').click();
  await button('ASN 작성용 상세 검토').click();
  await expect(modal.getByText('확정 수량 · 14 / 14 Units')).toBeVisible();
  const download=page.waitForEvent('download');
  await button('XLSX 저장').click();
  const xlsx=(await buffer(await (await download).createReadStream())).toString('utf8');
  expect(xlsx).toContain('ASN-OTHER / ASN-STORED');
  expect(xlsx).toContain('00001234');
  expect(xlsx).not.toContain('ASN-UNRELATED');
  expect(xlsx).not.toContain('internal-box-key');
});
