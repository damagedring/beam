import { expect } from '@playwright/test';
import { zip } from '../fixtures/scan-workload.mjs';

export function workbook(units = '2', collisions = false, identity, evidence, evidenceQuantities = [2, 1]) {
  const roles = [
    { kind: 'raw', name: 'Returns',
      headers: { receipt: 'ASN', returnTracking: 'Waybill', returnChannel: 'Channel', sku: 'SKU', barcode: 'Barcode', name: 'Product', qty: 'Quantity', intakeItemType: 'Type', customerName: 'Customer Name', customerPhone: 'Customer Phone', customerAddress: 'Shipping Address' },
      rows: [
        ['RET-101', '00-1234', 'B2C', 'PRODUCT-A', '', 'Field jacket', units, '', 'Intake Demo', '010-0000-1234', '77 Fiction Road Unit 11'],
        ['RET-101', '00-1234', 'B2C', 'BOX-A', 'PKG002', 'Mailer', '1', 'PACKAGING'],
        ['RET-102', '001235', 'B2C', 'PRODUCT-B', '0000003', 'Field cap', '1', ''],
        ['RET-103', '001236', 'B2C', 'PRODUCT-A', '0000001', 'Field jacket', '1', 'WRAP'],
        ['RET-104', '001237', 'B2C', 'PRODUCT-A', '0000001', 'Field jacket', '1', ''],
        ['RET-105', '00-1237', 'B2B', 'PRODUCT-A', '0000001', 'Field jacket', '1', ''],
        ['RET-106', '001238', 'B2B', 'PRODUCT-A', '0000001', 'Field jacket', '1', ''],
      ],
    },
    { kind: 'sku', name: 'SKU Master',
      headers: { sku: 'Code', barcode: 'Scan Code', name: 'Product', intakeItemType: 'Item Type' },
      rows: [['PRODUCT-A', '0000001', 'Field jacket', 'PRODUCT'], ['BOX-A', 'PKG002', 'Mailer', 'PRODUCT'], ['PRODUCT-B', '0000003', 'Field cap', '상품']],
    },
  ];
  if (evidence) {
    const names = evidence === 'new' ? ['New jacket name', 'New cap name'] : ['Original jacket', 'Original cap'];
    roles[0].rows = ['001234', '001235'].flatMap((waybill, index) => [
      ['ORDER-'+index,waybill,'B2C','PRODUCT-A','0000001',names[0],String(evidenceQuantities[0]),'PRODUCT'],
      ['ORDER-'+index,waybill,'B2C','PRODUCT-B','0000003',names[1],String(evidenceQuantities[1]),'PRODUCT'],
      ['ORDER-'+index,waybill,'B2C','BOX-A','PKG002','Mailer','1','PACKAGING'],
    ]);
  }
  if (identity) {
    for (const row of roles[0].rows.slice(0, 2)) {
      row[0] = identity.asn;
      row[1] = identity.waybill;
    }
    roles[0].rows[0][8] = identity.customer;
  }
  if (collisions) {
    roles[0].rows.push(
      ['RET-101', '00-1234', 'B2C', '0000001', '0000002', 'Field scarf', '1', 'PRODUCT'],
      ['RET-101', '00-1234', 'B2C', '0000002', 'PKG003', 'Filler', '1', 'AUXILIARY'],
    );
  }
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const mappings = {}, sheets = roles.map(({ kind, name, headers, rows }, index) => {
    const id = index + 1, labels = Object.values(headers);
    mappings[kind] = { version: 1, kind, sheetName: name, headerNames: headers, signature: [...labels].sort(),
      ...(kind === 'raw' ? {returnChannelReviewed: true, returnChannelValues: {b2b: ['B2B'], b2c: ['B2C'], exact: true}} : {}) };
    const contents = [labels, ...rows].map((row, n) => `<row r="${n+1}">${row.map((v, c) => `<c r="${String.fromCharCode(65+c)}${n+1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('');
    return { id, name, xml: `<worksheet xmlns="${ns}"><sheetData>${contents}</sheetData></worksheet>` };
  });
  const data = zip({
    'xl/workbook.xml': `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${sheets.map(s => `<sheet name="${s.name}" sheetId="${s.id}" r:id="rId${s.id}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map(s => `<Relationship Id="rId${s.id}" Type="${rel}/worksheet" Target="worksheets/sheet${s.id}.xml"/>`).join('')}</Relationships>`,
    ...Object.fromEntries(sheets.map(s => [`xl/worksheets/sheet${s.id}.xml`, s.xml])),
  });
  return [
    { name: 'B2C-intake.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, active: 'intake-test', profiles: { 'intake-test': { name: 'Intake fixture', file: mappings, paste: {} } } })) },
    { name: 'B2C-intake.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: data },
  ];
}

export async function attachReference(page, profile, data) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#dataLauncher').click();
  const dialog = page.getByRole('dialog', { name: '기준 데이터' });
  const upload = async file => {
    const chooser = page.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: 'RAW 또는 프로필 불러오기' }).click();
    await (await chooser).setFiles(file);
  };
  if (profile) {
    await upload(profile);
    await page.getByRole('dialog', { name: '프로필 가져오기' }).getByRole('button', { name: '불러오기', exact: true }).click();
    await expect(dialog.locator('[data-reference-kind=profile] strong')).toHaveText('Intake fixture');
  }
  await upload(data);
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
}

export async function openIntake(page) {
  await page.getByRole('button', { name: 'B2C', exact: true }).click();
  await expect(page.locator('#beamWorkNav #beamBack')).toBeHidden();
  await expect(page.locator('#beamQuery')).toBeVisible();
  await page.locator('#physicalReturnsLaunch').click();
  await page.locator('#returnIntakeMode').click();
  await expect(page.locator('#returnIntakeScan')).toBeVisible();
  await expect(page.locator('#returnIntakeHistory > summary')).toContainText('Results');
  await expect(page.locator('#beamQuery')).toBeHidden();
}
