import { expect } from '@playwright/test';
import { enterScan, returnsInspection, test } from './beam-fixture.mjs';

test.use({reducedMotion:'no-preference',viewport:{width:390,height:844},hasTouch:true,isMobile:true});

test('a recovered inspection hands off between notice faces without an empty frame',async({beam:page},info)=>{
 await returnsInspection(page);
 await enterScan(page.locator('#barcode'),'0012345678901');
 await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
 await page.reload();
 const offer=page.locator('#beamRecoveryPanel'),strip=page.locator('#beamNoticeStrip');
 await expect(offer).toBeVisible();
 await page.waitForFunction(()=>document.querySelector('#beamRecoveryPanel .beam-notice-prism').getAnimations().every(a=>a.playState==='finished'));
 await page.evaluate(()=>{
  const offer=document.getElementById('beamRecoveryPanel'),strip=document.getElementById('beamNoticeStrip');
  const result=document.getElementById('beamRecoveryResultFace');
  window.recoveryNoticeFrames=[];
  const sample=()=>{
   window.recoveryNoticeFrames.push({
    gap:offer.hidden&&strip.hidden,turning:offer.classList.contains('is-handing-off'),
    inert:offer.inert,stripHidden:strip.hidden,result:result.textContent,
    height:document.getElementById('beamNoticeSlot').getBoundingClientRect().height,
   });
   if(!strip.classList.contains('is-carried')||strip.hidden)requestAnimationFrame(sample);
  };
  document.getElementById('beamRecoverDraft').addEventListener('click',()=>requestAnimationFrame(sample),{once:true});
 });
 await page.locator('#beamRecoverDraft').tap();
 await expect(strip).toHaveClass(/is-carried/);
 await expect(strip).toContainText('작업을 복구했어요');
 await expect(offer).toBeHidden();
 await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
 const samples=await page.evaluate(()=>window.recoveryNoticeFrames);
 const turning=samples.filter(s=>s.turning);
 expect(turning.length).toBeGreaterThan(2);
 expect(turning.every(s=>s.inert&&s.stripHidden)).toBe(true);
 expect(turning.every(s=>s.result.includes('작업을 복구했어요'))).toBe(true);
 expect(samples.every(s=>!s.gap)).toBe(true);
 expect(Math.max(...samples.map(s=>s.height))-Math.min(...samples.map(s=>s.height))).toBeLessThanOrEqual(2);
 await page.screenshot({path:info.outputPath('recovery-result.png')});
});
