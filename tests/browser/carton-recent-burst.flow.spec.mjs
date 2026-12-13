import { expect } from '@playwright/test';
import { chooseOutboundCarton,loadCartons,test } from './beam-fixture.mjs';
import { cartonEvidenceWorkbook } from '../fixtures/carton-evidence-workbook.mjs';

test('desktop burst keeps synchronous total and stable ordered review', async ({beam:page})=>{
 await loadCartons(page,'Outbound',cartonEvidenceWorkbook({pack:6,quantity:6*40,count:1}));
 await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 await page.locator('#cartonScanCase').click();
 const bursts=(start,end)=>page.evaluate(({start,end})=>{
  const field=document.querySelector('#cartonScan'), count=document.querySelector('#cartonCount');
  for(let i=start;i<=end;i++){
   field.value='CASE-0006';field.form.requestSubmit();
   if(!count.textContent.includes('정상 '+(i*6)+' / 전체 예정'))throw Error('Stale count before painting: '+i);
  }
 },{start,end});
 const history=page.locator('#cartonHistory'), rail=page.locator('#cartonScanSequence');
 await bursts(1,12);
 await expect(rail.locator('[aria-current=true]')).toHaveText('12');
 const retainedId=await rail.locator('[aria-current=true]').getAttribute('aria-controls');
 const retained=history.locator('[id="'+retainedId+'"]');
 const initialRow=await retained.elementHandle();
 await bursts(13,24);
 expect(await retained.evaluate((node,previous)=>node===previous,initialRow)).toBe(true);
 const initial=page.locator('#cartonLastItem .last-scanned-ordinal');
 await expect(initial).toHaveText('#24');
 await expect(rail.locator('[data-scan-ordinal]')).toHaveText(Array.from({length:18},(_,i)=>String(i+7)));
 await expect(history.locator('[data-sequence-row]')).toHaveCount(18);
 await expect(rail.locator('[aria-current=true]')).toHaveText('24');
 for(const ordinal of [7,23,24]){
  const button=rail.locator('[data-scan-ordinal="'+ordinal+'"]');
  const row=await button.getAttribute('aria-controls');
  await expect(history.locator('[id="'+row+'"]')).toContainText('6EA');
 }
 const current=rail.locator('[aria-current=true]');
 await current.press('ArrowUp');
 await expect(initial).toHaveText('#23');
 await expect(rail.locator('[aria-current=true]')).toHaveText('23');
 const latest=rail.locator('[data-scan-ordinal="24"]');
 const latestId=await latest.getAttribute('aria-controls');
 const edit=history.locator('[id="'+latestId+'"]').getByRole('button',{name:/박스당 수량 수정/});
 await edit.click();
 const units=history.getByRole('textbox',{name:'박스당 수량'});
 await units.fill('4');await units.press('Enter');
 await expect(page.locator('#cartonCount')).toContainText('정상 142 / 전체 예정');
 await expect(history.locator('[id="'+latestId+'"]')).toContainText('4EA');
 await expect(page.locator('#cartonScan')).toBeFocused();
});
