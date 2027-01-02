import { expect } from '@playwright/test';
import { goBeamHome, openScopeReceipt, chooseOutboundCarton, enterScan, loadCartons, loadReturnsFixture, openCartons, returnsInspection, test } from './beam-fixture.mjs';

async function checkLayout(page, info, name) {
  const size = await page.evaluate(() => ({viewport: innerWidth, document: document.documentElement.scrollWidth}));
  expect(size.document, `${name} page width`).toBeLessThanOrEqual(size.viewport);
  for (const id of ['theme', 'fileMenuButton']) {
    const box = await page.locator(`#${id}`).boundingBox();
    expect(box, `${name} ${id} is visible`).not.toBeNull();
    expect(box.width, `${name} ${id} width`).toBeGreaterThanOrEqual(44);
    expect(box.height, `${name} ${id} height`).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.viewport);
  }
  if (name.startsWith('home')) {
    const title=await page.locator('#beamHomeTitle').boundingBox();
    const mark=await page.locator('#beamHomeTitle .beam-masthead-mark').boundingBox();
    const markButton=await page.locator('#beamHomeCommand').boundingBox();
    const label=await page.locator('#beamHomeTitle > span').boundingBox();
    const toolbar=await page.locator('header>.toolbar').boundingBox();
    const command=await page.locator('#beamCommandValue').boundingBox();
    expect(mark.width).toBeGreaterThanOrEqual(32);
    expect(markButton.width).toBeGreaterThanOrEqual(44);
    expect(markButton.height).toBeGreaterThanOrEqual(44);
    expect(mark.x + mark.width).toBeLessThanOrEqual(label.x);
    expect(title.y).toBeGreaterThan(toolbar.y + toolbar.height);
    expect(command.y).toBeGreaterThan(title.y + title.height);
    expect(Math.abs((mark.x + label.x + label.width) / 2 - size.viewport / 2)).toBeLessThan(8);
    await expect(page.locator('header .beam-masthead-mark')).toHaveCount(0);
    await expect(page.locator('#workSidebarToggle')).toBeHidden();
    await expect(page.locator('#workFolderDialog')).toBeHidden();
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
  await page.setViewportSize({width: 390, height: 844});
  await loadReturnsFixture(page);
  await checkLayout(page, info, 'returns-search');
  await page.locator('#beamQuery').fill('1111-2222-3333');
  await page.locator('#beamQuery').press('Enter');
  await expect(page.locator('#barcode')).toBeEnabled();
  await enterScan(page.locator('#barcode'), '0012345678901');
  await checkLayout(page, info, 'returns-inspection');
  const results=page.locator('#activeOrderInfo');
  await expect(results).toHaveAttribute('aria-describedby','returnActiveAsn returnInspectionCount');
  await expect(page.locator('#returnActiveAsn')).toBeVisible();
  const finish = page.locator('#returnPrimaryActions #confirmInspection');
  await expect(finish).toBeInViewport();
  const left = (await finish.boundingBox()).x;
  const hidden = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('#returnPrimaryActions button:not(#confirmInspection)')];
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
  await page.locator('#fileMenuButton').tap();
  await page.locator('#workSidebarToggle').tap();
  await expect(page.locator('#workFolderDialog h2')).toHaveText('미분류 작업');
  await page.locator('#workFolderClose').tap();
  await goBeamHome(page, 'tap');
  await checkLayout(page, info, 'home-return-from-unfiled-work');
  await page.reload();
  await expect(page.locator('#beamRecoverDraft')).toBeVisible();
  await checkLayout(page, info, 'home-recovery');
});

for (const theme of ['light', 'dark']) {
  test.describe('ASN Returns dock in ' + theme, () => {
    test.use({colorScheme: theme});

    test('the full scanner hint and touch controls stay reachable around quantities', async ({beam: page}) => {
      await returnsInspection(page, {singleOrder: true});
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const scanner = page.locator('#barcode');
      const entry = page.locator('#scanform .entry-toggle');
      const camera = page.locator('#scanform .beam-camera-toggle');
      const quantities = page.locator('#activeOrderInfo');
      const close = page.locator('#orderInfoClose');
      await expect(scanner).toHaveAttribute('placeholder', '바코드 또는 SKU 입력');
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 390]) {
        await test.step(width + 'px', async () => {
          await page.setViewportSize({width, height: 844});
          await expect(entry).toHaveAttribute('aria-pressed', 'false');
          await expect(page.locator('#scanform .beam-scan-prompt')).toBeVisible();
          const fit = await scanner.evaluate(input => {
            const style = getComputedStyle(input);
            const hint = getComputedStyle(input, '::placeholder');
            const context = document.createElement('canvas').getContext('2d');
            context.font = [hint.fontStyle, hint.fontWeight, hint.fontSize, hint.fontFamily].join(' ');
            if (hint.letterSpacing !== 'normal') context.letterSpacing = hint.letterSpacing;
            const {x, y, width, height, bottom} = input.getBoundingClientRect();
            return {
              bottom,
              centerHitsScanner: document.elementFromPoint(x + width / 2, y + height / 2) === input,
              available: input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
              needed: context.measureText(input.placeholder).width,
            };
          });
          expect(fit.available).toBeGreaterThanOrEqual(Math.ceil(fit.needed));
          expect(fit.centerHitsScanner).toBe(true);
          for (const control of [entry, camera]) {
            await expect(control).toBeInViewport({ratio: 1});
            const box = await control.boundingBox();
            expect(box.y).toBeGreaterThanOrEqual(fit.bottom);
            expect(box.width).toBeGreaterThanOrEqual(44);
            expect(box.height).toBeGreaterThanOrEqual(44);
            expect(await control.evaluate(button => {
              const {x, y, width, height} = button.getBoundingClientRect();
              return [[.5, .5], [.25, .5], [.75, .5], [.5, .25], [.5, .75]].every(([a, b]) =>
                button.contains(document.elementFromPoint(x + width * a, y + height * b)));
            })).toBe(true);
          }
          await quantities.tap();
          await expect(close).toBeFocused();
          await expect(page.locator('#orderInfoPopover .comparison-ledger')).toContainText('SKU-A');
          await close.tap();
          await expect(quantities).toBeFocused();
          await expect(page.locator('#orderInfoPopover')).toBeHidden();
          await scanner.tap({timeout: 2000});
          await expect(scanner).toBeFocused();
          await expect(camera).toHaveAttribute('aria-expanded', 'false');
        });
      }
      await enterScan(scanner, '0012345678901');
      await expect(page.locator('#actual')).toHaveText('1');
    });
  });
}

test('coarse-pointer Outbound keeps its scoped actions and scanner reachable', async ({beam: page}, info) => {
  await loadCartons(page, 'Outbound');
  await checkLayout(page, info, 'outbound-selection');
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton').filter({hasText:'BOX-1'}).first().click();
  const scanner = page.locator('#cartonScan');
  await expect(scanner).toBeEnabled();
  await expect(scanner).not.toBeFocused();
  await scanner.tap();
  await expect(scanner).toBeFocused();
  await enterScan(scanner, '0001234567890');
  await checkLayout(page, info, 'outbound-inspection');
  const finish = page.locator('#cartonFinish');
  const footer = page.locator('#cartonPrimaryActions');
  await expect(page.locator('#outboundScopePopover')).toBeHidden();
  await expect(finish).toBeInViewport();
  const baseline = (await footer.boundingBox()).y;
  await page.evaluate(() => {
    document.getElementById('cartonLabelTrigger').hidden = true;
    document.getElementById('cartonReport').hidden = true;
  });
  const isolated = await finish.boundingBox();
  const footerBounds = await footer.boundingBox();
  expect(footerBounds.y).toBeCloseTo(baseline, 0);
  expect(isolated.x + isolated.width).toBeLessThanOrEqual(footerBounds.x + footerBounds.width);
  await expect(page.locator('#cartonInspectionCount')).toHaveText('1 / 3 EA');
  await expect(page.locator('#cartonResultsUnits')).toHaveText('1 / 3 EA');
  await page.evaluate(() => {
    document.getElementById('cartonLabelTrigger').hidden = false;
    document.getElementById('cartonReport').hidden = false;
  });
  await page.locator('#fileMenuButton').click();
  await page.locator('#language').click();
  await page.locator('#fileMenuButton').click();
  await expect(finish).toHaveText('Confirm physical count');
  const deck=page.locator('#cartonInspection .inspection-ledger-deck');
  await expect(deck.locator(':scope > .inspection-glass-ledger')).toHaveCount(1);
  await expect(deck.locator('#cartonHistoryPanel')).toHaveAttribute('open','');
  await checkLayout(page, info, 'outbound-inspection-english');
  await expect(page.locator('#cartonInspection .inspection-results-tabs')).toBeHidden();
  await openScopeReceipt(page,'outbound');
  for(const selector of ['#cartonHistory','#cartonInspection .carton-table']){
    expect(await page.locator(selector).evaluate(el=>el.scrollWidth-el.clientWidth),selector).toBe(0);
  }
  await page.screenshot({path: info.outputPath('outbound-comparison-card.png'),fullPage:true});
});

test('coarse-pointer Outbound can tap the scan well through the two-row breakpoint', async ({beam:page})=>{
  await loadCartons(page,'Outbound');
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton').filter({hasText:'BOX-1'}).first().click();
  const scanner=page.locator('#cartonScan');
  const camera=page.locator('#cartonScanForm .beam-camera-toggle');
  const entry=page.locator('#cartonScanForm .entry-toggle');
  await expect(camera).toBeVisible();
  const verifyWidths=async(language,widths)=>{
    for(const width of widths){
      await test.step(language+' '+width+'px keeps the scan well tappable',async()=>{
        await page.setViewportSize({width,height:812});
        await scanner.blur();
        await expect(scanner).not.toBeFocused();
        await expect.poll(async()=> (await scanner.boundingBox()).width).toBeGreaterThan(95);
        const target=await camera.boundingBox();
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
        for(const control of [entry,camera]){
          expect(await control.evaluate(button=>{
            const b=button.getBoundingClientRect();
            return button.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
          })).toBe(true);
        }
        await scanner.tap({timeout:2000});
        await expect(scanner).toBeFocused();
        await expect(camera).toHaveAttribute('aria-expanded','false');
      });
    }
  };
  await verifyWidths('ko',[320,361,375,380,388,390,397,398,420,421,480,481,500,520,521,550]);
  await page.locator('#fileMenuButton').click();
  await page.locator('#language').click();
  await page.locator('#fileMenuButton').click();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await verifyWidths('en',[375,389,390,397,398,420,421,480,481,500,520,521,550]);
  await enterScan(scanner,'0001234567890');
  await expect(page.locator('#cartonInspectionCount')).toHaveText('1 / 3 EA');
});

test('coarse-pointer Outbound keeps case quantity editing and inner-box controls usable', async ({beam: page}, info) => {
  await page.locator('#fileMenuButton').click();
  await page.locator('#helpLauncher').click();
  const help = page.getByRole('dialog', {name: '도움말 · 예제'});
  await help.getByRole('button', {name: 'Cry Later 예제 체험'}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button', {name: '닫기', exact: true}).click();
  await goBeamHome(page);
  await openCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'CL-OB-DEMO-TRY', 'TRY-02');
  const scanner = page.locator('#cartonScan');
  const history = page.locator('#cartonHistory');
  await page.locator('#cartonScanCase').click();
  await enterScan(scanner, 'CLCASE00110');
  const quantity = history.getByRole('textbox', {name: '박스당 수량', exact: true});
  await expect(page.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
  await expect(page.locator('#cartonHistoryPanel')).toHaveAttribute('open','');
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
