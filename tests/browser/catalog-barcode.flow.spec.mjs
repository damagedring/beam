import { expect } from '@playwright/test';
import { openScopeReceipt, closeScopeReceipt, chooseOutboundCarton, enterScan, openCartons, openReturnsFixtureOrder, test } from './beam-fixture.mjs';
import { zip } from '../fixtures/scan-workload.mjs';

const barcode = '0012345678901';
const confirmProfile = page => page.getByRole('dialog', {name: '프로필 가져오기'})
  .getByRole('button', {name: '불러오기', exact: true}).click();

function referenceSheets() {
  return [
    {
      kind: 'raw', name: 'Return Orders',
      columns: { receipt: 'Return Order ID', sku: 'SKU', barcode: 'Scan Code', name: 'Product Name', qty: 'Expected Units', seller: 'Store', returnTracking: 'Return Tracking' },
      rows: [['RET-DEMO', 'SKU-A', '', 'Field jacket', '3', 'Fictional Store', '1111-2222-3333']],
    },
    {
      kind: 'sku', name: 'Product Catalog',
      columns: { sku: 'SKU', barcode: 'Scan Code', name: 'Product Name' },
      rows: [['SKU-A', barcode, 'Field jacket']],
    },
    {
      name: 'Picking Results',
      columns: { receipt: 'Order ID', id: 'Carton Label ID', sku: 'SKU', barcode: 'Product Barcode', name: 'Product Name', qty: 'Picked Units', verificationUnit: 'Verification Unit', unitsPerCase: 'Units per Case', caseBarcode: 'Case Barcode' },
      rows: [
        ['OUT-DEMO', 'DEMO-A', 'SKU-A', '', 'Field jacket', '3', 'each', '', ''],
        ['OUT-DEMO', 'DEMO-B', 'SKU-A', '', 'Field jacket', '10', 'case', '10', 'CASE-DEMO-10'],
      ],
    },
  ];
}

function references(sheets = referenceSheets()) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const file = {};
  const specs = sheets.map(({ kind, name, columns, rows }, i) => {
    const headers = Object.values(columns), id = i + 1;
    if (kind) file[kind] = {version: 1, kind, sheetName: name, headerNames: columns, signature: [...headers].sort(), ...(kind === 'raw' ? {returnChannelReviewed: true} : {})};
    const values = [headers, ...rows];
    return { id, name, xml: `<worksheet xmlns="${main}"><sheetData>${values.map((row, n) => `<row r="${n + 1}">${row.map((value, c) => `<c r="${String.fromCharCode(65 + c)}${n + 1}" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>` };
  });
  const workbook = zip({
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${specs.map(s => `<sheet name="${s.name}" sheetId="${s.id}" r:id="rId${s.id}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${specs.map(s => `<Relationship Id="rId${s.id}" Type="${rel}/worksheet" Target="worksheets/sheet${s.id}.xml"/>`).join('')}</Relationships>`,
    ...Object.fromEntries(specs.map(s => [`xl/worksheets/sheet${s.id}.xml`, s.xml])),
  });
  return [
    {name: 'catalog-fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({version: 1, active: 'fixture', profiles: {fixture: {name: 'Catalog fixture', file, paste: {}}}}))},
    {name: 'catalog-fixture.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: workbook},
  ];
}

async function printRemaining(page, trigger) {
  await page.locator(trigger).click();
  await page.locator('#productLabelPrint').click();
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);
  const report = page.locator('#printReport');
  await expect(report.locator('.product-label-barcode')).toHaveText([barcode, barcode]);
  await expect(report.locator('.product-label-code svg')).toHaveCount(2);
  await page.evaluate(() => { window.printRequested = false; window.dispatchEvent(new Event('afterprint')); });
  const close = page.locator('#productLabelDialog button').filter({ hasText: '닫기' });
  if (await close.isVisible()) await close.click();
}

test('normal reference import resolves a missing piece barcode for Returns and Outbound scan and label print', async ({beam: page}) => {
  const [profile, workbook] = references();
  await page.getByRole('button', {name: 'Settings'}).click();
  await page.locator('#dataLauncher').click();
  const reference = page.getByRole('dialog', {name: '기준 데이터'});
  const upload = async file => {
    const chooser = page.waitForEvent('filechooser');
    await reference.getByRole('button', {name: 'RAW 또는 프로필 불러오기'}).click();
    await (await chooser).setFiles(file);
  };
  await upload(profile);
  await confirmProfile(page);
  await expect(reference.locator('[data-reference-kind=profile] strong')).toHaveText('Catalog fixture');
  await upload(workbook);
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await openReturnsFixtureOrder(page);
  await page.evaluate(() => { window.print = () => { window.printRequested = true; }; });
  await enterScan(page.locator('#barcode'), barcode);
  await expect(page.locator('#lastScannedProgress')).toHaveText(/1\s*\/\s*3/);
  await page.locator('#missingDetails').click();
  await printRemaining(page, '[data-return-label]');
  await page.locator('#beamHomeBack').click();
  await openCartons(page, 'Outbound');
  await chooseOutboundCarton(page, 'OUT-DEMO', 'DEMO-A');
  await enterScan(page.locator('#cartonScan'), barcode);
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 3');
  await openScopeReceipt(page,'outbound');
  await printRemaining(page, '#cartonLabelTrigger');
  await closeScopeReceipt(page,'outbound');
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="DEMO-B"]').click();
  await page.locator('#cartonScanCase').click();
  await enterScan(page.locator('#cartonScan'), barcode);
  await expect(page.locator('#cartonCount')).toContainText('정상 10 / 전체 예정 10');
  await expect(page.locator('#cartonLastDetail')).toContainText('FULL +10 EA');
  await page.locator('#cartonUndo').click();
  await expect(page.locator('#cartonCount')).toContainText('정상 0 / 전체 예정 10');
  await enterScan(page.locator('#cartonScan'), 'CASE-DEMO-10');
  await expect(page.locator('#cartonCount')).toContainText('정상 10 / 전체 예정 10');
});

test('order demand labels incomplete picking across cartons, not carton inspection shortages', async ({beam: page}) => {
  const demandSheet={name:'Outbound Order Lines',columns:{receipt:'Order ID',sku:'SKU',qty:'Ordered Units'},rows:[['OUT-DEMO','SKU-A','100']]};
  const picking=(secondQty, withDemand=false)=>{
    const sheets=referenceSheets();
    sheets[2].rows[0][5]='40';sheets[2].rows[1][5]=String(secondQty);
    if(withDemand)sheets.push(demandSheet);
    return references(sheets)[1];
  };
  const [profile]=references();
  await page.getByRole('button',{name:'Settings'}).click();
  await page.locator('#dataLauncher').click();
  const reference=page.getByRole('dialog',{name:'기준 데이터'});
  const upload=async file=>{
    const chooser=page.waitForEvent('filechooser');
    await reference.getByRole('button',{name:'RAW 또는 프로필 불러오기'}).click();
    await (await chooser).setFiles(file);
  };
  await upload(profile);
  await confirmProfile(page);
  await expect(reference.locator('[data-reference-kind=profile] strong')).toHaveText('Catalog fixture');
  await upload(picking(0));
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-DEMO','DEMO-A');
  const orderDetails=page.locator('#cartonOrderDetails');
  await expect(orderDetails).not.toContainText('피킹 미완료 자료');
  await page.locator('#cartonBack').click();
  await page.getByRole('button',{name:'Settings'}).click();
  await page.locator('#dataLauncher').click();
  await reference.locator('#dataManualDetails summary').click();
  const demand=reference.getByRole('button',{name:'출고 주문 자료 연결'});
  const chooser=page.waitForEvent('filechooser');
  await demand.click();
  await (await chooser).setFiles(references([demandSheet])[1]);
  await expect(demand).toBeEnabled();
  await reference.locator('#dataClose').click();
  await chooseOutboundCarton(page,'OUT-DEMO','DEMO-A');
  await expect(orderDetails).toContainText('피킹 미완료 자료');
  await expect(page.locator('#cartonCount')).toContainText('정상 0 / 전체 예정 40');
  await enterScan(page.locator('#cartonScan'),barcode);
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 40');

  await page.getByRole('button',{name:'Settings'}).click();
  await page.locator('#dataLauncher').click();
  await upload(picking(60));
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-DEMO','DEMO-A');
  await expect(orderDetails).not.toContainText('피킹 미완료 자료');
  await expect(page.locator('#cartonCount')).toContainText('정상 1 / 전체 예정 40');
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="DEMO-B"]').click();
  await expect(orderDetails).not.toContainText('피킹 미완료 자료');
  await expect(page.locator('#cartonCount')).toContainText('정상 0 / 전체 예정 60');

  await page.getByRole('button',{name:'Settings'}).click();
  await page.locator('#dataLauncher').click();
  await upload(picking(20,true));
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-DEMO','DEMO-A');
  await expect(orderDetails).toContainText('피킹 미완료 자료');
});


test('a saved carton stays off the search screen and resumes with refreshed picking quantities',async({beam:page})=>{
  const [profile]=references();
  const source=qty=>{
    const sheets=referenceSheets();
    sheets[2].rows[0][5]=String(qty);
    return references(sheets)[1];
  };
  const openReference=async()=>{
    await page.getByRole('button',{name:'Settings'}).click();
    await page.locator('#dataLauncher').click();
    return page.getByRole('dialog',{name:'기준 데이터'});
  };
  const upload=async(ref,file)=>{
    const chooser=page.waitForEvent('filechooser');
    await ref.getByRole('button',{name:'RAW 또는 프로필 불러오기'}).click();
    await (await chooser).setFiles(file);
  };
  let ref=await openReference();
  await upload(ref,profile);
  await confirmProfile(page);
  await expect(ref.locator('[data-reference-kind=profile] strong')).toHaveText('Catalog fixture');
  await upload(ref,source(3));
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-DEMO','DEMO-A');
  const count=page.locator('#cartonCount');
  await enterScan(page.locator('#cartonScan'),barcode);
  await expect(count).toContainText('정상 1 / 전체 예정 3');
  await expect.poll(()=>page.evaluate(async()=>{
    const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
    return createIndexedRecoveryStore(undefined,'beam-outbound-drafts').hasDraft();
  })).toBe(true);
  await page.reload();
  await openCartons(page,'Outbound');
  await expect(page.locator('#outboundDrafts')).toHaveCount(0);
  await expect(page.locator('#cartonQuery')).toBeDisabled();
  await expect.poll(()=>page.evaluate(async()=>{
    const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
    return createIndexedRecoveryStore(undefined,'beam-outbound-drafts').hasDraft();
  })).toBe(true);
  await page.locator('#beamHomeBack').click();
  ref=await openReference();
  await upload(ref,source(5));
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await page.locator('#beamHomeBack').click();
  await openCartons(page,'Outbound');
  await chooseOutboundCarton(page,'OUT-DEMO','DEMO-A');
  await expect(count).toContainText('정상 1 / 전체 예정 5');
  await expect(page.locator('#cartonHistory [data-result]')).toHaveCount(1);
  await page.locator('#cartonBack').click();
  await page.locator('#outboundReceiptHost .outbound-reel-card[data-center=true]').click();
  await page.locator('.outbound-carton[title="DEMO-B"]').click();
  await expect(count).toContainText('정상 0 / 전체 예정 10');
});
