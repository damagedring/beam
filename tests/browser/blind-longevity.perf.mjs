import { expect } from '@playwright/test';
import {clickReceiptAction, test } from './beam-fixture.mjs';

const products=30,grades=5,perGrade=120,store='Fictional intake store',waybill='000123450000000001';
const code=i=>'WORKLOAD-'+String(i).padStart(3,'0');

test('one 600-unit blind count stays exact while 42 completed waybills are retained',async({beam:page},info)=>{
 test.setTimeout(60_000);
 const raw=[{receipt:'SYN',seller:store,returnTracking:'1111-2222-3333',barcode:code(0),sku:'SKU-0',name:'Product 0',qty:1}];
 const sku=Array.from({length:products},(_,i)=>({sku:'SKU-'+i,barcode:code(i),name:'Product '+i}));
 await page.locator('#backup').setInputFiles({name:'blind-workload.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku,loc:[]},scans:[]}))});
 await expect(page.locator('#beamQuery')).toBeVisible();
 await page.evaluate(async({store})=>{
  localStorage.setItem('beam.scanSound','off');
  const load=path=>import(new URL(path,document.baseURI));
  const {createPhysicalCountStore,scopedPhysicalCountKey}=await load('features/returns/physical-count-store.js');
  const repository=createPhysicalCountStore();
  for(let i=0;i<42;i++){
   const waybill='000123460000000'+String(i).padStart(3,'0'),at=new Date().toISOString();
   await repository.save({key:scopedPhysicalCountKey(waybill),waybill,store,finishedAt:at,
    events:[{id:'previous-'+i,code:'WORKLOAD-000',sku:'SKU-0',grade:'PAST',qty:1,at}]},null);
  }
 },{store});
 await page.locator('#physicalReturnsLaunch').click();
 await page.locator('#physicalReturnsChoose').click();
 await page.locator('#physicalStore').fill(store);
 await page.getByRole('button',{name:store,exact:true}).click();
 await page.locator('#physicalWaybill').fill(waybill);
 await page.locator('#physicalWaybillForm').getByRole('button',{name:'검수 시작',exact:true}).click();
 await expect(page.locator('#physicalActive')).toBeVisible();
 await page.evaluate(()=>{
  const metrics=window.blindMetrics={longTasks:[],commits:[]};
  const observer=new PerformanceObserver(list=>{for(const e of list.getEntries())metrics.longTasks.push(e.duration);});
  observer.observe({type:'longtask'});
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,...args){
   const request=put.call(this,value,...args);
   if(value?.kind==='physical-return-count'&&value.events.length)
    this.transaction.addEventListener('complete',()=>{
     metrics.commits.push({units:value.events.length,at:performance.now()});
    },{once:true});
   return request;
  };
 });
 const windows=[];
 for(let grade=0;grade<grades;grade++){
  const gradeCode='G-'+grade;
  await page.locator('#physicalAddGrade').click();
  await page.locator('#physicalCondition').selectOption(grade?'NON_SELLABLE':'SELLABLE');
  await page.locator('#physicalGrade').fill(gradeCode);
  await page.locator('#physicalGradeForm button').click();
  await expect(page.locator('#physicalSheets [aria-pressed=true]')).toContainText(gradeCode);
  const measured=await page.evaluate(async({values})=>{
   const field=document.getElementById('physicalScan'),delays=[];
   const start=performance.now();
   for(const value of values){
    const began=performance.now();
    field.value=value;field.form.requestSubmit();
    delays.push(performance.now()-began);
    await new Promise(resolve=>setTimeout(resolve,14));
   }
   const sorted=delays.sort((a,b)=>a-b);
   return {start,after:performance.now(),p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};
  },{values:Array.from({length:perGrade},(_,i)=>code(i%products))});
  windows.push(measured);
  console.log('Blind longevity grade',grade+1,JSON.stringify(measured));
  await expect.poll(()=>page.evaluate(()=>window.blindMetrics.commits.at(-1)?.units||0)).toBe((grade+1)*perGrade);
  await expect(page.locator('#physicalRetry')).toBeHidden();
  await expect(page.locator('#physicalNotice')).not.toContainText('기록하지 않았어요');
 }
 await clickReceiptAction(page,'#physicalFinish');
 // Current inspection completion opens the contextual launcher, not the retired
 // physical chooser. Require its exact completed quantity before reading storage.
 await expect(page.locator('#beamCommandCompletion')).toBeVisible();
 await expect(page.locator('#beamCommandFinishedResult')).toContainText('600 EA');
 const timing=await page.evaluate(()=>window.blindMetrics);
 await page.reload();
 const actual=await page.evaluate(async({waybill,store})=>{
  const {createPhysicalCountStore,scopedPhysicalCountKey}=await import(new URL('features/returns/physical-count-store.js',document.baseURI));
  const repository=createPhysicalCountStore(),record=await repository.read(scopedPhysicalCountKey(waybill));
  const history=await repository.page({limit:10,matches:e=>e.store===store});
  return {finished:!!record.finishedAt,distinct:new Set(record.events.map(e=>e.id)).size,
   evidence:record.events.map(e=>[e.code,e.sku,e.grade,e.qty]),olderPage:!!history.next};
 },{waybill,store});
 const expected=Array.from({length:grades*perGrade},(_,i)=>[code(i%products),'SKU-'+(i%products),'G-'+Math.floor(i/perGrade),1]);
 expect(actual).toEqual({finished:true,distinct:600,evidence:expected,olderPage:true});
 const report={products,grades,units:600,priorCompleted:42,windows,commits:timing.commits.length,
  maxTask:Math.max(0,...timing.longTasks),lastUnits:timing.commits.at(-1)?.units};
 console.log(JSON.stringify(report));
 await info.attach('blind-longevity.json',{body:JSON.stringify(report),contentType:'application/json'});
});
