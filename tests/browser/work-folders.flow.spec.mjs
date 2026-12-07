import { expect } from '@playwright/test';
import { buffer } from 'node:stream/consumers';
import { openWorkFolderManager, test } from './beam-fixture.mjs';
import { annexMapping, chooseReferenceFile, combinedWorkbook, expectImported, mapConfirm, mapWorkbook, referenceSettings } from './reference-fixture.mjs';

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
  await openWorkFolderManager(page);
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
  await dlg.getByRole('button',{name:'ASN 작성용 상세 검토'}).click();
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
  await dlg.getByRole('button',{name:'홈으로 돌아가기',exact:true}).click();
  await expect(folder).toBeFocused();
  await page.reload();
  await openWorkFolderManager(page);
  await dlg.getByRole('textbox',{name:'폴더 이름으로 검색'}).fill('한남');
  await expect(dlg.getByText('검색 결과가 없어요.')).toBeVisible();
  await dlg.getByRole('textbox',{name:'폴더 이름으로 검색'}).fill('성수');
  await expect(dlg.getByRole('button',{name:/성수점 반품/})).toBeVisible();
  await dlg.screenshot({path:test.info().outputPath('folder-directory.png')});
  await dlg.getByRole('button',{name:/성수점 반품/}).click();
  await dlg.screenshot({path:test.info().outputPath('folder-detail.png')});
  await dlg.getByRole('button',{name:'홈으로 돌아가기',exact:true}).click();
  await page.locator('#beamHomeReturns').click();
  await expect(page.locator('#beamQuery')).toBeVisible();
  await expect(page.locator('#beamQuery')).toHaveValue('');
  await page.getByRole('button',{name:'Settings'}).click();
  await page.locator('#helpLauncher').click();
  const help=page.getByRole('dialog',{name:'도움말 · 예제'});
  await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
  if (await page.locator('#beamActionConfirmation').isVisible()) await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
  await expect(help.getByRole('status')).toContainText('예제를 불러왔습니다');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  await page.locator('#beamHomeBack').click();
  await openWorkFolderManager(page);
  await dlg.getByRole('button',{name:/성수점 반품/}).click();
  await dlg.getByRole('button',{name:'합산 확인'}).click();
  await dlg.getByRole('button',{name:'ASN 작성용 상세 검토'}).click();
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
  await dlg.locator('[data-folder-back]').click();
  await dlg.getByRole('checkbox',{name:/ASN-D/}).uncheck();
  await dlg.getByRole('button',{name:'합산 확인'}).click();
  await dlg.getByRole('button',{name:'ASN 작성용 상세 검토'}).click();
  await expect(dlg.getByText('확정 수량 · 1 / 1 Units')).toBeVisible();
  const narrowed=page.waitForEvent('download');
  await dlg.getByRole('button',{name:'XLSX 저장'}).click();
  const subset=(await buffer(await (await narrowed).createReadStream())).toString('utf8');
  expect(subset).toContain('ASN-B');
  expect(subset).not.toContain('ASN-D');
  expect(subset).toMatch(/t="n"><v>1<\/v>/);

  await dlg.locator('[data-folder-back]').click();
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

test('home folders file the work list without replacing live batches or losing the ASN entry',async({beam:page},info)=>{
  const dlg=page.locator('#workFolderDialog'), shortcut=page.locator('#workSidebarToggle');
  const data={...backup, workSheets:[...backup.workSheets,{workNumber:3,currentBatch:'E',searchMode:'b2b',
    receipt:'ASN-E',scans:[],pending:[],audit:[]},{workNumber:4,currentBatch:'C',searchMode:'b2c',receipt:'CUSTOMER-C',
    scans:scans('physical-C','C','CUSTOMER-C'),pending:[],audit:[]}],data:{...backup.data,raw:[
    ...backup.data.raw.map(row=>({...row,returnChannel:'b2b'})),{receipt:'ASN-E',returnChannel:'b2b',seller:'Empty yet',barcode:'0001',sku:'SKU-A',qty:2},
    {receipt:'CUSTOMER-C',returnChannel:'b2c',barcode:'0001',sku:'SKU-A',qty:2},
  ]}};
  await page.locator('#backup').setInputFiles({name:'work-list.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  await expect(page.locator('#sheetWorkspace')).toBeVisible();
  await page.locator('#fileMenuButton').click();
  await shortcut.click();
  await expect(dlg.getByRole('heading')).toHaveText('미분류 작업');
  await expect(dlg.getByRole('checkbox')).toHaveCount(4);
  await dlg.getByRole('textbox',{name:'작업 이름 · ASN 검색'}).fill('ASN-D');
  await expect(dlg.getByRole('checkbox')).toHaveCount(1);
  await dlg.getByRole('button',{name:/작업 2/}).click();
  await dlg.getByRole('button',{name:/ASN-D/}).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByRole('main',{name:'선택 오더 검수: ASN-D'})).toBeVisible();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*8/);
  await page.locator('#beamHomeBack').click();

  await openWorkFolderManager(page);
  await dlg.getByRole('button',{name:/미분류 작업 4/}).click();
  await expect(dlg.getByRole('checkbox')).toHaveCount(4);
  await dlg.screenshot({path:info.outputPath('unfiled-phone.png')});
  await dlg.getByRole('checkbox',{name:/작업 1/}).check();
  await dlg.getByRole('checkbox',{name:/작업 3/}).check();
  await dlg.getByRole('checkbox',{name:/작업 4/}).check();
  await dlg.getByRole('button',{name:'폴더에 담기'}).click();
  await dlg.getByRole('button',{name:'＋ 새 작업폴더'}).click();
  await dlg.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('분류한 반품');
  await expect(dlg.getByRole('checkbox',{name:/작업 1/})).toBeChecked();
  await expect(dlg.getByRole('checkbox',{name:/작업 3/})).toBeChecked();
  await dlg.getByRole('button',{name:'폴더 만들기'}).click();
  await expect(dlg.getByRole('heading')).toHaveText('분류한 반품');
  await expect(dlg.getByRole('checkbox',{name:/작업 1/})).toBeChecked();
  await expect(dlg.getByRole('checkbox',{name:/작업 3/})).toBeChecked();
  const all=dlg.getByRole('checkbox',{name:/전체 선택/});
  await all.uncheck();
  await dlg.getByRole('checkbox',{name:/작업 4/}).check();
  await expect(dlg.getByRole('button',{name:'합산 확인'})).toBeDisabled();
  await all.click();
  await dlg.locator('[data-folder-back]').click();
  await dlg.getByRole('button',{name:/미분류 작업 1/}).click();
  await expect(dlg.getByRole('checkbox',{name:/작업 2/})).toBeVisible();
  await expect(dlg.getByRole('checkbox',{name:/작업 1|작업 3/})).toHaveCount(0);
  await dlg.getByRole('checkbox',{name:/작업 2/}).check();
  await dlg.getByRole('button',{name:'폴더에 담기'}).click();
  await dlg.getByRole('button',{name:/분류한 반품/}).click();
  await dlg.getByRole('button',{name:'기록 담기'}).click();
  await expect(dlg.getByRole('checkbox',{name:/작업 2/})).toBeChecked();
  await dlg.getByRole('button',{name:/작업 1/}).click();
  await dlg.getByRole('button',{name:/ASN-B/}).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByRole('main',{name:'선택 오더 검수: ASN-B'})).toBeVisible();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*8/);
  await page.locator('#beamHomeBack').click();
  await openWorkFolderManager(page);
  await dlg.getByRole('button',{name:/미분류 작업 0/}).click();
  await expect(dlg.getByText('미분류 작업이 없어요.')).toBeVisible();
});

test('a linked folder exports new same-SKU scans and removes undone scans from XLSX',async({beam:page},info)=>{
  const dlg=page.locator('#workFolderDialog');
  await page.locator('#beamHomeReturns').click();
  await page.getByRole('button',{name:'Settings'}).click();
  await page.locator('#helpLauncher').click();
  const help=page.getByRole('dialog',{name:'도움말 · 예제'});
  await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
  if (await page.locator('#beamActionConfirmation').isVisible()) await page.locator('#beamActionConfirmation').getByRole('button',{name:'확인',exact:true}).click();
  await expect(help.getByRole('status')).toContainText('예제를 불러왔습니다');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  const search=page.locator('#beamQuery');
  await search.fill('0003-0001-7001');await search.press('Enter');
  const barcode=page.locator('#barcode');
  await barcode.fill('CLB00602');await barcode.press('Enter');
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
  await page.locator('#beamHomeBack').click();await openWorkFolderManager(page);
  await dlg.getByRole('button',{name:/미분류 작업 1/}).click();
  await dlg.getByRole('checkbox').first().check();
  await dlg.getByRole('button',{name:'폴더에 담기'}).click();
  await dlg.getByRole('button',{name:'＋ 새 작업폴더'}).click();
  await dlg.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('가상 작업');
  await dlg.getByRole('button',{name:'폴더 만들기'}).click();
  await dlg.getByRole('button',{name:/작업 1/}).click();
  await dlg.getByRole('button',{name:/작업 열기/}).click();
  await barcode.fill('CLB00602');await barcode.press('Enter');
  await expect(page.locator('#lastScannedProgress')).toHaveText(/2\s*\/\s*6/);
  await page.locator('#beamHomeBack').click();await openWorkFolderManager(page);
  await dlg.getByRole('button',{name:/가상 작업/}).click();
  await dlg.getByRole('button',{name:'합산 확인'}).click();
  await dlg.getByRole('button',{name:'ASN 작성용 상세 검토'}).click();

  async function confirmOne(){
    const form=dlg.locator('form').first();
    await form.getByRole('textbox',{name:'내부 등급 코드'}).fill('A');
    await form.getByRole('combobox',{name:'실물 상태'}).selectOption('SELLABLE');
    await form.getByRole('button',{name:'이 기록 확인'}).click();
  }
  async function checkWorkbook(units){
    await expect(dlg.getByText('확정 수량 · '+units+' / '+units+' Units')).toBeVisible();
    const pending=page.waitForEvent('download');
    await dlg.getByRole('button',{name:'XLSX 저장'}).click();
    const file=await pending;
    await file.saveAs(info.outputPath('live-folder-'+units+'.xlsx'));
    const xlsx=(await buffer(await file.createReadStream())).toString('utf8');
    expect(xlsx).toContain('CL-IM-06-02');
    expect(xlsx).toContain('<c r="I2" t="n"><v>'+units+'</v></c>');
    expect(xlsx.match(/>CL-IM-06-02<[/]t>/g)).toHaveLength(units+1);
  }
  await confirmOne();await confirmOne();
  await checkWorkbook(2);
  await dlg.screenshot({path:info.outputPath('latest-review-phone.png')});
  await dlg.locator('[data-folder-back]').click();
  await dlg.locator('[data-folder-back]').click();
  await dlg.getByRole('button',{name:/작업 1/}).click();
  await dlg.getByRole('button',{name:/작업 열기/}).click();
  await page.locator('#undo').click();
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
  await page.locator('#beamHomeBack').click();await openWorkFolderManager(page);
  await dlg.getByRole('button',{name:/가상 작업/}).click();
  await dlg.getByRole('button',{name:'합산 확인'}).click();
  await dlg.getByRole('button',{name:'ASN 작성용 상세 검토'}).click();
  await expect(dlg.locator('form')).toHaveCount(0);
  await checkWorkbook(1);
  await dlg.locator('[data-folder-back]').click();
  await dlg.locator('[data-folder-back]').click();
  await dlg.getByRole('button',{name:'기록 이동'}).click();
  await dlg.getByRole('checkbox',{name:/전체 선택/}).check();
  await dlg.getByRole('button',{name:'옮길 곳 선택'}).click();
  await dlg.getByRole('button',{name:'＋ 새 작업폴더'}).click();
  await dlg.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('가상 작업 이동');
  await dlg.getByRole('button',{name:'여기로 이동'}).click();
  await expect(dlg.getByRole('heading')).toHaveText('가상 작업 이동');
  await dlg.getByRole('button',{name:/작업 1/}).click();
  await dlg.getByRole('button',{name:/작업 열기/}).click();
  await page.locator('#undo').click();
  await page.locator('#beamHomeBack').click();await openWorkFolderManager(page);
  await dlg.getByRole('button',{name:/가상 작업 이동/}).click();
  await dlg.getByRole('button',{name:'합산 확인'}).click();
  await dlg.getByRole('button',{name:'ASN 작성용 상세 검토'}).click();
  await expect(dlg.getByText('확정 수량 · 0 / 0 Units')).toBeVisible();
  await expect(dlg.getByRole('button',{name:'XLSX 저장'})).toBeDisabled();
  await dlg.locator('[data-folder-back]').click();
  await dlg.locator('[data-folder-back]').click();
  await expect(dlg.getByRole('button',{name:'합산 확인'})).toBeDisabled();
});

test('moves only explicitly selected records between folders and through Unfiled',async({beam:page},info)=>{
  const dlg=page.locator('#workFolderDialog');
  const button=name=>dlg.getByRole('button',{name,exact:typeof name==='string'});
  const field=name=>dlg.getByRole('textbox',{name,exact:true});
  const check=name=>dlg.getByRole('checkbox',{name});
  const back=()=>dlg.locator('[data-folder-back]').click();
  const move=async label=>{
    const control=button('기록 이동');
    await expect(control).toHaveText('');
    await expect(control.locator('svg[aria-hidden=true]')).toBeVisible();
    const bounds=await control.boundingBox();
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    await control.tap();
    await expect(button('옮길 곳 선택')).toBeDisabled();
    await check(label).check();
    await button('옮길 곳 선택').click();
  };
  await openWorkFolderManager(page);
  await button('＋ 새 작업폴더').click();
  await field('폴더 이름').fill('원본 폴더');
  await dlg.locator('input[type=file]').setInputFiles({name:'move-014.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await check(/ASN-B/).check();await check(/ASN-D/).check();
  await button('폴더 만들기').click();
  await button('합산 확인').click();
  await button('ASN 작성용 상세 검토').click();
  const form=dlg.locator('form').first();
  await form.getByRole('textbox',{name:'내부 등급 코드'}).fill('A');
  await form.getByRole('combobox',{name:'실물 상태'}).selectOption('SELLABLE');
  await form.getByRole('button',{name:'이 기록 확인'}).click();
  await expect(dlg.getByText('확정 수량 · 1 / 2 Units')).toBeVisible();
  await back();
  await back();
  await move(/ASN-B/);
  await dlg.screenshot({path:info.outputPath('move-destination.png')});
  await button('＋ 새 작업폴더').click();
  await field('폴더 이름').fill('확인한 반품');
  await button('여기로 이동').click();
  await expect(dlg.getByRole('heading')).toHaveText('확인한 반품');
  await expect(check(/ASN-D/)).toHaveCount(0);
  await button('합산 확인').click();
  await button('ASN 작성용 상세 검토').click();
  await expect(dlg.getByText('확정 수량 · 1 / 1 Units')).toBeVisible();
  await expect(dlg.locator('form')).toHaveCount(0);
  await back();
  await back();
  await move(/ASN-B/);
  await button(/미분류 작업/).click();
  await button('여기로 이동').click();
  await expect(dlg.getByRole('heading')).toHaveText('미분류로 옮긴 기록');
  await button('홈으로 돌아가기').click();
  await page.reload();
  await openWorkFolderManager(page);
  await button(/미분류 작업 1/).click();
  await button(/미분류로 옮긴 기록 1/).click();
  await move(/ASN-B/);
  await field('폴더 이름으로 검색').fill('원본');
  await button(/원본 폴더/).click();
  await button('여기로 이동').click();
  await expect(check(/ASN-B/)).toBeChecked();
  await expect(check(/ASN-D/)).toBeChecked();
  await button('합산 확인').click();
  await button('ASN 작성용 상세 검토').click();
  await expect(dlg.getByText('확정 수량 · 1 / 2 Units')).toBeVisible();
  const state=await page.evaluate(async()=>{
    const {createReturnWorkStore}=await import(new URL('features/returns/work-management.js',document.baseURI));
    const {defaultInspectionWorkspace}=await import(new URL('platform/inspection-completion-record.js',document.baseURI));
    const repo=createReturnWorkStore(defaultInspectionWorkspace), folders=await repo.list();
    const base=folders.find(r=>r.name==='원본 폴더'), empty=folders.find(r=>r.name==='확인한 반품');
    const before=await repo.read(base.id), dest=await repo.read(empty.id);
    const retainedBefore=Object.fromEntries(folders.map(f=>[f.id,f.batches]));
    const save=await repo.save(before,before.revision);
    const staleMove=await repo.move(before,dest,new Set(['B']));
    const retainedAfter=Object.fromEntries((await repo.list()).map(f=>[f.id,f.batches]));
    return {save,staleMove,retainedBefore,retainedAfter,events:before.selection.observations.map(e=>e.id).sort()};
  });
  expect(state.save).toBe(true);
  expect(state.staleMove).toBe(false);
  expect(state.retainedBefore).toEqual(state.retainedAfter);
  expect(state.events).toEqual(['physical-B','physical-D']);
});

test('scan totals saves hundreds of unreviewed SKU rows without entries or losing scans',async({beam:page},info)=>{
  const dlg=page.locator('#workFolderDialog');
  const orderB='00000000000000001', orderD='00000000000000002';
  const catalog=Array.from({length:301},(_,i)=>({sku:'DRAFT-SKU-'+i,barcode:'DRAFT-CODE-'+i}));
  const raw=catalog.flatMap(item=>['B','D'].map(key=>({...backup.data.raw[key==='B'?0:1],
    ...item,external:key==='B'?orderB:orderD})));
  const entries=key=>catalog.map(({barcode},i)=>({id:key+'-'+i,barcode,kind:'barcode',at,
    receipt:'ASN-'+key,batch:key,qty:1}));
  const large={...backup,data:{...backup.data,raw,sku:catalog},scans:entries('B'),
    pending:[{id:'B-unknown',barcode:'UNKNOWN-DRAFT',kind:'barcode',at,batch:'B',qty:1,holdOrigin:'ASN-B'}],
    workSheets:[{...backup.workSheets[0],scans:entries('D')}]};
  const button=name=>dlg.getByRole('button',{name,exact:true});
  await openWorkFolderManager(page);
  await button('＋ 새 작업폴더').click();
  await dlg.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('다품목 작업');
  await dlg.locator('input[type=file]').setInputFiles({name:'large.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(large))});
  await dlg.getByRole('checkbox',{name:/ASN-B/}).check();
  await dlg.getByRole('checkbox',{name:/ASN-D/}).check();
  await button('폴더 만들기').click();
  await button('합산 확인').click();
  await expect(dlg.getByRole('listitem')).toHaveCount(2);
  await expect(dlg.getByRole('listitem').nth(0)).toContainText(orderB);
  await expect(dlg.getByRole('listitem').nth(1)).toContainText(orderD);
  await expect(dlg.locator('input,form')).toHaveCount(0);
  await expect(button('스캔 합산 XLSX 저장')).toBeVisible();
  await dlg.screenshot({path:info.outputPath('draft-totals-phone.png')});
  const pending=page.waitForEvent('download');
  await button('스캔 합산 XLSX 저장').click();
  const file=await pending;
  expect(file.suggestedFilename()).toBe('Return-Scan-Totals.xlsx');
  const bytes=[...await buffer(await file.createReadStream())];
  const sheets=await page.evaluate(async bytes=>{
    const {createWorkbookSource}=await import(new URL('import/workbook-source.js',document.baseURI));
    const book=await createWorkbookSource(new File([new Uint8Array(bytes)],'draft.xlsx')).openRead({MetadataParser:DOMParser,language:'en'});
    return Promise.all([1,2,3].map(async n=>{
      const sheet=await book.xml('xl/worksheets/sheet'+n+'.xml');
      return [...sheet.getElementsByTagNameNS('*','row')].map(row=>[...row.children].map(cell=>cell.textContent));
    }));
  },bytes);
  const [totals,orders,evidence]=sheets;
  expect(totals.slice(1).reduce((sum,row)=>sum+Number(row[7]),0)).toBe(603);
  expect(totals.slice(1).find(row=>row[8]==='UNKNOWN-DRAFT')).toMatchObject({3:'',5:'',7:'1'});
  expect(orders.slice(1)).toEqual([['1',orderB],['2',orderD]]);
  expect(evidence).toHaveLength(604);
  expect(evidence.slice(1).filter(row=>row[9]==='DRAFT-SKU-0')).toHaveLength(2);
  await button('ASN 작성용 상세 검토').click();
  await expect(dlg.locator('form')).toHaveCount(1);
  await expect(button('XLSX 저장')).toBeDisabled();
});

test('draft totals use the connected master and retain the operator-mapped Return Orders headers',async({beam:page})=>{
  const rawCode='0001234567890', masterSku='CATALOG-SKU';
  await page.locator('#beamHomeReturns').click();
  await chooseReferenceFile(page,await referenceSettings(page),combinedWorkbook({
    catalog:[
      ['Product Barcode','SKU','Product Name'],
      [rawCode,masterSku,'Catalog article'],
    ],
  }));
  await page.getByRole('combobox',{name:'SKU Master'}).selectOption({label:'Product Catalog'});
  await mapConfirm(await mapWorkbook(page,'Fictional Annex',annexMapping)).click();
  const master=page.getByRole('dialog',{name:'SKU Master · 열 연결'});
  await master.getByRole('combobox',{name:'헤더 행'}).selectOption('0');
  for(const [field,label] of [['상품 바코드','A · Product Barcode'],['상품 코드','B · SKU'],['상품명','C · Product Name']]){
    await master.getByRole('combobox',{name:field,exact:true}).selectOption({label});
  }
  await mapConfirm(master).click();
  await expectImported(page);
  await page.locator('#beamHomeBack').click();
  const dlg=page.locator('#workFolderDialog'),button=name=>dlg.getByRole('button',{name,exact:true});
  await openWorkFolderManager(page);
  await button('＋ 새 작업폴더').click();
  await dlg.getByRole('textbox',{name:'폴더 이름',exact:true}).fill('상품마스터 대조');
  const [prior,repeat,unresolved]=['old','repeat','unknown'].map((id,i)=>({
    ...scans(id,'B','ASN-B')[0],barcode:i===2?'UNKNOWN-MASTER':rawCode,qty:i===0?2:1,
  }));
  const doc={...backup,workSheets:[],scans:[prior,repeat,unresolved],data:{raw:[
    {...backup.data.raw[0],barcode:rawCode,sku:'ARCHIVED-SKU'}, {...backup.data.raw[0],barcode:'UNKNOWN-MASTER',sku:'UNMATCHED-OLD-SKU'}],sku:[],loc:[]}};
  await dlg.locator('input[type=file]').setInputFiles({name:'before-master.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});
  await dlg.getByRole('checkbox',{name:/ASN-B/}).check();
  await button('폴더 만들기').click();
  await button('합산 확인').click();
  const pending=page.waitForEvent('download');
  await button('스캔 합산 XLSX 저장').click();
  const bytes=[...await buffer(await (await pending).createReadStream())];
  const {rows,skusAfter}=await page.evaluate(async bytes=>{
    const load=path=>import(new URL(path,document.baseURI));
    const {createWorkbookSource}=await load('import/workbook-source.js');
    const book=await createWorkbookSource(new File([new Uint8Array(bytes)],'draft.xlsx')).openRead({MetadataParser:DOMParser,language:'en'});
    const rows=await Promise.all([1,3].map(async n=>[...(await book.xml('xl/worksheets/sheet'+n+'.xml')).getElementsByTagNameNS('*','row')]
      .map(row=>[...row.children].map(cell=>cell.textContent))));
    const {createReturnWorkStore}=await load('features/returns/work-management.js');
    const {defaultInspectionWorkspace}=await load('platform/inspection-completion-record.js');
    const store=createReturnWorkStore(defaultInspectionWorkspace);
    const [entry]=await store.list();
    return {rows,skusAfter:(await store.read(entry.id)).selection.observations.map(e=>e.sku)};
  },bytes);
  const [totals,evidence]=rows;
  expect(totals[0]).toEqual(['Annex units','Annex shop','Annex key','Annex code','Annex title','Annex barcode','Annex waybill']);
  expect(totals.slice(1).map(row=>[row[0],row[3],row[5]])).toEqual([['3',masterSku,rawCode],['1','','']]);
  expect(evidence.slice(1).map(row=>[row[8],row[9],row[10],row[15]])).toEqual([
    [rawCode,masterSku,'2','ARCHIVED-SKU'],[rawCode,masterSku,'1','ARCHIVED-SKU'],['UNKNOWN-MASTER','','1','UNMATCHED-OLD-SKU'],
  ]);
  expect(skusAfter).toEqual(['ARCHIVED-SKU','ARCHIVED-SKU','UNMATCHED-OLD-SKU']);
});
