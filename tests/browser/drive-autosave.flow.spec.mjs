import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {chooseCarton, chooseOutboundCarton, enterScan, loadCartons, returnsInspection} from './beam-fixture.mjs';

const app='https://beam.example.test',drive='https://drive.example.test',api='https://www.googleapis.com/upload/drive/v3/files';
const fixture = (dir,file)=>readFile(new URL('../../'+dir+'/'+file,import.meta.url));

test('configured auto-save sends new completions only, through a separate Google window',async({page,context})=>{
 const uploads=[],connections=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route(app+'/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const file=path==='/'?'index.html':path.slice(1);
  if(!/^[a-z0-9_/-]+\.[a-z0-9]+$/i.test(file))return route.abort();
  let body;try{body=await fixture('dist',file);}catch{return route.fulfill({status:404});}
  const contentType=({html:'text/html',js:'text/javascript',woff2:'font/woff2',css:'text/css',webp:'image/webp'})[file.split('.').at(-1)];
  if(file==='index.html')body=body.toString().replace('data-export-origin=""','data-export-origin="'+drive+'" data-autosave="1"');
  await route.fulfill({contentType,body});
 });
 await context.route(drive+'/**',async route=>{
  const file=new URL(route.request().url()).pathname.slice(1)||'index.html';
  if(!['index.html','core.mjs','autosave.mjs','export.mjs','export.css'].includes(file))return route.abort();
  let body=await fixture('drive-export',file);
  const contentType=file.endsWith('.mjs')?'text/javascript':file.endsWith('.css')?'text/css':'text/html';
  if(file==='index.html')body=body.toString().replace('<body ', '<body data-autosave="1" ')
   .replace('data-app-origin=""','data-app-origin="'+app+'"').replace('data-oauth-client-id=""','data-oauth-client-id="12345-example.apps.googleusercontent.com"');
  await route.fulfill({contentType,body});
 });
 await context.route('https://accounts.google.com/gsi/client',route=>{
  connections.push(new URL(route.request().frame().url()).origin);
  return route.fulfill({contentType:'text/javascript',body:"google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:config=>({requestAccessToken:()=>config.callback({access_token:'synthetic',expires_in:3600})})}}};"});
 });
 await context.route(api+'?*',async route=>{
  const headers={'access-control-allow-origin':drive,'access-control-allow-headers':'authorization, content-type'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
  const body=route.request().postData(),text=body.split('Content-Type: application/json\r\n\r\n')[1].split('\r\n--')[0];
  uploads.push({log:JSON.parse(text),origin:route.request().headers().origin});
  await route.fulfill({status:200,headers,json:{id:'SYNTHETIC-'+uploads.length}});
 });
 const settings=async()=>{
  await page.locator('#fileMenuButton').click();
  await page.locator('#beamDriveExport').click();
 };
 const finishReturns=async()=>{
  for(let i=0;i<3;i++)await enterScan(page.locator('#barcode'),'0012345678901');
  await page.locator('#confirmInspection').click();
 };
 await page.goto(app);
 await returnsInspection(page,{singleOrder:true});
 await settings();
 const [popup]=await Promise.all([page.waitForEvent('popup'),page.locator('#beamDriveAutosave').click()]);
 popup.on('pageerror',e=>errors.push(e.message));
 await expect(popup.locator('#authorize')).toBeEnabled();
 await expect(popup.locator('#status')).toContainText('내 드라이브 최상위');
 expect(uploads).toEqual([]);
 await popup.locator('#authorize').click();
 await expect(page.locator('#beamDriveAutosave')).toHaveAttribute('aria-checked','true');
 await finishReturns();
 await expect.poll(()=>uploads.length).toBe(1);
 await expect(page.locator('#beamDriveResult')).toHaveAttribute('href','https://drive.google.com/open?id=SYNTHETIC-1');
 expect(uploads[0]).toMatchObject({origin:drive,log:{workflow:'return',order:'TEST-1',outcome:'matched',scans:Array(3).fill({code:'0012345678901',quantity:1,unit:'each'})}});
 expect(JSON.stringify(uploads[0])).not.toContain('Fictional store');
 await page.locator('#beamHomeBack').click();
 await loadCartons(page,'Outbound');
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 for(let i=0;i<3;i++)await enterScan(page.locator('#cartonScan'),'0001234567890');
 expect(uploads).toHaveLength(1);
 await page.locator('#cartonFinish').click();
 await expect.poll(()=>uploads.length).toBe(2);
 expect(uploads[1].log).toMatchObject({workflow:'outbound',order:'OUT-1',carton:'BOX-1',outcome:'matched'});
 await page.locator('#beamHomeBack').click();
 await loadCartons(page,'Inventory');
 await chooseCarton(page,'BOX-1');
 for(let i=0;i<3;i++)await enterScan(page.locator('#cartonScan'),'0001234567890');
 await page.locator('#cartonFinish').click();
 await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
 await expect.poll(()=>uploads.length).toBe(3);
 expect(uploads[2].log).toMatchObject({workflow:'inventory',carton:'BOX-1',outcome:'matched'});
 await settings();
 await page.locator('#beamDriveAutosave').click();
 await expect(page.locator('#beamDriveAutosave')).toHaveAttribute('aria-checked','false');
 await expect(page.locator('#beamDriveAutosaveState')).toHaveText('OFF');
 if(!popup.isClosed())await expect.poll(async()=>popup.isClosed()||await popup.locator('#status').textContent().then(t=>t.includes('자동 저장을 껐어요.')).catch(()=>popup.isClosed())).toBe(true);
 expect(uploads).toHaveLength(3);
 expect(connections).toEqual([drive]);
 expect(errors).toEqual([]);
});
