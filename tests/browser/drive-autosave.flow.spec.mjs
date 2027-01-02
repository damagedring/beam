import {leaveFinishedLauncher} from './beam-fixture.mjs';
import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import { goBeamHome, clickReceiptAction, chooseOutboundCarton, enterScan, loadCartons, returnsInspection } from './beam-fixture.mjs';

const app='https://beam.example.test',drive='https://drive.example.test',api='https://www.googleapis.com/upload/drive/v3/files';
const fixture = (dir,file)=>readFile(new URL('../../'+dir+'/'+file,import.meta.url));

for(const shared of [false,true])test('inspection sync retains pending work and reads one history in '+(shared?'an explicitly chosen Shared drive folder':'My Drive'),async({page,context})=>{
 const uploads=[],connections=[],errors=[];let saved=null;
 const profile=await fixture('src/features/examples','cry-later-profile.json'), raw=await fixture('src/features/examples','cry-later-demo.xlsx');
 page.on('pageerror',e=>errors.push(e.message));
 const writer='a'.repeat(32);
 await context.addInitScript(({drive,writer})=>{if(location.origin===drive)localStorage.setItem('beam.history.writer.v1',writer);},{drive,writer});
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
  if(!['index.html','core.mjs','autosave.mjs','history.mjs','export.mjs','export.css'].includes(file))return route.abort();
  let body=await fixture('drive-export',file);
  const contentType=file.endsWith('.mjs')?'text/javascript':file.endsWith('.css')?'text/css':'text/html';
  if(file==='index.html')body=body.toString().replace('https://www.googleapis.com/upload/drive/v3/files;','https://www.googleapis.com/upload/drive/v3/files https://www.googleapis.com/upload/drive/v3/files/ https://www.googleapis.com/drive/v3/files https://www.googleapis.com/drive/v3/files/ https://www.googleapis.com/drive/v3/about;').replace('<body ', '<body data-autosave="1" ')
   .replace("https://accounts.google.com/gsi/client;","https://accounts.google.com/gsi/client https://apis.google.com;")
   .replace('data-picker-api-key=""','data-picker-api-key="PICKER_BROWSER_TEST_KEY_1234567890"').replace('data-picker-project=""','data-picker-project="123456789012"')
   .replace('data-app-origin=""','data-app-origin="'+app+'"').replace('data-oauth-client-id=""','data-oauth-client-id="12345-example.apps.googleusercontent.com"');
  await route.fulfill({contentType,body});
 });
 await context.route('https://accounts.google.com/gsi/client',route=>{
  connections.push(new URL(route.request().frame().url()).origin);
  return route.fulfill({contentType:'text/javascript',body:"google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:config=>({requestAccessToken:()=>config.callback({access_token:'synthetic',expires_in:3600})})}}};"});
 });
 await context.route('https://apis.google.com/js/api.js',route=>route.fulfill({contentType:'text/javascript',body:`
  gapi={load:(_,cfg)=>cfg.callback()};
  const p={};
  p.DocsView=class{constructor(source){this.source=source}setIncludeFolders(){return this}setSelectFolderEnabled(){return this}setMimeTypes(){return this}setMode(){return this}setOwnedByMe(){return this}setEnableDrives(){return this}};
  p.PickerBuilder=class{setAppId(){return this}setDeveloperKey(){return this}setOAuthToken(){return this}setOrigin(){return this}addView(view){this.source=view.source;return this}enableFeature(value){this.multi=value==='multi';return this}setMaxItems(value){this.max=value;return this}setCallback(fn){this.done=fn;return this}build(){return this}setVisible(on){
   if(!on)return;
   const ids=this.source==='docs'?(this.multi&&this.max===2?['REFERENCE-RAW','REFERENCE-PROFILE']:[]):['SHARED-FOLDER'];
   this.done({action:'picked',docs:ids.map(id=>({id}))});
  }};

  Object.assign(p,{Feature:{MULTISELECT_ENABLED:'multi'},Action:{PICKED:'picked',CANCEL:'cancel'},Response:{ACTION:'action',DOCUMENTS:'docs'},Document:{ID:'id'},ViewId:{FOLDERS:'folders',DOCS:'docs'},DocsViewMode:{LIST:'list'}});
  google.picker=p;
 `}));
 await context.route('https://www.googleapis.com/**',async route=>{
  const headers={'access-control-allow-origin':drive,'access-control-allow-headers':'authorization, content-type','access-control-allow-methods':'GET, POST, PATCH, OPTIONS'};
  const req=route.request(),url=new URL(req.url()),method=req.method();
  const result=(json,status=200)=>route.fulfill({status,headers,json});
  if(method==='OPTIONS')return route.fulfill({status:204,headers});
  if(url.pathname.endsWith('/REFERENCE-PROFILE')){
   if(url.searchParams.has('alt'))return route.fulfill({body:profile,headers:{...headers,'content-type':'application/json'}});
   return result({id:'REFERENCE-PROFILE',name:'Cry-Later-Profile.json',mimeType:'application/json',size:String(profile.length),trashed:false,capabilities:{canDownload:true}});
  }
  if(url.pathname.endsWith('/REFERENCE-RAW')){
   const mimeType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
   if(url.searchParams.has('alt'))return route.fulfill({body:raw,headers:{...headers,'content-type':mimeType}});
   return result({id:'REFERENCE-RAW',name:'Cry-Later-Demo.xlsx',mimeType,size:String(raw.length),trashed:false,capabilities:{canDownload:true}});
  }
  if(url.pathname.endsWith('/SHARED-FOLDER'))return result({id:'SHARED-FOLDER',mimeType:'application/vnd.google-apps.folder',name:'공유 검수',driveId:'TEAM-DRIVE',trashed:false,capabilities:{canAddChildren:true}});
  if(url.pathname.endsWith('/about'))return result({user:{permissionId:'ACCOUNT'}});
  if(url.pathname.endsWith('/root'))return result({},404);
  if(url.pathname.endsWith('/generateIds'))return result({ids:['SYNTHETIC-1']});
  if(url.pathname==='/drive/v3/files'){
   expect(url.searchParams.get('q')).toContain(shared?"'SHARED-FOLDER' in parents":"'root' in parents");
   if(shared)expect(url.searchParams.get('driveId')).toBe('TEAM-DRIVE');
   return result({files:saved?[saved.metadata]:[]});
  }
  if(url.pathname==='/drive/v3/files/SYNTHETIC-1')return result(url.searchParams.has('alt')?saved.body:saved.metadata);
  expect(url.origin+url.pathname).toBe(api+(method==='PATCH'?'/SYNTHETIC-1':''));
  const text=req.postData();
  const meta=JSON.parse(text.split('Content-Type: application/json; charset=UTF-8\r\n\r\n')[1].split('\r\n--')[0]);
  const body=JSON.parse(text.split('Content-Type: application/json\r\n\r\n')[1].split('\r\n--')[0]);
  saved={metadata:{...saved?.metadata,...meta,id:'SYNTHETIC-1',parents:meta.parents??saved?.metadata.parents??['ROOT'],trashed:false,size:String(JSON.stringify(body).length),capabilities:{canEdit:true}},body};
  uploads.push({method,body,origin:req.headers().origin});
  return result({id:'SYNTHETIC-1',parents:saved.metadata.parents});
 });
 const settings=async(open=true)=>{
  if(!await page.locator('#dataDialog').isVisible()){
   await page.locator('#fileMenuButton').click();
   await expect(page.locator('#fileMenuPanel #beamDriveExport')).toHaveCount(0);
   await page.locator('#dataLauncher').click();
  }
  await expect(page.locator('#beamCloudDriveSettings')).toBeVisible();
  if(open)await page.locator('#dataDialog #beamDriveExport').click();
 };
 const finishReturns=async()=>{
  for(let i=0;i<3;i++)await enterScan(page.locator('#barcode'),'0012345678901');
  await clickReceiptAction(page,'#confirmInspection');
  await page.locator('#confirmDifferenceAccept').click();
  await leaveFinishedLauncher(page);
 };
 await page.goto(app);
 await returnsInspection(page,{singleOrder:true});
 await settings(false);
 const [popup]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Google Drive 자동 동기화 켜기'}).click()]);
 popup.on('pageerror',e=>errors.push(e.message));
 if(!shared)await popup.setViewportSize({width:390,height:844});
 await expect(popup.getByRole('button',{name:'Beam으로 돌아가기'})).toBeHidden();
 await expect(popup.locator('#authorize')).toBeEnabled();
 await expect(popup.locator('#manual-description')).toContainText('Drive 자동 쓰기는 보류 중이에요. 새 검수 완료 기록은 Beam의 대기열에 남아요.');
 await expect(popup.locator('#status')).toContainText('기본 저장 위치: 내 드라이브');
 await expect(popup.locator('#history-name')).toBeHidden();
 if(shared){await popup.getByText('파일 이름과 위치 설정',{exact:true}).click();await popup.locator('#history-name').fill('검수 이력');}
 expect(uploads).toEqual([]);
 if(shared)await popup.locator('input[value=folder]').check();
 await popup.locator('#authorize').click();
 if(shared){
  await expect(popup.locator('#folder-name')).toHaveText('공유 검수');
  expect(uploads).toHaveLength(0);
  await popup.locator('#write-folder').click();
 }
 await expect(page.locator('#beamDriveAutosave')).toHaveAttribute('aria-checked','true');
 await expect(page.locator('#beamDriveExportStatus')).toContainText('새 검수 완료 기록은 이 브라우저의 대기열에 남아요.');
 await expect(popup.locator('#status')).toContainText('Drive 자동 쓰기는 보류 중이에요.');
 const back=popup.getByRole('button',{name:'Beam으로 돌아가기'});
 await expect(back).toBeVisible();
 await expect(popup.getByRole('button',{name:'Google 계정 선택하고 켜기'})).toBeHidden();
 await expect(popup.locator('#return-help')).toContainText('브라우저의 탭 버튼');
 expect(await popup.evaluate(()=>window.opener===null)).toBe(true);
 await back.click();
 expect(popup.isClosed()).toBe(false);
 expect(page.url()).toBe(app+'/');
 await expect(page.locator('#beamDriveAutosave')).toHaveAttribute('aria-checked','true');
 await expect(page.locator('#beamCloudGoogleSync')).toBeHidden();
 await expect(page.locator('#beamDriveLastSaved')).toBeHidden();
 await page.locator('#dataClose').click();
 await finishReturns();
 await clickReceiptAction(page,'#returnRecheck');
 await expect(page.locator('#returnCorrectionNotice')).toContainText('Drive에 연결된 작업');
 await expect(page.locator('#returnRecheckStart')).toBeHidden();
 await expect(page.locator('#returnRecountStart')).toBeHidden();
 await page.locator('#returnRecheckClose').click();
 await expect(page.locator('#beamDriveExportStatus')).toContainText('안전하게 만들 수 있는지 확인할 때까지');
 await expect(page.locator('#orderTabs .asn-tab-mark')).toHaveCount(1);
 expect(uploads).toHaveLength(0);
 const getPending=()=>page.evaluate(async()=>{
  const {createIndexedRecoveryStore}=await import(new URL('platform/indexed-recovery.js',document.baseURI));
  return createIndexedRecoveryStore(undefined,'beam-inspection-completions').transact('readonly',(records,finish)=>{
   const all=records.getAll();all.onsuccess=()=>finish(all.result.filter(row=>row.kind==='completion-delivery'));
  });
 });
 const [pending]=await getPending();
 expect(JSON.parse(pending.text)).toMatchObject({workflow:'return',order:'TEST-1',outcome:'matched',
  scans:Array(3).fill({code:'0012345678901',quantity:1,unit:'each'})});
 expect(pending.text).not.toContain('Fictional store');
 const history={format:'beam-inspection-history',version:1,inspections:[
  {id:pending.owner.revision.replaceAll('-',''),log:JSON.parse(pending.text)},
 ]};
 // Emulate a previously committed event whose acknowledgment did not arrive.
 saved={metadata:{id:'SYNTHETIC-1',name:shared?'검수 이력.json':'Beam-inspection-history.json',
  appProperties:{beamHistory:'v1',beamWriter:writer},parents:[shared?'SHARED-FOLDER':'ROOT'],
  mimeType:'application/json',trashed:false,size:String(Buffer.byteLength(JSON.stringify(history))),capabilities:{canEdit:true}},body:history};
 await settings();
 await page.locator('#beamDriveProceed').click();
 await expect(page.locator('#beamDriveSyncNote')).toHaveText('동기화 완료');
 await expect(page.locator('#beamDriveResult')).toHaveAttribute('href','https://drive.google.com/open?id=SYNTHETIC-1');
 await expect.poll(getPending).toHaveLength(0);
 const timestamp=page.locator('#beamCloudGoogleSync');
 await expect(timestamp).toHaveText(/^마지막 동기화 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
 const firstSync=await timestamp.getAttribute('datetime');
 await page.locator('#beamDriveProceed').click();
 await expect(page.locator('#beamDriveSyncNote')).toHaveText('Drive에서 저장된 이력을 확인했어요.');
 await expect(timestamp).toHaveAttribute('datetime',firstSync);
 await page.locator('#beamDriveDismiss').click();
 await page.locator('#dataClose').click();
 await goBeamHome(page);
 await loadCartons(page,'Outbound');
 await chooseOutboundCarton(page,'OUT-1','BOX-1');
 for(let i=0;i<3;i++)await enterScan(page.locator('#cartonScan'),'0001234567890');
 await clickReceiptAction(page,'#cartonFinish');
 await expect(page.locator('#cartonFeedback')).toHaveText('검수를 완료했어요.');
 await leaveFinishedLauncher(page);
 await settings();
 await expect(page.locator('#beamDriveSyncNote')).toContainText('갱신할 수 없어');
 await expect.poll(getPending).toHaveLength(1);
 expect(saved.body).toEqual(history);
 expect(uploads).toHaveLength(0);
 await page.locator('#beamDriveAutosave').click();
 await expect(page.locator('#beamDriveAutosave')).toHaveAttribute('aria-checked','false');
 await expect(page.locator('#beamDriveTarget')).toHaveText((shared?'공유 검수':'내 드라이브')+' / '+(shared?'검수 이력.json':'Beam-inspection-history.json'));
 if(!shared){
  await page.locator('#beamDriveDismiss').click();
  await page.locator('#beamDriveImport').click();
  await expect(popup.locator('#import-reference')).toBeVisible();
  await popup.locator('#import-reference').click();
  await page.getByRole('dialog',{name:'프로필 가져오기'}).getByRole('button',{name:'불러오기',exact:true}).click();
  await expect(page.locator('#beamRawAnnounce')).toHaveText(/기준 데이터 연결 완료|이전 기준 데이터를 사용해요|반품 유형이 확인되지 않은 오더는 검색에서 제외됐어요/);
  expect(uploads).toHaveLength(0);
  await settings(false);
  for(const kind of ['profile','raw']){
   const pair=page.locator('[data-reference-kind='+kind+']');
   await expect(pair).toHaveAttribute('data-origin','drive');
   await expect(pair.locator('.reference-origin')).toHaveText('Google Drive');
  }
  await page.locator('#dataClose').click();
  if(!await page.locator('#beamQuery').isVisible()){
   if(!await page.locator('#beamHome').isVisible())await goBeamHome(page);
   await page.locator('#beamCommandBrowse').click();
  }
  await enterScan(page.locator('#beamQuery'),'000-0018-718');
  await expect(page.locator('#barcode')).toBeEnabled();
  await expect(page.locator('#orderTabs [aria-current=true]')).toHaveCount(1);
  expect(uploads).toHaveLength(0);
  await settings();
 }
 await page.locator('#beamDriveConnect').click();
 await expect.poll(()=>popup.isClosed()).toBe(true);
 expect(uploads).toHaveLength(0);
 expect(connections).toEqual([drive]);
 expect(errors).toEqual([]);
});
