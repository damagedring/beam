import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { cartonEvidenceWorkbook } from '../fixtures/carton-evidence-workbook.mjs';
import { goBeamHome, clickReceiptAction, closeScopeReceipt, chooseOutboundCarton, enterScan, leaveFinishedLauncher, loadCartons, test } from './beam-fixture.mjs';

const cartons=4, perCarton=300, units=6, pauseMs=12;
const isBaseline=process.env.BEAM_PERF_BASELINE==='1';
const appVersion=isBaseline?'0.16a':JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')).beamReleaseLabel;
const p95=values=>+[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1].toFixed(2);

test('paced Outbound evidence keeps only new action writes and reopens the original completed scope',async({beam:page},info)=>{
 await expect(page).toHaveTitle('Beam '+appVersion);
 const fixture=cartonEvidenceWorkbook({pack:units,quantity:perCarton*units,count:cartons});
 await loadCartons(page,'Outbound',fixture);
 await page.evaluate(()=>{
  const bytes=new TextEncoder(), writes={}, reads={}, stalls=[], phases=[];
  const summarize=key=>{
   try{return JSON.parse(key)[0];}catch{return 'other';}
  };
  const save=rows=>stalls.push(...rows.map(row=>({start:row.startTime,ms:row.duration})));
  const observer=new PerformanceObserver(list=>save(list.getEntries()));
  observer.observe({type:'longtask'});
  for(const name of ['put','add']){
   const operation=IDBObjectStore.prototype[name];
   IDBObjectStore.prototype[name]=function(value,...args){
    if(['beam-outbound-drafts','beam-inspection-completions'].includes(this.transaction.db.name)){
     const key=summarize(value.key);
     const total=writes[key]??={records:0,bytes:0};
     total.records++;
     total.bytes+=bytes.encode(JSON.stringify(value)).byteLength;
    }
    return operation.call(this,value,...args);
   };
  }
  const get=IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get=function(key,...args){
   if(this.transaction.db.name==='beam-inspection-completions'){
    const kind=summarize(key);reads[kind]=(reads[kind]||0)+1;
   }
   return get.call(this,key,...args);
  };
  window.beamEvidencePhase=name=>phases.push({name,at:performance.now()});
  window.beamEvidenceMetrics=()=>{
   save(observer.takeRecords());observer.disconnect();
   return {writes,reads,stalls:stalls.map(({start,ms})=>({ms,phase:phases.findLast(p=>p.at<=start)?.name||'setup'}))};
  };
 });
 const timings=[];
 for(let carton=1;carton<=cartons;carton++){
  if(carton===cartons)await page.clock.setFixedTime(new Date('2026-05-03T02:30:00Z'));
  await chooseOutboundCarton(page,'EVIDENCE-ORDER','CARTON-'+carton);
  const scan=page.locator('#cartonScan');
  await expect(scan).toBeEnabled();
  await page.locator('#cartonScanCase').click();
  await page.evaluate(()=>window.beamEvidencePhase('scan'));
  const durations=await page.evaluate(async({perCarton,pauseMs,units})=>{
   const field=document.querySelector('#cartonScan'), count=document.querySelector('#cartonCount');
   const samples=[];
   for(let i=1;i<=perCarton;i++){
    field.value='CASE-0006';
    const start=performance.now();
    field.form.requestSubmit();
    samples.push(performance.now()-start);
    if(!count.textContent.includes('정상 '+(i*units).toLocaleString('ko-KR')+' / 전체 예정'))throw Error('Incorrect applied FULL '+i);
    await new Promise(resolve=>setTimeout(resolve,pauseMs));
   }
   return samples;
  },{perCarton,pauseMs,units});
  timings.push(...durations);
  if(carton===cartons){
   await page.evaluate(()=>window.beamEvidencePhase('adjust-or-undo'));
   const history=page.locator('#cartonHistory');
   const edit=history.getByRole('button',{name:/박스당 수량 수정/}).last();
   for(const count of ['4','6']){
    await edit.click();
    const field=history.getByRole('textbox',{name:'박스당 수량'});
    await field.fill(count);await field.press('Enter');
   }
   await enterScan(scan,'CASE-0006');
   await page.locator('#cartonUndo').click();
  }
  await page.evaluate(()=>window.beamEvidencePhase('finish'));
  await clickReceiptAction(page,'#cartonFinish');
  await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
  if(isBaseline){
   await closeScopeReceipt(page,'outbound');
   await page.locator('#cartonBack').click();
  }else{
   await leaveFinishedLauncher(page,{next:true,receipt:'CARTON-'+carton});
   const next=page.getByRole('dialog',{name:'다음 박스'});
   await expect(next).toContainText('CARTON-'+carton);
   await next.getByRole('button',{name:'출고 검색으로'}).click();
   await expect(page.locator('#cartonQuery')).toBeVisible();
  }
 }
 // Age the earliest completion without altering the underlying retention.
 await page.clock.setFixedTime(new Date('2026-05-04T02:30:00Z'));
 await goBeamHome(page);
 await page.locator('#beamWorkFolder').press('Enter');
 const history=page.locator('#workFolderDialog');
 await history.getByRole('button',{name:/출고 · 재고 완료 기록/}).click();
 let actions=0;
 for(const carton of [4,1]){
  await page.evaluate(carton=>window.beamEvidencePhase('comparison-'+carton),carton);
  await history.getByRole('button',{name:new RegExp('CARTON-'+carton)}).click();
  await expect(history.getByText('예정 1800 · 실물 1800',{exact:true})).toBeVisible();
  if(!isBaseline){
   await page.evaluate(carton=>window.beamEvidencePhase('actions-'+carton),carton);
   await history.getByRole('button',{name:'작업 이력'}).click();
   await expect(history.locator('article')).toHaveCount(25);
   await history.getByRole('button',{name:'다음',exact:true}).click();
   await expect(history.locator('article strong').first()).toContainText('#26');
   if(carton===4){
    await history.getByRole('button',{name:'다음',exact:true}).click();
    await expect(history.locator('article strong').first()).toContainText('#51');
    const tail=await page.evaluate(async()=>{
      const mem=path=>import(new URL(path,document.baseURI));
      const {defaultInspectionWorkspace}=await mem('platform/inspection-completion-record.js');
      const {createInspectionHistory}=await mem('platform/inspection-history.js');
      const port=createInspectionHistory(defaultInspectionWorkspace);
      const entry=(await port.list()).find(item=>item.box==='CARTON-4');
      const record=await port.read(entry);
      return (await port.readActions(entry,record.evidence,12)).actions.map(a=>[a.sequence,a.kind]);
    });
    expect(tail).toEqual([[301,'adjust'],[302,'adjust'],[303,'scan'],[304,'undo']]);
   }
   actions+=carton===4?304:300;
  }
  await history.getByRole('button',{name:'뒤로',exact:true}).click();
 }
 const metrics=await page.evaluate(()=>window.beamEvidenceMetrics());
 const summary={appVersion,referenceRows:cartons,activeScans:perCarton,completedCartons:cartons,recorded:timings.length,
  cadenceMs:pauseMs,originalActionsOnTwoRecords:actions,p95First:p95(timings.slice(0,perCarton)),
  p95Last:p95(timings.slice(-perCarton)),maxStallMs:Math.max(0,...metrics.stalls.map(event=>event.ms)),...metrics};
 console.log(JSON.stringify(summary));
 await info.attach('outbound-evidence-timings.json',{body:JSON.stringify({...summary,timings}),contentType:'application/json'});
 expect(metrics.writes['outbound-draft'].records).toBeGreaterThan(cartons*3);
 expect(summary.p95First).toBeLessThan(18);
 expect(summary.p95Last).toBeLessThan(18);
 expect(summary.maxStallMs).toBeLessThan(300);
 expect(metrics.reads['inspection-record']).toBeGreaterThanOrEqual(2);
 if(!isBaseline){
  // Only the accepted scan and explicit corrections/undo append a draft row.
  expect(metrics.writes['outbound-actions'].records).toBe(cartons*perCarton+4);
  expect(metrics.writes['inspection-action-page'].records).toBe(49);
  expect(metrics.reads['inspection-action-page']).toBe(6);
 }
});
