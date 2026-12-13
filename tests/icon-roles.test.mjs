import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {activityCellState} from '../src/features/returns/activity-view.js';

const read=(name)=>readFile(new URL('../dist/'+name,import.meta.url),'utf8');
test('the functional icon family is local, complete and keeps control semantics',async()=>{
 const [html,js,activity,completion,panel]=await Promise.all(['index.html','app.js','features/returns/activity-view.js','features/returns/completion.js','features/returns/activity-panel.js'].map(read));
 const definitions=[...html.matchAll(/<symbol id="beam-glyph-([\w-]+)" viewBox="0 0 (?:24 24|32 32)">/g)].map(m=>m[1]);
 assert.ok(definitions.length>=24);
 assert.equal(new Set(definitions).size,definitions.length);
 const roles=new Set(definitions);
 const directRoles=[...html.matchAll(/<use\b[^>]*href="#beam-glyph-([\w-]+)"\/>/g)].map(m=>m[1]);
 assert.ok(directRoles.length>=35);
 for(const role of directRoles)assert.ok(roles.has(role),role);
 for(const role of [...(js+activity+completion+panel).matchAll(/beamIcon\('([\w-]+)'\)/g)].map(m=>m[1]))assert.ok(roles.has(role),role);
 const button=(id)=>html.match(new RegExp('<button\\b[^>]*id="'+id+'"[^>]*>[\\s\\S]*?<\\/button>'))?.[0]??'';
 for(const id of ['workSidebarToggle','beamBack','theme','fileMenuButton','beamPrev','beamNext','receiptBarcode','receiptToggle','asnShare','cartonLabelTrigger','undo','activityMinimize','activityExpand','dataClose','addRaw']){
  assert.match(button(id),/aria-label="[^"]+"/,id);
  assert.match(button(id),/<svg\b[^>]*aria-hidden="true"[^>]*focusable="false"/,id);
 }
 assert.doesNotMatch(html,/id="asn(?:Previous|Next)"/);
 assert.match(button('cartonLabelTrigger'),/href="#beam-glyph-barcode"/);
 for(const [id,pane] of [['outboundScopeInfo','outboundScopePopover'],['activeOrderInfo','orderInfoPopover']]){
  const trigger=button(id);
  assert.match(trigger,/aria-label="[^"]+"/);
  assert.match(trigger,/aria-haspopup="dialog"/);
  assert.ok(trigger.includes('aria-controls="'+pane+'"'));
  assert.doesNotMatch(trigger,/>\s*Results\s*[<>]/);
 }
 assert.match(button('availabilityToggle'),/role="switch".*aria-checked="false"/);
 assert.match(button('availabilityToggle'),/<span class="beam-sr" lang="en">Location<\/span>/);
 assert.match(button('availabilityToggle'),/beam-glyph-eye-open.*beam-glyph-eye-closed/);
 assert.match(button('theme'),/beam-glyph-moon.*beam-glyph-sun/);
 assert.match(button('fileMenuButton'),/beam-glyph-header-settings/);
 assert.match(activity,/class="status-symbol.*beamIcon\('warning'\)/);
 assert.match(panel,/minimize\.setAttribute\('aria-expanded',String\(!minimized\)\)/);
 assert.match(completion,/role="img" aria-label="'\+label[^\n]+beamIcon\('check'\)/);
});


test('one accepted scan gets a check without claiming that expected quantities match',async()=>{
 const src=await readFile(new URL('../src/features/returns/activity-view.js',import.meta.url),'utf8');
 const state=(event,ledger)=>activityCellState(event,ledger,'en',x=>x);
 assert.equal(state({scanOutcome:'accepted',status:'부족',expected:6,actual:1},true).kind,'accepted');
 assert.equal(state({scanOutcome:'accepted',status:'부족',expected:6,actual:1},true).symbol,'✓');
 assert.equal(state({status:'부족',expected:6,actual:1}).kind,'progress');
 assert.equal(state({status:'일치',expected:6,actual:6}).symbol,'O');
 assert.equal(state({scanOutcome:'excess',status:'초과',expected:6,actual:7},true).symbol,'⚠︎');
 assert.match(src,/visual.kind==='accepted'\?beamIcon\('check'\)/);
});
