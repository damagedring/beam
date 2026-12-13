import {expect} from '@playwright/test';
import {enterScan,openCartons,test} from './beam-fixture.mjs';
import {combinedWorkbook} from './reference-fixture.mjs';

const location='27 102 A';
const first='CTN 21', second='CTN 22', other='CTN 90';
const workbook=combinedWorkbook({inventory:[
 ['Location','Carton ID','Barcode','SKU','Product Name','Brand','Quantity'],
 [location,first,'0001234567890','SKU-A','Longline Button Coat / Black / IT 46','SICK OWENS',3],
 [location,first,'0001234567891','SKU-B','Rider Trousers &amp; Pouch / White / 3','PAIN SEO',30],
 [location,first,'0001234567892','SKU-C','Lane 02 Track Jacket / Graphite / S','ADIVAS',28],
 [location,second,'0001234567890','SKU-A','Longline Button Coat / Black / IT 46','SICK OWENS',2],
 [location,second,'0001234567891','SKU-B','Rider Trousers &amp; Pouch / White / 3','PAIN SEO',29],
 [location,second,'0001234567892','SKU-C','Lane 02 Track Jacket / Graphite / S','ADIVAS',28],
 ['27 103 A',other,'0001234567890','SKU-A','Longline Button Coat / Black / IT 46','SICK OWENS',9],
]});
async function load(page){
 await openCartons(page,'Inventory');
 await page.locator('#cartonFile').setInputFiles(workbook);
 const mapping=page.locator('#cartonImportDialog');
 await mapping.locator('select').selectOption({label:'Inventory Cartons'});
 await page.locator('#cartonImportApply').click();
 await expect(mapping.locator('.mapping-fields')).toBeVisible();
 await page.locator('#cartonImportApply').click();
}
async function lookup(page,label=''){
 const query=page.locator('#cartonQuery'),box=page.locator('#cartonBoxQuery');
 await enterScan(query,location);
 await expect(box).toBeVisible();
 await enterScan(box,label);
}

for(const width of [1440,390])test.describe('Location receipt '+width,()=>{
 test.use({viewport:{width,height:900},hasTouch:width===390,isMobile:width===390,reducedMotion:width===390?'reduce':'no-preference'});
 test('one Location paper with exact tear-off carton quantities and preserved whole scope',async({beam:page},info)=>{
  await load(page);
  await lookup(page);
  const host=page.locator('#outboundReceiptHost'),stage=host.locator('.outbound-reel');
  const sheet=stage.locator('.inventory-tear-receipt .outbound-carton-sheet'),stubs=sheet.locator('.outbound-carton');
  await expect(sheet).toHaveCount(1);
  await expect(stage.locator('.outbound-reel-card')).toHaveCount(1);
  await expect(sheet.locator('.beam-paper-party')).toHaveText('Location 전체120 EA');
  await expect(stubs.locator('strong')).toHaveText([first,second]);
  await expect(stubs.locator('.outbound-carton-quantity')).toHaveText(['61 EA','59 EA']);
  await expect(stage.getByText(other,{exact:true})).toHaveCount(0);
  await expect(host.getByRole('button',{name:'다음 영수증'})).toHaveCount(0);
  await expect(stubs.first()).toHaveCSS('clip-path',/polygon/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  await page.screenshot({path:info.outputPath('location-tear-offs-'+width+'.png')});
  await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(stubs.locator('.outbound-carton-quantity')).toHaveText(['61 EA','59 EA']);
  await page.screenshot({path:info.outputPath('location-tear-offs-'+width+'-dark.png')});
  await page.locator('#theme').click();
  if(width===390)await stubs.last().tap();else{await stubs.first().focus();await stubs.first().press('ArrowRight');await expect(stubs.last()).toBeFocused();await stubs.last().press('Enter');}
  await expect(page.locator('#cartonCurrent')).toHaveText(second);
  await expect(page.locator('#cartonResultsUnits')).toHaveText('0 / 59 EA');
  await page.locator('#cartonBack').click();
  await expect(stubs.last()).toBeFocused();
  await host.getByRole('button',{name:'영수증 펼쳐보기'}).click();
  const expanded=host.locator('dialog[open]');
  await expect(expanded.locator('.outbound-carton strong')).toHaveText([first,second]);
  await expanded.getByRole('button',{name:/CTN 21/}).click();
  await expect(page.locator('#cartonCurrent')).toHaveText(first);
  await expect(page.locator('#cartonResultsUnits')).toHaveText('0 / 61 EA');
  await page.locator('#cartonBack').click();
  await host.getByRole('button',{name:'Location 전체 검수',exact:true}).click();
  await expect(page.locator('#cartonResultsUnits')).toHaveText('0 / 120 EA');
  await page.locator('#cartonBack').click();
  await lookup(page,first);
  await expect(stage.locator('.inventory-tear-receipt')).toHaveCount(0);
  await expect(stage.locator('.beam-paper-party')).toHaveText(first+'61 EA');
  await stage.locator('.outbound-reel-card[data-center=true]').press('Enter');
  await expect(page.locator('#cartonCurrent')).toHaveText(first);
 });
});
