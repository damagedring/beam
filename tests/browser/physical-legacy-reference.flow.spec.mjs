import {expect} from '@playwright/test';
import {enterScan,loadReturnsFixture,test} from './beam-fixture.mjs';
import {fileURLToPath} from 'node:url';
import {zip} from '../fixtures/scan-workload.mjs';

const legacyFixture=fileURLToPath(new URL('../fixtures/blind-legacy-checked.xlsx',import.meta.url));
test('selected legacy detail quantities are a reference, never scanned units',async ({beam:page})=>{
  await loadReturnsFixture(page);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('가상 거래처');
  await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
  await page.locator('#physicalWaybill').fill('00001234567890');
  await page.locator('#physicalWaybillForm button[type=submit]').click();
  await expect(page.locator('#physicalActive')).not.toHaveAttribute('data-reference-returns','');
  await expect(page.locator('#physicalReferenceBar')).toBeHidden();
  await page.locator('#physicalResultsTrigger').click();
  await page.locator('#physicalLegacyReference summary').click();
  await page.evaluate(()=>{
    const original=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=async function(){
      File.prototype.arrayBuffer=original;
      await new Promise(resolve=>{window.releaseLegacyFile=resolve;});
      return original.call(this);
    };
  });
  await page.locator('#physicalLegacyFile').setInputFiles(legacyFixture);
  await expect.poll(()=>page.evaluate(()=>typeof window.releaseLegacyFile)).toBe('function');
  await page.locator('#physicalLegacyFirst').fill('4');
  await page.evaluate(()=>window.releaseLegacyFile());
  await expect(page.locator('#physicalLegacySheet option')).toHaveCount(4);
  await page.locator('#physicalLegacySheet').selectOption('가상 거래처 상세');
  for(const [input,value] of Object.entries({First:'4',Last:'7',Sku:'B',Qty:'E'}))
    await page.locator('#physicalLegacy'+input).fill(value);
  await page.locator('#physicalLegacyForm button[type=submit]').click();
  const preview=page.locator('#physicalLegacyPreview tbody tr');
  await expect(preview).toHaveCount(4);
  await expect(preview.first()).toContainText('가상 거래처 상세!E4');
  await expect(page.locator('#physicalLegacyCompare')).toBeEmpty();
  await page.locator('#physicalLegacyApply').click();
  await expect(page.locator('#physicalTotal')).toHaveText('실물 0개');
  await expect(page.locator('#physicalFinish')).toBeDisabled();
  const compare=page.locator('#physicalLegacyCompare');
  await expect(page.locator('#physicalActive')).toHaveAttribute('data-reference-returns','');
  await expect(page.locator('#physicalReferenceBar')).not.toHaveAttribute('value');
  await expect(compare).toContainText('00017');
  await expect(compare).toContainText('-6');
  await expect(compare).not.toContainText('999');
  await expect(compare).not.toContainText('900');
  await page.locator('#physicalResultsClose').click();
  await expect(page.locator('#physicalResultsTrigger')).toBeFocused();
  await enterScan(page.locator('#physicalScan'),'0012345678901');
  await expect(page.locator('#physicalTotal')).toHaveText('실물 1개');
  await page.locator('#physicalResultsTrigger').click();
  const skuA=compare.locator('tbody tr').filter({hasText:'SKU-A'});
  await expect(skuA.locator('td')).toHaveText(['SKU-A','5','1','-4']);
  await page.locator('#physicalLegacyFile').setInputFiles({name:'broken.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('not a workbook')});
  await expect(page.locator('#physicalLegacyStatus')).toContainText('읽지 못했어요');
  await expect(skuA.locator('td')).toHaveText(['SKU-A','5','1','-4']);
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
  await page.locator('#physicalLegacyFile').setInputFiles({
    name:'missing-row-coordinate.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:zip({
      'xl/workbook.xml':`<workbook xmlns="${ns}" xmlns:r="${office}"><sheets><sheet name="Detail" sheetId="1" r:id="r1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${pkg}"><Relationship Id="r1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      'xl/worksheets/sheet1.xml':`<worksheet xmlns="${ns}"><sheetData><row r="4"><c r="B4" t="inlineStr"><is><t>SKU-A</t></is></c><c r="E4"><v>1</v></c></row><row><c r="B5" t="inlineStr"><is><t>SKU-B</t></is></c><c r="E5"><v>6</v></c></row></sheetData></worksheet>`
    })
  });
  await page.locator('#physicalLegacySheet').selectOption('Detail');
  await page.locator('#physicalLegacyForm button[type=submit]').click();
  await expect(page.locator('#physicalLegacyStatus')).toContainText('범위·열');
  await expect(page.locator('#physicalLegacyApply')).toBeHidden();
  await expect(skuA.locator('td')).toHaveText(['SKU-A','5','1','-4']);
  await page.locator('#physicalLegacyDetach').click();
  await expect(page.locator('#physicalActive')).not.toHaveAttribute('data-reference-returns','');
  await expect(page.locator('#physicalReferenceBar')).toBeHidden();
  await expect(compare).toBeEmpty();
  await expect(page.locator('#physicalTotal')).toHaveText('실물 1개');
});
