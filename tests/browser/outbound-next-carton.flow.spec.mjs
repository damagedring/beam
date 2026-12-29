import {expect} from '@playwright/test';
import {chooseOutboundCarton, clickReceiptAction, enterScan, loadCartons, test} from './beam-fixture.mjs';
import {combinedWorkbook} from './reference-fixture.mjs';

const workbook=combinedWorkbook({pickingName:'Outbound Carton',picking:[
 ['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units','Destination Store','DAS ID'],
 ['SINGLE-1','000-BOX-1','0001234567890','SKU-1','Field jacket','1','North shop',''],
 ['DAS-2','000-BOX-2','0002222222222','SKU-2','Crew top','1','South shop','RUN-7'],
 ['DAS-2','BOX-DUP','0002222222222','SKU-2','Crew top','1','South shop','RUN-7'],
 ['DAS-3','BOX-DUP','0003333333333','SKU-3','Field cap','1','West shop','RUN-7'],
]});

for(const width of [390,1440]){
 test('unified search and saved completion lead to the next exact carton at '+width,async({beam:page},info)=>{
  await page.setViewportSize({width,height:850});
  await loadCartons(page,'Outbound',workbook);
  const query=page.locator('#cartonQuery');
  await expect(page.locator('#outboundSearchModes')).toHaveCount(0);
  await query.fill('RUN-7');
  await expect(page.locator('#outboundReceiptHost [data-center=true] .beam-file-caption strong')).toHaveText('RUN-7');
  await chooseOutboundCarton(page,'SINGLE-1','000-BOX-1');
  const input=page.locator('#cartonScan');
  await enterScan(input,'0001234567890');
  const finish=page.locator('#cartonFinish'),confirmation=page.locator('#beamActionConfirmation');
  await finish.click();
  await expect(confirmation).toHaveAccessibleName('검수를 완료할까요?');
  const accept=confirmation.getByRole('button',{name:'검수 완료',exact:true});
  await accept.press('Enter');
  await accept.press('Space');
  await expect(confirmation).toBeVisible();
  await expect(page.locator('#outboundNextDialog')).toBeHidden();
  await confirmation.getByRole('button',{name:'취소',exact:true}).click();
  await expect(input).toBeEnabled();
  await expect(page.locator('#cartonScanSequence [aria-current=true]')).toHaveText('1');
  await expect(finish).toHaveText('검수 완료');
  await finish.click();
  await page.evaluate(()=>{
   window.print=()=>{window.printCalls=(window.printCalls||0)+1;};
   Object.defineProperty(document.fonts,'ready',{configurable:true,value:new Promise(resolve=>{window.releasePrintFonts=resolve;})});
  });
  await confirmation.getByRole('button',{name:'공유',exact:true}).click();
  await confirmation.getByRole('button',{name:'PDF 저장 / 출력',exact:true}).click();
  await expect(page.locator('#printReport .pr-label-work')).toHaveText('Carton: 000-BOX-1');
  await confirmation.getByRole('button',{name:'취소',exact:true}).click();
  await page.evaluate(()=>{delete document.fonts.ready;window.releasePrintFonts();});
  await expect(page.locator('#printReport')).toBeEmpty();
  expect(await page.evaluate(()=>window.printCalls||0)).toBe(0);
  await expect(page.locator('#outboundNextDialog')).toBeHidden();
  await finish.click();
  await accept.press('Control+Enter');
  await page.locator('#beamCommandFinishedNext').click();
  const next=page.getByRole('dialog',{name:'다음 박스'}),field=next.getByRole('textbox',{name:'다음 박스 라벨'});
  await expect(next).toBeVisible();
  await expect(field).toBeFocused();
  await expect(next).toContainText('000-BOX-1');
  await expect(next.locator('form')).toBeInViewport();
  await page.screenshot({path:info.outputPath('next-carton.png')});
  for(const [value,error] of [['0001234567890','등록된 박스 라벨이 아니에요'],['BOX-DUP','같은 라벨이 여러 박스에 있어요'],['000-BOX-1','방금 검수를 마친 박스예요']]){
   await enterScan(field,value);
   await expect(next.getByRole('status')).toContainText(error);
   await expect(page.locator('#cartonCurrent')).toHaveText('000-BOX-1');
   await expect(page.locator('#cartonScanSequence [aria-current=true]')).toHaveText('1');
  }
  await enterScan(field,'000-BOX-2');
  await expect(next).toBeHidden();
  await expect(page.locator('#cartonCurrent')).toHaveText('000-BOX-2');
  await expect(page.locator('#cartonInspectionTitle')).toHaveText('South shop');
  await expect(input).toBeEnabled();
  await expect(page.locator('#cartonScanSequence')).toBeHidden();
  await enterScan(input,'0002222222222');
  await clickReceiptAction(page,'#cartonFinish');
  await page.locator('#beamCommandFinishedNext').click();
  await expect(next).toBeVisible();
  await next.getByRole('button',{name:'출고 검색으로'}).click();
  await expect(query).toBeFocused();
  await chooseOutboundCarton(page,'SINGLE-1','000-BOX-1');
  await expect(input).toBeDisabled();
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  await expect(next).toBeHidden();
 });
}
