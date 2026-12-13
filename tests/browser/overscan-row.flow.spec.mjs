import { expect } from '@playwright/test';
import { openScopeReceipt, closeScopeReceipt, chooseOutboundCarton, enterScan, loadCartons, returnsInspection, test } from './beam-fixture.mjs';

const red='rgb(185, 18, 32)';
const coral=(page,token)=>page.evaluate(name=>{const el=document.createElement('span');el.style.color='var('+name+')';document.body.append(el);const color=getComputedStyle(el).color;el.remove();return color;},token);
for(const workflow of ['Returns','Outbound'])test(workflow+' marks only the recent input rows that exceeded quantity',async({beam:page},info)=>{
 const returns=workflow==='Returns';
 await page.setViewportSize({width:1152,height:860});
 if(returns)await returnsInspection(page,{singleOrder:true});
 else{await loadCartons(page,workflow);await chooseOutboundCarton(page,'OUT-1','BOX-1');}
 const scan=page.locator(returns?'#barcode':'#cartonScan'),code=returns?'0012345678901':'0001234567890';
 const ledger=page.locator(returns?'#scanActivitySection':'#cartonHistoryPanel');
 const pins=ledger.getByRole('region',{name:'고정된 스캔',exact:true});
 const marker=page.locator(returns?'#returnProgressMarkers button':'#cartonProgressMarkers button');
 const detail=page.locator(returns?'#returnProgressNote':'#cartonProgressNote');
 const normal=ledger.locator('tr:has([data-cell-state=accepted])'),excess=ledger.locator('tr:has([data-cell-state=excess])');
 for(let i=0;i<3;i++)await enterScan(scan,code);
 await expect(normal).toHaveCount(3);
 await expect(excess).toHaveCount(0);
 await enterScan(scan,code);
 await expect(excess).toHaveCount(1);
 await expect(pins.getByRole('button',{name:'스캔 4 · 초과'})).toHaveAttribute('aria-controls',await excess.getAttribute('id'));
 await expect(ledger.locator(returns?'#scanActivity':'#cartonHistory').locator('[data-cell-state=excess]')).toHaveCount(0);
 if(returns){
  const notice=page.locator('#beamNoticeStrip');
  await expect(notice).toHaveAttribute('data-tone','overage');
  await expect(notice.locator('.beam-notice-face:not(.beam-notice-next)')).toHaveCSS('background-color',await coral(page,'--coral-fill'));
  await expect(page.locator('.return-active-sheet .return-scope-progress #returnProgressMarkers button')).toBeVisible();
  await expect(page.locator('#scanActivitySection #returnProgressMarkers')).toHaveCount(1);
  await expect(page.locator('#returnProgressMarkers')).toHaveCount(1);
  await marker.click();
  await expect(detail).toBeVisible();
  await expect(page.locator('#orderInfoPopover')).toBeHidden();
  await marker.press('Escape');
 }else{
  await expect(page.locator('#cartonScopeCapsule #cartonProgressMarkers button')).toBeVisible();
  await expect(page.locator('#cartonProgressTrack button')).toHaveCount(0);
  await marker.click();
  await expect(detail).toBeVisible();
  await expect(page.locator('#outboundScopePopover')).toBeHidden();
  await marker.press('Escape');
 }
 await enterScan(scan,code);
 await openScopeReceipt(page,workflow.toLowerCase());
 const result=page.locator((returns?'#rows':'#cartonRows')+' tr[data-results-delta=over]');
 await expect(result.locator('.results-delta')).toHaveText('+2');
 await expect(result.locator(returns?'.comparison-status':'.carton-row-status')).toBeVisible();
 await expect(result.locator(returns?'.comparison-status':'.carton-row-status')).toHaveText('초과');
 await closeScopeReceipt(page,workflow.toLowerCase());
 await page.locator(returns?'#undo':'#cartonUndo').click();
 await expect(excess).toHaveCount(1);
 const beforeBoxCommand=await ledger.locator('.sheet-row').count();
 for(const marker of ['[',']'])await enterScan(scan,marker);
 await expect(scan).toHaveValue('');
 await expect(ledger.locator('.sheet-row')).toHaveCount(beforeBoxCommand);
 await enterScan(scan,'OUTSIDE-42');
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  await expect(excess).toHaveCount(1);
  const fill=returns?await coral(page,'--coral-fill'):red;
  const ink=returns?await coral(page,'--coral-ink'):'rgb(255, 255, 255)';
  await expect(marker.locator('svg')).toHaveCSS('color',returns?ink:red);
  await expect(marker.locator('svg')).toHaveCSS('width','22px');
  await expect(marker.locator('svg')).toHaveCSS('height','22px');
  const transparent='rgba(0, 0, 0, 0)';
  const keepsOneSurface=async row=>{
   const cellFills=await row.locator('td').evaluateAll(cells=>cells.map(c=>getComputedStyle(c).backgroundColor));
   expect(cellFills).toHaveLength(4);
   expect(cellFills.every(color=>color===transparent)).toBe(true);
  };
  await expect(excess).toHaveCSS('background-color',fill);
  await keepsOneSurface(excess);
  const cell=excess.locator('td.sheet-status');
  await expect(cell).toHaveCSS('color',ink);
  const [box,icon]=await Promise.all([cell.boundingBox(),cell.locator('svg').boundingBox()]);
  expect(Math.abs(box.x+box.width/2-icon.x-icon.width/2)).toBeLessThan(2);
  expect(Math.abs(box.y+box.height/2-icon.y-icon.height/2)).toBeLessThan(2);
  await expect(normal.first().locator('td').first()).not.toHaveCSS('background-color',red);
  await normal.first().locator('td:visible').first().hover();
  const hovered=await normal.first().locator('td').evaluateAll(cells=>cells.map(c=>getComputedStyle(c).backgroundColor));
  expect(new Set(hovered).size).toBe(1);
  await expect(normal.first().locator('.status-symbol')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await excess.first().locator('td:visible').first().hover();
  await expect(excess).toHaveCSS('background-color',fill);
  await keepsOneSurface(excess);
  const warning=ledger.locator('tr:has([data-cell-state=unknown])');
  const idle=await warning.evaluate(node=>getComputedStyle(node).backgroundColor);
  if(returns)expect(idle).toBe(theme==='light'?'rgb(254, 227, 234)':'rgb(48, 48, 48)');else expect(idle).not.toBe(red);
  await warning.locator('td:visible').first().hover();
  await expect(warning).toHaveCSS('background-color',idle);
  await keepsOneSurface(warning);
  await expect(warning.locator('.status-symbol')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  if(!returns)await expect(warning.locator('.status-symbol')).toHaveCSS('font-size','20px');
  if(returns){
   await expect(result).toHaveCSS('background-color',fill);
   await expect(result.locator('td').nth(4)).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
   await page.screenshot({path:info.outputPath('returns-overage-'+theme+'.png')});
  }
 }
 await marker.focus();
 await expect(detail).toBeVisible();
 await expect(detail).toContainText('초과 +1 EA');
 expect(await detail.evaluate(el=>el.matches(':popover-open'))).toBe(true);
 expect(await detail.evaluate(el=>getComputedStyle(el,'::backdrop').backdropFilter)).toBe('blur(8px)');
 await expect(detail.locator('.overage-product-name')).toHaveText('Field jacket');
 await expect(detail.locator('.overage-product-name')).toHaveCSS('font-size','14px');
 await expect(detail.locator('.overage-product-code')).toHaveText(returns?'SKU-A':'SKU-1');
 await marker.press('Escape');
 await expect(detail).toBeHidden();
 for(let i=0;i<2;i++)await page.locator(returns?'#undo':'#cartonUndo').click();
 await expect(excess).toHaveCount(0);
 await expect(normal).toHaveCount(3);
});

test('a clickable Returns excess triangle is centered and still opens allocation',async({beam:page})=>{
 await page.getByRole('button',{name:'Settings'}).click();
 await page.locator('#helpLauncher').click();
 const help=page.getByRole('dialog',{name:'도움말 · 예제'});
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'0003-0055-7055');
 for(let i=0;i<6;i++)await enterScan(page.locator('#barcode'),'CLB01704');
 const warning=page.locator('#scanActivitySection .excess-move-trigger');
 await expect(warning).toBeVisible();
 const [cell,icon]=await Promise.all([warning.locator('..').boundingBox(),warning.locator('svg').boundingBox()]);
 expect(Math.abs(cell.x+cell.width/2-icon.x-icon.width/2)).toBeLessThan(2);
 expect(Math.abs(cell.y+cell.height/2-icon.y-icon.height/2)).toBeLessThan(2);
 await warning.click();
 await expect(page.locator('#allocationDialog')).toBeVisible();
});
