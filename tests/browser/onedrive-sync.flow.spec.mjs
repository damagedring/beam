import {leaveFinishedLauncher} from './beam-fixture.mjs';
import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import { goBeamHome, clickReceiptAction, chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, returnsInspection } from './beam-fixture.mjs';

const app='https://beam.example.test',one='https://one.example.test';
const graph='https://graph.microsoft.com/v1.0',storage='https://sample.files.1drv.com/fixture';
const fixture=(where,file)=>readFile(new URL('../../'+where+'/'+file,import.meta.url));

test('private OneDrive setup and one file across multiple completed workflows',async({page,context})=>{
 const puts=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route(app+'/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const file=path==='/'?'index.html':path.slice(1);
  if(!/^[a-z0-9_/-]+\.[a-z0-9]+$/i.test(file))return route.abort();
  let body;try{body=await fixture('dist',file);}catch{return route.fulfill({status:404});}
  const contentType=({html:'text/html',js:'text/javascript',woff2:'font/woff2',css:'text/css',webp:'image/webp'})[file.split('.').at(-1)];
  if(file==='index.html')body=body.toString().replace('data-one-drive-origin=""','data-one-drive-origin="'+one+'" data-autosave="1"');
  await route.fulfill({contentType,body});
 });
 await context.route(one+'/**',async route=>{
  const file=new URL(route.request().url()).pathname.slice(1)||'index.html';
  if(file==='msal-browser.mjs')return route.fulfill({contentType:'text/javascript',body:`export class PublicClientApplication{
    async initialize(){}
    async acquireTokenPopup({scopes}){return {scopes,account:{username:'test@example.test',homeAccountId:'SYN-ACCOUNT'},accessToken:'synthetic-token',expiresOn:new Date(Date.now()+3600000)};}
   }`});
  if(!['index.html','core.mjs','history.mjs','export.mjs','export.css'].includes(file))return route.abort();
  let body=await fixture('onedrive-export',file);
  const contentType=file.endsWith('.mjs')?'text/javascript':file.endsWith('.css')?'text/css':'text/html';
  if(file==='index.html')body=body.toString().replace('<body ','<body data-autosave="1" ')
    .replace('data-app-origin=""','data-app-origin="'+app+'"')
    .replace('data-client-id=""','data-client-id="11111111-2222-3333-4444-555555555555"')
    .replace('data-kind=""','data-kind="personal"')
    .replace('https://graph.microsoft.com;','https://graph.microsoft.com https://*.files.1drv.com;');
  await route.fulfill({contentType,body});
 });
 let history=null,version=0,conflict=false;
 const parentReference={driveId:'SYN-DRIVE',id:'SYN-FOLDER'};
 const content=()=>JSON.stringify(history);
 const item=()=>({id:'SYN-HISTORY',name:'Beam-inspection-history.json',file:{},size:Buffer.byteLength(content()),eTag:'"rev-'+version+'"',parentReference,'@microsoft.graph.downloadUrl':storage});
 await context.route(storage,route=>{
  expect(route.request().headers().authorization).toBeUndefined();
  return route.fulfill({headers:{'access-control-allow-origin':one},body:content()});
 });
 await context.route(graph+'/**',async route=>{
  const headers={'access-control-allow-origin':one,'access-control-allow-headers':'authorization, content-type, if-match','access-control-allow-methods':'GET, PUT, OPTIONS'};
  const result=(json,status=200)=>route.fulfill({status,headers,json}),req=route.request();
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  expect(req.headers().authorization).toBe('Bearer synthetic-token');
  if(req.url().includes('/special/approot?'))return result({id:'SYN-FOLDER',name:'Beam',folder:{},parentReference});
  if(req.method()==='GET')return history?result(item()):result({},404);
  const method=history?'update':'create';
  if(history)expect(req.headers()['if-match']).toBe(item().eTag);
  if(conflict){conflict=false;return result({},412);}
  history=req.postDataJSON();version++;
  puts.push({url:req.url(),method,origin:req.headers().origin});
  return result(item(),method==='create'?201:200);
 });
 const settings=async()=>{await page.locator('#fileMenuButton').click();await page.locator('#dataLauncher').click();await page.locator('#beamOneDriveExport').click();};
 await page.goto(app);
 await returnsInspection(page,{singleOrder:true});
 await settings();
 const [popup]=await Promise.all([page.waitForEvent('popup'),page.locator('#beamOneDriveConnect').click()]);
 popup.on('pageerror',e=>errors.push(e.message));
 await popup.locator('#authorize').click();
 await expect(popup.locator('#status')).toContainText('접근 허용 완료');
 expect(puts).toEqual([]);
 await popup.locator('#save').click();
 await expect(page.locator('#beamOneDriveConnection')).toHaveText('접근 허용 완료');
 await expect(page.locator('#beamOneDriveAuto')).toHaveAttribute('aria-checked','true');
 await page.locator('#beamOneDriveDismiss').click();
 await expect(page.locator('#beamCloudOneDriveSync')).toBeHidden();
 await page.locator('#dataClose').click();
 for(let i=0;i<3;i++)await enterScan(page.locator('#barcode'),'0012345678901');
 await clickReceiptAction(page,'#confirmInspection');
 await page.locator('#confirmDifferenceAccept').click();
 await expect.poll(()=>puts.length).toBe(1);
 expect(history.inspections[0].log).toMatchObject({workflow:'return',order:'TEST-1',outcome:'matched'});
 expect(JSON.stringify(history)).not.toContain('Fictional store');
 await leaveFinishedLauncher(page);
 await goBeamHome(page);
 await loadCartons(page,'Outbound');
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 await settings();
 await page.locator('#beamOneDriveAuto').click();
 await expect(page.locator('#beamOneDriveAutoState')).toHaveText('OFF');
 await page.locator('#beamOneDriveDismiss').click();
 await page.locator('#dataClose').click();
 for(let i=0;i<3;i++)await enterScan(page.locator('#cartonScan'),'0001234567890');
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#beamCommandFinishedReceipt')).toContainText('BOX-1');
 await leaveFinishedLauncher(page);
 await settings();
 await expect(page.locator('#beamCloudOneDriveSync')).toHaveText(/^마지막 동기화 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
 await expect(page.locator('#beamOneDriveSyncStatus')).toHaveText('동기화 대기 중인 검수 이력이 있어요.');
 expect(puts.length).toBe(1);
 const previousSync=await page.locator('#beamCloudOneDriveSync').getAttribute('datetime');
 conflict=true;
 await page.locator('#beamOneDriveSyncNow').click();
 await expect(page.locator('#beamOneDriveSyncStatus')).toContainText('덮어쓰지 않았어요.');
 await expect(page.locator('#beamCloudOneDriveSync')).toHaveAttribute('datetime',previousSync);
 expect(puts).toHaveLength(1);
 await page.locator('#beamOneDriveSyncNow').click();
 await expect(page.locator('#beamOneDriveSyncStatus')).toHaveText('동기화 완료');
 expect(puts.length).toBe(2);
 expect(history.inspections[1].log).toMatchObject({workflow:'outbound',order:'OUT-1',carton:'BOX-1'});
 await page.locator('#beamOneDriveAuto').click();
 await page.locator('#beamOneDriveDismiss').click();
 await page.locator('#dataClose').click();
 await goBeamHome(page);
 await loadCartons(page,'Inventory');
 await chooseInventoryScope(page, 'LOC-1', 'BOX-1');
 for(let i=0;i<3;i++)await enterScan(page.locator('#cartonScan'),'0001234567890');
 await clickReceiptAction(page,'#cartonFinish');
 await expect.poll(()=>puts.length).toBe(3);
 expect(history.inspections.map(entry=>entry.log.workflow)).toEqual(['return','outbound','inventory']);
 expect(puts.map(x=>x.method)).toEqual(['create','update','update']);
 expect(puts.every(x=>x.origin===one)).toBe(true);
 await leaveFinishedLauncher(page,{receipt:'BOX-1'});
 await settings();
 await page.locator('#beamOneDriveConnect').click();
 await expect(page.locator('#beamOneDriveAuto')).toHaveAttribute('aria-checked','false');
 expect(puts.length).toBe(3);
 expect(errors).toEqual([]);
});
