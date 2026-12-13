import { expect } from '@playwright/test';
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

test('all Returns recent input columns share one row divider',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode');
 for(let i=0;i<4;i++)await enterScan(scan,'0012345678901');
 const table=page.locator('#scanActivity .compact-activity');
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  const lines=await table.locator('tr').evaluateAll(rows=>rows.filter(r=>r.cells.length>1).map(r=>Array.from(r.cells,c=>{
   const css=getComputedStyle(c);
   return parseFloat(css.borderBottomWidth)>0&&!['none','hidden'].includes(css.borderBottomStyle)
    ?[css.borderBottomWidth,css.borderBottomStyle,css.borderBottomColor]:null;
  })));
  expect(lines.length).toBeGreaterThan(1);
  for(const cells of lines)expect(cells.every(stroke=>JSON.stringify(stroke)===JSON.stringify(cells[0]))).toBe(true);
 }
});
