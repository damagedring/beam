import { expect } from '@playwright/test';
import { buffer } from 'node:stream/consumers';
import { test } from './beam-fixture.mjs';

test.use({viewport:{width:390,height:820},isMobile:true,hasTouch:true});

const at='2026-04-20T02:30:00.000Z';
const scans=(id,batch,receipt)=>[{id,batch,receipt,barcode:'0001',kind:'barcode',at,qty:1}];
const backup={
  version:1,workNumber:1,currentBatch:'B',searchMode:'b2b',receipt:'ASN-B',
  data:{raw:['B','D'].map(id=>({receipt:'ASN-'+id,seller:'Fiction Store',storeCode:'0007',returnTracking:'000'+id,barcode:'0001',sku:'SKU-A',qty:8})),sku:[{sku:'SKU-A',barcode:'0001'}],loc:[]},
  scans:scans('physical-B','B','ASN-B'),pending:[],
  confirmations:[{receipt:'ASN-B',batch:'B',signature:'prior',outcome:'difference',at}],
  workSheets:[{workNumber:2,currentBatch:'D',searchMode:'b2b',receipt:'ASN-D',scans:scans('physical-D','D','ASN-D'),pending:[],audit:[]}],
};

test('mobile work folders import without replacing live work and persist distinct same-SKU scans',async({beam:page})=>{
  const dlg=page.locator('#workFolderDialog');
  const folder=page.getByRole('button',{name:'작업폴더'});
  await expect(folder.locator('img')).toBeVisible();
  expect(await folder.locator('img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  await folder.click();
  await dlg.getByRole('button',{name:'＋ 새 작업폴더'}).click();
  await dlg.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('성수점 반품');
  await dlg.locator('input[type=file]').setInputFiles({name:'saved-014.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await dlg.getByRole('checkbox').first().check();
  await dlg.getByRole('checkbox').last().check();
  await dlg.getByRole('button',{name:'폴더 만들기'}).click();
  await expect(dlg.getByRole('heading')).toHaveText('성수점 반품');
  const all=dlg.getByRole('checkbox',{name:/전체 선택/});
  const first=dlg.getByRole('checkbox',{name:/ASN-B/});
  await expect(all).toBeChecked();
  await expect(all).toHaveAccessibleName(/전체 선택 2 \/ 2건/);
  await all.uncheck();
  await expect(dlg.getByRole('button',{name:'합산 확인'})).toBeDisabled();
  await first.check();
  await expect(all).toHaveJSProperty('indeterminate',true);
  await expect(all).toHaveAccessibleName(/전체 선택 1 \/ 2건/);
  await dlg.getByRole('button',{name:/Fiction Store/}).first().click();
  await expect(dlg.getByText('1 / 2',{exact:true})).toBeVisible();
  await dlg.getByRole('button',{name:/다음 기록/}).click();
  await expect(dlg.getByText('ASN-D',{exact:true})).toBeVisible();
  await dlg.locator('[data-folder-back]').click();
  await expect(first).toBeChecked();
  await expect(all).toHaveJSProperty('indeterminate',true);
  await all.click();
  await expect(all).toBeChecked();
  await dlg.getByRole('button',{name:'합산 확인'}).click();
  await expect(dlg.getByRole('button',{name:'XLSX 저장'})).toBeDisabled();
  for(let i=0;i<2;i++){
    const form=dlg.locator('form').first();
    await form.getByRole('textbox',{name:'내부 등급 코드'}).fill('A');
    await form.getByRole('combobox',{name:'실물 상태'}).selectOption('SELLABLE');
    await form.getByRole('button',{name:'이 기록 확인'}).click();
  }
  await expect(dlg.getByText('확정 수량 · 2 / 2 Units')).toBeVisible();
  const rows=await page.evaluate(async()=>{
    const {createReturnWorkStore}=await import(new URL('features/returns/work-management.js',document.baseURI));
    const {defaultInspectionWorkspace}=await import(new URL('platform/inspection-completion-record.js',document.baseURI));
    const repo=createReturnWorkStore(defaultInspectionWorkspace);
    const [r]=await repo.list();
    return (await repo.read(r.id)).selection.observations.map(e=>e.id);
  });
  expect(rows).toEqual(['physical-B','physical-D']);
  await dlg.getByRole('button',{name:'닫기'}).click();
  await expect(folder).toBeFocused();
  await page.reload();
  await folder.click();
  await dlg.getByRole('textbox',{name:'폴더 이름으로 검색'}).fill('한남');
  await expect(dlg.getByText('검색 결과가 없어요.')).toBeVisible();
  await dlg.getByRole('textbox',{name:'폴더 이름으로 검색'}).fill('성수');
  await expect(dlg.getByRole('button',{name:/성수점 반품/})).toBeVisible();
  await dlg.screenshot({path:test.info().outputPath('folder-directory.png')});
  await dlg.getByRole('button',{name:/성수점 반품/}).click();
  await dlg.screenshot({path:test.info().outputPath('folder-detail.png')});
  await dlg.getByRole('button',{name:'닫기'}).click();
  await page.locator('#beamHomeReturns').click();
  await expect(page.locator('#beamQuery')).toBeVisible();
  await expect(page.locator('#beamQuery')).toHaveValue('');
  await page.getByRole('button',{name:'Settings'}).click();
  await page.locator('#helpLauncher').click();
  const help=page.getByRole('dialog',{name:'도움말 · 예제'});
  page.once('dialog',message=>message.accept());
  await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
  await expect(help.getByRole('status')).toContainText('예제를 불러왔습니다');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  await page.locator('#beamHomeBack').click();
  await folder.click();
  await dlg.getByRole('button',{name:/성수점 반품/}).click();
  await dlg.getByRole('button',{name:'합산 확인'}).click();
  const pending=page.waitForEvent('download');
  await dlg.getByRole('button',{name:'XLSX 저장'}).click();
  const download=await pending;
  expect(download.suggestedFilename()).toBe('Return-Orders.xlsx');
  const xlsx=(await buffer(await download.createReadStream())).toString('utf8');
  expect(xlsx).toContain('Return Orders');
  expect(xlsx).toContain('SKU-A');
  expect(xlsx).toMatch(/t="n"><v>2<\/v>/);
  expect(xlsx).toContain('ASN-B');
  expect(xlsx).toContain('ASN-D');

  await dlg.locator('[data-folder-back]').click();
  await dlg.getByRole('checkbox',{name:/ASN-D/}).uncheck();
  await dlg.getByRole('button',{name:'합산 확인'}).click();
  await expect(dlg.getByText('확정 수량 · 1 / 1 Units')).toBeVisible();
  const narrowed=page.waitForEvent('download');
  await dlg.getByRole('button',{name:'XLSX 저장'}).click();
  const subset=(await buffer(await (await narrowed).createReadStream())).toString('utf8');
  expect(subset).toContain('ASN-B');
  expect(subset).not.toContain('ASN-D');
  expect(subset).toMatch(/t="n"><v>1<\/v>/);

  await dlg.locator('[data-folder-back]').click();
  await dlg.locator('[data-folder-back]').click();
  await dlg.getByRole('button',{name:'＋ 새 작업폴더'}).click();
  await dlg.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('다른 폴더');
  await dlg.locator('input[type=file]').setInputFiles({name:'different-014.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
    ...backup, currentBatch:'E',receipt:'ASN-E',scans:scans('physical-E','E','ASN-E'),workSheets:[],confirmations:[],
    data:{...backup.data,raw:[{...backup.data.raw[0],receipt:'ASN-E',returnTracking:'000E'}]},
  }))});
  await dlg.getByRole('checkbox',{name:/ASN-E/}).check();
  await dlg.getByRole('button',{name:'폴더 만들기'}).click();
  await expect(dlg.getByRole('heading')).toHaveText('다른 폴더');
  await all.uncheck();
  await all.check();
  await expect(dlg.getByRole('checkbox',{name:/ASN-E/})).toBeChecked();
  await expect(dlg.getByRole('checkbox',{name:/ASN-B|ASN-D/})).toHaveCount(0);
  await expect(all).toHaveAccessibleName(/전체 선택 1 \/ 1건/);
  await dlg.locator('[data-folder-back]').click();
  await dlg.getByRole('button',{name:/성수점 반품/}).click();
  await expect(all).toHaveAccessibleName(/전체 선택 2 \/ 2건/);
  await expect(first).toBeChecked();
});
