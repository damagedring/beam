import {expect} from '@playwright/test';
import { clickReceiptAction, enterScan, openReturnsFixtureOrder, returnsInspection, test } from './beam-fixture.mjs';

test('the built app keeps framing disabled and camera available on the controlled host', async ({page, request, baseURL}) => {
  const response = await request.get('./');
  expect(response.headers()).toMatchObject({
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "frame-ancestors 'none'",
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  await page.goto('./');
  expect(await page.evaluate(() => document.featurePolicy.allowsFeature('camera'))).toBe(true);
  expect(await page.evaluate(() => document.featurePolicy.allowsFeature('microphone'))).toBe(false);
  const container = new URL('frame-test.html', baseURL).href;
  await page.route(container, route => route.fulfill({
    contentType: 'text/html', body: '<iframe title="Beam document" src="' + baseURL + '"></iframe>',
  }));
  const blocked = page.waitForEvent('requestfailed', request => request.url() === baseURL);
  await page.goto(container);
  expect((await blocked).failure()?.errorText).toContain('ERR_BLOCKED_BY_RESPONSE');
  expect(page.frames().map(frame => frame.url())).not.toContain(baseURL);
});

test('local import, inspection and reload use only packaged requests', async ({beam: page, baseURL}) => {
  const requests = [];
  page.on('request', request => requests.push(request));
  await returnsInspection(page, {singleOrder: true});
  for (let i = 0; i < 3; i++) await enterScan(page.locator('#barcode'), '0012345678901');
  await clickReceiptAction(page,'#confirmInspection');
  await page.locator('#confirmDifferenceAccept').click();
  await expect(page.locator('#confirmInspection')).toBeHidden();
  await page.reload();
  await expect(page.locator('#beamHome')).toBeVisible();
  expect(requests.length).toBeGreaterThan(0);
  const base = new URL(baseURL);
  for (const request of requests) {
    const url = new URL(request.url());
    expect(url.origin).toBe(base.origin);
    expect(url.pathname.startsWith(base.pathname)).toBe(true);
    expect(['fetch', 'xhr', 'websocket']).not.toContain(request.resourceType());
  }
});

test('a reference paste beyond the field budget retains the current inspection', async ({beam: page}) => {
  await returnsInspection(page, {singleOrder: true});
  await enterScan(page.locator('#barcode'), '0012345678901');
  await page.locator('#fileMenuButton').click();
  await page.locator('#dataLauncher').click();
  await page.locator('#dataManualDetails summary').click();
  await page.locator('#addRaw').click();
  await page.locator('#paste').fill('Barcode\tName\n0012345678901\t' + 'x'.repeat(32_769));
  await page.locator('#apply').click();
  await expect(page.locator('#dataDialog')).toBeVisible();
  await expect(page.locator('#paste')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#beamNoticeAnnounce')).toHaveText('Each pasted cell is limited to 32,768 UTF-16 units.');
  await page.keyboard.press('Escape');
  await expect(page.locator('#barcode')).toBeVisible();
  await expect(page.locator('#beamTerminal')).toContainText('1 / 3 EA');
});

test('imported product names stay literal across Returns inspection surfaces', async ({beam: page}) => {
  // Ordinary inventory notation with markup-significant punctuation, not an executable payload.
  const name = 'Field jacket "A" & <Midnight Grid>';
  const raw = [{ receipt: 'TEST-1', external: 'REF-1', seller: 'Fictional store',
    returnTracking: '1111-2222-3333', barcode: '0012345678901', sku: 'SKU-A', name, qty: 3 }];
  await page.locator('#backup').setInputFiles({name:'literal-name.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]})),
  });
  await expect(page.locator('#beamQuery')).toBeVisible();
  await openReturnsFixtureOrder(page);
  await enterScan(page.locator('#barcode'),raw[0].barcode);
  for(const selector of ['#lastScannedName','#scanActivity','#rows']){
    const surface=page.locator(selector);
    await expect(surface).toContainText(name);
    await expect(surface.locator('midnight')).toHaveCount(0);
  }
});
