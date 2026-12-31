import { expect } from '@playwright/test';
import { test, enterScan } from './beam-fixture.mjs';
import { zip } from '../fixtures/scan-workload.mjs';
import { demoButtonName, openHelp } from './examples-fixture.mjs';

function references(sheets,orderLinks) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const file = {};
  const specs = sheets.map(({ kind, name, columns, rows, extraHeaders=[] }, i) => {
    const headers = [...Object.values(columns), ...extraHeaders], id = i + 1;
    if (kind) file[kind] = {version: 1, kind, sheetName: name, headerNames: columns, signature: [...headers].sort(), ...(kind === 'raw' ? {returnChannelReviewed: true} : {})};
    const values = [headers, ...rows];
    return { id, name, xml: `<worksheet xmlns="${main}"><sheetData>${values.map((row, n) => `<row r="${n + 1}">${row.map((value, c) => typeof value==='number' ? `<c r="${String.fromCharCode(65 + c)}${n + 1}"><v>${value}</v></c>` : `<c r="${String.fromCharCode(65 + c)}${n + 1}" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>` };
  });
  const workbook = zip({
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${specs.map(s => `<sheet name="${s.name}" sheetId="${s.id}" r:id="rId${s.id}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${specs.map(s => `<Relationship Id="rId${s.id}" Type="${rel}/worksheet" Target="worksheets/sheet${s.id}.xml"/>`).join('')}</Relationships>`,
    ...Object.fromEntries(specs.map(s => [`xl/worksheets/sheet${s.id}.xml`, s.xml])),
  });
  return [
    {name: 'catalog-fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({version: 1, active: 'fixture', profiles: {fixture: {name: 'Original order fixture', file, paste: {},orderLinks}}}))},
    {name: 'catalog-fixture.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: workbook},
  ];
}


const returns = {
 kind:'raw', name:'Return Orders',
 columns:{receipt:'ASN',external:'External Ref',sku:'SKU',qty:'Expected Units',returnChannel:'Channel',returnTracking:'Return Tracking'},
 extraHeaders:['Customer Name','Customer Phone','Original Tracking Number'],
 rows:[
  ['RET-A','ASN-A','SKU-A','1','B2C','1111-2222-3333','Demo Customer','010-0000-1234'],
  ['RET-B','ASN-B','SKU-A','1','B2C','2222-2222-3333','Demo Customer',''],
  ['RET-C','ASN-C','SKU-A','1','B2C','3333-2222-3333','Wrong Customer','010-0000-1234'],
  ['RET-D','ASN-D','SKU-B','1','B2C','4444-2222-3333','Demo Customer','010-0000-1234'],
  ['RET-E','ASN-E','SKU-A','1','B2B','5555-2222-3333','Demo Customer','010-0000-1234'],
  ['RET-F','ASN-F','SKU-A','1','B2C','6666-2222-3333','Phone only on order','010-0000-5555','0000-1234-5678'],
 ],
};
const orders = {
 name:'Original Orders',columns:{id:'Original Order Number',name:'Buyer Name',phone:'Phone Number',sku:'SKU',tracking:'Outbound Tracking Number'},
 rows:[['00007','Demo Customer','+82 10 0000 1234','SKU-A'],['00008','','01000005555','SKU-A','0000-8888-7654']],
};

async function load(page, sheets, first=true) {
 const [profile, workbook] = references(sheets);
 if(first){
  await page.locator('#workbookFile').setInputFiles([profile,workbook]);
  await page.getByRole('dialog',{name:'프로필 가져오기'}).getByRole('button',{name:'불러오기',exact:true}).click();
 }else{
  await page.locator('#workbookFile').setInputFiles(workbook);
 }
 await expect(page.locator('#beamRawAnnounce')).toHaveText('기준 데이터 연결 완료');
}

for (const width of [390,1440]) test(`B2C searches unmapped order and customer columns by original number at ${width}px`,async({beam:page})=>{
 await page.setViewportSize({width,height:850});
 await load(page,[returns, orders, {name:'Outbound Orders',columns:{id:'Order ID',sku:'SKU'},rows:[['OTHER','SKU-X']]}]);
 await page.locator('[data-beam-mode=b2c]').click();
 const query=page.locator('#beamQuery'), status=page.locator('#beamSearchStatus'), cards=page.locator('#beamStage [data-id]');
 await expect(query).toHaveAttribute('placeholder',/원주문/);
 await query.fill('00007');
 await expect(status).toHaveText('원주문·원송장 검색 · ASN 후보 2건');
 await expect(cards).toHaveCount(2);
 await expect(cards.filter({hasText:'ASN-C'})).toHaveCount(0);
 await query.fill('00008');
 await expect(status).toHaveText('원주문·원송장 검색 · ASN 후보 1건');
 await expect(cards.first()).toHaveAttribute('data-id','RET-F');
 await query.fill('000088887654');
 await expect(status).toHaveText('원주문·원송장 검색 · ASN 후보 1건');
 await expect(cards.first()).toHaveAttribute('data-id','RET-F');
 await query.fill('0000-1234-5678');
 await expect(status).toHaveText('원주문·원송장 검색 · ASN 후보 1건');
 await expect(cards.first()).toHaveAttribute('data-id','RET-F');
 await query.press('Enter');
 await expect(page.locator('#beamSearch')).toBeVisible();
 await expect(page.locator('#barcode')).toBeHidden();
 await page.locator('#beamEditSearch').click();
 await query.fill('7');
 await expect(page.locator('#beamEmpty')).toBeVisible();
 await query.fill('1111-2222-3333');
 await query.press('Enter');
 await expect(page.locator('#barcode')).toBeVisible();
 const saved = await page.evaluate(() => JSON.stringify(localStorage));
 expect(saved).not.toContain('010-0000-1234');
 expect(saved).not.toContain('00007');
 expect(saved).not.toContain('customerPhone');
});

test('ambiguous candidate sheets leave both verified waybill searches intact',async({beam:page})=>{
 await load(page,[returns, orders, {...orders,name:'B2C Orders'}]);
 await page.locator('[data-beam-mode=b2c]').click();
 const query=page.locator('#beamQuery');
 await query.fill('00007');
 await expect(page.locator('#beamEmpty')).toBeVisible();
 await query.fill('000012345678');
 await expect(page.locator('#beamStage [data-id=RET-F]')).toBeVisible();
 await query.fill('1111-2222-3333');
 await query.press('Enter');
 await expect(page.locator('#barcode')).toBeVisible();
});

test('the bundled Cry Later workbook supports a repeatable original-order search',async({beam:page})=>{
 const help=await openHelp(page);
 await help.getByRole('button',{name:demoButtonName}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await page.locator('[data-beam-mode=b2c]').click();
 await page.locator('#beamQuery').fill('CL-OC-0001');
 await expect(page.locator('#beamSearchStatus')).toContainText('원주문·원송장 검색 · ASN 후보');
 await expect(page.locator('#beamStage [data-id="CL-RC-0001"]')).toBeVisible();
});

test('the primary field uses an exact full phone from either sheet, including a numeric cell missing its leading zero', async ({beam:page})=>{
 const returnData={...returns,rows:[
  ['DIRECT','ASN-DIRECT','SKU-D','1','B2C','5555-2222-3333','Direct customer','010-8080-2020'],
  ['JOIN','ASN-JOIN','SKU-A','1','B2C','2222-2222-3333','Demo Customer',''],
  ['OTHER','ASN-OTHER','SKU-B','1','B2C','3333-2222-3333','Demo Customer',''],
  ['B2B','ASN-B2B','SKU-A','1','B2B','4444-2222-3333','Demo Customer','010-8080-2020'],
 ]};
 const orderData={...orders,rows:[['00007','Demo Customer',1080802020,'SKU-A','0000-8888-7654'],['','Subtotal','','','']]};
 await load(page,[returnData,orderData]);
 await page.locator('[data-beam-mode=b2c]').click();
 const query=page.locator('#beamQuery'), cards=page.locator('#beamStage [data-id]');
 for(const phone of ['010-8080-2020','1080802020','+82 10 8080 2020']){
  await query.fill(phone);
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({hasText:'ASN-DIRECT'})).toBeVisible();
  await expect(cards.filter({hasText:'ASN-JOIN'})).toBeVisible();
 }
 await query.press('Enter');
 await expect(page.locator('#barcode')).toBeHidden();
 await page.locator('#beamEditSearch').click();
 await query.fill('80802020');
 await expect(page.locator('#beamEmpty')).toBeVisible();
 await query.fill('0000-8888-7654');
 await expect(cards).toHaveCount(1);
 await expect(cards.first()).toHaveAttribute('data-id','JOIN');
 const saved=await page.evaluate(()=>JSON.stringify(localStorage));
 expect(saved).not.toContain('1080802020');
});

test('the linked Cry Later original order is shown first; other candidates are optional',async({beam:page})=>{
 const help=await openHelp(page);
 await help.getByRole('button',{name:demoButtonName}).click();
 await expect(help.getByRole('status')).toHaveText('Cry Later 예제를 불러왔습니다.');
 await help.getByRole('button',{name:'닫기',exact:true}).click();
 await page.locator('[data-beam-mode=b2c]').click();
 await page.locator('#beamQuery').fill('CL-OC-0001');
 await expect(page.locator('#beamStage [data-id="CL-RC-0001"]')).toBeVisible();
 await page.locator('#beamStart').click();
 await page.getByRole('button',{name:'파일 열기',exact:true}).click();
 const link=page.locator('#returnOriginalSearch');
 await expect(link).toHaveText(/원주문 CL-OC-0001/);
 await link.click();
 const dialog=page.locator('#returnOriginalDialog');
 await expect(dialog.locator('#returnOriginalLinked')).toContainText('CL-OC-0001');
 await expect(dialog.locator('#phoneOrderResults li')).toHaveCount(0);
 await dialog.getByRole('button',{name:'다른 원주문 후보 보기'}).click();
 await expect(dialog.locator('#phoneOrderResults li')).toHaveCount(1);
 await expect(dialog.locator('#phoneOrderResults li')).toContainText('CL-OC-0070');
});

test('launcher finds original orders in the mapped workbook and lets workers choose the ASN',async({beam:page})=>{
 await load(page,[returns,orders]);
 await page.locator('#beamHomeBack').click();
 await page.locator('#beamCommandChoose').click();
 await page.locator('[data-command-mode=returns]').click();
 await expect(page.locator('#beamCommandReturnFilters')).toBeVisible();
 await page.locator('[data-launch-channel=b2c]').click();
 const field=page.locator('#beamCommandValue'),choices=page.locator('#beamCommandMatches .launcher-return-card');
 await field.fill('00007');await field.press('Enter');
 await expect(choices).toHaveCount(2);
 await expect(page.locator('#barcode')).toBeHidden();
 await field.fill('00008');await field.press('Enter');
 await expect(choices).toHaveCount(1);
 await expect(choices.first()).toHaveAttribute('aria-label',/ASN-F · RET-F/);
 await choices.first().click();
 await expect(page.locator('#barcode')).toBeEnabled();
 await expect(page.locator('#beamCommand')).toBeHidden();
});


test('launcher resolves Korean contact and original sheet roles for both original identifiers, with explicit review of shared phones', async ({beam:page})=>{
 const returnData={...returns,extraHeaders:['고객명','연락처','원운송장번호'],rows:[
  ['RET-ONE','ASN-ONE','SKU-A','2','B2C','1111-0000-0001','','010-8080-2020'],
  ['RET-TWO','ASN-TWO','SKU-A','2','B2C','1111-0000-0002','','+82 10 8080 2020'],
  ['OTHER','ASN-OTHER','SKU-B','1','B2C','1111-0000-0003','','01080802020'],
  ['INVALID','ASN-INVALID','SKU-A','1','B2C','1111-0000-0004','','not a phone'],
  ['MISSING','ASN-MISSING','SKU-A','1','B2C','1111-0000-0005','',''],
  ['OTHERPHONE','ASN-OTHERPHONE','SKU-A','1','B2C','1111-0000-0006','','01080802021'],
  ['DIRECT','ASN-DIRECT','SKU-A','1','B2C','1111-0000-0007','','01080802020','0000-9999-1234'],
 ]};
 const orderData={name:'원주문시트',columns:{id:'원주문번호',phone:'휴대폰번호',sku:'상품코드',tracking:'원운송장번호'},rows:[
  ['00007',1080802020,'SKU-A','0000-8888-7654'],['00008','01080802020','SKU-A','0000-9999-1234']
 ]};
 await load(page,[returnData,orderData]);
 await page.locator('#beamHomeBack').click();
 await page.locator('#beamCommandChoose').click();
 await page.locator('[data-command-mode=returns]').click();
 await page.locator('[data-launch-channel=b2c]').click();
 const field=page.locator('#beamCommandValue'), choices=page.locator('#beamCommandMatches .launcher-return-card');
 for(const query of ['00007','0000-8888-7654','000088887654']){
  await field.fill(query);await field.press('Enter');
  await expect(choices).toHaveCount(2);
  await expect(choices.filter({hasText:'ASN-ONE'})).toHaveCount(1);
  await expect(choices.filter({hasText:'ASN-TWO'})).toHaveCount(1);
  await expect(page.locator('#barcode')).toBeHidden();
 }
 for(const query of ['00008','000099991234']){
  await field.fill(query);await field.press('Enter');
  await expect(choices).toHaveCount(1);
  await expect(choices.first()).toHaveAttribute('aria-label',/ASN-DIRECT · DIRECT/);
 }
 await field.fill('1111-0000-0001'); await field.press('Enter');
 await expect(page.locator('#barcode')).toBeEnabled();
 await enterScan(page.locator('#barcode'),'SKU-A');
 await expect(page.locator('#returnInspectionCount')).toHaveText('1 / 2 EA');
 const saved=await page.evaluate(()=>JSON.stringify(localStorage));
 expect(saved).not.toContain('010-8080-2020');
 expect(saved).not.toContain('1080802020');
});


test('launcher uses existing explicit mapped contact columns with arbitrary literal headers and both original identifiers', async ({beam:page})=>{
 const mappedReturn={...returns,columns:{...returns.columns,customerPhone:'Reference A'},extraHeaders:[],rows:[
  ['RET-X','ASN-X','SKU-A','2','B2C','1111-0000-0001','010-8080-2020'],
  ['RET-Y','ASN-Y','SKU-B','1','B2C','1111-0000-0002','01080802020'],
  ['RET-Z','ASN-Z','SKU-A','1','B2C','1111-0000-0003','01080802021'],
 ]};
 const mappedOrders={kind:'phoneOrders',name:'Private synthetic table',columns:{id:'Mapped order ref',phone:'Reference B',sku:'Mapped item',originalTracking:'Mapped dispatch ref'},rows:[['00042','+82 10 8080 2020','SKU-A','0000-8888-7654']]};
 await load(page,[mappedReturn,mappedOrders]);
 await page.locator('#beamHomeBack').click();
 await page.locator('#beamCommandChoose').click();
 await page.locator('[data-command-mode=returns]').click();
 await page.locator('[data-launch-channel=b2c]').click();
 const field=page.locator('#beamCommandValue'), choices=page.locator('#beamCommandMatches .launcher-return-card');
 for(const query of ['00042','000088887654']){
  await field.fill(query);await field.press('Enter');
  await expect(choices).toHaveCount(1);
  await expect(choices.first()).toHaveAttribute('aria-label',/ASN-X · RET-X/);
 }
 await choices.first().click();
 await expect(page.locator('#barcode')).toBeEnabled();
 await enterScan(page.locator('#barcode'),'SKU-A');
 await expect(page.locator('#returnInspectionCount')).toHaveText('1 / 2 EA');
});

const splitSheets=[
 {kind:'raw',name:'Return Orders',columns:{receipt:'Receipt',external:'Reference',returnTracking:'Return tracking',returnChannel:'Channel',sku:'SKU',qty:'Units'},
 rows:[['R-A','ASN-A','555500001111','B2C','A','2'],['R-B','ASN-B','555500001112','B2C','B','1'],['R-C','ASN-C','555500001113','B2B','A','2']]},
 {name:'Dispatch ledger',columns:{id:'Source',orderId:'Number',originalTracking:'Parcel'},
 rows:[['K1','00042','000088887654'],['K2','12345678901234567890','000088887655'],['K3','12345678901234567891','000088887656']]},
 {name:'Buyers',columns:{id:'Ref',phone:'Contact'},rows:[['K3','01000002345'],['K2','01000001234'],['K1','+82 10 0000 1234']]},
 {name:'Lines',columns:{id:'Link',sku:'Product'},rows:[['K2','B'],['K1','A'],['K3','B']]},
 {name:'Receipt directory',columns:{receipt:'Ref',phone:'Contact'},rows:[['R-B','01000001234'],['R-C','01000001234'],['R-A','01000001234']]},
];
const splitLinks=splitSheets.slice(1).map(({name,columns})=>({sheetName:name,headerNames:columns}));
async function splitLauncher(page,sheets,links){
 await page.locator('#workbookFile').setInputFiles(references(sheets,links));
 await page.getByRole('dialog',{name:'프로필 가져오기'}).getByRole('button',{name:'불러오기',exact:true}).click();
 await expect(page.locator('#beamRawAnnounce')).not.toHaveText('');
 await page.locator('#beamHomeBack').click();
 await page.locator('#beamCommandChoose').click();
 await page.locator('[data-command-mode=returns]').click();
 await page.locator('[data-launch-channel=b2c]').click();
 const field=page.locator('#beamCommandValue'),choices=page.locator('#beamCommandMatches .launcher-return-card');
 return async(query,expected)=>{
  await field.fill(query);await field.press('Enter');
  if(expected){
   await expect(choices).toHaveCount(1);
   await expect(choices.first()).toHaveAttribute('aria-label',new RegExp(expected));
   await expect(choices.first()).not.toContainText('0100000');
  }else await expect(choices).toHaveCount(0);
 };
}

test('B2C launcher joins shuffled order, product, phone and return receipt sheets by explicit exact keys',async({beam:page})=>{
 const find=await splitLauncher(page,splitSheets,splitLinks);
 await find('00042','R-A');await find('000088887654','R-A');
 await find('12345678901234567890','R-B');
 await find('12345678901234567891',null);
 await find('000088887655','R-B');await find('K1',null);
 await find('000088887654','R-A');
 await page.locator('#beamCommandMatches .launcher-return-card').first().click();
 await enterScan(page.locator('#barcode'),'A');
 await expect(page.locator('#returnInspectionCount')).toHaveText('1 / 2 EA');
});

test('conflicting linked contacts do not displace a separate complete legacy original order',async({beam:page})=>{
 const sheets=structuredClone(splitSheets);
 sheets[2].rows.push(['K1','01000009999']);
 sheets.push({kind:'phoneOrders',name:'Legacy',columns:{id:'Order',phone:'Phone',sku:'Item',originalTracking:'Parcel'},
  rows:[['00099','01000001234','A','000088889999']]});
 const find=await splitLauncher(page,sheets,splitLinks);
 await find('00099','R-A');await find('00042',null);
 await find('000088887655','R-B');await find('000088887654',null);
});

test('missing receipt link and unrelated inferred layout cannot fill a configured key gap',async({beam:page})=>{
 const sheets=structuredClone(splitSheets);
 sheets[4].rows=[['R-B','01000001234']];
 sheets.push({...orders,rows:[['00042','','01000001234','B']]});
 const find=await splitLauncher(page,sheets,splitLinks);
 await find('000088887655','R-B');await find('00042',null);
});

async function expectMissing(page,find,query){
 await find(query,null);
 await expect(page.locator('#beamCommandFeedback')).toContainText('일치하는 대상을 찾지 못했어요.');
 await expect(page.locator('#beamCommandValue')).toBeVisible();
}

for(const reversed of [false,true])test('secondary alias ownership survives row order, reversed='+reversed,async({beam:page})=>{
 const sheets=structuredClone(splitSheets);
 sheets[1].rows.push(['K1','12345678901234567890','000088887654']);
 if(reversed)sheets[1].rows.reverse();
 sheets[2].rows[0][1]='01000001234';
 const find=await splitLauncher(page,sheets,splitLinks);
 await expectMissing(page,find,'12345678901234567890');
 await expectMissing(page,find,'00042');
 await find('12345678901234567891','R-B');
 await find('000088887656','R-B');
});

for(const reason of ['multiple shipments','conflicting contact','missing product']){
 test('unresolved shared waybill with '+reason,async({beam:page})=>{
  const sheets=structuredClone(splitSheets);
  if(reason==='multiple shipments')sheets[1].rows.push(['K1','00042','000088887655']);
  else sheets[1].rows[0][2]='A0000-8888-7655A';
  if(reason==='conflicting contact')sheets[2].rows.push(['K1','01000004567']);
  if(reason==='missing product')sheets[3].rows=sheets[3].rows.filter(([key])=>key!=='K1');
  const find=await splitLauncher(page,sheets,splitLinks);
  await expectMissing(page,find,'000088887655');
  await expectMissing(page,find,'0000-8888-7655');
  await find('12345678901234567890','R-B');
 });
}

test('verified shared waybill offers both receipts and leaves B2B independent',async({beam:page})=>{
 const sheets=structuredClone(splitSheets);
 sheets[1].rows[0][2]='0000-8888-7655';
 const find=await splitLauncher(page,sheets,splitLinks);
 await find('00042','R-A');
 const field=page.locator('#beamCommandValue');
 await field.fill('000088887655');await field.press('Enter');
 const choices=page.locator('#beamCommandMatches .launcher-return-card');
 await expect(choices).toHaveCount(2);
 for(const id of ['R-A','R-B'])await expect(page.locator('#beamCommandMatches [aria-label*="'+id+'"].launcher-return-card')).toHaveCount(1);
 await page.locator('[data-launch-channel=b2b]').click();
 await expect(choices).toHaveCount(0);
 await find('ASN-C','R-C');
});

test('direct original tracking wins without assigning a disputed waybill to an exact order',async({beam:page})=>{
 const sheets=structuredClone(splitSheets);
 sheets[0].extraHeaders=['Original Tracking'];
 sheets[0].rows[0].push('000088887655');
 sheets[1].rows.push(['K1','00042','000088887655']);
 const find=await splitLauncher(page,sheets,splitLinks);
 await find('000088887655','R-A');
 await find('12345678901234567890','R-B');
});

for(const alias of ['AB007','ａｂ００７'])test('legacy and linked claims block only their shared identifier '+alias,async({beam:page})=>{
 const sheets=structuredClone(splitSheets);
 sheets[1].rows[0][1]=alias;
 sheets.push({kind:'phoneOrders',name:'Legacy',columns:{id:'Order',phone:'Phone',sku:'Item',originalTracking:'Parcel'},
  rows:[['AB007','01000001234','B','000088889999'],['AB07','01000001234','A','000088889998']]});
 const find=await splitLauncher(page,sheets,splitLinks);
 await expectMissing(page,find,'AB007');
 await expectMissing(page,find,alias);
 await find('000088889999','R-B');
 await find('AB07','R-A');
 await find('12345678901234567890','R-B');
});

for(const owner of ['valid','conflicting phone','multiple shipments','missing product','multiple aliases','unknown','absent']){
 test('receipt shipment limits contact inference with owner '+owner,async({beam:page})=>{
  const sheets=structuredClone(splitSheets);
  const tracking=owner==='unknown'?'0000-8888-9999':'0000-8888-7654';
  if(owner!=='absent'){
   sheets[0].extraHeaders=['Original Tracking'];
   sheets[0].rows[0].push(tracking);
  }
  // K2 shares the phone and product of R-A, whose recorded shipment belongs to K1.
  sheets[3].rows[0][1]='A';
  if(owner==='conflicting phone')sheets[2].rows.push(['K1','01000004567']);
  if(owner==='multiple shipments')sheets[1].rows.push(['K1','00042','000088881234']);
  if(owner==='missing product')sheets[3].rows=sheets[3].rows.filter(([key])=>key!=='K1');
  if(owner==='multiple aliases')sheets[1].rows.push(['K1','00043','000088887654']);
  const find=await splitLauncher(page,sheets,splitLinks);
  if(owner!=='absent')await find(tracking,'R-A');
  const queries=['12345678901234567890','000088887655'];
  if(owner==='multiple shipments')queries.reverse();
  for(const query of queries){
   if(owner==='unknown'||owner==='absent')await find(query,'R-A');
   else await expectMissing(page,find,query);
  }
 });
}

for(const merge of ['agreeing','conflicting phone','conflicting shipment']){
 test('exact fallback key merge stays authoritative when '+merge,async({beam:page})=>{
  const sheets=structuredClone(splitSheets);
  delete sheets[1].columns.orderId;
  sheets[1].rows=sheets[1].rows.map(([key,,waybill])=>[key,waybill]);
  const links=sheets.slice(1).map(({name,columns})=>({sheetName:name,headerNames:columns}));
  if(merge==='conflicting phone')sheets[2].rows[2][1]='01000004567';
  if(merge==='conflicting shipment')sheets[1].rows[0][1]='000088881234';
  sheets.push({kind:'phoneOrders',name:'Legacy',columns:{id:'Order',phone:'Phone',sku:'Item',originalTracking:'Parcel'},
   rows:[['K1','01000001234','A','000088887654'],['GoodOrder','01000001234','B','000088889998']]});
  const find=await splitLauncher(page,sheets,links);
  await find('GoodOrder','R-B');
  await find('000088889998','R-B');
  for(const query of ['K1','ｋ１','000088887654']){
   if(merge==='agreeing')await find(query,'R-A');
   else await expectMissing(page,find,query);
  }
 });
}
