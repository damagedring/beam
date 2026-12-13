import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {consoleStyles, readStyleGroup, workspaceStyles} from '../tools/source-assets.mjs';
import {paintInspectionCount} from '../src/components/inspection-console/status-summary.js';
import {coverageReadout,paintInspectionCapsule} from '../src/components/inspection-progress/view.js';
import {bindReturnCompletionDialog,paintReturnCompletion} from '../src/features/returns/completion-view.js';
import {attachReturnsAllocation} from '../src/features/returns/allocation.js';

const sourceBytes=path=>readFile(new URL('../src/'+path,import.meta.url));
const css=(await readStyleGroup(sourceBytes,workspaceStyles)).toString('utf8');
const consoleCss=(await readStyleGroup(sourceBytes,consoleStyles)).toString('utf8');
const palette=await readFile(new URL('../src/styles/tokens/status.css',import.meta.url),'utf8');
const readSwatch=name=>palette.match(new RegExp('--status-'+name+':(#[0-9a-f]{6})'))?.[1];

test('the scanner and ledger use independent material roles and shared status ink',async()=>{
 const material=(await sourceBytes('components/inspection-console/material.css')).toString();
 const scan=(await sourceBytes('features/returns/scan-material.css')).toString();
 assert.match(material,/@media screen and \(forced-colors:none\)/);
 assert.match(material,/\.inspection-console\{[^}]*--scan-text:[^;]+;--scan-hint:/);
 assert.match(material,/\.inspection-workbench\{[^}]*--recent-surface:transparent/);
 const scanScope='html[data-theme] body :is(#sheetWorkspace #beamTerminal #scanform #barcode,#physicalActive #physicalScanForm #physicalScan)';
 const scanRules=new Map([...scan.matchAll(/^ ([^\n{]+)\{([^}]+)\}/gm)].map(([,selector,declarations])=>[selector,declarations]));
 assert.match(scanRules.get(scanScope)??'',/background:var\(--scan-well\)!important;color:var\(--scan-text\)/);
 const dock=(await sourceBytes('components/inspection-console/scan-dock.css')).toString();
 assert.match(dock,/\.inspection-scan-dock \.beam-scan-entry>input::placeholder\{[^}]*var\(--inspection-decision-size\)/);
 assert.match(dock,/\.inspection-scan-dock \.beam-scan-entry>input::placeholder\{color:var\(--scan-hint\)/);
 assert.match(scan,/td\.sheet-status\[data-cell-state=accepted\]\{[^}]*color:var\(--ledger-accepted,var\(--complete-ink\)\)/);
});
test('screen information colors are sourced from the shared palette, including the order popover',async()=>{
 const glass=await readFile(new URL('../src/styles/glass.css',import.meta.url),'utf8');
 const live=css+'\n'+glass+'\n'+consoleCss;
 assert.match(palette,/--status-info:var\(--status-short\);/);
 assert.equal([...palette.matchAll(/--status-info:/g)].length,1);
 for(const role of ['match','short','over']){
  assert.equal([...palette.matchAll(new RegExp('--status-'+role+':','g'))].length,1);
  assert.doesNotMatch(live,new RegExp(readSwatch(role),'i'));
 }
 assert.doesNotMatch(live,/--(?:complete|warning|shortage|progress|excess|lemon|coral|beam-error)-(?:bg|ink|fill|edge|alert)\s*:/);
 const quantities=await readFile(new URL('../src/styles/order-settings.css',import.meta.url),'utf8');
 assert.match(quantities,/quest-item\[data-phase\]\{[^}]*background:transparent/);
 assert.match(quantities,/\[data-phase=complete\] \.quest-symbol\{color:var\(--complete-ink\)/);
 assert.match(quantities,/\[data-phase=excess\] \.quest-symbol\{color:var\(--excess-ink\)/);
});

test('last scan shows a visible quantity, with shortage, equality or surplus spelled out',async()=>{
 const { lastScannedCountLabel:label }=await import('../src/features/returns/last-scan.js');
 assert.equal(label(1,6,false).quantity,'1 / 6 EA');
 assert.equal(label(1,6,false).detail,'5개 남음');
 assert.equal(label(6,6,false).detail,'수량 일치');
 assert.equal(label(7,6,false).detail,'1개 초과');
 assert.equal(label(1,6,true).detail,'5 remaining');
});


test('normal displays do not paint focus glows while forced contrast and selected cards stay supported',async()=>{
 const glass=await readFile(new URL('../src/styles/glass.css',import.meta.url),'utf8');
 const joined=css+'\n'+glass+'\n'+consoleCss;
 assert.doesNotMatch(joined,/:focus(?:-visible|-within)?[^{}]*\{[^{}]*(?:box-shadow|filter):\s*(?!none)[^{}]*drop-shadow/);
 assert.match(css,/\(forced-colors:none\)\{\s*html\[data-theme\] body :focus:not\(:where\(#beamWorkFolder,#workFolderActions \*,#workFolderDialog \*\)\)\{outline:none!important/);
 assert.match(css,/\(forced-colors:active\)[^\n]*Highlight/);
 assert.match(glass,/\[data-center=true\] \.beam-file-caption>strong\{font-size:clamp\(24px,3.2vw,38px\)!important/);
});


test('folder captions wrap long store names without trimming them',()=>{
 const caption=css.match(/#beamSearch \.beam-file-caption>strong\{([^}]+)\}/)?.[1]??'';
 assert.match(caption,/white-space:normal/);
 assert.match(caption,/overflow-wrap:anywhere/);
 assert.doesNotMatch(caption,/text-overflow:ellipsis|line-clamp/);
});


test('one party identity leads the shared sheet, its actions and ledgers',async()=>{
 const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
 const sheet=html.slice(html.indexOf('<section id="inspectionOrderSurface"'),html.indexOf('<div id="orderSummarySource"'));
 for(const id of ['orderWorkspace','currentAsnActions','scanActivitySection','results']){
  assert.match(sheet,new RegExp('id="'+id+'"'));
 }
 for(const id of ['beamWorkName','overviewTracking','receiptToggle']){
  assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
  assert.ok(sheet.indexOf('id="'+id+'"')>=0&&sheet.indexOf('id="'+id+'"')<sheet.indexOf('id="scanActivitySection"'));
 }
 assert.match(sheet,/class="beam-inspect-identity inspection-party-head"[\s\S]+?id="beamWorkName"[\s\S]+?id="overviewTracking"[\s\S]+?id="scanActivitySection"/);
 assert.match(sheet,/<\/main>\s*<\/div>\s*<\/section>\s*<\/div>/);
 const rail=await readFile(new URL('../src/styles/inspection-rail.css',import.meta.url),'utf8');
 assert.match(html,/<section id="inspectionOrderSurface"[^>]*inspection-sheet/);
 assert.match(rail,/\.inspection-sheet\{[\s\S]*?background:var\(--sheet-paper\)/);
});

test('switching inspection orders never regenerates a second action header',()=>{
 const orders=new Map([['i-1',[{seller:'Test store'}]],['i-2',[{seller:'Test store'}]]]);
 const nodes=new Map(),scope={append(el){this.coverage=el;}},selected={querySelector:()=>scope};
 const $=id=>{
  if(!nodes.has(id))nodes.set(id,{dataset:{},addEventListener(){},classList:{toggle(){}},setAttribute(k,v){this[k]=v},removeAttribute(){},append(){},focus(){this.focused=true},querySelector(selector){if(id==='returnInspectorIdentity')return {};return selector==='.return-active-sheet'&&this.innerHTML.includes('return-active-sheet')?selected:null;}});
  return nodes.get(id);
 };
 const stableTools=$('returnSheetTools');
 const state={data:{},orderTabs:['i-1','i-2'],currentBatch:'b',scans:[{batch:'b',receipt:'i-1'}],pending:[],receipt:'i-1'};
 let api;
 api=attachReturnsAllocation({$,document:{addEventListener(){}},getState:()=>state,getLanguage:()=> 'en',setLastBarcode(){},
  beamL:(_ko,en)=>en,Engine:{getIndex:()=>({rawByReceipt:orders,receiptStoreKey:new Map([['i-1','s'],['i-2','s']])})},
  workReceiptGate:()=>id=>orders.has(id),workAllowsReceipt:id=>orders.has(id),isB2C:()=>false,
  uiIndex:()=>({orderSearch:new Map()}),receiptDisplay:id=>'Ext-'+id,completionMark:()=>'',esc:String,
  changed(){},draw:()=>api.drawOrderWorkspace(),focusBeamInput:id=>$(id).focus()});
 const originalScan=state.scans[0];
 for(const [id,other] of [['i-1','i-2'],['i-2','i-1'],['i-1','i-2']]){
  assert.equal(api.switchOrderTab(id),true);
  assert.equal($('activeOrderInfo').dataset.resultsReceipt,id);
  assert.doesNotMatch($('orderTabs').innerHTML,/data-results-receipt=|id="activeOrderInfo"/);
  assert.equal($('returnSheetTools').hidden,false);
  assert.equal(($('orderTabs').innerHTML.match(/<button/g)||[]).length,1);
  assert.match($('orderTabs').innerHTML,new RegExp('data-order-tab="'+id+'"[^>]*aria-current="true"'));
  assert.match($('orderTabs').innerHTML,new RegExp('data-order-tab="'+other+'"'));
  assert.doesNotMatch($('orderTabs').innerHTML,/data-order-open|data-order-barcode|type="text"/);
  assert.strictEqual(scope.coverage,$('orderCoverage'));
  assert.strictEqual(stableTools,$('returnSheetTools'));
  assert.strictEqual(state.scans[0],originalScan);
 }
 assert.equal($('barcode').focused,true);
});

test('long receipts keep a native scroll track inside the paper and retain their own header and footer',async()=>{
 const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
 const receipt=html.slice(html.indexOf('<dialog id="beamFolderReceiptDialog"'),html.indexOf('<dialog id="asnShareDialog"'));
 assert.match(receipt,/beam-long-receipt-head[\s\S]*<div id="beamFolderReceiptScroll"[^>]* tabindex="0">[\s\S]*<\/table>[\s\S]*<\/div>\s*<div class="beam-long-receipt-foot">[\s\S]*id="beamFolderReceiptNav"/);
 assert.match(css,/\.beam-long-receipt-dialog\[open\]\{[^}]*grid-template-rows:auto minmax\(0,1fr\) auto/);
 assert.match(css,/\.beam-long-receipt-scroll\{[^}]*overflow-y:auto[^}]*scrollbar-gutter:stable/);
 assert.match(css,/\.beam-long-receipt-scroll::-webkit-scrollbar-thumb\{[^}]*border:4px solid transparent/);
});

test('folder and paper positions use the same eased transition after keyboard input, but not during drag',async()=>{
 const glass=await readFile(new URL('../src/styles/glass.css',import.meta.url),'utf8');
 assert.match(glass,/@media screen and \(prefers-reduced-motion:no-preference\)\{\s*#beamSearch \.beam-stage:not\(\[data-dragging\]\) \.beam-receipt:not\(\[data-rebasing\]\)\{\s*transition:transform 520ms cubic-bezier\(\.28,\.08,\.22,1\)[^}]*!important/);
 assert.match(css,/\.beam-stage\[data-dragging\] \.beam-receipt\{[^}]*transition:none!important/);
});

test('overall progress cannot trade extra units of one SKU for missing units of another',async()=>{
 const app=await readFile(new URL('../src/app.js',import.meta.url),'utf8');
 const source=app.slice(app.indexOf('function drawAsnProgress('),app.indexOf('const $=id=>',app.indexOf('function drawAsnProgress(')));
 const ownerDocument={createElement(){return {textContent:''};}};
 const map=new Map(),$=id=>{
  if(!map.has(id))map.set(id,{
   ownerDocument,dataset:{},style:{setProperty(k,v){this[k]=v;}},
   setAttribute(k,v){this[k]=v;},getAttribute(k){return this[k];},
   toggleAttribute(k,on){if(on)this[k]='';else delete this[k];},
   querySelector(){return null;},replaceChildren(...nodes){this.textContent=nodes.map(node=>node.textContent??node).join('');},
  });
  return map.get(id);
 };
 const data={expected:6,actual:8,covered:5,percent:116,excess:2,phase:'excess',batch:8,unassigned:0,complete:false};
 runInNewContext(source+'\ndrawAsnProgress([])',{$,document:{body:{dataset:{}}},state:{receipt:'ORD',scans:[]},language:'ko',tr:x=>x,setUI(){},Engine:{asnProgress:()=>data},otherAsnMix:()=>({pendingUnits:0}),rawRows:()=>[],paintReturnReasonCodes:()=>{},coverageReadout,paintInspectionCapsule,paintInspectionCount,isInspectionConfirmed:()=>false,savedReturnConfirmation:()=>null});
 assert.ok($('asnProgressBar')['aria-valuetext'].startsWith('정상 5 + 초과 2 + 확인 필요 1 / 전체 예정 6 EA'));
 assert.equal($('asnCoverage').textContent,'116%');
 assert.equal($('returnInspectionCount').textContent,'5 + 초과 2 / 6 EA');
 assert.equal($('returnResultsUnits').textContent,'5 + 초과 2 / 6 EA');
 assert.ok(parseFloat($('returnPrimaryActions').style['--action-widget-coverage'])<100);
 assert.equal($('asnCoverageDetails').textContent,'1개 남음 · 2개 초과');
 assert.ok($('asnProgressBar').value<100);
 Object.assign(data,{expected:4,actual:3,covered:2,percent:50,excess:1});
 runInNewContext(source+'\ndrawAsnProgress([])',{$,document:{body:{dataset:{}}},state:{receipt:'ORD',scans:[]},language:'ko',tr:x=>x,setUI(){},Engine:{asnProgress:()=>data},otherAsnMix:()=>({pendingUnits:0}),rawRows:()=>[],paintReturnReasonCodes:()=>{},coverageReadout,paintInspectionCapsule,paintInspectionCount,isInspectionConfirmed:()=>false,savedReturnConfirmation:()=>null});
 assert.ok($('asnProgressBar')['aria-valuetext'].startsWith('정상 2 + 초과 1 / 전체 예정 4 EA'));
 assert.equal($('asnProgressBar').value,50);
});

test('the selected Returns sheet owns one progress meter and its labeled summary',async()=>{
 const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
 const rail=html.slice(html.indexOf('id="returnSheetRail"'),html.indexOf('class="activity-heading-text"'));
 assert.match(html,/id="returnPrimaryActions"[^>]*>[\s\S]*?<div id="returnSheetTools"[\s\S]*?id="asnCoverage"/);
 assert.match(rail,/<section id="orderCoverage"[^>]*aria-labelledby="orderCoverageTitle"[\s\S]*?<progress id="asnProgressBar"[\s\S]*?id="asnCoverageDetails"/);
 assert.equal(html.match(/id="asnProgressBar"/g).length,1);
});

test('Returns shows possible mix-ups in the shared top notice area and keeps individual scan details',async()=>{
 const [html,rail,workspace]=await Promise.all([readFile(new URL('../dist/index.html',import.meta.url),'utf8'),readFile(new URL('../src/styles/inspection-rail.css',import.meta.url),'utf8'),Promise.resolve(css)]);
 assert.doesNotMatch(html,/id="(?:otherAsnDetails|allocationNotice)"/);
 assert.match(html,/id="beamNoticeSlot">[\s\S]*?id="returnMixNotice"[^>]*data-tone="warning"[^>]*>\s*<p id="returnMixHint"/);
 assert.doesNotMatch(html,/id="returnExceptionStack">\s*<p id="returnMixHint"/);
 assert.match(html,/<summary>[^\n]*id="orderInfoTitle"[^\n]*id="returnResultsUnits"/);
 assert.doesNotMatch(html,/id="(?:returnResultsProgress|asnCoverageQuantity)"/);
 assert.match(rail,/\.beam-coverage \.beam-coverage-meter\{color:color-mix\(in srgb,var\(--status-info\) 78%,var\(--info-ink\)\)/);
 assert.doesNotMatch(rail,/#orderCoverage\[data-phase/);
 assert.match(rail,/\.beam-progress-markers button[\s\S]*?color:var\(--return-overage-ink,var\(--coral-edge\)\)/);
 assert.doesNotMatch(workspace,/#beamRawProgress,#asnProgressBar/);
});

test('Return sheet rail keeps order tools while the ASN list sits above the recent ledger',async()=>{
 const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
 const rail=html.slice(html.indexOf('id="returnSheetRail"'),html.indexOf('class="activity-heading-text"'));
 assert.match(rail,/id="orderTabs"/);
 assert.match(html,/id="returnPrimaryActions"[^>]*>[\s\S]*?<div id="returnSheetTools"[\s\S]+?id="receiptBarcode"/);
 assert.doesNotMatch(rail,/id="(?:receipt|receiptToggle)"/);
 assert.match(html,/<div class="beam-inspect-party inspection-party-pair">\s*<h1 id="beamWorkName"[\s\S]+?id="receiptToggle"[^>]*aria-controls="receiptList"[^>]*>[\s\S]+?href="#beam-glyph-info"\/>[\s\S]+?<input id="receipt"[\s\S]+?id="receiptList"/);
 assert.match(html,/id="scanActivitySection"[^>]*>\s*<div class="scan-activity-head[^"]*">\s*<div id="returnSheetRail"/);
 assert.match(html,/id="scanActivityViewport"[^>]*>[\s\S]*?id="returnLedgerFooter"[^>]*>[\s\S]*?id="returnInspectionCount"[\s\S]*?id="receiptBarcode"[\s\S]*?id="asnShare"[\s\S]*?id="confirmInspection"/);
 assert.match(rail,/<button id="activeOrderInfo"[^>]*data-results-receipt/);
 for(const id of ['receiptToggle','receiptBarcode'])assert.equal(html.split('id="'+id+'"').length,2);
});

test('the Returns action separates physical confirmation from matched finish and checks stale review',async()=>{
 const src=await readFile(new URL('../src/app.js',import.meta.url),'utf8');
 const button=src.slice(src.indexOf('function updateConfirmButton('),src.indexOf('function activityCellState('));
 const nodes=new Map(),calls=[],state={currentBatch:'one',receipt:'return-1'};
 const $=id=>{
  if(!nodes.has(id))nodes.set(id,{dataset:{},open:false,close(){this.open=false;calls.push('closed')},setAttribute(k,v){this[k]=v},toggleAttribute(k,on){if(on)this[k]='';else delete this[k];},removeAttribute(k){delete this[k]}});
  return nodes.get(id);
 };
 let mode='report',signature='snapshot';
 const ctx={$,state,paintReturnCompletion,completionMark:()=>'',refreshReportDialog:()=>{},paintDiscrepancyReview:()=>{},fingerprintReadinessMessage:()=>'',language:'ko',receiptIds:['return-1'],URLSearchParams,correctionEvents:()=>null,organizationDriveAvailable:false,MappingUI:{},latestSheetEvent:()=>null,savedReturnConfirmation:()=>null,returnReadOnly:()=>false,confirmMatchedInspection:()=>calls.push('matched'),discrepancyReview:()=>null,beamL:(ko,en)=>ctx.language==='ko'?ko:en,inspectionReportState:()=>({mode}),completionState:()=>({mode}),inspectionCompletion:()=>null,allocationReviewEntries:()=>[],referenceFingerprintState:()=>({status:'ready'}),confirmationSignature:()=>signature,confirmationFingerprintGuard:()=>true,openUtilityDialog:(...args)=>{$(args[0]).open=true;calls.push(args);},completeLocalInspection:outcome=>calls.push(outcome),notice:()=>calls.push('warning')};
 const api=runInNewContext(button+'\n({updateConfirmButton})',ctx);
 api.openInspectionConfirm=bindReturnCompletionDialog({...ctx,getState:()=>state,printComparison:()=>calls.push('print')});
 api.updateConfirmButton();
 assert.equal($('confirmInspection').textContent,'실물 확인 완료');
 assert.equal($('confirmInspection')['aria-haspopup'],'dialog');
 api.openInspectionConfirm(mode);
 assert.equal($('confirmDifferenceTitle').textContent,'실물 확인을 마칠까요? 전산과 다른 내역은 아직 해결되지 않았어요.');
 assert.equal($('confirmDifferenceAccept').textContent,'실물 확인 완료');
 assert.equal(calls.at(-1)[2],'confirmDifferenceClose');
 signature='changed';
 $('confirmDifferenceAccept').onclick();
 assert.equal(calls.at(-1),'warning');
 assert.ok(!calls.includes('difference'));
 api.openInspectionConfirm(mode);
 $('confirmDifferenceAccept').onclick();
 assert.equal(calls.at(-1),'difference');
 mode='matched';
 api.updateConfirmButton();
 assert.equal($('confirmInspection').textContent,'검수 완료');
 assert.equal($('confirmInspection')['aria-haspopup'],'dialog');
 api.openInspectionConfirm(mode);
 assert.equal($('confirmDifferenceTitle').textContent,'검수를 완료할까요?');
 $('confirmDifferenceAccept').onclick();
 assert.equal(calls.at(-1),'matched');
 ctx.language='en';
 mode='report';
 api.updateConfirmButton();
 api.openInspectionConfirm(mode);
 assert.equal($('confirmInspection').textContent,'Confirm physical count');
 assert.equal($('confirmDifferenceAccept').textContent,'Confirm physical count');
 assert.match($('confirmDifferenceTitle').textContent,/discrepancies remain open/);
});
