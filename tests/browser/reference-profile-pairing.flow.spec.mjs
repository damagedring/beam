import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './beam-fixture.mjs';
import { chooseReference, confirmProfileImport, openReference, savedProfile, scanCryLaterOrder } from './examples-fixture.mjs';

const url = name => new URL('../../src/features/examples/'+name, import.meta.url);
const raw = url('cry-later-demo.xlsx').pathname;
const profilePath = url('cry-later-profile.json').pathname;
const pairingTitle = 'RAW에 사용할 프로필';

test('English RAW mapping actions fit the short phone dialog',async({beam:page},info)=>{
 await page.setViewportSize({width:320,height:740});
 await page.locator('#fileMenuButton').click();
 await page.locator('#language').click();
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 await page.locator('#dataLauncher').click();
 const reference=page.getByRole('dialog',{name:/^Reference Data$/i});
 const chooser=page.waitForEvent('filechooser');
 await reference.getByRole('button',{name:'Import workbook or profile'}).click();
 await (await chooser).setFiles(raw);
 const mapping=page.getByRole('dialog',{name:'Connect sheets'});
 const alternate=mapping.getByRole('button',{name:'Use a different profile'});
 await expect(alternate).toBeVisible();
 const actions=mapping.locator('.mapping-actions');
 const rail=await actions.boundingBox();
 for(const button of await actions.getByRole('button').all()){
  const box=await button.boundingBox();
  expect.soft(box.x).toBeGreaterThanOrEqual(rail.x);
  expect.soft(box.x+box.width).toBeLessThanOrEqual(rail.x+rail.width);
 }
 await page.screenshot({path:info.outputPath('raw-mapping-actions.png')});
 await mapping.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(mapping).toBeHidden();
});

async function installProfiles(page, sameSheetNames = false, incompatibleColumns = sameSheetNames) {
 const profiles = JSON.parse(await readFile(profilePath, 'utf8'));
 const correct = profiles.profiles[profiles.active];
 correct.name = 'Cry Later 가상';
 const field = structuredClone(correct);
 field.name = '현장';
 if (!sameSheetNames) field.file.raw.sheetName = '현장 반품 예정';
 if(incompatibleColumns){const old=field.file.raw.headerNames.sku;field.file.raw.headerNames.sku='Different literal SKU';field.file.raw.signature=field.file.raw.signature.map(value=>value===old?'Different literal SKU':value);}
 profiles.active = 'field';
 profiles.profiles.field = field;
 const dialog = await openReference(page);
 await chooseReference(page, dialog, {
  name: 'ga-sang-profile.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(profiles)),
 });
 await confirmProfileImport(page);
 await expect(dialog.locator('[data-reference-kind=profile] strong')).toHaveText('현장');
 return { dialog, right: Object.keys(profiles.profiles).find(id => id !== 'field') };
}

for (const [width, height, sameSheetNames] of [[1440,900,false],[320,720,true]]) {
 test('local RAW pairing keeps the previous profile on cancel and connects only after a choice at '+width, async ({ beam: page }, info) => {
  await page.setViewportSize({width,height});
  const {dialog,right} = await installProfiles(page,sameSheetNames);
  const before = await savedProfile(page);
  await chooseReference(page, dialog, raw);
  const pairing = page.getByRole('dialog', {name:pairingTitle});
  await expect(pairing).toBeVisible();
  await expect(pairing).toContainText('cry-later-demo.xlsx');
  await expect(pairing).toContainText(sameSheetNames?'현재 프로필의 열 연결을 확인해야':'현재 프로필과 시트 이름이 달라요');
  const choice=pairing.getByRole('combobox',{name:'사용할 프로필'});
  await expect(choice).toHaveValue('');
  await expect(choice).toBeFocused();
  await expect.poll(()=>pairing.evaluate(x=>x.scrollWidth<=x.clientWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('pairing.png')});
  await pairing.getByRole('button',{name:'취소',exact:true}).click();
  await expect(page.locator('#beamRawMessage')).toContainText('[MAP-CANCEL]');
  expect(await savedProfile(page)).toBe(before);

  const settings=await openReference(page);
  await chooseReference(page, settings, raw);
  await choice.selectOption(right);
  expect(await savedProfile(page)).toBe(before);
  await pairing.getByRole('button',{name:'이 프로필로 연결'}).click();
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  const source=await openReference(page);
  await expect(source.locator('[data-reference-kind=profile] strong')).toHaveText('Cry Later 가상');
  await expect(source.locator('[data-reference-kind=raw] strong')).toHaveText('cry-later-demo.xlsx');
  await source.getByRole('button',{name:'현장',exact:false}).last().click();
  await expect(source.locator('.profile-active-info')).toContainText('현재 RAW는 Cry Later 가상에 연결됨');
  await expect(source.locator('[data-reference-kind=raw] strong')).toHaveText('cry-later-demo.xlsx');
  if(!sameSheetNames){
   const beforeAppend=await savedProfile(page);
   await source.locator('#rawImportMode').selectOption('append');
   await chooseReference(page,source,raw);
   await expect(source).toBeVisible();
   await expect(source.getByText(/다른 프로필로 오더를 추가할 수 없어요/).first()).toBeVisible();
   expect(await savedProfile(page)).toBe(beforeAppend);
   await expect(source.locator('[data-reference-kind=raw] strong')).toHaveText('cry-later-demo.xlsx');
  }
  await source.getByRole('button',{name:'닫기',exact:true}).click();
  await page.getByRole('button',{name:'B2C',exact:true}).click();
  await page.locator('#beamQuery').fill('임민서 (데모)');
  await expect(page.locator('#beamSearchStatus')).toHaveText('검색 결과 2건');
 });
}

test('identity conflict returns to Reference Data, keeps the active inspection and offers the same workbook for retry',async({beam:page})=>{
 const dialog=await openReference(page);
 await chooseReference(page,dialog,profilePath);
 await confirmProfileImport(page);
 await expect(dialog.locator('.profile-storage-note')).toContainText('프로필 적용 완료');
 await dialog.getByRole('button',{name:'닫기',exact:true}).click();
 const existing = {receipt:'CL-RB-0058',external:'CL-RET-S0058',seller:'Cry Later 수원 스타필드',
  returnTracking:'0003-0058-7058',returnChannel:'b2b',sku:'LEGACY-SKU',barcode:'CLB01401',name:'Fictional item',qty:6};
 await page.locator('#backup').setInputFiles({name:'saved-inspection.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw:[existing],sku:[],loc:[]},scans:[]}))});
 await scanCryLaterOrder(page,{tracking:'0003-0058-7058',code:'CLB01401',progress:/1\s*\/\s*6/});
 const before=await savedProfile(page);
 const settings=await openReference(page);
 await chooseReference(page,settings,raw);
 await expect(page.locator('#beamRawMessage')).toContainText('[RAW-APPLY]');
 await expect(settings).toBeVisible();
 await expect(settings.locator('.profile-storage-note')).toContainText('연결하지 않음 · cry-later-demo.xlsx');
 await expect(settings.locator('#retryCombinedWorkbook')).toHaveText('이 프로필로 다시 연결: cry-later-demo.xlsx');
 expect(await savedProfile(page)).toBe(before);
 await settings.getByRole('button',{name:'닫기',exact:true}).click();
 await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
 await expect(page.locator('#lastScannedSku')).toContainText('LEGACY-SKU');
});


test('verified current profile wins among identical worksheet and column mappings across reconnect and renamed RAW',async({beam:page})=>{
 const {dialog}=await installProfiles(page,true,false);
 const imported=JSON.parse(await savedProfile(page));
 const initialKeys=Object.keys(imported.profiles).sort();
 await chooseReference(page,dialog,raw);
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
 await expect(page.getByRole('dialog',{name:pairingTitle})).toBeHidden();
 expect(JSON.parse(await savedProfile(page)).active).toBe('field');
 const another=await openReference(page);
 await chooseReference(page,another,raw);
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
 await page.reload();
 const settings=await openReference(page);
 await chooseReference(page,settings,{name:'renamed-synthetic.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await readFile(raw)});
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
 await expect(page.getByRole('dialog',{name:pairingTitle})).toBeHidden();
 const after=JSON.parse(await savedProfile(page));
 expect(after.active).toBe('field');expect(Object.keys(after.profiles).sort()).toEqual(initialKeys);
});
