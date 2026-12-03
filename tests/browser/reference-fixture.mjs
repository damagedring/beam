import { expect } from '@playwright/test';
import { zip } from '../fixtures/scan-workload.mjs';

export const annexMapping = {
  '예정 수량': 'A · Annex units',
  매장명: 'B · Annex shop',
  '주문 식별자': 'C · Annex key',
  '상품 코드': 'D · Annex code',
  상품명: 'E · Annex title',
  '상품 바코드': 'F · Annex barcode',
  '반송장번호 (선택)': 'G · Annex waybill',
};

const columnDialog = page => page.getByRole('dialog', { name: 'Return ASN · 열 연결' });
export const mapConfirm = dialog => dialog.getByRole('button', { name: '연결 확인' });

export async function referenceSettings(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: '기준 데이터', exact: true }).click();
  return page.getByRole('dialog', { name: '기준 데이터' });
}

export async function chooseReferenceFile(page, settings, file) {
  const chooser = page.waitForEvent('filechooser');
  await settings.getByRole('button', { name: 'RAW 또는 프로필 불러오기' }).click();
  await (await chooser).setFiles(file);
}

export async function mapWorkbook(page, sheet, fields) {
  const sheets = page.getByRole('dialog', { name: '시트 연결' });
  const role = sheets.getByRole('combobox', { name: 'Return ASN' });
  await expect(role).toBeFocused();
  await role.selectOption({ label: sheet });
  await mapConfirm(sheets).click();
  const columns = columnDialog(page);
  const header = columns.getByRole('combobox', { name: '헤더 행' });
  await expect(header).toBeFocused();
  await header.selectOption('1');
  for (const [name, label] of Object.entries(fields)) {
    await columns.getByRole('combobox', { name, exact: true }).selectOption({ label });
  }
  return columns;
}

export async function expectImported(page) {
  await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}

export function combinedWorkbook({pickingName="Picking Results",picking,catalog,inventory,name}={}) {
  const spreadsheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relationship='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const sheets=[
    ['Fictional Annex', [
      ['Synthetic combined import'],
      ['Annex units','Annex shop','Annex key','Annex code','Annex title','Annex barcode','Annex waybill'],
      ['2','Gamma Annex','ANNEX-1','SKU-A','Fictional article','0001234567890','1234567890'],
    ]],
    [pickingName, picking??[
      ['Order ID','Carton Label ID','Product Barcode','SKU','Product Name','Picked Units','Destination Store'],
      ['NEW-ORDER','NEW-CARTON','0001234567890','SKU-A','Fictional article','not a quantity','Gamma Annex'],
    ]],
  ];
  if(catalog)sheets.push(['Product Catalog',catalog]);
  if(inventory)sheets.push(['Inventory Cartons',inventory]);
  const sheetXml=rows=>`<worksheet xmlns="${spreadsheet}"><sheetData>${rows.map((values,i)=>
    `<row r="${i+1}">${values.map((value,j)=>`<c r="${String.fromCharCode(65+j)}${i+1}" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`
  ).join('')}</sheetData></worksheet>`;
  return {name:name??(catalog?'synthetic-case-reference.xlsx':'synthetic-partial-refresh.xlsx'),mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:zip({
    'xl/workbook.xml':`<workbook xmlns="${spreadsheet}" xmlns:r="${relationship}"><sheets>${sheets.map(([sheet],i)=>`<sheet name="${sheet}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${relationship}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`,
    ...Object.fromEntries(sheets.map(([,rows],i)=>[`xl/worksheets/sheet${i+1}.xml`,sheetXml(rows)])),
  })};
}
