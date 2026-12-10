import {fileURLToPath} from 'node:url';
import {expect} from '@playwright/test';
import {test} from './beam-fixture.mjs';
import {openReference, installFixtureProfile, savedProfile, chooseReference, confirmProfileImport} from './examples-fixture.mjs';

const dialogFor=async page=>{
 const details=page.locator('#dataProfileDetails');
 if(!await details.evaluate(node=>node.open))await details.locator('summary').click();
 await page.locator('#locationRulesButton').click();
 return page.getByRole('dialog',{name:'위치 표시 규칙'});
};
const chooser=dialog=>dialog.getByRole('combobox',{name:'피킹에 사용할 위치 유형'});

test('UX-36 Cry Later supplies unique location types; saving changes only profile preferences',async({beam:page},info)=>{
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:/Returns/}).click();
 const example=name=>fileURLToPath(new URL('../../src/features/examples/'+name,import.meta.url));
 let settings=await openReference(page);
 await chooseReference(page,settings,example('cry-later-profile.json'));
 await confirmProfileImport(page);
 await chooseReference(page,settings,example('cry-later-demo.xlsx'));
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
 settings=await openReference(page);
 let dialog=await dialogFor(page),select=chooser(dialog);
 await expect(dialog.locator('textarea')).toHaveCount(0);
 await expect(dialog.getByRole('button',{name:'제거: PICK_FACE'})).toBeVisible();
 await expect(select.locator('option')).toHaveText(['위치 유형 선택','QC_PENDING','QUARANTINE','REPACK','RESERVE','SCRAP_HOLD','SECURE_HOLD']);
 await expect(select).toHaveValue('');
 await select.selectOption('RESERVE');
 await expect(select.locator('option[value=RESERVE]')).toHaveCount(0);
 await expect(dialog.getByRole('button',{name:'제거: RESERVE'})).toBeVisible();
 await page.screenshot({path:info.outputPath('location-rules-phone.png')});
 await dialog.getByRole('button',{name:'취소'}).click();
 dialog=await dialogFor(page);
 await expect(dialog.getByRole('button',{name:'제거: RESERVE'})).toHaveCount(0);
 await chooser(dialog).selectOption('RESERVE');
 await dialog.getByRole('button',{name:'제거: PICK_FACE'}).click();
 await dialog.getByRole('combobox',{name:/Zone 열/}).selectOption('/');
 await dialog.getByRole('button',{name:'저장',exact:true}).click();
 const data=JSON.parse(await savedProfile(page));
 expect(data.profiles[data.active].locationRules).toEqual({eligibleTypes:['RESERVE'],zoneSeparator:'/'});
});

test('UX-36 saved types survive without a RAW location column',async({beam:page})=>{
 await installFixtureProfile(page);
 await openReference(page);
 const dialog=await dialogFor(page);
 await expect(chooser(dialog)).toBeDisabled();
 await expect(dialog.getByText('RESERVE · 현재 RAW에 없음')).toBeVisible();
 await dialog.getByRole('button',{name:'저장',exact:true}).click();
 const data=JSON.parse(await savedProfile(page));
 expect(data.profiles[data.active].locationRules.eligibleTypes).toEqual(['RESERVE']);
});
