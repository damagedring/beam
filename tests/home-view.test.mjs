import {createNavigation} from '../src/app/navigation.js';
import {attachHome} from '../src/app/home.js';
import {createReturnsView} from '../src/features/returns/view-navigation.js';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {readStyleGroup, workspaceStyles} from '../tools/source-assets.mjs';
const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
test('home exposes exactly the intended four text labels, three modes open enabled workflows',()=>{
 const home=html.slice(html.indexOf('<main id="beamHome"'),html.indexOf('<main id="cartonWorkspace"'));
 assert.match(home,/<main id="beamHome".*?>/);
 assert.deepEqual([...home.matchAll(/class="beam-home-en" lang="en">([^<]+)<\/span> <span class="beam-home-ko" lang="ko">([^<]+)/g)].map(([,en,ko])=>[en,ko]),[['Inbound','입고'],['Outbound','출고'],['Inventory','재고관리'],['Returns','반품']]);
 const choices=home.slice(home.indexOf('<ul'),home.indexOf('</ul>')+5);
 assert.equal([...choices.matchAll(/<button\b/g)].length,4);
 assert.equal([...home.matchAll(/id="beamWorkFolder"/g)].length,1);
 assert.match(home,/<button[^>]*id="beamWorkFolder"[^>]*aria-controls="workFolderActions workFolderScreen"[^>]*><img[^>]*>/);
 assert.equal([...home.matchAll(/aria-controls="beamSearch"/g)].length,1);
 assert.equal([...home.matchAll(/>준비 중<\/small>/g)].length,1);
 assert.doesNotMatch(choices,/<img|<svg|style=/);
});
test('home ↔ returns toggles inert regions and does not write inspection or recovery state',()=>{
 const mark={};
 const nodes=new Map();
 const $=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,inert:false,dataset:{},querySelectorAll:()=>[{},{}],offsetWidth:({beamHomeInbound:310,beamHomeOutbound:405,beamHomeInventory:392,beamHomeReturns:285})[id]||0,style:{setProperty(key,value){this[key]=value}},setAttribute(key,value){this[key]=value},removeAttribute(key){delete this[key]},classList:{remove(){},add(){}},focus(){mark.focus=id}});return nodes.get(id)};
 const document={body:{dataset:{}},documentElement:{lang:"ko"},getElementById:$,addEventListener(type,listener){mark[type]=listener;},querySelector(){return mark.dialog??null;},querySelectorAll(){return [];}};
 const navigation=createNavigation(document,{hide(){},open(mode){mark.mode=mode;}});
 const window={scrollTo(){}};
 const matchMedia=()=>({matches:true});
 const showReturns=createReturnsView({navigation,$,returnIntake:{current:()=>false},window,
  beamRender(){mark.rendered=true;},beamDrawJobs(){},matchMedia,focusBeamInput:id=>$(id).focus()});
 const home=attachHome({navigation,$,document,window,performance:{now:()=>0},matchMedia,
  ResizeObserver:undefined,onBack(){},onReturns:()=>showReturns(true)});
 home.showHome(false);
 assert.equal(document.body.dataset.beamView,'home');assert.equal($('beamSearch').inert,true);assert.equal($('sheetWorkspace').inert,true);
 assert.equal($('beamHomeSlotReturns').dataset.center,'true');
 const x=id=>parseFloat($(id).style['--home-x']);
 assert.ok(x('beamHomeSlotInbound')>(285+310*.82)/2);
 assert.ok(Math.abs(x('beamHomeSlotInventory'))>(285+392*.82)/2);
 assert.ok(x('beamHomeSlotOutbound')-x('beamHomeSlotInbound')>(310*.82+405*.64)/2);
 function arrow(target,key){
  let used=false;mark.keydown({target,key,preventDefault(){used=true;}});
  return used;
 }
 assert.equal(arrow(document.body,'ArrowLeft'),true);
 assert.equal(mark.focus,'beamHomeInventory');
 assert.equal(arrow($('fileMenuButton'),'ArrowRight'),false);
 mark.dialog={};assert.equal(arrow(document.body,'ArrowRight'),false);mark.dialog=null;
 assert.equal(arrow(document.body,'ArrowRight'),true);
 assert.equal(mark.focus,'beamHomeReturns');
 $('beamHomeInbound').onclick();
 assert.equal(document.body.dataset.beamView,'home');assert.equal($('beamHomeSlotInbound').dataset.center,'true');
 $('beamHomeReturns').onclick();assert.equal(document.body.dataset.beamView,'home');
 $('beamHomeReturns').onclick();assert.equal(document.body.dataset.beamView,'search');assert.equal(mark.focus,'beamQuery');assert.equal($('beamHome').inert,true);
 navigation.setReturnsIntake(true,true,true);
 assert.equal($('beamBack')['aria-disabled'],'true');
 assert.equal($('beamBack')['aria-controls'],'returnIntake');
 assert.equal($('beamBack')['aria-label'],'반송장 스캔으로 돌아가기');
 document.documentElement.lang='en';
 navigation.setReturnsIntake(true);
 assert.equal($('beamBack')['aria-disabled'],undefined);
 assert.equal($('beamBack')['aria-label'],'Back to return order search');
 navigation.setReturnsIntake(false);
 home.showHome();assert.equal(document.body.dataset.beamView,'home');assert.equal(mark.focus,'beamHomeReturns');
 $('beamHomeOutbound').onclick();$('beamHomeOutbound').onclick();assert.equal(mark.mode,'outbound');assert.equal(document.body.dataset.beamView,'carton');
});
test('home labels avoid the global glass finish and have independently padded, understated capsules',async()=>{
 const [glass,workspace,reels]=await Promise.all([
  readFile(new URL('../src/styles/glass.css',import.meta.url),'utf8'),
  readStyleGroup(path=>readFile(new URL('../src/'+path,import.meta.url)),workspaceStyles).then(bytes=>bytes.toString('utf8')),
  readFile(new URL('../src/styles/touch-reels.css',import.meta.url),'utf8'),
 ]);
 const glassFinishes=[...glass.matchAll(/button:not\(([^)]*)\),input\[type=button\],input\[type=submit\]/g)]
   .filter(([,selectors])=>selectors.includes('.beam-home-word'));
 assert.equal(glassFinishes.length,2,'satin finish and reduced-transparency fallback exclude bare home labels');
 assert.ok(glassFinishes.every(([,selectors])=>selectors.includes('#beamWorkFolder')),'the folder is a bare icon');
 const homeFinish=workspace.match(/#beamHome \.beam-home-word:not\(\[hidden\]\)\{([^}]+)/)?.[1]??'';
 for(const declaration of ['background:none','border-radius:0','box-shadow:none','-webkit-backdrop-filter:none','backdrop-filter:none']){
  assert.ok(homeFinish.includes(declaration+'!important'),declaration);
 }
 assert.match(reels,/padding:\.17em \.42em/);
 assert.match(reels,/::before[\s\S]+pointer-events:none/);
});

test('workspace chrome uses the reusable Beam symbol and separate search actions', async()=>{
 const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
 assert.match(html,/id="beamWorkNav"/);
 assert.match(html,/id="beamHomeBack"[^>]*aria-controls="beamCommand"[^>]*><svg[^>]*><use href="#beam-symbol-shape"/);
 assert.match(html,/id="beamHomeCommand"[^>]*aria-haspopup="dialog"[^>]*aria-controls="beamCommand"/);
 assert.match(html,/id="cartonBack"[^>]*aria-controls="cartonFind"/);
 assert.match(html,/id="beamBack"[^>]*aria-controls="beamSearch"/);
});
