import {createNavigation} from '../src/app/navigation.js';
import {attachHome} from '../src/app/home.js';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');

test('home mounts a single shared launcher and recent work; no separate mode carousel',()=>{
 const home=html.slice(html.indexOf('<main id="beamHome"'),html.indexOf('<dialog id="beamCommand"'));
 assert.match(home,/id="beamHomeLauncher"/);
 assert.match(home,/id="beamHomeRecent" aria-labelledby="beamHomeRecentTitle"/);
 assert.match(home,/id="beamWorkFolder"[^>]*aria-controls="workFolderActions workFolderScreen"/);
 assert.doesNotMatch(home,/beam-home-choices/);
 assert.equal([...html.matchAll(/id="beamCommand"/g)].length,1);
 assert.match(html,/id="beamHomeBack"[^>]*aria-controls="beamCommand"[^>]*><svg[^>]*><use href="#beam-symbol-shape"/);
 assert.match(html,/id="cartonBack"[^>]*aria-controls="cartonFind"/);
 assert.match(html,/id="beamBack"[^>]*aria-controls="beamSearch"/);
});

test('home and full search preserve navigation guards and inert regions',()=>{
 const nodes=new Map(), mark={};
 const $=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,inert:false,dataset:{},querySelectorAll:()=>[{},{}],
  setAttribute(key,value){this[key]=value;},removeAttribute(key){delete this[key];},focus(){mark.focus=id;}});
  return nodes.get(id);};
 const document={body:{dataset:{}},documentElement:{lang:'ko'},getElementById:$,addEventListener(){},querySelectorAll:()=>[]};
 const navigation=createNavigation(document,{hide(){},open(mode){mark.mode=mode;}});
 const home=attachHome({navigation,$,window:{scrollTo(){}},onBack(){},onReturns:()=>navigation.show('search')});
 home.showHome();assert.equal(mark.focus,'beamCommandChoose');assert.equal($('beamSearch').inert,true);
 home.openSearch('returns');assert.equal($('beamHome').inert,true);assert.equal($('beamSearch').inert,false);
 assert.equal(home.openSearch('inbound'),false);
 home.openSearch('inventory');assert.equal(mark.mode,'inventory');
 navigation.show('physical');navigation.protectPhysical(()=>false);
 assert.equal(home.showHome(),false);assert.equal(home.openSearch('outbound'),false);
 assert.equal(document.body.dataset.beamView,'physical');
});
