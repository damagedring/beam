import {expect} from '@playwright/test';
import {chooseCarton,chooseOutboundCarton,loadCartons,returnsInspection,test} from './beam-fixture.mjs';

const backdrop=dialog=>dialog.evaluate(element=>getComputedStyle(element,'::backdrop').backdropFilter);
async function openReference(page){
 await page.locator('#fileMenuButton').click();
 await page.locator('#dataLauncher').click();
 const dialog=page.getByRole('dialog',{name:'기준 데이터'});
 await expect(dialog).toBeVisible();
 return dialog;
}

test('frosted modals retain real backdrop blur, focus and keyboard closing in light and dark',async({beam:page})=>{
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  const menu = page.locator('#fileMenuPanel');
  await page.locator('#fileMenuButton').click();
  const material = await menu.evaluate(el => getComputedStyle(el).backgroundImage);
  await page.locator('#dataLauncher').click();
  const dialog = page.getByRole('dialog',{name:'기준 데이터'});
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS('background-image',material);
  await expect(dialog).toHaveCSS('border-top-color','rgba(0, 0, 0, 0)');
  expect(await backdrop(dialog)).toBe('blur(26px)');
  if(theme==='light') expect(await dialog.evaluate(el=>getComputedStyle(el,'::backdrop').backgroundColor)).toBe('rgba(255, 255, 255, 0.32)');
  await expect(dialog.locator('.reference-file-chip').first()).toHaveCSS('box-shadow','none');
  await expect(dialog).toHaveCSS('backdrop-filter',/blur\(/);
  await expect(dialog).not.toHaveCSS('box-shadow',/inset/);
  expect(await dialog.evaluate(el=>el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#fileMenuButton')).toBeFocused();
 }
});

test('at mobile size and reduced transparency, controls remain visible without scene blur',async({beam:page})=>{
 await page.setViewportSize({width:390,height:844});
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
 const dialog=await openReference(page);
 expect(await backdrop(dialog)).toBe('none');
 await expect(dialog).toHaveCSS('backdrop-filter','none');
 const box=await dialog.boundingBox();
 expect(box.x).toBeGreaterThanOrEqual(0);
 expect(box.x+box.width).toBeLessThanOrEqual(390);
 await expect(dialog.locator('#dataClose')).toBeVisible();
});

for(const workflow of ['Returns','Outbound','Inventory']) test(workflow+' splits glass and theme-matched scan ledgers',async({beam:page})=>{
 const returns=workflow==='Returns';
 if(returns)await returnsInspection(page);
 else{
  await loadCartons(page,workflow);
  if(workflow==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');
  else await chooseCarton(page,'LOC-1');
 }
 const stack=page.locator(returns?'#beamTerminal':'#cartonInspection');
 const consolePane=stack.locator(':scope > .inspection-glass-head'),ledger=stack.locator(':scope > .inspection-workbench');
 const scan=page.locator(returns?'#barcode':'#cartonScan');
 await expect(scan).toBeEnabled();
 await expect(stack.locator('.inspection-scan-dock')).toHaveCSS('position','fixed');
 await expect(scan).toHaveCSS('border-radius','999px');
 for(const theme of ['light','dark']){
  if(theme==='dark')await page.locator('#theme').click();
  await page.locator('#fileMenuButton').click();
  const material=await page.locator('#fileMenuPanel').evaluate(el=>getComputedStyle(el).backgroundImage);
  expect(material).toMatch(/^linear-gradient/);
  await page.locator('#settingsClose').click();
  await expect(consolePane).toHaveCSS('background-image',material);
  await expect(ledger).toHaveCSS('background-image','none');
  await expect(ledger).toHaveCSS('background-color',theme==='light'?'rgb(245, 245, 245)':'rgb(23, 23, 23)');
  await expect(ledger).toHaveCSS('backdrop-filter','none');
  await expect(ledger).toHaveCSS('color',theme==='dark'?'rgb(245, 245, 245)':'rgb(23, 23, 23)');
  await expect(ledger.locator('th').first()).toHaveCSS('background-color',theme==='dark'?'rgb(33, 33, 33)':'rgb(233, 233, 233)');
  const [glassBox,ledgerBox]=await Promise.all([consolePane.boundingBox(),ledger.boundingBox()]);
  expect(ledgerBox.y-(glassBox.y+glassBox.height)).toBeGreaterThanOrEqual(5);
  await expect(scan).toHaveCSS('background-image','none');
 }
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
 await expect(consolePane).toHaveCSS('background-image','none');
 await expect(ledger).toHaveCSS('background-image','none');
});
