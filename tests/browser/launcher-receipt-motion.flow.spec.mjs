import { expect } from '@playwright/test';
import { test, enterScan } from './beam-fixture.mjs';
import { workbook, attachReference } from './intake-fixture.mjs';

test('launcher receipt paging reuses cards and feathers only unselected barcodes',async ({beam:page},info)=>{
 await page.setViewportSize({width:390,height:844});
 await attachReference(page,...workbook('2',false,{asn:'00001234',waybill:'001234',customer:'Intake Demo'}));
 await page.locator('#beamHomeBack').click();
 const dialog=page.locator('#beamCommand'),stage=dialog.locator('.launcher-return-reel');
 await dialog.locator('[data-launch-channel=b2c]').click();
 await enterScan(dialog.locator('#beamCommandValue'),'PRODUCT-A');
 const active=stage.locator('[data-center=true]'),next=stage.locator('[data-slot="1"]');
 await expect(active).toBeVisible();
 await expect(active.locator('.beam-ticket-code-plate')).toHaveCSS('filter','none');
 await expect(next.locator('.beam-ticket-code-plate')).toHaveCSS('filter','blur(5px)');
 expect(await next.locator('.beam-file-paper').evaluate(el=>getComputedStyle(el).filter)).not.toContain('blur(');
 await active.evaluate(el=>el.dataset.reuseMarker='old');
 await next.evaluate(el=>el.dataset.reuseMarker='next');
 await active.press('ArrowRight');
 await expect(active).toHaveAttribute('data-reuse-marker','next');
 await expect(stage.locator('[data-reuse-marker=old]')).toHaveAttribute('data-center','false');
 await expect(active.locator('.beam-ticket-code-plate')).toHaveCSS('filter','none');
 await expect(stage.locator('[data-reuse-marker=old] .beam-ticket-code-plate')).toHaveCSS('filter','blur(5px)');
 await expect(active).toBeFocused();
 await active.press('ArrowLeft');
 await expect(active).toHaveAttribute('data-reuse-marker','old');
 await page.waitForTimeout(500);
 await page.screenshot({path:info.outputPath('receipt-motion.png')});
 await stage.hover();
 await page.mouse.wheel(60,0);
 await expect(active).toHaveAttribute('data-reuse-marker','next');
 await page.emulateMedia({reducedMotion:'reduce'});
 await expect(active).toHaveCSS('transition-duration','0s');
 await expect(page.locator('#barcode')).toBeHidden();
});

test('large receipt collection maintains bounded visible nodes during keyboard paging',async ({beam:page})=>{
 const result=await page.evaluate(async()=>{
  const {commandReturnReel}=await import(new URL('app/command-return-reel.js',document.baseURI));
  const root=document.createElement('div');document.body.append(root);
  let renders=0;const reel=commandReturnReel(root,{l:(ko,en)=>en,choose:()=>{},paint:()=>{}});
  const items=Array.from({length:3000},(_,i)=>({mode:'b2b',group:String(i),id:String(i),title:'Synthetic '+i,detail:'Test',paper:()=>{renders++;return '<span>Synthetic</span>';}}));
  reel.show(items);const stage=root.querySelector('.launcher-return-reel'),first=stage.querySelector('[data-center=true]');
  for(let i=0;i<10;i++)stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  const answer={renders,nodes:stage.children.length,selected:stage.querySelector('[data-center=true]').ariaLabel,firstConnected:first.isConnected};
  root.remove();return answer;
 });
 expect(result.nodes).toBe(3);
 expect(result.renders).toBeLessThanOrEqual(13);
 expect(result.selected).toContain('Synthetic 10');
 expect(result.firstConnected).toBe(false);
});
