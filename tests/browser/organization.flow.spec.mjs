import {test,expect} from '@playwright/test';
import { clickReceiptAction, enterScan, returnsInspection } from './beam-fixture.mjs';

const enabled=process.env.BEAM_ORGANIZATION_MODE==='1';
const syntheticScope={id:'scope-a',site:'김포 센터',brand:'Cry Later',canManage:true,canWork:false};
const syntheticUser={id:'google-admin',email:'manager@example.test'};
const syntheticWorker={scopeId:'scope-a',memberId:'worker-a',email:'scanner@example.test',folderUrl:null};
const token='j'.repeat(43);
const detail=(role='owner')=>({
 id:'organization-a',name:'김포 팀',role,scopes:[{...syntheticScope,canManage:role!=='worker',canWork:role==='worker'}],
 workers:[{...syntheticWorker}],
});
async function settings(page){
 await page.getByRole('button',{name:'Settings'}).click();
 await page.getByRole('button',{name:'조직 모드'}).click();
 return page.getByRole('dialog',{name:'조직 모드'});
}

test('normal build hides organization settings and never contacts the organization endpoint',async({page})=>{
 test.skip(enabled,'default build coverage');
 const calls=[];
 page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/org'))calls.push(request.url());});
 await page.goto('./');
 await page.getByRole('button',{name:'Settings'}).click();
 await expect(page.getByRole('button',{name:'조직 모드'})).toHaveCount(0);
 await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content',/connect-src 'none'/);
 expect(calls).toEqual([]);
});

test('owner creates an organization and work scope, makes an invitation and links a worker folder',async({page})=>{
 test.skip(!enabled,'run after BEAM_ORGANIZATION_MODE=1 npm run build');
 await page.setViewportSize({width:390,height:844});
 const requests=[];
 let created=false,scopeAdded=false,sequence=[];
 const model=detail();
 await page.route('**/api/org**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname;
  const method=req.method(),body=method==='GET'?null:req.postDataJSON();
  requests.push({p,method,body});
  if(p==='/api/org/session')return route.fulfill({json:{user:syntheticUser}});
  if(p==='/api/orgs'&&method==='GET')return route.fulfill({json:created?[model]:[]});
  if(p==='/api/orgs'&&method==='POST'){
   expect(body).toEqual({name:'김포 팀'});created=true;sequence.push('create');return route.fulfill({json:model});
  }
  if(p.endsWith('/scopes')){
   expect(body).toEqual({site:'김포 센터',brand:'Cry Later'});scopeAdded=true;sequence.push('scope');return route.fulfill({json:syntheticScope});
  }
  if(p.endsWith('/invites')){
   expect(body).toEqual({scopeId:'scope-a',email:'new@example.test',role:'brand_admin'});
   sequence.push('invite');
   return route.fulfill({json:{token,expiresAt:Date.parse('2026-12-20T10:00:00Z')}});
  }
  if(p.endsWith('/folders')){
   expect(body).toEqual({scopeId:'scope-a',memberId:'worker-a',url:'https://drive.google.com/drive/folders/group_12'});
   sequence.push('folder');
   model.workers[0].folderUrl=body.url;
   return route.fulfill({json:body});
  }
  if(p==='/api/orgs/organization-a')return route.fulfill({json:scopeAdded?model:{...model,scopes:[],workers:[]}});
  return route.fulfill({status:500,json:{}});
 });
 await page.goto('./');
 const dialog=await settings(page);
 await expect(dialog.getByRole('button',{name:'조직 계정 로그아웃'})).toBeVisible();
 await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content',/connect-src 'self'/);
 await dialog.getByText('조직 만들기',{exact:true}).click();
 await dialog.getByLabel('조직 이름').fill('김포 팀');
 await dialog.getByRole('button',{name:'새 조직 만들기'}).click();
 await dialog.getByText('현장과 브랜드 추가',{exact:true}).click();
 await dialog.getByLabel('현장 이름').fill('김포 센터');
 await dialog.getByLabel('브랜드 이름').fill('Cry Later');
 await dialog.getByRole('button',{name:'작업 범위 추가'}).click();
 await expect(dialog.getByText('scanner@example.test',{exact:true})).toBeVisible();
 await expect(dialog.getByRole('button',{name:'이 범위에서 작업 시작'})).toHaveCount(0);
 await dialog.getByText('이 범위에 초대',{exact:true}).click();
 await dialog.getByLabel('초대할 Google 계정 이메일').fill('new@example.test');
 await dialog.getByLabel('역할',{exact:true}).selectOption('brand_admin');
 await expect(dialog.getByText('브랜드 전체 · Cry Later')).toBeVisible();
 await dialog.getByRole('button',{name:'초대 링크 만들기'}).click();
 await expect(dialog.getByLabel('초대 링크',{exact:true})).toHaveValue(new RegExp('/#orgInvite='+token+'$'));
 await dialog.getByText('검수 폴더 링크 지정',{exact:true}).click();
 const folder=dialog.getByLabel('Google Drive 검수 폴더 링크 · scanner@example.test',{exact:true});
 await folder.fill('https://other.example/drive/folders/group_12');
 await dialog.getByRole('button',{name:'검수 폴더 연결'}).click();
 await expect(dialog.getByText('Google Drive 폴더 공유 링크를 입력해 주세요.')).toBeVisible();
 await folder.fill('https://drive.google.com/drive/folders/group_12?usp=sharing');
 await dialog.getByRole('button',{name:'검수 폴더 연결'}).click();
 const link=dialog.getByRole('link',{name:'공유 드라이브 검수 폴더 열기 · scanner@example.test'});
 await expect(link).toHaveAttribute('href','https://drive.google.com/drive/folders/group_12');
 await expect(link).toHaveAttribute('rel',/noopener/);
 await expect(dialog.getByText(/Google Drive 권한은 바뀌지 않아요/)).toBeVisible();
 expect(sequence).toEqual(['create','scope','invite','folder']);
 expect(requests.map(r=>r.p)).not.toContain('/api/orgs/organization-a/history');
 await page.keyboard.press('Escape');
 await expect(dialog).toBeHidden();
 await expect(page.getByRole('button',{name:'Settings'})).toBeFocused();
});

test('an invited worker explicitly activates scope and sends only a summary from a real completion',async({page,baseURL})=>{
 test.skip(!enabled,'run after BEAM_ORGANIZATION_MODE=1 npm run build');
 const model=detail('worker'),history=[];
 let accepted=false;
 await page.route('**/api/org**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname;
  if(p==='/api/org/session')return route.fulfill({json:{user:{id:'synthetic-worker',email:'scanner@example.test'}}});
  if(p==='/api/org/invites/accept'){
   expect(req.postDataJSON()).toEqual({token});
   accepted=true;return route.fulfill({json:model});
  }
  if(p==='/api/orgs')return route.fulfill({json:accepted?[model]:[]});
  if(p==='/api/orgs/organization-a')return route.fulfill({json:model});
  if(p.endsWith('/history')&&req.method()==='POST'){
   history.push(req.postDataJSON());
   if(history.length===1)return route.fulfill({status:503,json:{}});
   return route.fulfill({json:{eventId:history.at(-1).eventId}});
  }
  return route.fulfill({status:500,json:{}});
 });
 await page.goto('./#orgInvite='+token);
 const dialog=page.getByRole('dialog',{name:'조직 모드'});
 await expect(page).toHaveURL(baseURL);
 await expect(dialog.getByRole('button',{name:'조직 초대 수락'})).toBeVisible();
 await dialog.getByRole('button',{name:'조직 초대 수락'}).click();
 await expect(dialog.getByText('조직에 가입했어요. 작업을 시작할 범위를 선택하세요.')).toBeVisible();
 await expect(dialog.getByText('이 범위에 초대',{exact:true})).toBeHidden();
 await expect(page.locator('body')).toHaveAttribute('data-beam-work-mode','personal');
 await dialog.getByRole('button',{name:'이 범위에서 작업 시작'}).click();
 await expect(dialog).toBeHidden();
 await expect(page.getByText('조직 작업: 김포 팀 / 김포 센터 · Cry Later',{exact:true})).toBeVisible();
 expect(history).toEqual([]);
 await returnsInspection(page,{singleOrder:true});
 for(let i=0;i<3;i++)await enterScan(page.locator('#barcode'),'0012345678901');
 await clickReceiptAction(page,'#confirmInspection');
 await page.locator('#confirmDifferenceAccept').click();
 await expect.poll(()=>history.length).toBe(1);
 expect(history[0]).toEqual({
  scopeId:'scope-a',actorId:'synthetic-worker',eventId:expect.stringMatching(/^[a-f0-9-]{36}$/),
  log:{workflow:'return',at:expect.stringMatching(/T.*Z$/),outcome:'matched',scanCount:3},
 });
 await expect(page.locator('#confirmInspection')).toBeHidden();
 const review=await settings(page);
 await review.getByRole('button',{name:'조직 이력 다시 보내기'}).click();
 await expect.poll(()=>history.length).toBe(2);
 expect(history[1]).toEqual(history[0]);
 await expect(review.locator('#beamOrganizationStatus')).toHaveText('조직 이력에 검수 완료를 기록했어요.');
 await expect(review.getByRole('button',{name:'개인 모드 사용'})).toBeDisabled();
 await expect(review.getByText('작업 모드는 홈 화면에서 바꿀 수 있어요.')).toBeVisible();
});

test('cleans OAuth status on return and exposes only the matching Google sign-in path',async({page,baseURL})=>{
 test.skip(!enabled,'run after BEAM_ORGANIZATION_MODE=1 npm run build');
 await page.route('**/api/org/session',route=>route.fulfill({json:{user:null}}));
 await page.goto('./?orgAuth=failed');
 const dialog=page.getByRole('dialog',{name:'조직 모드'});
 await expect(page).toHaveURL(baseURL);
 await expect(dialog.getByText('Google 로그인을 완료하지 못했어요. 다시 시도해 주세요.')).toBeVisible();
 await expect(dialog.getByRole('link',{name:'Google로 로그인'})).toHaveAttribute('href','/auth/google/start');
 await expect(dialog.getByRole('button',{name:'이 범위에서 작업 시작'})).toHaveCount(0);
});

test('expired organization login does not switch an active inspection to personal mode',async({page})=>{
 test.skip(!enabled,'run after BEAM_ORGANIZATION_MODE=1 npm run build');
 const model=detail('worker'),calls=[];
 const signedIn={id:'synthetic-worker',email:'scanner@example.test'};
 let expired=false;
 await page.route('**/api/org**',async route=>{
  const request=route.request(),p=new URL(request.url()).pathname;
  if(request.method()==='POST')calls.push(p);
  if(p==='/api/org/session')return route.fulfill({json:{user:expired?null:signedIn}});
  if(p==='/api/orgs')return route.fulfill({json:[model]});
  if(p==='/api/orgs/organization-a')return route.fulfill({json:model});
  return route.fulfill({status:401,json:{}});
 });
 await page.goto('./');
 const dialog=await settings(page);
 await dialog.getByRole('button',{name:'이 범위에서 작업 시작'}).click();
 await returnsInspection(page,{singleOrder:true});
 await settings(page);
 await expect(dialog.getByRole('button',{name:'조직 계정 로그아웃'})).toBeDisabled();
 await dialog.getByRole('button',{name:'닫기'}).click();
 expired=true;
 await settings(page);
 await expect(page.locator('#beamOrganizationBadge')).toContainText('조직 로그인 필요');
 await expect(dialog.getByRole('link',{name:'Google로 로그인'})).toHaveCount(0);
 await expect(dialog.getByRole('button',{name:'개인 모드 사용'})).toBeDisabled();
 await dialog.getByRole('button',{name:'닫기'}).click();
 for(let i=0;i<3;i++)await enterScan(page.locator('#barcode'),'0012345678901');
 await clickReceiptAction(page,'#confirmInspection');
 await page.locator('#confirmDifferenceAccept').click();
 await expect(page.locator('#confirmInspection')).toBeHidden();
 await expect(page.locator('body')).toHaveAttribute('data-beam-work-mode','organization');
 await expect(page.locator('#beamOrganizationBadge')).toContainText('완료 기록은 이 기기에 남아 있어요.');
 expect(calls).toEqual([]);
});
