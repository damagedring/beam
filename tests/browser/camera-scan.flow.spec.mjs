import { expect } from '@playwright/test';
import { encodeReceiptCode128 } from '../../src/domain/code128.js';
import { audioCueShape } from './scan-feedback-fixture.mjs';
import { openLegacyReturnsSearch, openScopeReceipt, closeScopeReceipt, test, loadCartons, chooseOutboundCarton, enterScan } from './beam-fixture.mjs';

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
    const start = AudioBufferSourceNode.prototype.start;
    const motor = [];
    Object.defineProperty(navigator, 'vibrate', { configurable:true, value:ms=>motor.push(ms) });
    mock.feedback = { cues:[], motor };
    AudioBufferSourceNode.prototype.start = function (...args) {
      const result=start.apply(this,args), buffer=this.buffer;
      mock.feedback.cues.push([buffer.sampleRate,buffer.length,buffer.numberOfChannels]);
      return result;
    };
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
  const acceptedCue = audioCueShape('accepted');
  await mockCamera(page, '0001234567890');
  await loadCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-1', 'BOX-1');
  const region = page.locator('#cartonInspection [data-scan-preview] .beam-camera'),scan = page.getByRole('button',{name:'카메라 스캔',exact:true});
  await expect(region.locator('video')).toBeHidden();
  const hint=await scan.evaluate(el=>getComputedStyle(el).getPropertyValue('--scan-hint').trim());
  const ink=await scan.evaluate(el=>getComputedStyle(el).color);
  expect(hint).toBe('rgb(77 77 77)');
  expect(ink).toBe('rgb(77, 77, 77)');
  expect(await page.evaluate(() => window.cameraMock.calls)).toHaveLength(0);
  await scan.click();
  await expect(region.locator('video')).toBeVisible();
  await expect(region.locator('video')).toHaveAttribute('playsinline', '');
  const count=page.locator('#cartonCount');
  await expect(count).toContainText('정상 1 / 전체 예정 3');
  await expect(region.locator('.beam-camera-recorded')).toHaveText('스캔 기록됨');
  await expect.poll(() => page.evaluate(() => window.cameraMock.feedback)).toEqual({cues:[acceptedCue],motor:[24]});
  await expect(region.locator('.beam-camera-recorded')).toBeEmpty();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.cameraMock.feedback)).toEqual({cues:[acceptedCue],motor:[24]});
  await expect(count).toContainText('정상 1 / 전체 예정 3');
  expect(await page.evaluate(() => window.cameraMock.calls[0])).toMatchObject({ audio:false,video:{facingMode:{ideal:'environment'}} });
  await page.evaluate(() => window.cameraMock.show(false));
  // Leave a blank frame long enough for the sampled decoder on a busy runner.
  await page.waitForTimeout(2600);
  await page.evaluate(() => window.cameraMock.show(true));
  await expect(count).toContainText('정상 2 / 전체 예정 3');
  await expect.poll(()=>page.evaluate(()=>window.cameraMock.feedback)).toEqual({
    cues:[acceptedCue,acceptedCue],motor:[24,24],
  });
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
  await expect(page.locator('#returnResultsUnits')).toHaveText('1 / 3 EA');
});

test('Returns reads a Code 128 inline and stops its camera when the user leaves', async ({ beam: page }) => {
  await mockCamera(page, '0012345678901');
  await openReturns(page);
  const region=page.locator('#beamTerminal [data-scan-preview] .beam-camera');
  await page.getByRole('button',{name:'카메라 스캔',exact:true}).click();
  await expect(page.locator('#returnResultsUnits')).toHaveText('1 / 3 EA');
  await expect(region.locator('video')).toBeVisible();
  await page.locator('#beamBack').click();
  await expect(region.locator('video')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.cameraMock.stopped)).toBe(true);
});

test('opening Returns camera from a scrolled inspection brings its frame into view', async ({ beam: page }, info) => {
  await mockCamera(page, '0012345678901');
  await openReturns(page);
  // Without a footer reset rail, use a shorter viewport to keep the same scroll depth.
  await page.setViewportSize({width:390,height:380});
  await page.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await page.getByRole('button', { name: '카메라 스캔', exact: true }).click();
  const frame=page.locator('#barcode-camera-window');
  await expect(frame.locator('.beam-camera-close')).toBeVisible();
  await expect.poll(async () => {
   const header=await page.locator('body > header').boundingBox();
   return (await frame.boundingBox()).y-(header.y+header.height);
  }).toBeCloseTo(6,0);
  await expect(page.locator('#returnResultsUnits')).toHaveText('1 / 3 EA');
  await page.screenshot({path:info.outputPath('returns-scrolled-camera.png')});
  await frame.locator('.beam-camera-close').click();
  await expect(frame).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.cameraMock.stops)).toBe(1);
  expect(await page.locator('#sheetWorkspace').evaluate(el=>el.style.getPropertyValue('--camera-align-space'))).toBe('');
});

for(const workflow of ['Returns','Outbound']){
 test(`${workflow} shows permission progress and denial from a scrolled dock`,async({beam:page})=>{
  const returns=workflow==='Returns';
  if(returns)await openReturns(page);
  else{await loadCartons(page,workflow);await chooseOutboundCarton(page,'OUT-1','BOX-1');}
  await page.setViewportSize({width:390,height:returns?380:410});
  await page.evaluate(()=>{
   window.scrollTo(0,document.scrollingElement.scrollHeight);
   navigator.mediaDevices.getUserMedia=()=>new Promise((_,reject)=>{
    window.denyCamera=()=>reject(new DOMException('Denied','NotAllowedError'));
   });
  });
  expect(await page.evaluate(()=>window.scrollY)).toBeGreaterThan(100);
  const dock=page.locator(returns?'#scanform':'#cartonScanForm');
  const preview=page.locator(returns?'#beamTerminal [data-scan-preview]':'#cartonInspection [data-scan-preview]');
  const status=preview.locator('.beam-camera-state');
  await dock.locator('.beam-camera-toggle').click();
  await expect(status).toContainText('후면 카메라 여는 중');
  await expect(status).toBeInViewport();
  await expect(preview.locator('video')).toBeInViewport();
  await page.evaluate(()=>window.denyCamera());
  await expect(status).toContainText('카메라 권한이 필요해요');
  await expect(status).toBeInViewport();
  await expect(preview.locator('video')).toBeHidden();
  await expect(dock.locator('input')).toBeEnabled();
 });
}

test('a permission result from a closed camera releases only its own stream', async ({ beam: page }) => {
  await mockCamera(page, '0012345678901');
  await openReturns(page);
  await page.evaluate(() => {
    const getMedia=navigator.mediaDevices.getUserMedia;
    const pending=window.cameraMock.pending=[];
    navigator.mediaDevices.getUserMedia=constraints=>new Promise((resolve,reject)=>{
      pending.push(()=>{void getMedia(constraints).then(resolve,reject);});
    });
  });
  const toggle=page.locator('#scanform .beam-camera-toggle');
  await toggle.click();
  await expect.poll(() => page.evaluate(() => window.cameraMock.pending.length)).toBe(1);
  await page.keyboard.press('Escape');
  await toggle.click();
  await expect.poll(() => page.evaluate(() => window.cameraMock.pending.length)).toBe(2);
  await page.evaluate(() => window.cameraMock.pending[1]());
  await expect(page.locator('#returnResultsUnits')).toHaveText('1 / 3 EA');
  await page.evaluate(() => window.cameraMock.pending[0]());
  await expect.poll(() => page.evaluate(() => window.cameraMock.stops)).toBe(1);
  await expect(page.locator('#barcode-camera-window video')).toBeVisible();
  await expect(page.locator('#returnResultsUnits')).toHaveText('1 / 3 EA');
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.cameraMock.stops)).toBe(2);
});

test('pagehide disposes a camera waiting for the decoder and pageshow attaches a clean view', async ({ beam: page }) => {
  await mockCamera(page, '0012345678901');
  await openReturns(page);
  let allowDecoder;
  const decoderReady=new Promise(resolve=>{allowDecoder=resolve;});
  await page.route('**/camera-zxing.js?*', async route => {await decoderReady;await route.continue();});
  const decoderRequested=page.waitForRequest('**/camera-zxing.js?*');
  const toggle=page.locator('#scanform .beam-camera-toggle');
  await toggle.click();
  await decoderRequested;
  const transition=type=>page.evaluate(type=>window.dispatchEvent(new PageTransitionEvent(type,{persisted:true})),type);
  await transition('pagehide');
  await expect.poll(() => page.evaluate(() => window.cameraMock.stops)).toBe(1);
  const response=page.waitForResponse('**/camera-zxing.js?*');
  allowDecoder();
  await response;
  await expect(page.locator('#barcode-camera-window video')).toBeHidden();
  await expect(page.locator('#returnResultsUnits')).toHaveText('0 / 3 EA');
  await transition('pageshow');
  await toggle.click();
  await expect(page.locator('#returnResultsUnits')).toHaveText('1 / 3 EA');
  await transition('pagehide');
  await expect.poll(() => page.evaluate(() => window.cameraMock.stops)).toBe(2);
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
  expect(await page.evaluate(() => window.cameraMock.feedback)).toEqual({cues:[],motor:[24]});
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
  await expect(page.locator('#outboundScopePopover')).toBeHidden();
  await expect(tools).toBeInViewport();
  await expect(page.locator('#cartonHistoryPanel')).toHaveAttribute('open', '');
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

test('physical Returns scans the waybill after store selection without starting inspection or leaving the camera on', async ({beam:page})=>{
  await openReturns(page);
  await openLegacyReturnsSearch(page);
  const waybill='00012345678901234567';
  await mockCamera(page,waybill);
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  const setup=page.locator('#physicalReturns');
  const camera=setup.getByRole('button',{name:'카메라 스캔',exact:true});
  await expect(camera).toBeHidden();
  await setup.locator('#physicalStore').fill('Fictional');
  await setup.getByRole('button',{name:'Fictional store',exact:true}).click();
  const field=setup.locator('#physicalWaybill');
  const assertInline=async(input,toggle)=>{
    const [f,c]=await Promise.all([input.boundingBox(),toggle.boundingBox()]);
    expect(c.x+c.width).toBeCloseTo(f.x+f.width,0);
    expect(c.y+c.height/2).toBeCloseTo(f.y+f.height/2,0);
  };
  await assertInline(field,camera);
  await expect(field).toBeFocused();
  // A waybill carried in from the search screen can be replaced by an explicit scan.
  await field.fill('001122');
  await camera.click();
  await expect(field).toHaveValue(waybill);
  await expect(setup.locator('video')).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>window.cameraMock.stops)).toBe(1);
  await expect(setup).toBeVisible();
  await expect(page.locator('#physicalActive')).toBeHidden();
  await setup.getByRole('button',{name:'검수 시작',exact:true}).click();
  await expect(page.locator('#physicalWaybillName')).toHaveText(waybill);
  await expect(setup).toBeHidden();
  const console=page.locator('#physicalActive');
  const productCamera=console.getByRole('button',{name:'카메라 스캔',exact:true});
  await expect(productCamera).toBeVisible();
  await console.locator('#physicalAddGrade').click();
  await console.locator('#physicalGrade').fill('A');
  await console.locator('#physicalGradeForm').getByRole('button',{name:'시트 추가'}).click();
  await expect(productCamera).toBeVisible();
  await assertInline(console.locator('#physicalScan'),productCamera);
  await expect(productCamera).toHaveCSS('color','rgb(77, 77, 77)');
  await mockCamera(page,'ITEM-1');
  await productCamera.click();
  await expect(page.locator('.inspection-results-progress #physicalTotal')).toHaveText('실물 1개');
  const pinned=console.getByRole('region',{name:'고정된 스캔',exact:true});
  await expect(pinned.getByRole('button',{name:'스캔 1 · 미확인',exact:true})).toBeVisible();
  await expect(pinned.locator('tbody tr')).toHaveCount(1);
  await expect(pinned.locator('tbody tr')).toContainText('ITEM-1');
  await expect(console.locator('#physicalRecent tr')).toHaveCount(0);
  await expect(console.locator('#physicalReview')).toContainText('A · × 1');
  await page.locator('#beamBack').click();
  await expect(console).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>window.cameraMock.stops)).toBe(1);
});

test('30 reopened Returns camera views settle with no remaining streams or DOM/listener growth',async({beam:page},info)=>{
 test.setTimeout(60_000);
 await mockCamera(page,'0012345678901');
 await page.evaluate(()=>window.cameraMock.show(false));
 await openReturns(page);
 const toggle=page.locator('#scanform .beam-camera-toggle');
 const camera=page.locator('#barcode-camera-window');
 const client=await page.context().newCDPSession(page);
 async function cycle(){
  await toggle.click();
  const video=camera.locator('video');
  await expect(video).toBeVisible();
  await expect.poll(()=>video.evaluate(element=>element.srcObject?.getVideoTracks().length||0)).toBe(1);
  await camera.locator('.beam-camera-close').click();
  await expect(camera.locator('video')).toBeHidden();
 }
 async function settled(){
  await client.send('HeapProfiler.collectGarbage');
  const [counters,heap,tracks]=await Promise.all([
   client.send('Memory.getDOMCounters'),client.send('Runtime.getHeapUsage'),
   page.evaluate(()=>({acquired:window.cameraMock.calls.length,stopped:window.cameraMock.stops,
    active:[...document.querySelectorAll('video')].flatMap(video=>video.srcObject?.getTracks?.()||[]).filter(track=>track.readyState==='live').length})),
  ]);
  return {...counters,heap:heap.usedSize,...tracks};
 }
 for(let i=0;i<3;i++)await cycle();
 const initial=await settled();
 for(let i=0;i<15;i++)await cycle();
 const middle=await settled();
 for(let i=0;i<15;i++)await cycle();
 const last=await settled();
 await client.detach();
 await info.attach('camera-lifetime.json',{body:JSON.stringify({initial,middle,last}),contentType:'application/json'});
 expect(last.acquired-initial.acquired).toBe(30);
 expect(last.stopped-initial.stopped).toBe(30);
 expect(last.active).toBe(0);
 expect(last.documents).toBe(initial.documents);
 expect(last.nodes).toBeLessThanOrEqual(Math.max(initial.nodes,middle.nodes)+2);
 expect(last.jsEventListeners).toBeLessThanOrEqual(Math.max(initial.jsEventListeners,middle.jsEventListeners));
});
