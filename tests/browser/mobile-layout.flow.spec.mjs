import { expect } from '@playwright/test';
import { chooseOutboundCarton, enterScan, loadCartons, loadReturnsFixture, openCartons, test } from './beam-fixture.mjs';

async function checkLayout(page, info, name) {
  const size = await page.evaluate(() => ({viewport: innerWidth, document: document.documentElement.scrollWidth}));
  expect(size.document, `${name} page width`).toBeLessThanOrEqual(size.viewport);
  for (const id of ['workSidebarToggle', 'theme', 'fileMenuButton']) {
    const box = await page.locator(`#${id}`).boundingBox();
    expect(box, `${name} ${id} is visible`).not.toBeNull();
    expect(box.width, `${name} ${id} width`).toBeGreaterThanOrEqual(44);
    expect(box.height, `${name} ${id} height`).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.viewport);
  }
  if (name.startsWith('home')) {
    const mark = await page.locator('header .beam-masthead-mark').boundingBox();
    const nav = await page.locator('#workSidebarToggle').boundingBox();
    const toolbar = await page.locator('header>.toolbar').boundingBox();
    expect(mark.width).toBe(32);
    expect(mark.x).toBeGreaterThanOrEqual(nav.x + nav.width);
    expect(mark.x + mark.width).toBeLessThanOrEqual(toolbar.x);
    expect(Math.abs(mark.y + mark.height / 2 - nav.y - nav.height / 2)).toBeLessThan(1);
    const rail = await page.locator('#beamSidebar').boundingBox();
    if (rail) expect(mark.y + mark.height).toBeLessThanOrEqual(rail.y);
  }
  await page.screenshot({path: info.outputPath(`${name}.png`), fullPage: true});
}

test.use({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});

test('coarse-pointer global controls stay reachable in home, search and Returns inspection', async ({beam: page}, info) => {
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  const references = await page.evaluate(() => {
    const seen = new Set();
    const duplicate = [];
    for (const element of document.querySelectorAll('[id]')) {
      if (seen.has(element.id)) duplicate.push(element.id);
      seen.add(element.id);
    }
    const missing = [];
    const attributes = ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-details', 'aria-errormessage'];
    for (const element of document.querySelectorAll(attributes.map(attribute => `[${attribute}]`).join(','))) {
      for (const attribute of attributes) {
        for (const id of (element.getAttribute(attribute) || '').trim().split(/\s+/).filter(Boolean)) {
          if (!document.getElementById(id)) missing.push(`${element.id} ${attribute} ${id}`);
        }
      }
    }
    return {duplicate, missing};
  });
  expect(references).toEqual({duplicate: [], missing: []});
  await checkLayout(page, info, 'home');
  await page.setViewportSize({width: 320, height: 844});
  await checkLayout(page, info, 'home-320');
  await page.locator('#workSidebarToggle').tap();
  await expect(page.locator('#beamSidebar')).toBeVisible();
  await checkLayout(page, info, 'home-320-sidebar-open');
  await page.locator('#beamSidebarClose').tap();
  await page.setViewportSize({width: 390, height: 844});
  await loadReturnsFixture(page);
  await checkLayout(page, info, 'returns-search');
  await page.locator('#beamQuery').fill('1111-2222-3333');
  await page.locator('#beamQuery').press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('#barcode')).toBeEnabled();
  await enterScan(page.locator('#barcode'), '0012345678901');
  await checkLayout(page, info, 'returns-inspection');
  const finish = page.locator('#confirmInspection');
  const left = (await finish.boundingBox()).x;
  const hidden = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('#currentAsnActions button:not(#confirmInspection)')];
    return buttons.map(button => {
      const state = {id: button.id, hidden: button.hidden};
      button.hidden = true;
      return state;
    });
  });
  expect(Math.abs((await finish.boundingBox()).x - left)).toBeLessThan(1);
  await page.evaluate(buttons => {
    for (const {id, hidden} of buttons) document.getElementById(id).hidden = hidden;
  }, hidden);
  await expect(page.locator('#beamRecoverySaved')).toContainText('자동 저장됨');
  await page.reload();
  await expect(page.locator('#beamRecoverDraft')).toBeVisible();
  await page.locator('#workSidebarToggle').tap();
  await expect(page.locator('#beamSidebar')).toBeVisible();
  await checkLayout(page, info, 'home-recovery-sidebar-open');
});

test('coarse-pointer Outbound keeps its scoped actions and scanner reachable', async ({beam: page}, info) => {
  await loadCartons(page, 'Outbound');
  await checkLayout(page, info, 'outbound-selection');
  await page.locator('.outbound-carton').filter({hasText:'BOX-1'}).first().click();
  const scanner = page.locator('#cartonScan');
  await expect(scanner).toBeEnabled();
  await expect(scanner).not.toBeFocused();
  await scanner.tap();
  await expect(scanner).toBeFocused();
  await enterScan(scanner, '0001234567890');
  await checkLayout(page, info, 'outbound-inspection');
  const finish = page.locator('#cartonFinish');
  const right = (await finish.boundingBox()).x + (await finish.boundingBox()).width;
  await page.evaluate(() => {
    document.getElementById('cartonLabelTrigger').hidden = true;
    document.getElementById('cartonReport').hidden = true;
  });
  const isolated = await finish.boundingBox();
  expect(Math.abs(isolated.x + isolated.width - right)).toBeLessThan(1);
  await page.evaluate(() => {
    document.getElementById('cartonLabelTrigger').hidden = false;
    document.getElementById('cartonReport').hidden = false;
  });
  await page.locator('#fileMenuButton').click();
  await page.locator('#language').click();
  await page.locator('#fileMenuButton').click();
  await expect(finish).toHaveText('Finish inspection');
  await page.locator('#cartonHistoryPanel > summary').click();
  const tables = page.locator('#cartonHistory .activity-sheet, #cartonInspection .carton-table table');
  expect(await tables.count()).toBe(2);
  for (const table of await tables.all()) {
    expect((await table.boundingBox()).width).toBeGreaterThanOrEqual(640);
  }
  await checkLayout(page, info, 'outbound-inspection-english');
  for (const selector of ['#cartonHistory', '#cartonInspection .carton-table']) {
    const scroll = await page.locator(selector).evaluate(element => {
      element.scrollLeft = element.scrollWidth;
      return {offset: element.scrollLeft, width: element.clientWidth, content: element.scrollWidth};
    });
    expect(scroll.content).toBeGreaterThan(scroll.width);
    expect(scroll.offset).toBeGreaterThan(0);
  }
  await page.screenshot({path: info.outputPath('outbound-tables-scrolled.png'), fullPage: true});
});

test('coarse-pointer Outbound keeps case quantity editing and inner-box controls usable', async ({beam: page}, info) => {
  await page.locator('#fileMenuButton').click();
  await page.locator('#helpLauncher').click();
  const help = page.getByRole('dialog', {name: '도움말 · 예제'});
  await help.getByRole('button', {name: 'Cry Later 예제 체험'}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', {name: '닫기', exact: true}).click();
  await page.locator('#beamHomeBack').click();
  await openCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'CL-OB-DEMO-TRY', 'TRY-02');
  const scanner = page.locator('#cartonScan');
  const history = page.locator('#cartonHistory');
  await page.locator('#cartonScanCase').click();
  await enterScan(scanner, 'CLCASE00110');
  const quantity = history.getByRole('textbox', {name: '박스당 수량', exact: true});
  await expect(page.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
  await page.locator('#cartonHistoryPanel > summary').click();
  await history.getByRole('button', {name: /박스당 수량 수정/}).click();
  await expect(quantity).toHaveValue('10');
  await checkLayout(page, info, 'case-quantity-edit');
  await quantity.fill('4');
  await quantity.press('Enter');
  await page.locator('#cartonScanEach').click();
  await enterScan(scanner, '[');
  await expect(page.locator('#cartonInnerBoxCount')).toContainText('열림');
  await expect(page.locator('#cartonFinish')).toBeDisabled();
  await checkLayout(page, info, 'inner-box-open');
  await enterScan(scanner, ']');
});
