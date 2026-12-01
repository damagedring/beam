import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';

test('Beam installs from its own scope and uses the home symbol at app-icon sizes', async ({beam:page})=>{
 const base=new URL(page.url());
 const cdp=await page.context().newCDPSession(page);
 try {
  const {url,errors,manifest}=await cdp.send('Page.getAppManifest');
  expect(url).toBe(new URL('manifest.webmanifest',base).href);
  expect(errors).toEqual([]);
  expect(manifest).toMatchObject({name:'Beam',display:'kStandalone',startUrl:base.href,scope:base.href});
  expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
  expect(await page.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  for(const size of [192,512]){
   const icon=manifest.icons.find(x=>x.sizes===size+'x'+size);
   const path=new URL('assets/beam-app-'+size+'.png',base).href;
   expect(icon).toMatchObject({url:path,type:'image/png'});
   const response=await page.request.get(path);
   expect(response.ok()).toBe(true);
   expect(response.headers()['content-type']).toContain('image/png');
   const dimensions=await page.evaluate(async url=>{
    const image=new Image();
    image.src=url;
    await image.decode();
    return [image.naturalWidth,image.naturalHeight];
   },path);
   expect(dimensions).toEqual([size,size]);
  }
  const manifestResponse=await page.request.get(url);
  expect(manifestResponse.headers()['content-type']).toContain('application/manifest+json');
  const svg=await page.request.get(new URL('assets/beam-app.svg',base).href);
  const newestSymbol=await page.locator('.beam-masthead-mark path').getAttribute('d');
  expect(svg.headers()['content-type']).toContain('image/svg+xml');
  expect(await svg.text()).toContain('d="'+newestSymbol+'"');
 }finally{await cdp.detach();}
});
