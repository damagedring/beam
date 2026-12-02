import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeReceiptCode128} from '../src/domain/code128.js';
import {renderInspectionHeader,renderInspectionReport,renderOutboundDispatch} from '../src/components/print/inspection-report.js';

const css=await readFile(new URL('../dist/app.css',import.meta.url),'utf8');
const render=(orderId,overrides={})=>renderInspectionReport({mode:'return',orderId,...overrides});
const item={status:'일치',name:'가상 상품',sku:'SKU-A',barcode:'0012345',expected:3,actual:3};
function readBars(html) {
 const [_,modules,mm]=html.match(/viewBox="0 0 (\d+) 26" width="([\d.]+)mm" height="26mm"/);
 const bars=[...html.matchAll(/<rect x="(\d+)" y="0" width="(\d+)" height="26"\/>/g)].map(m=>[+m[1],+m[2]]);
 return {modules:+modules,mm:+mm,bars};
}
test('the printed order number encodes the exact internal ID, not the external ID',()=>{
 const {markup,paper}=render('00001234',{externalId:'EX-08',party:'가상 매장',rows:[item]});
 const {modules,mm,bars}=readBars(markup);
 assert.equal(modules,encodeReceiptCode128('00001234').modules);
 assert.equal(bars[0][0],10);
 assert.equal(modules-bars.at(-1).reduce((a,b)=>a+b),10);
 assert.match(markup,/width="100%" height="100%" fill="#fff".*<g fill="#000">/);
 assert.match(markup,/<b>Internal Order No\.<\/b>.*Code 128 · 00001234.*class="pr-pda-value">00001234<\/strong>/);
 assert.doesNotMatch(markup,/Code 128 · EX-08|내부 PDA|입고 예정|pr-end|pr-issued|pr-caption-line|pr-fields|>일치</);
 assert.match(markup,/>가상 상품</);
 assert.ok(markup.indexOf('Code 128 · 00001234')<markup.indexOf('Inspection results"',markup.indexOf('<table')));
 assert.equal(paper,'portrait');
 assert.equal(mm,44);
 assert.ok(mm/modules>=.30);
});
test('return and outbound produce the same label structure with only workflow-specific title and data',()=>{
 const returns=render('RET-01',{rows:[item]});
 const outbound=render('OUT-01',{mode:'outbound',rows:[item]});
 assert.match(outbound.markup,/<h1>Outbound Inspection Report<\/h1>/);
 assert.doesNotMatch(outbound.markup,/반품|ASN|입고|<th scope="col">위치<\/th>/);
 const omitBars=html=>html.replace(/<svg[^>]*aria-label="Code 128[^>]*>.*?<\/svg>/,'<svg/>');
 assert.equal(omitBars(outbound.markup).replaceAll('OUT-01','RET-01').replace('Outbound Inspection Report','Return Inspection Report').replace('Destination Store','Store'),omitBars(returns.markup));
 const english=render('OUT-01',{mode:'outbound',rows:[{...item,location:'A-10',actual:2}]});
 assert.match(english.markup,/<h1>Outbound Inspection Report<\/h1>.*<b>Internal Order No\.<\/b>.*>-1<\/td>/);
 for(const mode of ['return','outbound']){
  const report=render('EXPORT-01',{mode,rows:[{...item,location:'A-10',actual:2}]}).markup;
  assert.doesNotMatch(report,/>Location<|>A-10</);
  assert.deepEqual([...report.matchAll(/<th[^>]*>([^<]+)<\/th>/g)].map(m=>m[1]),['Product / Variant','SKU / Barcode','Expected','Checked','Diff.']);
 }
 assert.match(render('RET-01',{externalId:'RET-01'}).markup,/External Order No\.<\/dt><dd class="pr-external-value">RET-01/);
});
test('report, scan history, inventory and dispatch use one uncompressed vector lockup',()=>{
 const comparison=render('DEMO-01').markup;
 const logo=markup=>markup.match(/<p class="pr-wordmark".*?<\/p>/)?.[0];
 const master=logo(comparison);
 assert.ok(master);
 assert.match(master,/role="img" aria-label="Beam" viewBox="15 30 442 100"/);
 const symbol=master.match(/data-logo-part="symbol" d="([^"]+)"/)?.[1]??'';
 assert.equal((symbol.match(/M/g)||[]).length,37);
 assert.match(master,/data-logo-part="wordmark"/);
 assert.doesNotMatch(master,/transform|<image|<text/);
 for(const mode of ['outbound','inventory'])assert.equal(logo(render('DEMO-01',{mode}).markup),master);
 assert.equal(logo(renderInspectionHeader({mode:'return',orderId:'DEMO-01',history:true}).markup),master);
 assert.equal(logo(renderOutboundDispatch({orderId:'DEMO-01'}).markup),master);
});
test('long supported IDs use landscape; unsupported values have no misleading barcode',()=>{
 const {markup,paper}=render('A'.repeat(80));
 const {modules,mm}=readBars(markup);
 assert.equal(paper,'landscape');
 assert.ok(mm/modules>=.2599&&mm<253);
 assert.match(css,/@page beam-pda-wide \{size:A4 landscape/);
 assert.match(css,/#printReport\[data-paper="landscape"\].*page:beam-pda-wide/);
 for(const value of ['','한글 ID','A'.repeat(81)]){
  const fallback=render(value).markup;
  assert.match(fallback,/Barcode unavailable/);
  assert.doesNotMatch(fallback,/aria-label="Code 128/);
 }
});
test('shipment summary is a separate order-wide document with distinct identifiers and escaped destinations',()=>{
 const {title,markup}=renderOutboundDispatch({orderId:'00077',externalId:'EXT-77',stores:['Store <West>'],countries:['KR','JP'],cartons:['BX 01','BX 02','BX 03']});
 assert.equal(title,'Outbound Shipment Summary');
 assert.match(markup,/Code 128 · 00077/);
 assert.match(markup,/<dt>External Order No\.<\/dt><dd class="pr-external-value">EXT-77/);
 assert.match(markup,/<dt>Total Cartons<\/dt><dd>3/);
 assert.match(markup,/Store &lt;West&gt;.*KR · JP/);
 assert.match(markup,/<li>BX 02<\/li>/);
 assert.doesNotMatch(markup,/Code 128 · EXT-77|Inspection results|<td>|<West>/);
 assert.equal(renderOutboundDispatch({orderId:'00077'}).markup.match(/Not provided/g).length,2);
 const hidden=renderOutboundDispatch({orderId:'00077',externalId:'EXT-77',stores:['Test'],fields:['externalId']}).markup;
 assert.match(hidden,/EXT-77/);assert.doesNotMatch(hidden,/00077|Code 128|Total Cartons|Destination|Carton Labels/);
});

test('short and over do not cancel each other in the printed Diff summary',()=>{
 const rows=[{...item,name:'A',key:'a',expected:3,actual:2,status:'short'},{...item,name:'B',key:'b',expected:3,actual:4,status:'excess'}];
 const {markup}=render('RET-012',{rows,scans:['a','b','a','b','b','b'].map(key=>({key,qty:1,at:'2026-11-27T08:39:08Z'}))});
 assert.match(markup,/Matched \/ Expected<\/b><strong>5 \/ 6/);
 assert.equal([...markup.matchAll(/>\?<\/text>/g)].length,2);
 assert.match(markup,/Scan 6 · \d{2}:39:08/);
 assert.match(markup,/<dd>6 \/ 6<\/dd>/);
 assert.equal([...markup.matchAll(/data-mark="warning"/g)].length,2);
 assert.match(markup,/<td class="pr-number">0<\/td><\/tr><tr><td colspan="6" class="pr-diff-summary"/);
 assert.match(markup,/data-mark="short".*Units Short<\/dt><dd>01<\/dd>.*data-mark="over".*Units Over<\/dt><dd>01<\/dd>/);
});

test('the print header separates return tracking from both order identifiers and shows the real inspection date',()=>{
 const context={mode:'return',orderId:'RET-1',externalId:'EX-01',returnTracking:['0000-6128-8402','<test>'],inspectionAt:new Date(2026,10,30,12)};
 for(const history of [false,true]){
  const {markup}=renderInspectionHeader({...context,history});
  assert.match(markup,/External Order No\..*EX-01.*Code 128 · RET-1.*Return Tracking No\..*0000-6128-8402 · &lt;test&gt;/);
  assert.equal([...markup.matchAll(/Code 128 · /g)].length,1);
  assert.match(markup,/<span>Sun<\/span><span>Mon<\/span>.*<span>Sat<\/span><span>1<\/span>/);
  assert.match(markup,/class="pr-calendar-selected">30<svg/);
 }
 assert.doesNotMatch(renderInspectionHeader({...context,mode:'outbound'}).markup,/Return Tracking No\./);
 assert.doesNotMatch(render('RET-1').markup,/Return Tracking No\.|pr-calendar-selected/);
});

test('return quantity differences hide matched items, preserve whole-order totals and sort by product name',()=>{
 const rows=[
  {...item,name:'Zulu',sku:'SKU-01',expected:2,actual:0,status:'short'},
  {...item,name:'Bravo',sku:'SKU-02',expected:0,actual:1,status:'unexpected'},
  {...item,name:'Hidden Match',sku:'SKU-03',expected:5,actual:5,status:'matched'},
  {...item,name:'Alpha',sku:'SKU-04',expected:2,actual:3,status:'excess'},
 ];
 const {markup}=render('RET-01',{rows});
 const body=markup.match(/<tbody>(.*?)<\/tbody>/)[1];
 assert.deepEqual([...body.matchAll(/SKU-0[1-4]/g)].map(m=>m[0]),['SKU-04','SKU-02','SKU-01']);
 assert.match(markup,/Differences <span>3 SKUs/);
 assert.match(markup,/<dd>9 \/ 9<\/dd>/);
 assert.match(markup,/Matched \/ Expected<\/b><strong>7 \/ 9/);
 assert.match(markup,/Order Total<\/td>.*Unexpected<\/dt><dd>01/);
 assert.match(render('OUT-01',{mode:'outbound',rows}).markup,/Hidden Match/);
 assert.match(render('RET-01',{rows:[rows[2]]}).markup,/Items <span>1 SKUs.*Hidden Match/);
});
