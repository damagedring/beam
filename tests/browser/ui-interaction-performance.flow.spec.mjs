import {expect} from '@playwright/test';
import {chooseOutboundCarton,enterScan,loadCartons,loadReturnsFixture,openReturnsFixtureOrder,returnsInspection,test} from './beam-fixture.mjs';

import {cartonEvidenceWorkbook} from '../fixtures/carton-evidence-workbook.mjs';

// Deterministic work counters rather than flaky wall-clock budgets. Measure actual
// entry points with the same nodes the operator sees, on the shipped app.
test('launcher typing retains the mode label and empty receipt surfaces',async({beam:page})=>{
 const result=await page.evaluate(async()=>{
  const label=document.querySelector('#beamCommandSelection'),input=document.querySelector('#beamCommandValue');
  const match=document.querySelector('#beamCommandMatches'),cartons=document.querySelector('#beamCommandCartons');
  const original=label.firstElementChild;
  const observer=new MutationObserver(()=>{});for(const node of [label,match,cartons])observer.observe(node,{childList:true,subtree:true});
  const start=performance.now();for(let i=0;i<60;i++){input.value='Synthetic '+i;input.dispatchEvent(new InputEvent('input',{bubbles:true}));}
  const elapsed=performance.now()-start,mutations=observer.takeRecords().length;observer.disconnect();
  return {retained:original===label.firstElementChild,mutations,elapsed};
 });
 console.log('launcher typing',result);expect(result.retained).toBe(true);expect(result.mutations).toBe(0);
});

test('table range navigation does not recreate visible virtual rows',async({beam:page})=>{
 await returnsInspection(page,{singleOrder:true});for(let i=0;i<3;i++)await enterScan(page.locator('#barcode'),'0012345678901');
 await page.locator('.inspection-table-toggle:visible').click();
 const panel=page.locator('#beamTerminalSourceTable'),grid=panel.locator('[role=grid]');
 await expect(grid).not.toHaveAttribute('aria-busy','true');
 await expect(panel.locator('[data-row="0"][data-col="0"]')).toBeVisible();
 await panel.locator('[data-row="0"][data-col="0"]').click();
 const result=await grid.evaluate(grid=>{
  const body=grid.querySelector('.inspection-table-body'),first=body.querySelector('.inspection-table-row');
  const observer=new MutationObserver(()=>{});observer.observe(body,{childList:true,subtree:true});
  const start=performance.now();for(let i=0;i<40;i++)grid.dispatchEvent(new KeyboardEvent('keydown',{key:i%2?'ArrowLeft':'ArrowRight',bubbles:true,cancelable:true}));
  const elapsed=performance.now()-start,records=observer.takeRecords();observer.disconnect();
  const replaced=records.flatMap(r=>[...r.removedNodes]).filter(n=>n.nodeType===1&&n.classList.contains('inspection-table-row')).length;
  return {elapsed,replaced,retained:first===body.querySelector('.inspection-table-row'),active:grid.getAttribute('aria-activedescendant')};
 });
 console.log('source table selection',result);expect(result.replaced).toBe(0);expect(result.retained).toBe(true);expect(result.active).toMatch(/-cell-0-0$/);
 await expect(panel.locator('[data-row="0"][data-col="0"]')).toHaveAttribute('data-selected','');
 await expect(page.locator('#returnInspectionCount')).toContainText('3 / 3');
});

test('carton scan patches the changed comparison row, not the whole result page',async({beam:page})=>{
 const extra=Array.from({length:19},(_,i)=>['EVIDENCE-ORDER','CARTON-1',String(1000000000000+i),'TEST-'+i,'Synthetic item '+i,10,'EACH',1,'']);
 await loadCartons(page,'Outbound',cartonEvidenceWorkbook({pack:4,quantity:10,count:1,additionalRows:extra}));
 await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-1');
 const body=page.locator('#cartonRows');await expect(body.locator('tr')).toHaveCount(20);
 await body.evaluate(body=>{const captured=[];const observer=new MutationObserver(records=>captured.push(...records));observer.observe(body,{childList:true});window.__perfRows={observer,captured,unaltered:[...body.children].find(row=>row.textContent.includes('TEST-18'))};});
 await enterScan(page.locator('#cartonScan'),'0001234567890');
 await expect(page.locator('#cartonInspectionCount')).toContainText('1 / 200');
 const result=await body.evaluate(body=>{const {observer,captured,unaltered}=window.__perfRows;const records=[...captured,...observer.takeRecords()];observer.disconnect();delete window.__perfRows;
  return {size:body.children.length,retained:unaltered.isConnected,replaced:records.flatMap(r=>[...r.removedNodes]).filter(n=>n.nodeName==='TR').length};});
 console.log('carton comparison',result);expect(result.size).toBe(20);expect(result.retained).toBe(true);expect(result.replaced).toBeLessThanOrEqual(1);
});

test('receipt motion paints the latest pointer sample once and settles synchronously',async({beam:page})=>{
 const result=await page.evaluate(async()=>{
  const {latestFramePaint,placeFolderOnRibbon}=await import(new URL('components/folder-reel/view.js',document.baseURI));
  const node=document.createElement('div');document.body.append(node);
  const samples=[];const render=latestFramePaint(window,value=>{samples.push(value);placeFolderOnRibbon(node,0,value);});
  for(let i=0;i<60;i++)render.queue(i/100);
  await new Promise(requestAnimationFrame);const first=[...samples];
  render.queue(.61);render.queue(.62);render.flush(0);await new Promise(requestAnimationFrame);
  const observer=new MutationObserver(()=>{});observer.observe(node,{attributes:true,attributeFilter:['style']});
  for(let i=0;i<60;i++)placeFolderOnRibbon(node,0,0);
  const duplicateWrites=observer.takeRecords().length;observer.disconnect();node.remove();
  return {first,samples,duplicateWrites};
 });
 expect(result.first).toEqual([.59]);expect(result.samples).toEqual([.59,0]);expect(result.duplicateWrites).toBe(0);
});

test('scan sequence keeps one resize observer and the same Last Scanned ordinal',async({beam:page})=>{
 await page.addInitScript(()=>{
  const Native=window.ResizeObserver;const observers=new Set();window.__ledgerObservers=observers;
  window.ResizeObserver=class extends Native{
   observe(node,...rest){if(node.closest?.('#scanActivity'))observers.add(this);return super.observe(node,...rest);}
  };
 });
 await page.reload();await returnsInspection(page,{singleOrder:true});
 const scan=page.locator('#barcode');await enterScan(scan,'0012345678901');
 const ordinal=page.locator('#lastScanned .last-scanned-ordinal');await expect(ordinal).toHaveText('#1');
 await ordinal.evaluate(node=>node.dataset.retained='ordinal');
 await enterScan(scan,'0012345678901');await enterScan(scan,'0012345678901');
 await expect(ordinal).toHaveText('#3');await expect(ordinal).toHaveAttribute('data-retained','ordinal');
 await expect(page.locator('#scanActivity [data-sequence-row]')).toHaveCount(3);
 expect(await page.evaluate(()=>window.__ledgerObservers.size)).toBe(1);
});


test('open Returns comparison keeps unaffected product rows mounted',async({beam:page})=>{
 const raw=Array.from({length:20},(_,i)=>({receipt:'ASN-1',returnTracking:'1111-2222-3333',seller:'Synthetic Store',barcode:String(1000000000000+i),sku:'SKU-'+i,name:'Synthetic '+String(i).padStart(2,'0'),qty:10}));
 await page.locator('#backup').setInputFiles({name:'synthetic-comparison.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku:[],loc:[]},scans:[]}))});
 await openReturnsFixtureOrder(page);await page.locator('#activeOrderInfo').click();
 const body=page.locator('#rows');await expect(body.locator('tr')).toHaveCount(20);
 await body.evaluate(body=>{window.__retainedReturnRow=[...body.children].find(row=>row.textContent.includes('SKU-19'));});
 await enterScan(page.locator('#barcode'),raw[0].barcode);
 await expect(page.locator('#returnInspectionCount')).toContainText('1 / 200');
 await expect(body.locator('tr')).toHaveCount(20);
 expect(await body.evaluate(body=>window.__retainedReturnRow.parentElement===body)).toBe(true);
});

test('Blind Returns retains recent scan rows while appending a real new scan',async({beam:page})=>{
 await loadReturnsFixture(page);await page.locator('#physicalReturnsLaunch').click();await page.locator('#physicalReturnsChoose').click();
 await page.locator('#physicalStore').fill('가상 거래처');await page.getByRole('button',{name:'가상 거래처',exact:true}).click();
 await page.locator('#physicalWaybill').fill('00001234567890');await page.locator('#physicalWaybillForm button[type=submit]').click();
 const scan=page.locator('#physicalScan'),rows=page.locator('#physicalRecent tr');
 await enterScan(scan,'0012345678901');await expect(rows).toHaveCount(1);await rows.first().evaluate(row=>row.dataset.retained='first');
 await enterScan(scan,'0012345678901');await expect(rows).toHaveCount(2);await expect(rows.first()).toHaveAttribute('data-retained','first');
 await expect(page.locator('#physicalTotal')).toHaveText('실물 2개');
});
