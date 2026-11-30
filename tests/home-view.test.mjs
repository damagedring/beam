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
 assert.equal([...home.matchAll(/<button\b/g)].length,4);
 assert.equal([...home.matchAll(/aria-controls="beamSearch"/g)].length,1);
 assert.equal([...home.matchAll(/>준비 중<\/small>/g)].length,1);
 assert.doesNotMatch(home,/<img|<svg|style=/);
});
test('home ↔ returns toggles inert regions and does not write inspection or recovery state',()=>{
 const mark={};
 const nodes=new Map();
 const $=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,inert:false,dataset:{},offsetWidth:({beamHomeInbound:310,beamHomeOutbound:405,beamHomeInventory:392,beamHomeReturns:285})[id]||0,style:{setProperty(key,value){this[key]=value}},setAttribute(key,value){this[key]=value},classList:{remove(){},add(){}},focus(){mark.focus=id}});return nodes.get(id)};
 const document={body:{dataset:{}},getElementById:$,addEventListener(type,listener){mark[type]=listener;},querySelector(){return mark.dialog??null;}};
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
 $('beamHomeBack').onclick();assert.equal(document.body.dataset.beamView,'home');assert.equal(mark.focus,'beamHomeReturns');
 $('beamHomeOutbound').onclick();$('beamHomeOutbound').onclick();assert.equal(mark.mode,'outbound');assert.equal(document.body.dataset.beamView,'carton');
});
test('home labels avoid the global glass finish and have independently padded, understated capsules',async()=>{
 const [glass,workspace,reels]=await Promise.all([
  readFile(new URL('../src/styles/glass.css',import.meta.url),'utf8'),
  readStyleGroup(path=>readFile(new URL('../src/'+path,import.meta.url)),workspaceStyles).then(bytes=>bytes.toString('utf8')),
  readFile(new URL('../src/styles/touch-reels.css',import.meta.url),'utf8'),
 ]);
 const glassFinishes=glass.split('button:not(.beam-receipt,#workSidebarToggle,.metric,.beam-home-word,.inspection-sheet-tab,#beamHomeBack,#beamFolderReceiptOpen,#beamRecoverDraft,#beamKeepDraft,#beamDiscardDraft,#beamRecoveryConnect),input[type=button],input[type=submit]');
 assert.equal(glassFinishes.length,3,'satin finish and reduced-transparency fallback exclude bare home labels');
 const homeFinish=workspace.match(/#beamHome \.beam-home-word:not\(\[hidden\]\)\{([^}]+)/)?.[1]??'';
 for(const declaration of ['background:none','border-radius:0','box-shadow:none','-webkit-backdrop-filter:none','backdrop-filter:none']){
  assert.ok(homeFinish.includes(declaration+'!important'),declaration);
 }
 assert.match(reels,/padding:\.17em \.42em/);
 assert.match(reels,/::before[\s\S]+pointer-events:none/);
});

test('workspace Beam wraps a complete word around one animated drum, with a static alternative',async()=>{
 const [html,css]=await Promise.all([readFile(new URL('../dist/index.html',import.meta.url),'utf8'),readStyleGroup(path=>readFile(new URL('../src/'+path,import.meta.url)),workspaceStyles).then(bytes=>bytes.toString('utf8'))]);
 assert.match(html,/class="beam-home-word-static">Beam<\/span>/);
 const {mountHomeDrum}=await import('../src/app/chrome.js');
 const element=()=>{
  const children=[],style=new Map();
  return {children,style:{setProperty:(key,value)=>style.set(key,value)},append:child=>children.push(child)};
 };
 const drum={...element(),hidden:true};
 const back={querySelector:selector=>selector==='.beam-home-drum'?drum:{textContent:'Beam'}};
 mountHomeDrum({getElementById:()=>back,createDocumentFragment:element,createElement:element});
 assert.equal(drum.hidden,false);
 assert.equal(drum.children[0].children.length,48);
 assert.ok(drum.children[0].children.every(slice=>slice.children[0].textContent==='Beam'));
 assert.match(css,/rotateY\(var\(--drum-angle\)\) translateZ\(var\(--drum-radius\)\)/);
 assert.match(css,/beam-home-drum:not\(\[hidden\]\)\{animation:beamDrumTurn [^;]+ infinite/);
 assert.match(css,/prefers-reduced-motion:reduce\)\{\.beam-home-drum\{display:none/);
});
