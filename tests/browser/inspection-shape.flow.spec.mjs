import { expect } from '@playwright/test';
import { chooseInventoryScope, chooseOutboundCarton, enterScan, loadCartons, openReturnsFixtureOrder, test } from './beam-fixture.mjs';

test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});

async function joinedNav(page,{context=false}={}){
 const nav=page.locator('#beamWorkNav'),logo=nav.locator('#beamHomeBack'),bridge=logo.locator('.beam-nav-join');
 const work=nav.locator(':is(#beamBack,#cartonBack,#beamWorkStatus):visible');
 const [a,b,right]=await Promise.all([logo.boundingBox(),bridge.boundingBox(),work.boundingBox()]);
 expect(b.y).toBeCloseTo(a.y,0);
 expect(b.x+b.width/2).toBeCloseTo((a.x+a.width+right.x)/2,0);
 expect(a.x+a.width).toBeGreaterThan(b.x);
 expect(b.x+b.width).toBeGreaterThan(right.x);
 await expect(nav.locator('#beamContextToggle'))[context?'toBeVisible':'toBeHidden']();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
}

async function clearFolder(page,id,alert){
 const folder=page.locator(id);
 const [label,brand,name]=await Promise.all([
  folder.locator('.last-scanned-label').boundingBox(),
  folder.locator('.scan-brand-badge').boundingBox(),
  folder.locator('.scan-product-identity').boundingBox(),
 ]);
 expect(name.y).toBeGreaterThan(label.y+label.height);
 if(brand)expect(brand.y).toBeGreaterThanOrEqual(label.y+label.height);
 await expect(folder).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 if(alert){
  const state=await folder.evaluate(el=>{
   const ink=getComputedStyle(el.querySelector('.scan-product-identity')).color;
   const read=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(v=>{const n=Number(v)/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;});
   const luminance=rgb=>read(rgb).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
   const paper=getComputedStyle(el,'::before').backgroundColor;
   const tab=getComputedStyle(el,'::after').backgroundColor;
   const [lighter,darker]=[luminance(ink),luminance(paper)].sort((a,b)=>b-a);
   const warning=el.querySelector('.last-scanned-warning-band');
   return {matches:paper===tab,contrast:(lighter+.05)/(darker+.05),paper,band:getComputedStyle(warning).backgroundColor,theme:el.ownerDocument.documentElement.dataset.theme};
  });
  expect(state.matches).toBe(true);
  expect(state.contrast).toBeGreaterThanOrEqual(4.5);
  expect(state.paper).toBe(state.theme==='dark'?'rgb(253, 253, 253)':'rgb(20, 20, 20)');
  expect(state.band).not.toBe(state.paper);
  const warning=folder.locator('.last-scanned-warning-band');
  await expect(warning).toBeVisible();
  expect((await warning.boundingBox()).y).toBeGreaterThanOrEqual(name.y+name.height);
 }
}

test('a branded product outside the store keeps its alert paper and readable name',async({beam:page}, info)=>{
 const raw=[{receipt:'TEST-1',external:'F-1',seller:'Fictional store',returnTracking:'1111-2222-3333',barcode:'PLAN-1',sku:'SKU-PLAN',name:'Planned shirt',qty:18,returnChannel:'b2b'}];
 const sku=[{barcode:'OUTSIDE-1',sku:'SKU-EXTRA',name:'Micropleat Top / Carbon / 3',brand:'Sample Archive Studio'}];
 await page.locator('#backup').setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku,loc:[]},scans:[]}))});
 await openReturnsFixtureOrder(page);
 await enterScan(page.locator('#barcode'),'OUTSIDE-1');
 await expect(page.locator('#lastScanned')).toHaveClass(/store-unregistered/);
 await expect(page.locator('#lastScannedStoreWarning')).toBeVisible();
 await expect(page.locator('#lastScannedProgressGroup')).toBeHidden();
 await expect(page.locator('#lastScannedName')).toHaveText('Micropleat Top / Carbon / 3');
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});
  await joinedNav(page);
  await clearFolder(page,'#lastScanned',true);
  await page.screenshot({path:info.outputPath('returns-'+width+'.png')});
 }
 await page.locator('#theme').tap();
 await clearFolder(page,'#lastScanned',true);
});

for(const mode of ['Outbound','Inventory']){
 test(mode+' unknown product reuses readable alert paper',async({beam:page},info)=>{
  await loadCartons(page,mode);
  if(mode==='Outbound')await chooseOutboundCarton(page,'OUT-1','BOX-1');
  else await chooseInventoryScope(page,'LOC-1');
  await enterScan(page.locator('#cartonScan'),'0001234567890');
  await clearFolder(page,'#cartonLastItem',false);
  await enterScan(page.locator('#cartonScan'),'not-in-reference');
  await expect(page.locator('#cartonLastItem')).toHaveAttribute('data-result','unexpected');
  await joinedNav(page,{context:true});
  await clearFolder(page,'#cartonLastItem',true);
  await page.screenshot({path:info.outputPath(mode.toLowerCase()+'-unknown.png')});
 });
}

test('blind Returns shows a branded scan below its folder tab',async({beam:page},info)=>{
 const raw=[{receipt:'TEST-1',seller:'Fictional store',barcode:'ITEM-1',sku:'SKU-1',name:'Field jacket',qty:2,returnChannel:'b2b'}];
 const sku=[{barcode:'ITEM-1',sku:'SKU-1',name:'Field jacket',brand:'Sample Studio'}];
 await page.locator('#backup').setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,data:{raw,sku,loc:[]},scans:[]}))});
 await page.locator('#physicalReturnsLaunch').tap();
 await page.locator('#physicalReturnsChoose').tap();
 await page.locator('#physicalStore').fill('Fictional');
 await page.getByRole('button',{name:'Fictional store',exact:true}).tap();
 await page.locator('#physicalWaybill').fill('0099887766');
 await page.getByRole('button',{name:'검수 시작',exact:true}).tap();
 await enterScan(page.locator('#physicalScan'),'ITEM-1');
 await expect(page.locator('#physicalLastProduct')).toHaveText('Field jacket');
 await expect(page.locator('#physicalLastBrand')).toHaveText('Sample Studio');
 await joinedNav(page);
 await clearFolder(page,'#physicalLast',false);
 await expect(page.locator('#physicalLast .physical-last-quantity')).toHaveCSS('background-color','rgb(216, 239, 240)');
 await page.screenshot({path:info.outputPath('blind-returns.png')});
});
