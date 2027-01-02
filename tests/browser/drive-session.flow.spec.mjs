import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {createDriveSessionRouter} from '../../server/drive-session.mjs';
import { clickReceiptAction, enterScan, leaveFinishedLauncher, returnsInspection } from './beam-fixture.mjs';
const enabled=process.env.BEAM_DRIVE_SESSION==='1';
const origin='https://beam-session.example.test',prefix='/integrations/google-drive/';

for(const language of ['ko','en'])test(`closing Google sign-in keeps the hosted connection and discloses the write hold (${language})`,async({context,page})=>{
 test.skip(!enabled,'requires the Drive session build');
 await context.addInitScript(({language,origin})=>{if(location.origin===origin)localStorage.setItem('returns-app-language',language);},{language,origin});
 const english=language==='en';
 const saved=[],popups=[];
 const routeApi=createDriveSessionRouter({origin,clientId:'123-example.apps.googleusercontent.com',clientSecret:'fake-secret',
  stateSecret:Buffer.alloc(32,42).toString('base64url'),
  request:async url=>new URL(url).pathname.endsWith('/about')?Response.json({user:{permissionId:'test-account'}}):
   Response.json({access_token:'server-only',token_type:'Bearer',expires_in:900,scope:'https://www.googleapis.com/auth/drive.file'}),
  writerFor:()=>async ({packet})=>{if(packet)saved.push(packet);return {id:saved.length?'DEMO-FILE':null,appended:!!packet};}});
 page.on('popup',popup=>popups.push(popup));
 await context.route('https://accounts.google.com/**',async r=>{
  const u=new URL(r.request().url()),callback=new URL(u.searchParams.get('redirect_uri'));
  callback.searchParams.set('state',u.searchParams.get('state'));callback.searchParams.set('code','synthetic-code');
  await r.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(callback.href)+')</script>'});
 });
 await context.route(origin+'/**',async r=>{
  const req=r.request(),u=new URL(req.url());
  if(u.pathname.startsWith(prefix)){
   const headers=await req.allHeaders();
   if(req.method()==='POST')headers.origin=origin;
   const response=await routeApi(new Request(u,{method:req.method(),headers,...(req.method()==='POST'?{body:req.postData()}:{} )}));
   const output=Object.fromEntries(response.headers);
   delete output['set-cookie'];
   for(const cookie of response.headers.getSetCookie()){
    const [entry]=cookie.split(';'),parts=entry.split('='),expires=Number(cookie.match(/Max-Age=(\d+)/)?.[1]);
    await context.addCookies([{name:parts[0],value:parts[1],domain:u.hostname,path:'/',secure:true,httpOnly:true,expires:Math.floor(Date.now()/1000)+expires,sameSite:cookie.includes('SameSite=Strict')?'Strict':'Lax'}]);
   }
   if(response.status===303)return r.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(output.location)+')</script>'});
   return r.fulfill({status:response.status,headers:output,body:Buffer.from(await response.arrayBuffer())});
  }
  const name=u.pathname.slice(1)||'index.html';
  const type={html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',webp:'image/webp',svg:'image/svg+xml'}[name.split('.').at(-1)];
  try{return r.fulfill({body:await readFile(new URL('../../dist/'+name,import.meta.url)),contentType:type});}catch{return r.fulfill({status:404});}
 });
 await page.goto(origin);
 await returnsInspection(page,{singleOrder:true});
 const settings=async()=>{await page.locator('#fileMenuButton').click();await page.locator('#dataLauncher').click();};
 await settings();await page.locator('#beamDriveExport').click();
 const hold=english?'Automatic Drive writes are on hold. New inspection completions stay queued in this browser.':'Drive 자동 쓰기는 보류 중이에요. 새 검수 완료 기록은 이 브라우저의 대기열에 남아요.';
 await expect(page.locator('#beamDriveSetupStatus')).toContainText(english?'through its server':'Beam 서버를 거쳐');
 await expect(page.locator('#beamDriveSetupStatus')).toContainText(hold);
 await page.locator('#beamDriveConnect').click();
 await expect(page.locator('#beamDriveExport')).toHaveAttribute('aria-label',english?'Google Drive settings':'Google Drive 설정');
 await expect.poll(()=>popups.length).toBe(1);
 await expect.poll(()=>popups[0].isClosed()).toBe(true,{timeout:10000});
 await expect(page.locator('#beamDriveExportStatus')).toHaveText(hold);
 await expect(page.locator('#beamCloudGoogleSync')).toBeHidden();
 await page.locator('#dataClose').click();
 for(let i=0;i<3;i++)await enterScan(page.locator('#barcode'),'0012345678901');
 await clickReceiptAction(page,'#confirmInspection');
 await page.locator('#confirmDifferenceAccept').click();
 await expect.poll(()=>saved.length).toBe(1);
 await leaveFinishedLauncher(page);
 await clickReceiptAction(page,'#returnRecheck');
 await expect(page.locator('#returnCorrectionNotice')).toContainText(english?'Drive-connected work':'Drive에 연결된 작업');
 await expect(page.locator('#returnRecheckStart')).toBeHidden();
 await expect(page.locator('#returnRecountStart')).toBeHidden();
 await page.locator('#returnRecheckClose').click();
 expect(saved).toHaveLength(1);
 await settings();
 const stamp=page.locator('#beamCloudGoogleSync');await expect(stamp).toBeVisible();
 const last=await stamp.getAttribute('datetime');
 await page.locator('#beamDriveExport').click();
 await page.locator('#beamDriveProceed').click();
 await expect(page.locator('#beamDriveSyncNote')).toHaveText(english?'Verified saved history in Drive.':'Drive에서 저장된 이력을 확인했어요.');
 await expect(stamp).toHaveAttribute('datetime',last);
});
