import { expect } from '@playwright/test';
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

test('all Returns recent input columns share one row divider',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode');
 for(let i=0;i<4;i++)await enterScan(scan,'0012345678901');
 const table=page.locator('#scanActivity .compact-activity');
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  const styles=await table.locator('tbody tr.sheet-row').evaluateAll(rows=>rows.map(row=>({
   separator:getComputedStyle(row).boxShadow,
   cells:Array.from(row.cells,cell=>{const css=getComputedStyle(cell);return [css.borderBottomWidth,css.borderBottomStyle];}),
  })));
  expect(styles).toHaveLength(4);
  expect(new Set(styles.map(row=>row.separator)).size).toBe(1);
  for(const {separator,cells} of styles){
   expect(separator).toMatch(/0px -1px 0px 0px inset/);
   expect(cells).toEqual(Array(4).fill(['0px','none']));
  }
 }
});
