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
  const controls=await actions.evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length).map(n=>({
   identity:n.id||n.getAttribute('aria-controls'),box:n.getBoundingClientRect().toJSON(),
  })));
  const original=['activityExpand','activityMinimize'];
  expect(controls.map(control=>control.identity)).toEqual(width<=760?['beamTerminalSourceTable',...original]:original);
  const boxes=controls.map(control=>control.box);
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

test('Hannam keeps Results and the task actions reachable at desktop and mobile reading sizes',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0099-7099');
 const scanner=page.locator('#barcode'), count=page.locator('#returnInspectionCount');
 const finish=page.locator('#confirmInspection'),share=page.locator('#asnShare');
 const progress=page.locator('#returnActiveAsn'),recent=page.locator('#scanActivityViewport');
 for(const [code,quantity] of [['CLB01301',1],['CLB00201',3],['CLB01504',2],['CLB00603',3]])
  for(let n=0;n<quantity;n++)await enterScan(scanner,code);
 await expect(count).toHaveText('8 + 초과 1 / 8 EA');
 await expect(finish).toHaveText('실물 확인 완료');
 await expect(finish).toHaveCount(1);
 await expect(share).toHaveCount(1);
 await expect(count).toHaveCount(1);
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:900});
  for(const theme of ['light','dark']){
   if((await page.locator('html').getAttribute('data-theme'))!==theme)await page.locator('#theme').click();
   await scanner.blur();
   await page.evaluate(()=>window.scrollTo(0,0));
   const [qty,done,icon,sheet,entries]=await Promise.all([count,finish,share,progress,recent].map(el=>el.boundingBox()));
   const center=box=>box.y+box.height/2;
   expect(center(done)).toBeCloseTo(center(icon),0);
   if(width>=1201)expect(center(qty)).toBeLessThan(center(icon));
   else{
    const scan=await page.locator('#scanform').boundingBox();
    const receipt=await page.locator('#receiptBarcode').boundingBox();
    expect(center(receipt)).toBeCloseTo(center(icon),0);
    expect(receipt.x+receipt.width).toBeLessThanOrEqual(icon.x);
    expect(qty.x+qty.width).toBeLessThanOrEqual(icon.x);
    expect(Math.max(qty.y+qty.height,done.y+done.height,icon.y+icon.height)).toBeLessThan(scan.y);
    expect(await finish.evaluate(button=>{
     const r=button.getBoundingClientRect();return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })).toBe(true);
   }
   expect(icon.x+icon.width).toBeLessThanOrEqual(done.x);
   expect(sheet.y+sheet.height).toBeLessThanOrEqual(entries.y+1);
   const controlsTop=Math.min(...[qty,done,icon].map(b=>b.y));
   if(width>=1201)expect(controlsTop).toBeGreaterThanOrEqual(entries.y+entries.height);
   else{
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    await expect.poll(()=>recent.evaluate(node=>node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(controlsTop);
   }
   expect(icon.x+icon.width).toBeLessThanOrEqual(width);
   expect(done.height).toBeGreaterThanOrEqual(44);
   expect(icon.width).toBeCloseTo(44,0);expect(icon.height).toBeCloseTo(44,0);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
   await page.screenshot({path:info.outputPath('hannam-actions-'+width+'-'+theme+'.png')});
  }
 }
 const fold=page.locator('#activityMinimize');
 await fold.click();
 await expect(page.locator('#scanActivityViewport')).toBeHidden();
 await expect(count).toBeVisible();await expect(finish).toBeEnabled();await expect(share).toBeEnabled();
 await finish.press('Space');
 await expect(page.locator('#confirmDifferenceDialog')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(finish).toBeFocused();
 await share.press('Space');
 await expect(page.locator('#asnShareDialog')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(share).toBeFocused();
});

test('Recent Input expand and fold have only glyphs with full targets and a keyboard cue',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'RT0003000500KR');
 await enterScan(page.locator('#barcode'),'CLB01001');
 const expand=page.locator('#activityExpand'),fold=page.locator('#activityMinimize');
 const expectBare=async(control)=>{
  await expect(control).toHaveCSS('background-image','none');
  await expect(control).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(control).toHaveCSS('box-shadow','none');
  const box=await control.boundingBox();
  expect(box.width).toBe(44);expect(box.height).toBe(44);
 };
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  for(const control of [expand,fold]){
   await page.mouse.move(0,0);await expectBare(control);
   await control.hover();await expectBare(control);
   try{await page.mouse.down();await expectBare(control);}
   finally{await page.mouse.move(0,0);await page.mouse.up();}
  }
  await fold.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(expand).toBeFocused();
  await expect(expand).toHaveCSS('outline-style','none');
  await expect(expand.locator('svg')).toHaveCSS('scale','1.14');
  await expectBare(expand);
  await page.locator('#scanActivitySection').screenshot({path:info.outputPath('centum-bare-glyphs-'+theme+'.png')});
 }
 await page.emulateMedia({forcedColors:'active'});
 await expect(expand).toHaveCSS('outline-width','2px');
});

test('desktop return ledger starts at the Last Scanned card, not at its own toolbar',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0099-7099');
 const scan=page.locator('#barcode');
 const card=page.locator('#lastScanned'),recent=page.locator('#scanActivityViewport'),dock=page.locator('#scanform');
 const pin=page.getByRole('region',{name:'고정된 스캔',exact:true});
 const gap=async()=>{
  const firstLedger=await pin.isVisible()?pin:recent;
  return Math.abs((await card.boundingBox()).y-(await firstLedger.boundingBox()).y);
 };
 const pinnedOrRecentTop=(pinned,ledger)=>pinned?.y??ledger.y;
 const dockBefore=await dock.boundingBox();
 await expect.poll(gap).toBeLessThanOrEqual(1);
 for(const [code,quantity] of [['CLB01301',1],['CLB00201',2],['CLB00603',4],['CLB01504',2]])
  for(let n=0;n<quantity;n++)await enterScan(scan,code);
 await expect(page.locator('#returnMixNotice')).toBeVisible();
 const rows=page.locator('#scanActivity tr[data-return-scan-event]');
 await expect(rows).toHaveCount(8);
 await expect(pin.locator('tbody tr[data-return-scan-event]')).toHaveCount(1);
 await expect(pin.getByRole('button',{name:'스캔 7 · 초과',exact:true})).toBeVisible();
 await expect(pin.getByRole('button',{name:'상품 바코드: CLB00603',exact:true})).toBeVisible();
 await expect(page.locator('#returnScanSequence button.inspection-scan-ordinal')).toHaveText(['1','2','3','4','5','6','8','9']);
 for(const width of [1440,1280,1180,1061]){
  await page.setViewportSize({width,height:900});
  await expect.poll(gap).toBeLessThanOrEqual(1);
  const [first,number,ledger]=await Promise.all([rows.first(),page.locator('#returnScanSequence button').first(),recent].map(e=>e.boundingBox()));
  expect(Math.abs(first.y-ledger.y)).toBeLessThanOrEqual(1);
  const [readout,progress]=await Promise.all([card.boundingBox(),page.locator('#returnActiveAsn').boundingBox()]);
  expect(ledger.x).toBeGreaterThanOrEqual(readout.x+readout.width);
  expect(progress.x).toBeGreaterThan(readout.x+readout.width);
  expect(progress.y+progress.height).toBeLessThanOrEqual(pinnedOrRecentTop(await pin.boundingBox(),ledger)+1);
  const [pinned,ordinal]=await Promise.all([pin.locator('tbody tr').first().boundingBox(),pin.getByRole('button',{name:'스캔 7 · 초과',exact:true}).boundingBox()]);
  expect(Math.abs(pinned.y+pinned.height/2-ordinal.y-ordinal.height/2)).toBeLessThanOrEqual(1);
  expect(pinned.y+pinned.height).toBeLessThanOrEqual(ledger.y+1);
  expect(Math.abs(first.y+first.height/2-number.y-number.height/2)).toBeLessThanOrEqual(1);
  expect((await dock.boundingBox()).y).toBe(dockBefore.y);
 }
 await page.locator('#activityMinimize').click();
 await expect(recent).toBeHidden();
 await expect(pin).toBeVisible();
 await expect.poll(gap).toBeLessThanOrEqual(1);
 await page.locator('#activityMinimize').click();
 await expect.poll(gap).toBeLessThanOrEqual(1);
 await expect.poll(async()=>{
  const [view,latest]=await Promise.all([recent,rows.last()].map(e=>e.boundingBox()));
  return latest.y+latest.height<=view.y+view.height+1;
 }).toBe(true);
 await page.screenshot({path:info.outputPath('last-scanned-ledger.png')});
 await page.setViewportSize({width:390,height:844});
 await expect(rows).toHaveCount(5);
 await expect(pin.getByRole('button',{name:'스캔 7 · 초과',exact:true})).toBeVisible();
 expect((await card.boundingBox()).y).toBeLessThan((await recent.boundingBox()).y);
 await expect(scan).toBeInViewport();
});
