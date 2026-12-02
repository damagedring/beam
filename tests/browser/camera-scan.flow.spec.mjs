import { expect } from '@playwright/test';
import { encodeReceiptCode128 } from '../../src/domain/code128.js';
import { test, loadCartons, chooseOutboundCarton, enterScan } from './beam-fixture.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

async function mockCamera(page, code, deny = false) {
  const { runs, modules } = encodeReceiptCode128(code);
  await page.evaluate(({ runs, modules, deny }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 960; canvas.height = 540;
    const ctx = canvas.getContext('2d');
    const paint = on => {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 960, 540);
      if (!on) return;
      const unit = 3;
      let x = (960 - modules * unit) / 2 + 10 * unit;
      ctx.fillStyle = '#000';
      runs.forEach((n, i) => { if (i % 2 === 0) ctx.fillRect(x, 190, n * unit, 160); x += n * unit; });
    };
    let on = true;
    const mock = window.cameraMock = { calls: [], stops: 0, stopped: false, show(value) { on = value;paint(on); } };
    const create = AudioContext.prototype.createOscillator;
    const motor = [];
    Object.defineProperty(navigator, 'vibrate', { configurable:true, value:ms=>motor.push(ms) });
    mock.feedback = { tones:0, motor };
    AudioContext.prototype.createOscillator = function(){ mock.feedback.tones++; return create.call(this); };
    navigator.mediaDevices.getUserMedia = async constraints => {
      mock.calls.push(constraints);
      if (deny) throw new DOMException('Denied for test', 'NotAllowedError');
      paint(on);
      const stream = canvas.captureStream(20),track = stream.getVideoTracks()[0];
      const timer = setInterval(() => paint(on), 50);
      const stop = track.stop.bind(track);
      track.stop = () => { clearInterval(timer); mock.stopped = true; mock.stops++; stop(); };
      return stream;
    };
  }, { runs, modules, deny });
}

test('inline camera decodes a real Code 128 image on the current outbound carton without repeatedly counting a held label', async ({ beam: page }) => {
  await mockCamera(page, '0001234567890');
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-1');
  const region = page.locator('#cartonInspection [data-scan-preview] .beam-camera'),scan = page.getByRole('button',{name:'카메라 스캔',exact:true});
  await expect(region.locator('video')).toBeHidden();
  expect(await page.evaluate(() => window.cameraMock.calls)).toHaveLength(0);
  await scan.click();
  await expect(region.locator('video')).toBeVisible();
  await expect(region.locator('video')).toHaveAttribute('playsinline', '');
  const count=page.locator('#cartonCount');
  await expect(count).toContainText('정상 1 / 전체 예정 3');
  await expect(region.locator('.beam-camera-recorded')).toHaveText('스캔 기록됨');
  await expect.poll(() => page.evaluate(() => window.cameraMock.feedback)).toEqual({tones:1,motor:[24]});
  await expect(region.locator('.beam-camera-recorded')).toBeEmpty();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.cameraMock.feedback)).toEqual({tones:1,motor:[24]});
  await expect(count).toContainText('정상 1 / 전체 예정 3');
  expect(await page.evaluate(() => window.cameraMock.calls[0])).toMatchObject({ audio:false,video:{facingMode:{ideal:'environment'}} });
  await page.evaluate(() => window.cameraMock.show(false));
  await page.waitForTimeout(1450);
  await page.evaluate(() => window.cameraMock.show(true));
  await expect(count).toContainText('정상 2 / 전체 예정 3');
  await page.keyboard.press('Escape');
  await expect(region.locator('video')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.cameraMock.stopped)).toBe(true);
  await enterScan(page.locator('#cartonScan'), '0001234567890');
  await expect(count).toContainText('정상 3 / 전체 예정 3');
});

async function openReturns(page) {
 const receipt='TEST-1',raw=[{receipt,external:'REF-1',seller:'Fictional store',barcode:'0012345678901',sku:'SKU-A',name:'Field jacket',qty:3}];
 await page.locator('#backup').setInputFiles({name:'camera-return-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,receipt,data:{raw,sku:[],loc:[]},scans:[]}))});
 await expect(page.locator('#barcode')).toBeEnabled();
}
test('Returns permission denial keeps the manual path available', async ({ beam: page }) => {
  await mockCamera(page, '0012345678901', true);
  await openReturns(page);
  const region=page.locator('#beamTerminal [data-scan-preview] .beam-camera');
  await page.getByRole('button',{name:'카메라 스캔',exact:true}).click();
  await expect(region.getByRole('status')).toContainText('카메라 권한이 필요해요');
  await expect(region.locator('video')).toBeHidden();
  await enterScan(page.locator('#barcode'), '0012345678901');
  await expect(page.locator('#asnCoverageQuantity')).toContainText('정상 1 / 전체 예정 3');
});

test('Returns reads a Code 128 inline and stops its camera when the user leaves', async ({ beam: page }) => {
  await mockCamera(page, '0012345678901');
  await openReturns(page);
  const region=page.locator('#beamTerminal [data-scan-preview] .beam-camera');
  await page.getByRole('button',{name:'카메라 스캔',exact:true}).click();
  await expect(page.locator('#asnCoverageQuantity')).toContainText('정상 1 / 전체 예정 3');
  await expect(region.locator('video')).toBeVisible();
  await page.locator('#beamBack').click();
  await expect(region.locator('video')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.cameraMock.stopped)).toBe(true);
});

test('camera switch releases the rear stream and keeps the held-label gate', async ({ beam: page }) => {
  await mockCamera(page, '0001234567890');
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-1');
  const region = page.locator('#cartonInspection [data-scan-preview] .beam-camera');
  await page.evaluate(() => localStorage.setItem('beam.scanSound', 'off'));
  await page.getByRole('button',{name:'카메라 스캔',exact:true}).click();
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 3');
  await region.getByRole('button', {name:'전면 카메라로 전환'}).click();
  await expect(region.getByRole('button', {name:'후면 카메라로 전환'})).toBeVisible();
  expect(await page.evaluate(() => window.cameraMock.calls.map(call => call.video.facingMode.ideal))).toEqual(['environment','user']);
  expect(await page.evaluate(() => window.cameraMock.stops)).toBe(1);
  await page.waitForTimeout(800);
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 3');
  expect(await page.evaluate(() => window.cameraMock.feedback)).toEqual({tones:0,motor:[24]});
  await region.getByRole('button', {name:'후면 카메라로 전환'}).click();
  await expect(region.getByRole('button', {name:'전면 카메라로 전환'})).toBeVisible();
  expect(await page.evaluate(() => window.cameraMock.calls.map(call => call.video.facingMode.ideal))).toEqual(['environment','user','environment']);
  expect(await page.evaluate(() => window.cameraMock.stops)).toBe(2);
});

test('mobile Outbound docks scanning and aligns the inline camera once', async ({ beam: page }) => {
  await mockCamera(page, '0001234567890');
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-1');
  const form=page.locator('#cartonScanForm'),coverage=page.locator('.carton-coverage'),tools=page.locator('.carton-sheet-tools');
  const camera=page.locator('#cartonInspection [data-scan-preview] .beam-camera');
  await expect(page.locator('#cartonCurrent')).toHaveText('BOX-1');
  await expect(page.locator('#cartonScan')).toBeInViewport();
  await expect(page.getByRole('button',{name:'카메라 스캔',exact:true})).toBeInViewport();
  await expect(form).toHaveCSS("position","fixed");
  expect((await form.boundingBox()).y).toBeGreaterThan((await coverage.boundingBox()).y);
  expect((await coverage.boundingBox()).y).toBeLessThan((await tools.boundingBox()).y);
  await expect(page.locator('#cartonHistoryPanel')).not.toHaveAttribute('open', '');
  if(process.env.BEAM_CAMERA_CAPTURE)await page.screenshot({path:process.env.BEAM_CAMERA_CAPTURE+'-closed.png'});
  await page.getByRole('button',{name:'카메라 스캔',exact:true}).click();
  await expect(camera.locator('.beam-camera-close')).toBeVisible();
  const frame=await camera.locator('.beam-camera-window').boundingBox();
  expect(frame.y).toBeGreaterThanOrEqual(0);
  expect(frame.y).toBeLessThan(150);
  await expect(page.locator('#cartonLastItem')).toBeInViewport();
  await expect(page.locator('#cartonCount')).toContainText('정상 1');
  expect((await camera.locator('.beam-camera-window').boundingBox()).y).toBeCloseTo(frame.y,0);
  if(process.env.BEAM_CAMERA_CAPTURE)await page.screenshot({path:process.env.BEAM_CAMERA_CAPTURE+'-open.png'});
  await camera.locator('.beam-camera-close').click();
  await expect(camera.locator('video')).toBeHidden();
  await expect(page.locator('#cartonScan')).toBeInViewport();
  await page.setViewportSize({width:1280,height:900});
  await expect(page.locator('#cartonInspection')).not.toHaveClass(/carton-scan-first/);
  expect((await coverage.boundingBox()).y).toBeLessThan((await form.boundingBox()).y);
});
