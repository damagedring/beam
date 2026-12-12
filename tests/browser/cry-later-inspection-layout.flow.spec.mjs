import { expect } from '@playwright/test';
import { enterScan, test } from './beam-fixture.mjs';

test('Cry Later Centum keeps status glyphs bare, actions separate and the selected scan in one band', async ({beam:page},info)=>{
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'RT0003000500KR');
 const input=page.locator('#barcode');
 await enterScan(input,'CLB01001');
 await enterScan(input,'CLB01001');
 await expect(page.locator('#returnInspectionCount')).toHaveText('2 / 36 EA');
 await expect(page.locator('#lastScannedProgress')).toHaveText(/2\s*\/\s*2 EA/);
 const actions=page.locator('#returnLedgerActions button');
 const row=page.locator('#scanActivity [data-scan-selected]');
 const labels=page.locator('#returnExceptionStack .inspection-signals .metric');
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:900});
  await input.blur();
  await page.mouse.move(0,0);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  await expect(labels).toHaveCount(3);
  const bare=await labels.evaluateAll(nodes=>nodes.every(n=>{
   const style=getComputedStyle(n);
   return style.backgroundColor==='rgba(0, 0, 0, 0)'&&style.boxShadow==='none'&&
    ['::before','::after'].every(p=>['none','normal'].includes(getComputedStyle(n,p).content));
  }));
  expect(bare).toBe(true);
  const boxes=await actions.evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length).map(n=>n.getBoundingClientRect().toJSON()));
  expect(boxes.length).toBe(4);
  expect(boxes.every((b,i)=>b.width>=43.9&&b.height>=43.9&&b.right<=width+.5&&(!i||b.left>=boxes[i-1].right-.5)),JSON.stringify({width,boxes})).toBe(true);
  const looks=await row.evaluate(n=>{
   const cellStyles=[...n.cells].map(c=>getComputedStyle(c).backgroundColor);
   return {fill:getComputedStyle(n).backgroundColor,cellStyles,
    title:n.querySelector('.product-name-inline').getBoundingClientRect().left,
    time:n.querySelector('time').getBoundingClientRect().left};
  });
  expect(looks.fill).not.toBe('rgba(0, 0, 0, 0)');
  expect(looks.cellStyles.every(c=>c==='rgba(0, 0, 0, 0)')).toBe(true);
  expect(looks.time).toBeGreaterThan(looks.title);
  const wraps=await row.locator('.sheet-time time>span:not(.beam-sr), .sheet-qty :is(b,small)').evaluateAll(nodes=>nodes.map(node=>{
   const range=document.createRange();
   range.selectNodeContents(node);
   return new Set([...range.getClientRects()].map(box=>Math.round(box.top))).size;
  }));
  expect(wraps.every(lines=>lines===1)).toBe(true);
  await page.screenshot({path:info.outputPath('centum-'+width+'.png')});
 }
 const code=page.locator('#receiptBarcode');
 await code.click();
 await expect(page.locator('#receiptBarcodeDialog')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(code).toBeFocused();
 await expect(page.locator('#returnInspectionCount')).toHaveText('2 / 36 EA');
});
