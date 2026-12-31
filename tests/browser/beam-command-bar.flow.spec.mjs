import {expect} from '@playwright/test';
import {clickReceiptAction,enterScan,goBeamHome,leaveFinishedLauncher,loadCartons,openWorkFolderManager,returnsInspection,test} from './beam-fixture.mjs';
import {openHelp} from './examples-fixture.mjs';
import {combinedWorkbook} from './reference-fixture.mjs';

const workbook=combinedWorkbook({pickingName:'Outbound Carton',picking:[
 ['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units','Destination Store'],
 ['O1','000-BOX','0001234567890','S1','Shell jacket','3','North shop'],
 ['O2','DUP','0002222222222','S2','Shell vest','1','South shop'],
 ['O3','DUP','0003333333333','S3','Shell cap','1','West shop'],
],inventory:[
 ['Location','Carton ID','Product Barcode','SKU','Product Name','Quantity'],
 ['A-01','0007','0001234567890','S1','Shell jacket','5'],
 ['A-01','0009','0003333333333','S3','Shell cap','2'],
 ['A-02','0008','0002222222222','S2','Shell vest','4'],
 ['A-03','0008','0002222222222','S2','Shell vest','4'],
 ['R-0007','0090','0003333333333','S3','Shell cap','2'],
]});

async function open(page,kind){
 await page.locator(':is(#beamHomeBack,[data-launch-anchor]):visible').click();
 const dialog=page.locator('#beamCommand');
 await expect(dialog).toBeVisible();
 await dialog.locator('#beamCommandChoose').click();
 await dialog.locator('[data-command-mode='+kind+']').click();
 return dialog.locator('#beamCommandValue');
}

for(const [width,theme,on,off] of [[1440,'light','rgb(255, 255, 255)','rgb(21, 21, 21)'],[390,'dark','rgb(18, 18, 18)','rgb(249, 249, 246)'],[320,'light','rgb(255, 255, 255)','rgb(21, 21, 21)']]){
 test('UX-07a centered inverse capsule, exact Home menu and keyboard behavior at '+width,async({beam:page},info)=>{
  await page.setViewportSize({width,height:790});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(value=>localStorage.setItem('returns-app-theme',value),theme);
  await page.reload();
  await page.locator('#beamHomeCommand').click();
  const dialog=page.locator('#beamCommand'), choose=dialog.locator('#beamCommandChoose'),bar=dialog.locator('.beam-command-bar');
  await expect(choose).toBeFocused();
  await expect(bar).toHaveCSS('background-color',off);
  await expect(bar).toHaveCSS('border-top-left-radius','999px');
  await expect(bar).toHaveCSS('animation-name','none');
  await expect(dialog.locator('#beamCommandGo')).toHaveCSS('background-color',on);
  await expect(dialog.locator('#beamCommandValue')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(dialog).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(page.locator('#beamHomeTitle .beam-masthead-mark')).toBeVisible();
  await expect(bar).not.toContainText(/\bBEAM\b/);
  const bounds=await bar.boundingBox();expect(Math.abs(bounds.x+bounds.width/2-width/2)).toBeLessThan(2);
  const recent=await page.locator('#beamHomeRecent').boundingBox();
  expect(recent.y).toBeGreaterThan(bounds.y+bounds.height);
  await expect(page.locator('#beamHomeRecentEmpty')).toBeVisible();
  await choose.press('ArrowDown');
  await expect(bar).toHaveCSS('border-top-left-radius','28px');
  await expect(bar).toHaveCSS('border-bottom-left-radius','0px');
  const options=dialog.locator('[data-command-mode]');
  expect(await options.evaluateAll(nodes=>nodes.map(node=>[node.querySelector('strong').textContent,node.querySelector('small').textContent]))).toEqual(
   [['Inbound','입고'],['Outbound','출고'],['Inventory','재고관리'],['Returns','반품']]
  );
  await expect(options.first()).toBeDisabled();
  await expect(options.nth(1)).toBeFocused();
  const type=await options.nth(1).locator('strong').evaluate(el=>({
   family:getComputedStyle(el).fontFamily,tracking:getComputedStyle(el).letterSpacing
  }));
  expect(type.family).toMatch(/Geist/);expect(type.tracking).toBe('normal');
  await page.screenshot({path:info.outputPath('command-menu.png')});
  await page.keyboard.press('Escape');await expect(choose).toBeFocused();
  await expect(dialog).toBeVisible();await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();await expect(choose).toBeFocused();
 });
}

test('UX-07a carton and Inventory routes refuse ambiguity and preserve accepted scans',async({beam:page})=>{
 await loadCartons(page,'Inventory',workbook,'Inventory Cartons');
 await goBeamHome(page);
 await loadCartons(page,'Outbound',workbook);
 let field=await open(page,'outbound');
 await enterScan(field,'DUP');
 await expect(page.locator('#beamCommandFeedback')).toContainText('여러 대상');
 await enterScan(field,'0001234567890');
 const outboundCard=page.locator('#beamCommandCartons [data-center=true]');
 await expect(outboundCard).toContainText('North shop');
 await expect(outboundCard.locator('.beam-file-caption strong')).toHaveCSS('font-weight','820');
 await expect(outboundCard.locator('.beam-file-caption>span')).toHaveCSS('font-size','11px');
 await expect(page.locator('#beamCommand')).toBeVisible();
 await enterScan(field,'000-BOX');
 await expect(page.locator('#beamCommand')).toBeHidden();
 await expect(page.locator('#cartonCurrent')).toHaveText('000-BOX');
 const scan=page.locator('#cartonScan');
 await expect(scan).toBeEnabled();
 await enterScan(scan,'0001234567890');
 await expect(page.locator('#cartonScanSequence [aria-current=true]')).toHaveText('1');
 field=await open(page,'inventory');
 await enterScan(field,'0008');
 await expect(page.locator('#beamCommandFeedback')).toContainText('여러 대상');
 await enterScan(field,'0007');
 await expect(page.locator('#beamCommand')).toBeHidden();
 await expect(page.locator('#cartonInspectionTitle')).toHaveText('A-01');
 await expect(page.locator('#cartonCurrent')).toHaveText('0007');
 field=await open(page,'inventory');
 await enterScan(field,'A-01');
 const box=page.locator('#beamCommandBox');
 await expect(box).toBeFocused();
 await box.press('Enter');
 const locationPaper=page.locator('#beamCommandCartons .outbound-reel-card[data-center=true]');
 await expect(locationPaper).toBeFocused();
 await expect(locationPaper.locator('.beam-paper-party>b').first()).toHaveCSS('font-family',/system-ui/);
 await expect(page.locator('#beamCommand')).toBeVisible();
 await locationPaper.press('Enter');
 await expect(page.locator('#cartonCurrent')).toHaveText('Location 전체');
 field=await open(page,'outbound');
 await enterScan(field,'000-BOX');
 await expect(page.locator('#cartonScanSequence [aria-current=true]')).toHaveText('1');
});

test('UX-07a Returns waybill resumes the same work and is never treated as a product scan',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const scanner=page.locator('#barcode');
 await enterScan(scanner,'0012345678901');
 const ord=page.locator('#returnScanSequence [aria-current=true]');
 await expect(ord).toHaveText('1');
 const field=await open(page,'returns');
 await enterScan(field,'0012345678901');
 await expect(page.locator('#beamCommandMatches [data-center=true]')).toContainText('Fictional store');
 await expect(ord).toHaveText('1');
 await enterScan(field,'1111-2222-3333');
 await expect(page.locator('#beamCommand')).toBeHidden();
 await expect(ord).toHaveText('1');
});

for(const width of [320,1440])test('launcher can scope a carton label to a Location at '+width,async({beam:page},info)=>{
 await page.setViewportSize({width,height:700});
 await loadCartons(page,'Inventory',workbook,'Inventory Cartons');
 const location=await open(page,'inventory'),box=page.locator('#beamCommandBox');
 const paper=page.locator('#beamCommandCartons .outbound-reel-card[data-center=true]');
 await expect(box).toBeHidden();
 await enterScan(location,'A-01');
 await expect(paper).toBeHidden();
 await expect(box).toBeFocused();
 await enterScan(box,'0008');
 await expect(page.locator('#beamCommandFeedback')).toContainText('이 로케이션에서');
 await expect(page.locator('#beamCommandFeedback')).toHaveCSS('color','rgb(250, 250, 247)');
 await expect(box).toHaveAttribute('aria-invalid','true');
 await expect(location).toHaveValue('A-01');
 await expect(box).toBeInViewport();
 await page.screenshot({path:info.outputPath('inventory-command.png')});
 await enterScan(box,'0009');
 await expect(paper).toBeFocused();
 await expect(page.locator('#beamCommand')).toBeVisible();
 await paper.press('Enter');
 await expect(page.locator('#cartonInspectionTitle')).toHaveText('A-01');
 await expect(page.locator('#cartonCurrent')).toHaveText('0009');
 const anotherLocation=await open(page,'inventory');
 await enterScan(anotherLocation,'A-03');
 await enterScan(box,'0008');
 await expect(paper).toBeFocused();
 await paper.press('Enter');
 await expect(page.locator('#cartonInspectionTitle')).toHaveText('A-03');
 await expect(page.locator('#cartonCurrent')).toHaveText('0008');
});

test('Returns launcher searches store and external identifiers without submitting product scans',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 await enterScan(page.locator('#barcode'),'0012345678901');
 let field=await open(page,'returns');
 await enterScan(field,'Fictional');
 const choices=page.locator('#beamCommandMatches [data-center=true]');
 await expect(choices).toHaveCount(1);
 await expect(choices.first()).toContainText('Fictional store');
 await expect(choices.first()).toBeFocused();
 await field.press('ArrowDown');
 await expect(choices.first()).toBeFocused();
 await choices.first().press('Enter');
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
 field=await open(page,'returns');
 await enterScan(field,'ref-1');
 await expect(choices).toHaveCount(1);
 await choices.first().click();
 await expect(page.locator('#beamCommand')).toBeHidden();
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
});

for(const width of [320,390,1440])test('the live dock becomes the contextual launcher and resumes the original input at '+width,async({beam:page},info)=>{
 await page.setViewportSize({width,height:800});await page.emulateMedia({reducedMotion:'reduce'});
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode'),anchor=page.locator('#scanform [data-launch-anchor]');
 await enterScan(scan,'0012345678901');
 await scan.fill('still typing');
 await anchor.click();
 const dialog=page.locator('#beamCommand'),field=dialog.locator('#beamCommandValue');
 await expect(dialog).toHaveAttribute('data-dock','');
 await expect(dialog.locator('#beamCommandSelection')).toContainText('Returns');
 await expect(dialog.locator('[data-command-mode=returns]')).toHaveAttribute('aria-current','true');
 await expect(field).toBeFocused();
 await expect(dialog).toHaveAttribute('data-launcher-home','');
 await expect(dialog.locator('#beamHomeTitle')).toBeHidden();
 await expect(dialog.locator('.beam-work-mark')).toBeVisible();
 await expect(dialog.locator('#beamHomeRecent')).toBeVisible();
 await expect(page.locator('#beamHome #beamHomeRecent')).toHaveCount(0);
 const bar=dialog.locator('.beam-command-bar'),create=dialog.locator('#beamCommandNewTask');
 const [barBox,createBox]=await Promise.all([bar.boundingBox(),create.boundingBox()]);
 expect(barBox.y+barBox.height).toBeLessThan(390);
 expect(createBox.width).toBeGreaterThanOrEqual(44);
 expect(createBox.height).toBeGreaterThanOrEqual(44);
 expect(createBox.x+createBox.width).toBeLessThanOrEqual(width-15);
 expect(createBox.x).toBeGreaterThanOrEqual(0);
 expect(createBox.y).toBeGreaterThan(barBox.y+barBox.height);
 expect(createBox.y+createBox.height).toBeLessThanOrEqual(800-15);
 const glyph=create.locator('.beam-command-new-icon'),label=create.locator('span');
 await expect(glyph).toBeVisible();
 const glyphBox=await glyph.boundingBox();
 expect(glyphBox.y+glyphBox.height/2).toBeCloseTo(createBox.y+createBox.height/2,0);
 await expect(label).toBeVisible();
 await expect(create).toHaveAccessibleName('새 작업');
 await expect(create).toHaveCSS('position','fixed');
 await expect(create).toHaveCSS('padding-inline-start','18px');
 await expect(create).toHaveCSS('padding-inline-end','18px');
 await enterScan(field,'Fictional');
 const card=dialog.locator('#beamCommandMatches [data-center=true]');
 await expect(card).toContainText('Fictional store');
 await expect(card.locator('.beam-file-paper')).toBeVisible();
 await expect(card).toBeFocused();
 await expect(card).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await expect(card).toHaveCSS('box-shadow','none');
 await expect(card).toHaveCSS('border-top-left-radius','0px');
 const caption=card.locator('.beam-file-caption');
 await expect(caption.locator('strong')).toHaveCSS('text-decoration-line','underline');
 await expect(caption.locator('strong')).toHaveCSS('font-weight','820');
 await expect(caption.locator('span')).toHaveText('주문 1건');
 await expect(caption.locator('span')).toHaveCSS('font-size','11px');
 await expect(card.locator('.beam-paper-party>b').last()).toHaveCSS('font-weight','820');
 const [resultBox,inputBox]=await Promise.all([card.boundingBox(),field.boundingBox()]);
 expect(resultBox.y).toBeGreaterThan(inputBox.y+inputBox.height);
 await expect(page.locator('#beamHomeBack')).toBeHidden();
 await page.screenshot({path:info.outputPath('launcher-returns.png')});
 await field.press('Escape');
 await expect(scan).toBeFocused();await expect(scan).toHaveValue('still typing');
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
});

test.describe('compact contextual launcher',()=>{
 test.use({hasTouch:true,viewport:{width:390,height:740}});
 test('keeps Go, Close and Workspace independently hittable',async({beam:page},info)=>{
  await returnsInspection(page);
  await page.locator('#scanform [data-launch-anchor]').tap();
  const dialog=page.locator('#beamCommand'),go=dialog.locator('#beamCommandGo'),close=dialog.locator('#beamCommandClose');
  const workspace=dialog.locator('#beamWorkFolder'),create=dialog.locator('#beamCommandNewTask');
  const filters=dialog.locator('#beamCommandReturnFilters');
  await expect(go).toBeEnabled();
  await expect(dialog.locator('#beamCommandMatches [data-center=true]')).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  const hitAcross=button=>button.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return [r.left+2,r.left+r.width/2,r.right-2].every(x=>el.contains(document.elementFromPoint(x,r.top+r.height/2)));
  });
  for(const width of [390,320,600,601]){
   await page.setViewportSize({width,height:width<500?740:900});
   await test.step(`Close and Go at ${width}px`,async()=>{
    const [a,b]=await Promise.all([go.boundingBox(),close.boundingBox()]);
    expect.soft(a.y>=b.y+b.height||b.y>=a.y+a.height||a.x>=b.x+b.width||b.x>=a.x+a.width).toBe(true);
    expect.soft(await hitAcross(go)).toBe(true);
    expect.soft(await hitAcross(close)).toBe(true);
   });
  }
  await page.setViewportSize({width:390,height:740});
  const [channel,label]=await Promise.all([filters.locator('[data-launch-channel=b2b]').boundingBox(),filters.locator('label').boundingBox()]);
  expect.soft(label.y+label.height/2).toBeCloseTo(channel.y+channel.height/2,0);
  await workspace.scrollIntoViewIfNeeded();
  expect.soft(await hitAcross(workspace)).toBe(true);
  await create.scrollIntoViewIfNeeded();
  expect.soft(await hitAcross(create)).toBe(true);
  await page.screenshot({path:info.outputPath('compact-contextual-launcher.png')});
  await close.tap();
  await expect(page.locator('#barcode')).toBeFocused();
 });
});

test('the dock reuses the outbound paper selection and tears it downward',async({beam:page},info)=>{
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.setViewportSize({width:1440,height:800});
 await loadCartons(page,'Outbound',workbook);
 let field=await open(page,'outbound');
 await enterScan(field,'000-BOX');
 await expect(page.locator('#cartonCurrent')).toHaveText('000-BOX');
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 const workspaceReceipts=page.locator('.outbound-ticket-dialog');
 await expect(workspaceReceipts).toHaveCount(1);
 await page.locator('#cartonScanForm [data-launch-anchor]').click();
 const dialog=page.locator('#beamCommand');
 field=dialog.locator('#beamCommandValue');
 await expect(dialog.locator('#beamCommandSelection')).toContainText('Outbound');
 await enterScan(field,'O2');
 const launcherReceipt=dialog.locator('.outbound-ticket-dialog');
 const centerFolder=page.locator('#beamCommandCartons .outbound-reel-card[data-center=true]');
 await expect(launcherReceipt).toBeVisible();
 await expect(launcherReceipt.locator('.outbound-carton').first()).toBeFocused();
 await expect(workspaceReceipts).toHaveCount(2);
 await launcherReceipt.getByRole('button',{name:/닫기|Close/}).press('Escape');
 await expect(dialog).toBeVisible();
 await expect(launcherReceipt).toHaveCount(0);
 await expect(workspaceReceipts).toHaveCount(1);
 await expect(centerFolder).toBeFocused();
 await centerFolder.press('Enter');
 await expect(launcherReceipt).toBeVisible();
 const slip=dialog.locator('.launcher-inline-paper .outbound-carton');
 await expect(slip).toHaveAttribute('title','DUP');
 await page.screenshot({path:info.outputPath('launcher-outbound.png')});
 await slip.evaluate(button=>{
  const animate=button.animate;button.animate=function(frames,options){
   document.body.dataset.launchTear=frames[1].transform;
   return animate.call(button,frames,options);
  };
 });
 await slip.click();
 await expect(page.locator('body')).toHaveAttribute('data-launch-tear','translateY(44px)');
 await expect(page.locator('#cartonInspectionTitle')).toContainText('South shop');
 await expect(launcherReceipt).toHaveCount(0);
 await expect(workspaceReceipts).toHaveCount(1);
});

test.describe('R72 contextual dock',()=>{
 test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:800}});
 test('completion is a real hit target and the scanner resumes once after a late viewport pan',async({beam:page},info)=>{
  await returnsInspection(page,{singleOrder:true});
  const scan=page.locator('#barcode'),anchor=page.locator('#scanform [data-launch-anchor]');
  const finish=page.locator('#confirmInspection'),seq=page.locator('#returnScanSequence [aria-current=true]');
  await enterScan(scan,'0012345678901');
  const targetOK=()=>finish.evaluate(button=>{
   const r=button.getBoundingClientRect();
   return r.width>=44&&r.height>=44&&button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  });
  await expect.poll(targetOK).toBe(true);
  await page.screenshot({path:info.outputPath('inspection-mobile.png')});
  await scan.fill('still typing');
  await anchor.tap();
  const dialog=page.locator('#beamCommand'),field=dialog.locator('#beamCommandValue'),bar=dialog.locator('.beam-command-bar');
  await expect(field).toBeFocused();await expect(bar).toHaveCSS('border-top-left-radius','999px');
  const alert=await page.evaluate(()=>{
   const note=document.createElement('div');
   note.setAttribute('role','status');note.textContent='R72 · 테스트 알림';
   note.style.cssText='position:fixed;inset:0 0 auto;z-index:1000;background:white';
   document.body.append(note);
   Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>425});
   Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>18});
   visualViewport.dispatchEvent(new Event('resize'));visualViewport.dispatchEvent(new Event('scroll'));
   return note.textContent;
  });
  expect(alert).toBe('R72 · 테스트 알림');
  await expect.poll(()=>bar.evaluate(el=>Math.round(el.getBoundingClientRect().bottom))).toBeLessThanOrEqual(443);
  await enterScan(field,'Fictional');
  await expect(dialog.locator('#beamCommandMatches [data-center=true]')).toBeVisible();
  await expect(seq).toHaveText('1');
  await field.press('Escape');
  await expect(scan).toBeFocused();await expect(scan).toHaveValue('still typing');
  await expect.poll(targetOK).toBe(true);
  await enterScan(scan,'0012345678901');
  await expect(seq).toHaveText('2');
  await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(2);
 });
});

test('R72 desktop opening grows from the dock and leaves quiet header back controls',async({beam:page},info)=>{
 await page.setViewportSize({width:1440,height:900});await page.emulateMedia({reducedMotion:'no-preference'});
 await returnsInspection(page,{singleOrder:true});
 const anchor=page.locator('#scanform [data-launch-anchor]'),dialog=page.locator('#beamCommand');
 await expect(page.locator('#beamHomeBack')).toBeHidden();
 await expect(page.locator('#beamBack')).toBeVisible();
 expect(await page.locator('#beamWorkNav').evaluate(el=>getComputedStyle(el,'::after').display)).toBe('none');
 await anchor.hover();
 await expect.poll(()=>anchor.evaluate(el=>el.offsetWidth)).toBeGreaterThan(145);
 const frames=await anchor.evaluate(node=>{
  node.click();
  return document.querySelector('#beamCommand .beam-command-bar').getAnimations()
   .flatMap(animation=>animation.effect.getKeyframes()).map(frame=>frame.clipPath);
 });
 expect(frames[0]).toMatch(/^inset\(0px? /);
 await enterScan(dialog.locator('#beamCommandValue'),'Fictional');
 await expect(dialog.locator('#beamCommandMatches [data-center=true]')).toBeVisible();
 await page.screenshot({path:info.outputPath('launcher-desktop.png'),animations:'disabled'});
});

test('the Returns dock keeps Returns selected even after visiting Outbound and switching the launcher mode',async({beam:page})=>{
 await loadCartons(page,'Outbound',workbook);
 const outbound=await open(page,'outbound');
 await enterScan(outbound,'000-BOX');
 await expect(page.locator('#cartonCurrent')).toHaveText('000-BOX');
 await goBeamHome(page);
 await returnsInspection(page,{singleOrder:true});
 const trigger=page.locator('#scanform [data-launch-anchor]');
 const dialog=page.locator('#beamCommand'),field=dialog.locator('#beamCommandValue');
 await trigger.click();
 await expect(dialog.locator('#beamCommandSelection')).toContainText('Returns');
 await dialog.locator('#beamCommandChoose').click();
 await dialog.locator('[data-command-mode=outbound]').click();
 await expect(dialog.locator('#beamCommandSelection')).toContainText('Outbound');
 await field.press('Escape');
 await trigger.click();
 await expect(dialog.locator('#beamCommandSelection')).toContainText('Returns');
 await expect(dialog.locator('[data-command-mode=returns]')).toHaveAttribute('aria-current','true');
 await expect(field).toBeFocused();
});


for(const width of [390,1180])test('return folders have a separate, stable pager at '+width,async({beam:page},info)=>{
 await page.setViewportSize({width,height:750});
 const help=await openHelp(page);
 await help.getByRole('button',{name:'Cry Later 예제 체험'}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await enterScan(page.locator('#beamQuery'),'RT0003000500KR');
 await page.locator('#scanform [data-launch-anchor]').click();
 await enterScan(page.locator('#beamCommandValue'),'Cry Later');
 const pager=page.getByRole('group',{name:'매장 폴더 넘기기'});
 const count=pager.getByRole('status');
 const next=pager.getByRole('button',{name:'다음 매장 폴더'});
 const action=page.locator('#beamCommand .launcher-reel-open');
 const card=page.locator('#beamCommandMatches [data-center=true]');
 await expect(count).toHaveText(/^1 \/ [1-9]\d*$/);
 await expect(pager).toBeInViewport();
 const [paper,nav,pick]=await Promise.all([card.boundingBox(),pager.boundingBox(),action.boundingBox()]);
 expect(nav.y).toBeGreaterThanOrEqual(paper.y+paper.height);
 expect(pick.y).toBeGreaterThanOrEqual(nav.y+nav.height);
 expect((await next.boundingBox()).width).toBeGreaterThanOrEqual(44);
 await page.screenshot({path:info.outputPath('receipt-folder-pager.png'),animations:'disabled'});
 await next.focus();await next.press('Enter');
 await expect(count).toHaveText(/^2 \/ /);await expect(next).toBeFocused();
 await pager.getByRole('button',{name:'이전 매장 폴더'}).click();
 await expect(count).toHaveText(/^1 \/ /);
 await action.click();
 await expect(page.getByRole('group',{name:'영수증 넘기기'}).getByRole('status')).toHaveText(/^1 \/ /);
});

for(const theme of ['light','dark'])test('UX-07a desktop dock reveals readable context without losing scan focus in '+theme,async({beam:page},info)=>{
 await page.setViewportSize({width:1280,height:780});
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.evaluate(value=>localStorage.setItem('returns-app-theme',value),theme);
 await page.reload();
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode'),dock=page.locator('#scanform'),mark=dock.locator('.beam-dock-launch');
 await enterScan(scan,'0012345678901');
 await scan.fill('');await page.evaluate(()=>document.fonts.ready);await page.mouse.move(8,8);await page.waitForTimeout(320);
 const [markBefore,scanBefore]=await Promise.all([mark.boundingBox(),scan.boundingBox()]);
 await dock.screenshot({path:info.outputPath('rest.png')});
 await mark.hover();await page.waitForTimeout(340);
 await dock.screenshot({path:info.outputPath('hover.png')});
 const css=await mark.evaluate(el=>[getComputedStyle(el).color,getComputedStyle(el,'::after').backgroundColor]);
 const [markAfter,scanAfter]=await Promise.all([mark.boundingBox(),scan.boundingBox()]);
 expect(markAfter.x).toBeCloseTo(markBefore.x);
 expect(markAfter.width).toBeGreaterThan(markBefore.width+65);
 expect(scanAfter.width).toBeLessThan(scanBefore.width-65);
 const tone=color=>Number(color.match(/\d+/)[0]);
 expect(Math.abs(tone(css[0])-tone(css[1]))).toBeGreaterThan(170);
 await expect(mark.locator('span')).toHaveCSS('opacity','1');
 await expect(mark.locator('span')).toContainText('Returns');
 await expect(scan).toBeFocused();
 await mark.click();await expect(page.locator('#beamCommandSelection')).toContainText('Returns');
 await page.keyboard.press('Escape');await expect(scan).toBeFocused();
 await enterScan(scan,'0012345678901');
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('2');
});

for(const width of [390,1440])test('UX-07a Workspace opens the existing directory and returns focus at '+width,async({beam:page},info)=>{
 await page.setViewportSize({width,height:780});
 if(width===390)await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode'),origin=width===390?page.locator('#scanform [data-launch-anchor]'):page.locator('#beamHomeCommand');
 if(width===390)await enterScan(scan,'0012345678901');
 await origin.click();
 const launcher=page.locator('#beamCommand'),choose=launcher.locator('#beamCommandChoose');
 await choose.press('ArrowUp');
 const workspace=launcher.getByRole('button',{name:/Workspace/});
 await expect(workspace).toBeVisible();
 if(width===390)await page.locator('#beamCommandHome').press('ArrowUp');
 await expect(workspace).toBeFocused();
 await launcher.locator("#beamCommandChoices").screenshot({path:info.outputPath("workspace-menu.png")});
 await page.keyboard.press('Enter');
 if(width===390)await expect(launcher).toBeHidden();
 const folders=page.locator('#workFolderDialog');
 await expect(folders).toBeVisible();
 await expect(folders.getByRole('button',{name:'＋ 새 작업폴더'})).toBeVisible();
 await folders.locator('#workFolderClose').click();
 await expect(folders).toBeHidden();
 await expect(width===390?scan:choose).toBeFocused();
 if(width===390)await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
});

test('the same recent work and Workspace controls work inside the launcher',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode'), trigger=page.locator('#scanform [data-launch-anchor]'), dialog=page.locator('#beamCommand');
 await enterScan(scan,'0012345678901');
 await trigger.click();
 const recent=dialog.locator('#beamHomeRecentList').getByRole('button',{name:/Fictional store/});
 await expect(recent).toBeVisible();
 await recent.click();
 await expect(dialog).toBeHidden();
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('1');
 await trigger.click();
 await dialog.locator('#beamWorkFolder').click();
 await expect(dialog).toBeHidden();
 await expect(page.locator('#workFolderDialog')).toBeVisible();
 await page.locator('#workFolderClose').click();
 await expect(scan).toBeFocused();
});

test('native launcher dismissals return the actual Home hero and keep the scan input live',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode'), trigger=page.locator('#scanform [data-launch-anchor]');
 const dialog=page.locator('#beamCommand'), homeHero=page.locator('#beamHome > .beam-home-hero');
 await enterScan(scan,'0012345678901');
 await trigger.click();
 await dialog.locator('#beamCommandClose').click();
 await expect(homeHero).toHaveCount(1);
 await expect(scan).toBeFocused();
 await trigger.click();
 await page.keyboard.press('Escape');
 await expect(homeHero).toHaveCount(1);
 await expect(scan).toBeFocused();
 await trigger.click();
 await expect(dialog.locator('.beam-home-hero')).toBeVisible();
 const hadError=await dialog.evaluate(el=>{
   const trigger=document.querySelector('#scanform [data-launch-anchor]');
   el.close();trigger.click();
   return !el.open;
 });
 expect(hadError).toBe(false);
 await expect(dialog.locator('#beamCommandValue')).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(scan).toBeFocused();
 await enterScan(scan,'0012345678901');
 await expect(page.locator('#returnScanSequence [aria-current=true]')).toHaveText('2');
 await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(2);
});

for(const opener of ['header','dock','Escape'])test('Returns '+opener+' opens contextual search and unwinds to the same working scanner',async({beam:page})=>{
 const raw=[
  {receipt:'R1',seller:'Fictional store',barcode:'0012345678901',sku:'SKU-A',name:'Field jacket',qty:8,returnTracking:'1111-2222-3333'},
  {receipt:'R2',seller:'Fictional store',barcode:'0012345678901',sku:'SKU-A',name:'Field jacket',qty:8,returnTracking:'2222-3333-4444'},
 ];
 await page.locator('#backup').setInputFiles({name:'fictional-work.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
 await enterScan(page.locator('#beamQuery'),'1111-2222-3333');
 const scan=page.locator('#barcode'),dialog=page.locator('#beamCommand'),field=dialog.locator('#beamCommandValue');
 const count=page.locator('#returnScanSequence [aria-current=true]');
 await enterScan(scan,'0012345678901');
 await enterScan(scan,'0012345678901');
 await expect(count).toHaveText('2');
 if(opener==='Escape')await page.keyboard.press('Escape');
 else await page.locator(opener==='header'?'#beamBack':'#scanform [data-launch-anchor]').click();
 await expect(dialog).toBeVisible();
 await expect(page.locator('#beamSearch')).toBeHidden();
 await expect(field).toHaveValue('Fictional store');
 await expect(field).toBeFocused();
 await field.press('Enter');
 await expect(dialog.locator('.launcher-return-card[data-center=true]')).toBeFocused();
 await page.keyboard.press('Enter');
 await expect(dialog.getByRole('button',{name:'매장 폴더로'})).toBeVisible();
 await page.keyboard.down('Escape');
 await expect(dialog.getByRole('button',{name:'매장 폴더로'})).toBeHidden();
 await page.keyboard.down('Escape'); // held key is not a second back action
 await page.keyboard.up('Escape');
 await expect(dialog).toBeVisible();
 if(opener==='dock')await dialog.locator('#beamCommandResume').click();
 else await page.keyboard.press('Escape');
 await expect(dialog).toBeHidden();
 await expect(scan).toBeFocused();
 await expect(count).toHaveText('2');
 await page.keyboard.type('0012345678901');
 await page.keyboard.press('Enter');
 await expect(count).toHaveText('3');
 await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(3);
});

test('Returns launcher does not switch with an unsubmitted product or consume composition Escape',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode'),dialog=page.locator('#beamCommand');
 await scan.fill('0012345');
 await scan.dispatchEvent('keydown',{key:'Escape',isComposing:true});
 await expect(dialog).toBeHidden();
 await expect(scan).toBeFocused();
 await page.locator('#beamBack').click();
 const field=dialog.locator('#beamCommandValue');
 await enterScan(field,'1111-2222-3333');
 const result=dialog.locator('.launcher-return-card[data-center=true]');
 await expect(result).toBeFocused();
 await result.press('Enter');
 await expect(dialog.locator('#beamCommandFeedback')).toContainText('진행 중인 입력');
 await expect(dialog).toBeVisible();
 await field.dispatchEvent('keydown',{key:'Escape',isComposing:true});
 await expect(dialog).toBeVisible();
 await dialog.locator('#beamCommandResume').click();
 await expect(scan).toBeFocused();
 await expect(scan).toHaveValue('0012345');
 await expect(page.locator('#scanActivity .sheet-row')).toHaveCount(0);
});

test('existing Returns navigation preserves the task, Recent Input, and stored ASN assignment', async ({beam: page}, info) => {
 const barcode = '0012345678901';
 const raw = [
  {receipt:'R1',external:'REF-1',returnTracking:'1111-2222-3333'},
  {receipt:'R2',external:'REF-2',returnTracking:'2222-3333-4444'},
 ].map(order => ({...order,seller:'Fictional store',barcode,sku:'SKU-A',name:'Field jacket',qty:8,returnChannel:'b2b'}));
 await page.locator('#backup').setInputFiles({
  name:'navigation-fixture.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]})),
 });
 await enterScan(page.locator('#beamQuery'), raw[0].returnTracking);
 await enterScan(page.locator('#barcode'), barcode);
 await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
 const tabs = page.locator('#workTabs [data-work-tab]');
 const active = page.locator('#workTabs [aria-current=true]');
 const recent = page.locator('#scanActivity .sheet-row');
 const launcher = page.locator('#beamCommand');
 const anchor = page.locator('#scanform [data-launch-anchor]');
 const field = launcher.locator('#beamCommandValue');
 const activeAsn = page.locator('#returnActiveAsn');
 const taskId = await active.getAttribute('data-work-tab');
 const readStoredWork = () => page.evaluate(async () => {
  const {createIndexedRecoveryStore} = await import(new URL('platform/indexed-recovery.js', document.baseURI));
  const store = createIndexedRecoveryStore();
  return store.transact('readonly', (drafts, done) => {
   const read = drafts.getAll();
   read.onsuccess = () => done(read.result.map(draft => {
    const {envelope} = JSON.parse(draft.text);
    const {currentBatch,receipt,scans,workSheets} = envelope.work;
    return {key:draft.key,taskId:currentBatch,receipt,scans,siblings:(workSheets ?? []).map(work => work.currentBatch)};
   }));
  });
 });
 const assertTask = async () => {
  await expect(tabs).toHaveCount(1);
  await expect(active).toHaveAttribute('data-work-tab', taskId);
 };
 const record = async (name, recentInput) => {
  const observed = {
   taskId:await active.getAttribute('data-work-tab'),
   taskTabs:await tabs.evaluateAll(nodes => nodes.map(node => node.dataset.workTab)),
   stored:await readStoredWork(),recentInput,
  };
  await info.attach(name, {body:JSON.stringify(observed, null, 2),contentType:'application/json'});
 };
 await expect(activeAsn).toContainText('REF-1');
 await expect(recent).toHaveCount(1);
 const initialRecent = await recent.allTextContents();
 const before = await readStoredWork();
 expect(before).toEqual([{
  key:'v2:returns',taskId,receipt:'R1',siblings:[],
  scans:[expect.objectContaining({id:expect.any(String),batch:taskId,receipt:'R1',barcode,qty:1})],
 }]);
 await record('before-navigation', initialRecent);

 const openStoreFolder = async () => {
  await anchor.click();
  await expect(launcher.getByRole('button',{name:'새 작업',exact:true})).toBeVisible();
  await enterScan(field, 'Fictional store');
  await launcher.locator('.launcher-return-card[data-center=true]').press('Enter');
  await expect(launcher.getByRole('button',{name:'매장 폴더로'})).toBeVisible();
 };
 await test.step('Re-select the existing store through its folder without creating a task', async () => {
  await openStoreFolder();
  await expect(launcher.locator('.launcher-return-card[data-center=true]')).toContainText('REF-1');
  await launcher.locator('.launcher-return-card[data-center=true]').press('Enter');
  await expect(launcher).toBeHidden();
  await assertTask();
  expect(await readStoredWork()).toEqual(before);
  await record('existing-store-reselected', await recent.allTextContents());
 });

 await test.step('View the sibling ASN receipt and preserve the stored scan assignment', async () => {
  await openStoreFolder();
  await expect(launcher.locator('.launcher-return-card[data-center=true]')).toContainText('REF-1');
  await launcher.getByRole('button',{name:'다음 영수증'}).click();
  await expect(launcher.locator('.launcher-return-card[data-center=true]')).toContainText('REF-2');
  await expect(activeAsn).toContainText('REF-1');
  expect(await readStoredWork()).toEqual(before);
  await record('sibling-receipt-preview', await recent.allTextContents());
 });

 await test.step('Open the sibling ASN and return with the same task ID and Recent Input', async () => {
  await launcher.locator('.launcher-return-card[data-center=true]').press('Enter');
  await expect(launcher).toBeHidden();
  await expect(activeAsn).toContainText('REF-2');
  await expect.poll(async () => (await readStoredWork())[0]?.receipt).toBe('R2');
  await record('sibling-asn-open', await recent.allTextContents());
  await assertTask();
  expect(await readStoredWork()).toEqual([{...before[0],receipt:'R2'}]);
  await anchor.click();
  await enterScan(field, raw[0].returnTracking);
  await expect(launcher).toBeHidden();
  await expect(activeAsn).toContainText('REF-1');
  await assertTask();
  await expect(recent).toHaveText(initialRecent);
  await expect.poll(readStoredWork).toEqual(before);
  await record('original-asn-reopened', await recent.allTextContents());
 });

 await test.step('The explicit New work action opens its own menu', async () => {
  await anchor.click();
  await launcher.getByRole('button',{name:'새 작업',exact:true}).click();
  await expect(page.locator('#returnAddDialog')).toBeVisible();
  await assertTask();
  expect(await readStoredWork()).toEqual(before);
 });
});

const sameStore = 'Fictional shop';
const sameStoreBarcode = '0012345678901';
const sameStoreReference = [
 {receipt:'R1',external:'REF-1',returnTracking:'1111-2222-3333'},
 {receipt:'R2',external:'REF-2',returnTracking:'2222-3333-4444'},
].map(order => ({...order,seller:sameStore,barcode:sameStoreBarcode,sku:'SKU-A',name:'Field jacket',qty:5,returnChannel:'b2b'}));

const readReturnsWorkEvidence=page=>page.evaluate(async()=>{
 const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
 return createIndexedRecoveryStore().transact('readonly',(drafts,done)=>{
  const read=drafts.get('v2:returns');
  read.onsuccess=()=>{
   if(!read.result)return done(null);
   const work=JSON.parse(read.result.text).envelope.work;
   const evidence=({currentBatch,receipt,scans,pending})=>({currentBatch,receipt,scans,pending});
   done({active:evidence(work),siblings:(work.workSheets??[]).map(evidence)});
  };
 });
});

for(const route of ['store receipt','exact waybill']){
 test(`Returns ${route} reopens the separate completed ASN work for the same store`,async({beam:page})=>{
  const at='2026-04-20T02:30:00Z';
  const work={version:1,workNumber:2,currentBatch:'finished-work',searchMode:'b2b',receipt:'R2',store:sameStore,
   data:{raw:sameStoreReference,sku:[],loc:[]},
   scans:[{id:'finished-scan',receipt:'R2',batch:'finished-work',barcode:sameStoreBarcode,qty:2,at}],
   workSheets:[{workNumber:1,currentBatch:'active-work',workName:'Work with R1',searchMode:'b2b',receipt:'R1',store:sameStore,pending:[],audit:[],
    scans:[{id:'active-scan',receipt:'R1',batch:'active-work',barcode:sameStoreBarcode,qty:1,at}]}],
  };
  await page.locator('#backup').setInputFiles({name:'separate-works.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(work))});
  await expect(page.locator('#actual')).toHaveText('2');
  await clickReceiptAction(page,'#confirmInspection');
  await page.locator('#confirmDifferenceAccept').click();
  await leaveFinishedLauncher(page,{receipt:sameStore,identifier:'REF-2'});
  const tabs=page.locator('#workTabs [data-work-tab]');
  const active=page.locator('#workTabs [aria-current=true]');
  const asn=page.locator('#returnActiveAsn');
  const scanner=page.locator('#barcode');
  const launcher=page.locator('#beamCommand'),field=launcher.locator('#beamCommandValue');
  const trigger=page.locator('#scanform [data-launch-anchor]');
  const openActiveWork=async()=>{
   await trigger.click();
   await launcher.locator('#beamHomeRecentList').getByRole('button',{name:/Work with R1/}).click();
   await expect(launcher).toBeHidden();
  };
  await expect(active).toHaveAttribute('data-work-tab','finished-work');
  await expect(scanner).toBeDisabled();
  await openActiveWork();
  await expect(active).toHaveAttribute('data-work-tab','active-work');
  await expect(asn).toContainText('REF-1');
  await expect(page.locator('#actual')).toHaveText('1');
  await trigger.click();
  if(route==='store receipt'){
   const card=launcher.locator('.launcher-return-card[data-center=true]');
   await enterScan(field,sameStore);
   await card.press('Enter');
   await expect(card).toContainText('REF-1');
   await launcher.getByRole('button',{name:'다음 영수증'}).click();
   await expect(card).toContainText('REF-2');
   await expect(active).toHaveAttribute('data-work-tab','active-work');
   await card.press('Enter');
  }else await enterScan(field,sameStoreReference[1].returnTracking);
  await expect(launcher).toBeHidden();
  await expect(asn).toContainText('REF-2');
  await expect(tabs).toHaveCount(2);
  await expect(active).toHaveAttribute('data-work-tab','finished-work');
  await expect(page.locator('#actual')).toHaveText('2');
  await expect(page.locator('#activeAsnMark .asn-tab-mark')).toHaveAttribute('data-outcome','difference');
  await expect(scanner).toBeDisabled();
  await openActiveWork();
  await expect(asn).toContainText('REF-1');
  await expect(page.locator('#actual')).toHaveText('1');
 });
}

test('Returns opens the legacy sibling sheet that holds input for the selected ASN',async({beam:page},info)=>{
 const at='2026-04-20T02:30:00Z';
 const raw=[...sameStoreReference,{...sameStoreReference[0],receipt:'R3',external:'REF-3',returnTracking:'3333-4444-5555'}];
 const activeScan={id:'active-scan',receipt:'R1',batch:'active-work',barcode:sameStoreBarcode,qty:1,at};
 const heldScan={id:'held-scan',batch:'held-work',barcode:sameStoreBarcode,qty:2,at,scanOutcome:'held',
  holdOrigin:'R2',holdForStore:JSON.stringify([sameStore,'',''])};
 const work={version:1,workNumber:1,currentBatch:'active-work',searchMode:'b2b',receipt:'R1',store:sameStore,
  data:{raw,sku:[],loc:[]},scans:[activeScan],pending:[],
  workSheets:[{workNumber:2,currentBatch:'held-work',searchMode:'b2b',receipt:'R3',store:sameStore,
   scans:[],pending:[heldScan],audit:[]}]};
 await page.locator('#backup').setInputFiles({name:'held-sibling.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(work))});
 const tabs=page.locator('#workTabs [data-work-tab]'),active=page.locator('#workTabs [aria-current=true]');
 const asn=page.locator('#returnActiveAsn'),launcher=page.locator('#beamCommand');
 const readStored=()=>readReturnsWorkEvidence(page);
 const activeRecord={currentBatch:'active-work',receipt:'R1',scans:[expect.objectContaining(activeScan)],pending:[]};
 const heldRecord={currentBatch:'held-work',receipt:'R3',scans:[],pending:[expect.objectContaining(heldScan)]};
 await expect(active).toHaveAttribute('data-work-tab','active-work');
 await expect(asn).toContainText('REF-1');
 await expect.poll(readStored).toEqual({active:activeRecord,siblings:[heldRecord]});
 const before=await readStored();
 await info.attach('before-opening-held-asn',{body:JSON.stringify(before,null,2),contentType:'application/json'});

 await page.locator('#scanform [data-launch-anchor]').click();
 await enterScan(launcher.locator('#beamCommandValue'),raw[1].returnTracking);
 await expect(launcher).toBeHidden();
 await expect(asn).toContainText('REF-2');
 await expect(tabs).toHaveCount(2);
 await expect(active).toHaveAttribute('data-work-tab','held-work');
 await expect(page.locator('#returnMixNotice')).toBeVisible();
 await expect.poll(readStored).toEqual({active:{...before.siblings[0],receipt:'R2'},siblings:[before.active]});
 await info.attach('after-opening-held-asn',{body:JSON.stringify(await readStored(),null,2),contentType:'application/json'});
});

for(const [title,updatedAddress,legacyReference=false] of [
 ['Returns reopens held input after replacing same-store references','Dock 7'],
 ['Returns keeps held input in its original worksheet when the replacement moves the ASN','Dock 9'],
 ['Returns reopens held input after replacing untyped legacy references','Dock 7',true],
])test(title,async({beam:page},info)=>{
 const address='Dock 7',at='2026-04-20T02:30:00Z';
 const raw=[...sameStoreReference,{...sameStoreReference[0],receipt:'R3',external:'REF-3',returnTracking:'3333-4444-5555'}]
  .map(({returnChannel,...order})=>legacyReference?{...order,address}:{...order,address,returnChannel});
 const r1={id:'active-scan',receipt:'R1',batch:'active-work',barcode:sameStoreBarcode,qty:1,at};
 const held={id:'held-scan',batch:'held-work',barcode:sameStoreBarcode,qty:2,at,scanOutcome:'held',
  holdOrigin:'R2',holdForStore:JSON.stringify([sameStore,'',address])};
 const work={version:1,workNumber:1,currentBatch:'active-work',searchMode:'b2b',receipt:'R1',store:sameStore,
  data:{raw,sku:[],loc:[]},scans:[r1],pending:[],workSheets:[{workNumber:2,currentBatch:'held-work',searchMode:'b2b',
   receipt:'R3',store:sameStore,orderTabs:['R2','R3'],scans:[],pending:[held],audit:[]}]};
 await page.locator('#backup').setInputFiles({name:'held-refresh.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(work))});
 const active=page.locator('#workTabs [aria-current=true]'),asn=page.locator('#returnActiveAsn');
 await expect(active).toHaveAttribute('data-work-tab','active-work');
 await expect(asn).toContainText('REF-1');
 const readStored=()=>readReturnsWorkEvidence(page);
 await expect.poll(readStored).toEqual({active:expect.objectContaining({currentBatch:'active-work',receipt:'R1',scans:[expect.objectContaining(r1)]}),
  siblings:[expect.objectContaining({currentBatch:'held-work',receipt:'R3',pending:[expect.objectContaining(held)]})]});
 const before=await readStored();
 await info.attach('before-replacing-held-reference',{body:JSON.stringify(before,null,2),contentType:'application/json'});

 await page.locator('#fileMenuButton').click();
 await page.locator('#dataLauncher').click();
 await page.locator('#rawImportMode').selectOption('replace');
 await page.locator('#dataManualDetails summary').click();
 await page.locator('#addRaw').click();
 const rows=[['Key','External','Channel','Waybill','Barcode','SKU','Name','Qty','Store','Address'],
  ...raw.slice(0,2).map((row,index)=>[row.receipt,row.external,'B2B',row.returnTracking,row.barcode,row.sku,row.name,
   index===0?7:row.qty,row.seller,index===0?address:updatedAddress])];
 await page.locator('#paste').fill(rows.map(row=>row.join('\t')).join('\n'));
 await page.locator('#apply').click();
 const mapping=page.getByRole('dialog',{name:'Return ASN · 열 연결'});
 await mapping.getByRole('combobox',{name:'헤더 행'}).selectOption('0');
 for(const [field,index] of [['주문 식별자','0'],['외부 주문 식별자','1'],['B2B/B2C 구분 열','2'],['반송장번호 (선택)','3'],
  ['상품 바코드','4'],['상품 코드','5'],['상품명','6'],['예정 수량','7'],['매장명','8'],['주소','9']]){
  await mapping.getByRole('combobox',{name:field,exact:true}).selectOption(index);
 }
 await mapping.getByRole('button',{name:'연결 확인'}).click();
 await expect(mapping).toBeHidden();
 await expect(page.locator('#dataEditor')).toBeHidden();
 await page.locator('#dataDialog').getByRole('button',{name:'닫기',exact:true}).click();
 await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*7/);
 await expect.poll(readStored).toEqual(before);

 const launcher=page.locator('#beamCommand');
 await page.locator('#scanform [data-launch-anchor]').click();
 await enterScan(launcher.locator('#beamCommandValue'),raw[1].returnTracking);
 await expect(launcher).toBeHidden();
 await expect(asn).toContainText('REF-2');
 if(updatedAddress===address){
  await expect(active).toHaveAttribute('data-work-tab','held-work');
  await expect(page.locator('#returnMixNotice')).toBeVisible();
  await expect.poll(readStored).toEqual({active:{...before.siblings[0],receipt:'R2'},siblings:[before.active]});
 }else{
  await expect(active).not.toHaveAttribute('data-work-tab','held-work');
  await expect(active).not.toHaveAttribute('data-work-tab','active-work');
  await expect.poll(readStored).toEqual({active:expect.objectContaining({receipt:'R2',scans:[],pending:[]}),
   siblings:expect.arrayContaining([before.active,before.siblings[0]])});
 }
 await info.attach('after-replacing-held-reference',{body:JSON.stringify(await readStored(),null,2),contentType:'application/json'});
});

for(const [title,storeSelection] of [
 ['Returns selects the first ASN inside a restored store work with unassigned input',{name:sameStore,company:'',address:''}],
 ['Returns selects the first ASN in a restored store work with only a legacy store name',undefined],
])test(title,async({beam:page})=>{
 const name='Store work with unassigned input';
 const event={id:'unassigned-scan',batch:'store-work',barcode:sameStoreBarcode,qty:2,at:'2026-04-20T02:30:00Z'};
 const work={version:1,workNumber:1,currentBatch:'store-work',workName:name,searchMode:'b2b',receipt:'',store:sameStore,
  storeSelection,data:{raw:sameStoreReference,sku:[],loc:[]},scans:[],pending:[event]};
 await page.locator('#backup').setInputFiles({name:'store-work.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(work))});
 await expect(page.locator('#beamQuery')).toBeVisible();
 await goBeamHome(page);
 await openWorkFolderManager(page);
 const folder=page.locator('#workFolderDialog');
 await folder.getByRole('button',{name:'미분류 작업'}).click();
 await folder.getByRole('button',{name:new RegExp(name)}).click();
 await folder.getByRole('button',{name:'작업 열기',exact:true}).click();
 const tabs=page.locator('#workTabs [data-work-tab]'),active=page.locator('#workTabs [aria-current=true]');
 const readStored=()=>page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
  return createIndexedRecoveryStore().transact('readonly',(drafts,done)=>{
   const read=drafts.get('v2:returns');
   read.onsuccess=()=>{
    if(!read.result)return done(null);
    const {currentBatch,receipt,scans,pending,workSheets}=JSON.parse(read.result.text).envelope.work;
    done({currentBatch,receipt,scans,pending,siblings:(workSheets??[]).map(w=>w.currentBatch)});
   };
  });
 });
 const before={currentBatch:'store-work',receipt:'',scans:[],pending:[expect.objectContaining(event)],siblings:[]};
 await expect(active).toHaveAttribute('data-work-tab','store-work');
 await expect.poll(readStored).toEqual(before);
 await page.locator('#scanform [data-launch-anchor]').click();
 const launcher=page.locator('#beamCommand'),card=launcher.locator('.launcher-return-card[data-center=true]');
 await enterScan(launcher.locator('#beamCommandValue'),sameStore);
 await card.press('Enter');
 await expect(card).toContainText('REF-1');
 expect(await readStored()).toEqual(before);
 await card.press('Enter');
 await expect(launcher).toBeHidden();
 await expect(page.locator('#returnActiveAsn')).toContainText('REF-1');
 await expect(tabs).toHaveCount(1);
 await expect(active).toHaveAttribute('data-work-tab','store-work');
 await expect.poll(readStored).toEqual({...before,receipt:'R1'});
});
