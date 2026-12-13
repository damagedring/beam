import { expect } from '@playwright/test';
import { openScopeReceipt, closeScopeReceipt, enterScan, returnsInspection, test } from './beam-fixture.mjs';
import { demoButtonName, openHelp, openReference, chooseReference, confirmProfileImport, installFixtureProfile, scanCryLaterOrder } from './examples-fixture.mjs';

test('Returns Location switch gates picking locations in the detail and comparison views', async ({beam:page})=>{
  const help=await openHelp(page);
  await help.getByRole('button',{name:demoButtonName}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  await scanCryLaterOrder(page,{tracking:'0003-0001-7001',code:'CLB00602',progress:/1\s*\/\s*6/});
  const toggle=page.locator('#availabilityToggle'),legacy=page.locator('#location');
  const comparison=page.locator('#rows'),putaway=page.locator('#overviewPutaway');
  const expectOff=async()=>{
    await expect(toggle).toHaveAttribute('aria-checked','false');
    await expect(legacy).toBeEmpty();
    await expect(comparison).not.toContainText('피킹 위치');
    await expect(putaway).toBeHidden();
  };
  await expect(comparison.locator('tr').first()).toBeAttached();
  await expectOff();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked','true');
  await expect(legacy).toContainText('피킹 위치');
  await expect(comparison).toContainText('피킹 위치');
  const tile=putaway.locator('.picking-zone-group').first();
  await expect(tile.locator('.picking-loc').first()).toBeVisible();
  await expect(putaway).not.toContainText('Suggested Location');
  const route=putaway.locator('.picking-route');
  await expect(route.locator('.picking-route-pack')).toHaveText('[10 / FULL]');
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*6/);
  const expectHorizontalRack=async()=>{
    const [pack,arrow,rack]=await Promise.all([route.locator('.picking-route-pack').boundingBox(),route.locator('svg').boundingBox(),tile.boundingBox()]);
    expect(pack.x+pack.width).toBeLessThan(arrow.x);
    expect(arrow.x+arrow.width).toBeLessThan(rack.x);
    expect(Math.abs(arrow.y+arrow.height/2-rack.y-rack.height/2)).toBeLessThan(2);
    if(page.viewportSize().width>760){
      const folder=page.locator('#lastScanned'),bounds=await folder.boundingBox();
      const shoulder=await folder.evaluate(el=>parseFloat(getComputedStyle(el,'::before').top));
      expect(rack.y).toBeCloseTo(bounds.y+shoulder,0);
      expect(rack.y+rack.height).toBeCloseTo(bounds.y+bounds.height,0);
    }else{
      const folder=await page.locator('#lastScanned').boundingBox();
      expect(rack.y).toBeGreaterThanOrEqual(folder.y+folder.height);
      expect(rack.width).toBeGreaterThan(rack.height*2);
      expect(rack.x+rack.width).toBeLessThanOrEqual(page.viewportSize().width);
    }
  };
  await expectHorizontalRack();
  const heading=page.locator('#lastScanned .last-scanned-label');
  await expect(heading).toContainText('Last Scanned');
  await expect(heading.locator('.last-scanned-ordinal')).toHaveText('#1');
  const brand=page.locator('#lastScannedBrand');
  await expect(brand).toBeVisible();
  const [caption, badge]=await Promise.all([heading.boundingBox(),brand.boundingBox()]);
  expect(badge.x).toBeCloseTo(caption.x,0);
  expect(badge.y).toBeGreaterThanOrEqual(caption.y+caption.height);
  await expect(tile).toHaveCSS('background-color','rgb(21, 21, 21)');
  await expect(tile.locator('strong')).toHaveCSS('color','rgb(255, 255, 255)');
  if(process.env.BEAM_LOCATION_CAPTURE)await page.screenshot({path:process.env.BEAM_LOCATION_CAPTURE+'-light.png'});
  await page.locator('#theme').click();
  await expect(tile).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(tile.locator('.picking-loc').first()).toHaveCSS('color','rgb(21, 21, 21)');
  await page.setViewportSize({width:390,height:844});
  await expect(tile).toBeVisible();
  await expectHorizontalRack();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  if(process.env.BEAM_LOCATION_CAPTURE)await page.screenshot({path:process.env.BEAM_LOCATION_CAPTURE+'-phone-dark.png'});
  await toggle.click();
  await expectOff();
});

test('unloaded Returns location data keeps its warning without a title or route', async ({beam:page})=>{
  await returnsInspection(page,{singleOrder:true});
  await enterScan(page.locator('#barcode'),'0012345678901');
  const toggle=page.locator('#availabilityToggle');
  await toggle.click();
  const putaway=page.locator('#overviewPutaway'),note=putaway.locator('.picking-note');
  await expect(putaway).not.toContainText('Suggested Location');
  await expect(putaway.locator('.picking-route')).toHaveCount(0);
  await expect(note).toHaveText('위치 자료를 불러오세요');
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:860});
    await expect(note).toBeVisible();
    const [panel,empty]=await Promise.all([putaway.boundingBox(),note.boundingBox()]);
    expect(Math.abs(panel.x-empty.x)).toBeLessThan(2);
  }
});

test('blind Returns uses the same rack card beside Last Scanned without an ASN', async ({beam:page},testInfo)=>{
  const help=await openHelp(page);
  await help.getByRole('button',{name:demoButtonName}).click();
  await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
  await help.getByRole('button',{name:'닫기',exact:true}).click();
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('홍대');
  await page.getByRole('button',{name:'Cry Later 홍대',exact:true}).click();
  await page.locator('#physicalWaybill').fill('09912233445566');
  await page.getByRole('button',{name:'검수 시작',exact:true}).click();
  const aside=page.locator('#physicalPutaway'),toggle=page.locator('#availabilityToggle'),field=page.locator('#physicalScan');
  await expect(toggle).toHaveAttribute('aria-checked','false');
  await enterScan(field,'CLB00602');
  await expect(page.locator('#physicalRecent tr')).toHaveCount(1);
  await expect(aside).toBeHidden();
  await toggle.click();
  const tile=aside.locator('.picking-zone-single');
  await expect(tile).toBeVisible();
  await expect(aside.locator('.picking-route-pack')).toHaveText('[10 / FULL]');
  await expect(aside).not.toContainText('Suggested Location');
  await expect(tile).toHaveCSS('background-color','rgb(21, 21, 21)');
  await expect(page.locator('#physicalCountSheet')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(page.locator('#physicalCountSheet')).toHaveCSS('box-shadow','none');
  const [folder,desktopRack]=await Promise.all([page.locator('#physicalLast').boundingBox(),tile.boundingBox()]);
  const shoulder=await page.locator('#physicalLast').evaluate(el=>parseFloat(getComputedStyle(el,'::before').top));
  expect(desktopRack.y).toBeCloseTo(folder.y+shoulder,0);
  expect(desktopRack.y+desktopRack.height).toBeCloseTo(folder.y+folder.height,0);
  await page.screenshot({path:testInfo.outputPath('blind-rack-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.locator('#theme').click();
  await expect(tile).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(page.locator('#physicalCountSheet')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(page.locator('#physicalCountSheet')).toHaveCSS('box-shadow','none');
  const [mobileFolder,rack,arrow]=await Promise.all([
    page.locator('#physicalLast').boundingBox(),tile.boundingBox(),aside.locator('svg').boundingBox(),
  ]);
  expect(rack.x).toBeGreaterThanOrEqual(mobileFolder.x);
  expect(rack.y).toBeGreaterThanOrEqual(mobileFolder.y+mobileFolder.height);
  expect(Math.abs(arrow.y+arrow.height/2-rack.y-rack.height/2)).toBeLessThan(2);
  expect(arrow.x+arrow.width).toBeLessThan(rack.x);
  expect(rack.width).toBeGreaterThan(rack.height*2);
  expect(rack.x+rack.width).toBeLessThanOrEqual(390);
  await page.screenshot({path:testInfo.outputPath('blind-rack-phone.png')});
  await enterScan(field,'UNKNOWN-FIXTURE');
  await expect(aside.locator('.picking-note')).toContainText('SKU');
  await expect(tile).toHaveCount(0);
  await page.locator('#physicalUndo').click();
  await expect(tile).toBeVisible();
  await toggle.click();
  await expect(aside).toBeHidden();
  await expect(page.locator('#physicalRecent tr')).toHaveCount(1);
  const verdict=page.locator('#physicalRecent tr .sheet-status');
  await expect(verdict).toHaveText('미확인');
  expect(await verdict.evaluate(cell=>{
    const range=document.createRange(), box=cell.getBoundingClientRect();
    range.selectNodeContents(cell);
    return [...range.getClientRects()].every(rect=>rect.left>=box.left-1 && rect.right<=Math.min(box.right,innerWidth)+1);
  })).toBe(true);
});

test('blind Returns displays catalog identity for both Cry Later scan codes and a manual SKU',async({beam:page},info)=>{
  const reference=await openReference(page);
  await chooseReference(page,reference,new URL('../../src/features/examples/cry-later-profile.json',import.meta.url).pathname);
  await confirmProfileImport(page);
  await chooseReference(page,reference,new URL('../../src/features/examples/cry-later-demo.xlsx',import.meta.url).pathname);
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.setViewportSize({width:390,height:844});
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#physicalReturnsChoose').click();
  await page.locator('#physicalStore').fill('한남');
  await page.getByRole('button',{name:'Cry Later 한남',exact:true}).click();
  await page.locator('#physicalWaybill').fill('1234');
  await page.getByRole('button',{name:'검수 시작',exact:true}).click();
  const scan=page.locator('#physicalScan');
  for(const [value,brand,name,sku,barcode] of [
    ['CLB00101','Sick Owens','Longline Button Coat','RO001-BLK-IT46','CLB00101'],
    ['CLB01101','Dust Archive Faction','Foldline Jacket','PAF011-CBLK-S','CLB01101'],
    ['PAF011-CBLK-S','Dust Archive Faction','Foldline Jacket','PAF011-CBLK-S','CLB01101'],
  ]){
    await enterScan(scan,value);
    await expect(page.locator('#physicalLastBrand')).toHaveText(brand);
    await expect(page.locator('#physicalLastProduct')).toContainText(name);
    await expect(page.locator('#physicalLastSku')).toHaveText(sku);
    await expect(page.locator('#physicalLastBarcode')).toHaveText(barcode);
  }
  await page.screenshot({path:info.outputPath('blind-cry-later-last-scanned.png')});
  await enterScan(scan,'CLB1101');
  await expect(page.locator('#physicalLastProduct')).toHaveText('상품 정보 확인 필요');
  await expect(page.locator('#physicalLastBrand')).toBeHidden();
  const pinned=page.getByRole('region',{name:'고정된 스캔',exact:true});
  await expect(pinned.getByRole('button',{name:'스캔 4 · 미확인',exact:true})).toBeVisible();
  await expect(pinned.locator('tbody tr')).toHaveCount(1);
  await expect(pinned.locator('tbody tr')).toContainText('CLB1101');
  await expect(page.locator('#physicalRecent tr')).toHaveCount(3);
  await expect(page.locator('#physicalRecent')).not.toContainText('CLB1101');
});

test('a catalog brand stays legible inside the store-wide Returns warning', async ({beam:page},info)=>{
  await installFixtureProfile(page);
  const raw=[{receipt:'DEMO-ASN',seller:'Fiction Store',returnTracking:'1111-2222-3333',barcode:'0012345678901',
    sku:'SKU-PLAN',name:'Planned shirt',qty:3,returnChannel:'b2b'}];
  const sku=[{barcode:'0012345678999',sku:'SKU-EXTRA',name:'Unlisted shirt',brand:'Sample Studio'}];
  const loc=[{sku:'SKU-EXTRA',barcode:'0012345678999',warehouse:'W1',zone:'42',loc:'42-A-03',locationType:'RESERVE'},
    {sku:'SKU-EXTRA',barcode:'0012345678999',warehouse:'W1',zone:'43',loc:'43-B-02',locationType:'HOLD'}];
  await page.locator('#backup').setInputFiles({name:'fictional-brand.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku,loc},scans:[]}))});
  const query=page.locator('#beamQuery');
  await expect(query).toBeVisible();
  await query.fill('1111-2222-3333');await query.press('Enter');
  const input=page.locator('#barcode'),badge=page.locator('#lastScannedBrand');
  await expect(input).toBeEnabled();
  await enterScan(input,'0012345678999');
  const card=page.locator('#lastScanned'),warning=page.locator('#lastScannedStoreWarning');
  await expect(warning).toHaveText('선택 매장 전체 ASN에 미등록');
  const row=page.locator('#rows tr[data-store-unregistered]');
  const pins=page.getByRole('region',{name:'고정된 스캔',exact:true});
  const recent=pins.locator('tr[data-store-unregistered]');
  await expect(pins.getByRole('button',{name:'스캔 1 · 미확인',exact:true})).toBeVisible();
  await expect(recent).toHaveCount(1);
  await expect(recent).toContainText('Sample Studio');
  await expect(page.locator('#scanActivity tr[data-store-unregistered]')).toHaveCount(0);
  const rack=page.locator('#overviewPutaway');
  await expect(rack).toBeHidden();
  await page.locator('#availabilityToggle').click();
  await expect(rack.locator('.picking-loc')).toHaveText(['42-A-03']);
  await expect(page.locator('#lastScannedProgressGroup')).toBeHidden();
  await expect(row.locator('.store-unregistered-mark')).toHaveText('?');
  await expect(recent.locator('.sheet-status')).toHaveText('?');
  await expect(page.locator('#returnMixNotice')).toHaveAttribute('data-tone','neutral');
  await expect(badge).toHaveText('Sample Studio');
  for(const theme of ['light','dark']){
    if(theme==='dark')await page.locator('#theme').click();
    await expect(rack.locator('.picking-loc')).toBeVisible();
    const signal=theme==='light'?'rgb(232, 232, 232)':'rgb(48, 48, 48)';
    await expect(page.locator('#returnMixHint')).toHaveCSS('background-color',signal);
    await expect(row.locator('.results-delta')).toHaveCSS('background-color',signal);
    await expect(card).toHaveClass(/store-unregistered/);
    await expect(warning).toBeVisible();
    await expect(warning).toHaveCSS('background-color',signal);
    await openScopeReceipt(page);
    const glyph=row.locator('.store-unregistered-mark');
    await expect(glyph).toBeVisible();
    const [delta,mark]=await Promise.all([row.locator('.results-delta').boundingBox(),glyph.boundingBox()]);
    expect(mark.height).toBe(delta.height);
    expect(Math.abs(mark.y-delta.y)).toBeLessThanOrEqual(1);
    await closeScopeReceipt(page);
    await expect(recent.locator('.status-symbol')).toHaveCSS('height','24px');
    await expect(recent).toHaveCSS('background-color',signal);
    await expect(recent.locator('.sheet-status')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(page.locator('#outsideDetails')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(badge).toHaveCSS('background-color',theme==='light'?'rgb(255, 255, 255)':'rgb(17, 17, 17)');
    await expect(badge).toHaveCSS('color',theme==='light'?'rgb(23, 23, 23)':'rgb(255, 255, 255)');
    await page.screenshot({path:info.outputPath('brand-alert-'+theme+'.png'),animations:'disabled'});
  }
  await page.setViewportSize({width:390,height:844});
  await expect(rack.locator('.picking-loc')).toBeVisible();
  await page.screenshot({path:info.outputPath('unregistered-rack-phone-dark.png'),animations:'disabled'});
  await enterScan(input,'0012345678988');
  await expect(rack.locator('.picking-loc')).toHaveCount(0);
  await expect(rack).toContainText('SKU 확인 필요');
  await page.locator('#undo').click();
  await expect(rack.locator('.picking-loc')).toHaveText(['42-A-03']);
  await page.locator('#availabilityToggle').click();
  await expect(rack).toBeHidden();
  await expect(warning).toBeVisible();
});
