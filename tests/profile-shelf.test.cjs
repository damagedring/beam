const fs=require('node:fs'),vm=require('node:vm'),test=require('node:test'),assert=require('node:assert/strict');
const {createMappingUI}=require('../src/import/mapping/ui.js');
const {MappingCore,returnChannelExact,returnChannelKey,returnChannelValues}=require('../src/import/mapping/profiles.js');
const {returnReportFields,validateReturnReportProfile}=require('../src/domain/return-report.js');
const {dispatchFields,validateDispatchProfile}=require('../src/domain/carton-verification.js');
const {validateCartonMappings}=require('../src/features/cartons/reference.js');
const {validateLabelPapers}=require('../src/domain/product-labels.js');
const {defaultInspectionWorkspace}=require('../src/platform/inspection-completion-record.js');

class Element {
 constructor(){this.children=[];this.events=new Map();this.attributes=new Map();this.dataset={};this.value='';this.classList={add(){}};}
 append(...children){this.children.push(...children);}
 prepend(...children){this.children.unshift(...children);}
 showModal(){this.open=true;}
 close(){this.open=false;}
 remove(){this.removed=true;}
 click(){return this.onclick?.();}
 replaceChildren(...children){this.children=children;}
 setAttribute(key,value){this.attributes.set(key,String(value));}
 contains(element){return this===element||this.children.some(child=>child.contains(element));}
 querySelector(selector){return this.find(el=>selector==='[aria-current="true"]'?el.attributes.get('aria-current')==='true':selector.split(',').includes(el.tag));}
 find(fn){if(fn(this))return this;for(const child of this.children){const found=child.find(fn);if(found)return found;}return null;}
 addEventListener(name,fn){this.events.set(name,fn);}
 dispatch(name,params={}){this.events.get(name)?.({preventDefault(){},stopPropagation(){},...params});}
 focus(){this.doc.activeElement=this;}
}

function boot(profiles,active,{storageBlocked=false}={}){
 const html=fs.readFileSync(__dirname+'/../dist/index.html','utf8');
 assert.match(html,/<section id="profileShelf"[^>]*><button id="openWorkbook"[^>]*>.*beam-glyph-open-file.*>불러오기<\/span><\/button><\/section>/);
 assert.match(html,/id="workbookFile" type="file" accept="\.xlsx,\.xlsm,\.json,application\/json"/);
 const elements=new Map(),document={activeElement:null,createElement(tag){const e=new Element();e.doc=document;e.tag=tag;return e;},createElementNS(){return this.createElement();},getElementById(id){if(!elements.has(id))elements.set(id,this.createElement());return elements.get(id);}};
 document.body=document.createElement('body');
 let state=JSON.stringify({version:1,profiles,active});
 const retries=[];
 const api=createMappingUI({document,storage:()=>{
  if(storageBlocked)throw new Error('storage unavailable');
  return {getItem:()=>state,setItem:(_,value)=>{state=value;}};
 },performance:{now:()=>0},
  isEnglish:()=>false,isImportBusy:()=>false,MappingCore,returnChannelExact,returnChannelKey,returnChannelValues,
  returnChannelInputLimit:256,returnChannelFormText:(_,fallback)=>fallback,
  returnChannelFormValues:(b2b,b2c)=>returnChannelValues({b2b,b2c}),defaultInspectionWorkspace,
  cartonProfiles:{},validateCartonMappings,returnReportFields,validateReturnReportProfile,dispatchFields,
  validateDispatchProfile,validateLabelPapers,locationTypeKey:value=>String(value??'').normalize('NFKC').trim().toUpperCase(),
  Engine:{},uiConfirm:()=>true,runCombinedWorkbook:(file,options)=>retries.push({file,options}),
 });
 api.init();
 const c={api};
 return {document,c,retries,replaceStorage:raw=>{state=raw;},read:()=>JSON.parse(state),shelf:elements.get('profileShelf'),details:elements.get('dataProfileDetails')};
}

const profile=(name,sheetName)=>({name,file:sheetName?{sku:{version:1,kind:'sku',sheetName,signature:['SKU'],headerNames:{sku:'SKU'}}}:{},paste:{}});
const byClass=(root,name)=>root.find(el=>el.className===name);
const current=shelf=>shelf.querySelector('[aria-current="true"]');

test('profile interface remains usable when browser storage access throws',()=>{
 const {shelf,c}=boot({},'default',{storageBlocked:true});
 assert.ok(current(shelf));
 assert.equal(c.api.isBusy(),false);
});

test('profile documents switch the next workbook mapping and keep expanded profile details in sync',async()=>{
 const {shelf,details,read,c,document}=boot({a:profile('Alpha','A SKU'),b:profile('가상 프로필 Beta','B SKU'),c:profile('Third')},'a');
 const row=byClass(shelf,'profile-shelf-row'),[prev,rail,next]=row.children;
 assert.equal(prev.attributes.get('aria-disabled'),'true');
 assert.equal(current(shelf).title,'Alpha');
 next.onclick();
 assert.equal(read().active,'b');
 assert.equal(current(shelf).title,'가상 프로필 Beta');
 assert.equal(byClass(details,'profile-management-name').textContent,'가상 프로필 Beta');
 assert.equal(byClass(details,'profile-mapping-list').children[0].children[1].textContent,'B SKU');
 const transaction=await c.api.begin('sku','file');
 await assert.rejects(async()=>await c.api.begin('sku','file'),/진행 중/);
 assert.equal(next.disabled,true);prev.onclick();assert.equal(read().active,'b');
 const sheets=await transaction.hooks.selectSheets({sheets:[{name:'A SKU',index:1},{name:'B SKU',index:2}],wantedKind:'sku'});
 assert.deepEqual(JSON.parse(JSON.stringify(sheets)),[{kind:'sku',sheetIndex:2}]);transaction.abort();
 current(shelf).focus();document.getElementById('dataDialog').dispatch('keydown',{key:'ArrowRight'});assert.equal(read().active,'c');
 assert.equal(document.activeElement,current(shelf));next.onclick();assert.equal(read().active,'c');
 document.getElementById('dataDialog').dispatch('keydown',{key:'Home'});assert.equal(read().active,'a');
 row.dispatch('pointerdown',{pointerType:'touch',isPrimary:true,pointerId:8,clientX:120,clientY:30});
 row.dispatch('pointerup',{pointerId:8,clientX:35,clientY:31});
 assert.equal(read().active,'b');
 row.dispatch('pointerdown',{pointerType:'touch',isPrimary:true,pointerId:8,clientX:120,clientY:30});
 row.dispatch('pointerup',{pointerId:8,clientX:70,clientY:140});
 assert.equal(read().active,'b');
});

test('single-profile shelf does not show decorative navigation or a position count',()=>{
 const {shelf,details}=boot({default:profile('Default')},'default');
 const [prev,rail,next]=byClass(shelf,'profile-shelf-row').children;
 assert.ok(prev.hidden&&next.hidden);
 assert.equal(rail.children.length,1);
 assert.equal(byClass(shelf,'profile-shelf-page').textContent,'');
 assert.equal(byClass(details,'profile-empty-mapping').textContent,'아직 저장된 연결이 없어요.');
});

test('one file picker handles workbook and profile imports from the former plus slot',async()=>{
 const {shelf,details,c,document}=boot({a:profile('Alpha')},'a');
 const button=document.getElementById('openWorkbook');
 assert.equal(byClass(shelf,'profile-shelf-tools').children.at(-1),button);
 assert.equal(button.attributes.get('aria-label'),'RAW 또는 프로필 불러오기');
 assert.equal(byClass(shelf,'profile-shelf-add'),null);
 assert.ok(!byClass(details,'profile-json-actions').find(el=>el.textContent==='JSON 불러오기'));
 assert.ok(byClass(details,'profile-json-actions').find(el=>el.textContent==='JSON 내보내기'));
 const tx=await c.api.begin('sku','file');
 assert.equal(button.disabled,true);tx.abort();assert.equal(button.disabled,false);
});


const raw=(name,sheetName,headerNames)=>({name,file:{raw:{version:1,kind:'raw',sheetName,signature:Object.values(headerNames).sort(),headerNames,returnChannelReviewed:true}},paste:{}});
const work=raw('Example A','Intake A',{receipt:'Ref A',qty:'Count A',sku:'Item A'});
const sample=raw('Example B','Intake B',{receipt:'Ticket B',qty:'Units B',sku:'Product B'});
const sampleFile={name:'example-b.xlsx',sheets:[{name:'Intake B',index:4}],rows:[['Notes'],['Units B','Product B','Ticket B'],['3','TEST-B','RETURN-B']]};

function importProfile(c,readBuffer){
 return c.api.importProfile({name:'profile.json',size:500,arrayBuffer:readBuffer});
}
const sampleProfileBytes=()=>new TextEncoder().encode(JSON.stringify({version:1,active:'sample',profiles:{sample}})).buffer;
async function respondToProfileImport(document,choice){
 await new Promise(setImmediate);
 const modal=document.body.children.at(-1);
 assert.ok(modal?.open);
 assert.ok(modal.find(el=>el.textContent==='프로필 가져오기'));
 modal.find(el=>el.textContent===choice).click();
}
async function assertSampleMapping(api) {
 const tx=await api.begin(null,'file');
 assert.deepEqual(JSON.parse(JSON.stringify(await tx.hooks.selectSheets({sheets:sampleFile.sheets}))),[{kind:'raw',sheetIndex:4}]);
 const mapping=await tx.hooks.selectColumns({kind:'raw',sheetName:'Intake B',rows:sampleFile.rows});
 assert.equal(mapping.headerRow,1);
 assert.deepEqual(JSON.parse(JSON.stringify(mapping.columns)),{receipt:2,qty:0,sku:1});
 tx.abort();
}
test('combining an incoming workbook and asynchronous profile import waits for the selected profile',{timeout:2000},async()=>{
 const {document,read,c}=boot({work},'work');
 let release;const reading=importProfile(c,()=>new Promise(resolve=>{release=resolve;}));
 const ready=c.api.waitForProfileImport();
 assert.equal(read().active,'work');
 release(sampleProfileBytes());
 await respondToProfileImport(document,'불러오기');
 assert.equal(await ready,true);await reading;
 assert.equal(read().active,'sample');await assertSampleMapping(c.api);
});
test('cancelling the profile confirmation keeps the active profile and settles the importer',{timeout:2000},async()=>{
 const {document,read,c}=boot({work},'work');
 const reading=importProfile(c,async()=>sampleProfileBytes());
 const ready=c.api.waitForProfileImport();
 await respondToProfileImport(document,'취소');
 assert.equal(await ready,false);
 assert.equal(await reading,false);
 assert.equal(read().active,'work');
 assert.equal(c.api.isBusy(),false);
});
test('RAW chosen first can return to profiles and replay that exact workbook, never the old workbook',{timeout:2000},async()=>{
 const {details,shelf,read,c,document,retries}=boot({work},'work');
 c.api.rememberWorkbook({name:'example-a.xlsx'},true);
 c.api.rememberWorkbook(sampleFile,true);
 const tx=await c.api.begin(null,'file',{canChangeProfile:true});
 const review=tx.hooks.selectSheets({sheets:sampleFile.sheets});
 const modal=document.body.children.at(-1);
 modal.find(el=>el.textContent==='다른 프로필 사용').click();
 await assert.rejects(review,error=>error.name==='AbortError'&&error.changeProfile===true);
 tx.abort();c.api.offerWorkbookRetry();c.api.refresh();
 assert.equal(read().active,'work');
 const reading=importProfile(c,async()=>sampleProfileBytes());
 await respondToProfileImport(document,'불러오기');
 assert.equal(await reading,true);
 const retry=byClass(shelf,'profile-workbook-button profile-retry-workbook');
 assert.equal(retry.hidden,false);assert.match(retry.textContent,/example-b\.xlsx/);
 assert.equal(retries.length,0);retry.click();
 assert.equal(retries.length,1);assert.equal(retries[0].file,sampleFile);assert.equal(retries[0].options.retry,true);
 await assertSampleMapping(c.api);
});


async function mapReturnFile(c,document){
 const tx=await c.api.begin('raw','file',{autoProfile:true});
 const pending=tx.hooks.selectColumns({kind:'raw',sheetName:'Intake B',rows:[['Ticket B','Units B','Product B'],['R1','2','SKU1']]});
 const modal=document.body.children.at(-1);
 const byLabel=name=>modal.find(el=>el.attributes.get('aria-label')===name);
 const header=byLabel('헤더 행');header.value='0';header.onchange();
 for(const field of byClass(modal,'mapping-fields').children)for(const child of field.children)if(child.tag==='select')child.value='';
 byLabel('주문 식별자').value='0';
 byLabel('예정 수량').value='1';
 byLabel('상품 코드').value='2';
 modal.find(el=>el.textContent==='연결 확인').click();
 await pending;
 return tx;
}
test('first connected RAW names the empty profile only after a successful apply',async()=>{
 const {document,c,read}=boot({default:profile('기본 프로필')},'default');
 let tx=await mapReturnFile(c,document);tx.prepareProfile({name:'Sandbox.xlsx'},true);
 assert.equal(read().profiles.default.name,'기본 프로필');
 tx.abort();assert.equal(read().profiles.default.name,'기본 프로필');
 tx=await mapReturnFile(c,document);tx.prepareProfile({name:'Sandbox.xlsx'},true);tx.commit({});
 assert.equal(read().active,'default');
 assert.equal(read().profiles.default.name,'Sandbox');
 assert.equal(read().profiles.default.file.raw.sheetName,'Intake B');
});
test('a different RAW schema creates a named profile and keeps previous mappings untouched',async()=>{
 const {document,c,read}=boot({work,other:profile('Sandbox')},'work');
 const before=read().profiles.work;
 const tx=await mapReturnFile(c,document);tx.prepareProfile({name:'Sandbox.XLSM'},true);tx.commit({});
 const saved=read();
 assert.notEqual(saved.active,'work');
 assert.deepEqual(saved.profiles.work,before);
 assert.equal(saved.profiles[saved.active].name,'Sandbox (2)');
 assert.equal(saved.profiles[saved.active].file.raw.sheetName,'Intake B');
 assert.equal(Object.keys(saved.profiles).length,3);
});
test('same mapping with reordered headers reuses the active profile instead of creating a copy',async()=>{
 const {read,c}=boot({sample},'sample');
 const tx=await c.api.begin(null,'file',{autoProfile:true});
 await tx.hooks.selectSheets({sheets:sampleFile.sheets});
 await tx.hooks.selectColumns({kind:'raw',sheetName:'Intake B',rows:sampleFile.rows});
 tx.prepareProfile({name:'renamed-copy.xlsx'},true);tx.commit({});
 assert.deepEqual(Object.keys(read().profiles),['sample']);
 assert.equal(read().profiles.sample.name,sample.name);
});
test('a source already mapped in another profile selects it without making a duplicate',async()=>{
 const {document,c,read}=boot({work,sample},'work');
 const tx=await mapReturnFile(c,document);tx.prepareProfile({name:'already-known.xlsx'},true);tx.commit({});
 assert.deepEqual(Object.keys(read().profiles),['work','sample']);
 assert.equal(read().active,'sample');
 assert.equal(read().profiles.sample.name,sample.name);
});


test('the shared importer accepts one workbook and one profile and applies them in that order of dependency',async()=>{
 const {createReferenceFileRouter}=await import('../src/app/reference-import.js');
 const actions=[];
 const handle=createReferenceFileRouter({
  isEnglish:()=>true,isBusy:()=>false,importProfile:async file=>{
   await Promise.resolve();
   actions.push(['profile',file.name]);
   return file.name!=='cancelled.json';
  },
  importWorkbook:(file,options)=>actions.push(['workbook',file.name,...(options?[options.pairedProfile]:[])]),notice:()=>actions.push(['invalid']),
 });
 for(const name of ['setup.JSON','daily.XLSX','data.xlsm','old.xls','text.txt'])await handle([{name}]);
 assert.deepEqual(actions.splice(0),[['profile','setup.JSON'],['workbook','daily.XLSX'],['workbook','data.xlsm'],['invalid'],['invalid']]);
 await handle([{name:'daily.xlsx'},{name:'setup.json'}]);
 assert.deepEqual(actions.splice(0),[['profile','setup.json'],['workbook','daily.xlsx',true]]);
 await handle([{name:'daily.xlsx'},{name:'cancelled.json'}]);
 assert.deepEqual(actions.splice(0),[['profile','cancelled.json']]);
 await handle([{name:'daily.xlsx'},{name:'another.xlsm'}]);
 await handle([{name:'setup.json'},{name:'another.json'}]);
 assert.deepEqual(actions,[['invalid'],['invalid']]);
});

test('profile arrows work from import button, but preserve editable controls and vertical scroll',()=>{
 const {shelf,read,document}=boot({a:profile('Alpha'),b:profile('Beta'),c:profile('Gamma')},'a');
 const dialog=document.getElementById('dataDialog'),importButton=document.getElementById('openWorkbook'),row=byClass(shelf,'profile-shelf-row');
 importButton.focus();
 dialog.dispatch('keydown',{key:'ArrowRight',target:importButton});
 assert.equal(read().active,'b');
 assert.equal(document.activeElement,importButton);
 dialog.dispatch('keydown',{key:'ArrowRight',target:{closest:()=>true}});
 dialog.dispatch('keydown',{key:'ArrowRight',isComposing:true});
 assert.equal(read().active,'b');
 const wheel=(p)=>{let prevented=false;row.dispatch('wheel',{deltaX:0,deltaY:0,deltaMode:0,cancelable:true,...p,preventDefault(){prevented=true;}});return prevented;};
 assert.equal(wheel({timeStamp:10,deltaY:72}),false);
 assert.equal(read().active,'b');
 assert.equal(wheel({timeStamp:12,deltaX:24}),true);
 wheel({timeStamp:17,deltaX:16});assert.equal(read().active,'c');
 wheel({timeStamp:26,deltaX:-65});assert.equal(read().active,'c');
 wheel({timeStamp:250,deltaX:-72});assert.equal(read().active,'b');
 row.dispatch('pointerdown',{pointerType:'touch',isPrimary:true,pointerId:1,clientX:30,clientY:80});
 row.dispatch('pointercancel',{pointerId:1});
 row.dispatch('pointerup',{pointerId:1,clientX:100,clientY:80});assert.equal(read().active,'b');
});

test('local JSON import retains existing profiles, remembers distinct names, and deduplicates the same imported copy',async()=>{
 const {mergeLocalProfiles}=await import('../src/import/mapping/profiles.js');
 const current={version:1,active:'field',profiles:{field:{name:'Warehouse',file:{},paste:{},locationRules:{eligibleTypes:['RESERVE']}}}};
 const incoming={version:1,active:'field',profiles:{field:{name:'Warehouse',file:{},paste:{},locationRules:{eligibleTypes:['HOLD']}}}};
 const {store,origins}=mergeLocalProfiles(current,incoming);
 assert.equal(store.active,'field_import_2');
 assert.deepEqual([...origins],['field_import_2']);
 assert.equal(store.profiles.field_import_2.name,'Warehouse (2)');
 assert.equal(store.profiles.field.name,'Warehouse');
 assert.deepEqual(store.profiles.field.locationRules.eligibleTypes,['RESERVE']);
 assert.deepEqual(Object.keys(mergeLocalProfiles(store,incoming).store.profiles),['field','field_import_2']);
 assert.deepEqual(Object.keys(current.profiles),['field']);
});

test('attempting to add a distinct profile to a full shelf has no side effects',async()=>{
 const {mergeLocalProfiles}=await import('../src/import/mapping/profiles.js');
 const profiles=Object.fromEntries(Array.from({length:50},(_,i)=>['p'+i,{name:'Warehouse '+i,file:{},paste:{}}]));
 const current={version:1,active:'p0',profiles};
 const incoming={version:1,active:'extra',profiles:{extra:{name:'Extra',file:{},paste:{}}}};
 assert.equal(mergeLocalProfiles(current,incoming),null);
 assert.equal(Object.keys(profiles).length,50);
 assert.equal(current.active,'p0');
});

test('physical grades load from the active profile; canonical organization grades never fall back to local',()=>{
 const physicalGrades=[{code:'B',condition:'SELLABLE'},{code:'C-01',condition:'NON_SELLABLE'}];
 const {c}=boot({field:{name:'Warehouse',file:{},paste:{},physicalGrades}},'field');
 assert.deepEqual(c.api.physicalGrades(),physicalGrades);
 c.api.physicalGrades()[0].code='altered';
 assert.deepEqual(c.api.physicalGrades(),physicalGrades);
 c.api.setOrganizationProfile(null,true);
 assert.deepEqual(c.api.physicalGrades(),[]);
 c.api.setOrganizationProfile({text:JSON.stringify({version:1,active:'site',profiles:{
  site:{name:'Organization site',file:{},paste:{},physicalGrades:[{code:'009',condition:'NON_SELLABLE'}]}
 }}),identity:{},destination:'drive',generation:7},true);
 assert.deepEqual(c.api.physicalGrades(),[{code:'009',condition:'NON_SELLABLE'}]);
 c.api.setOrganizationProfile(null,false);
 assert.deepEqual(c.api.physicalGrades(),physicalGrades);
});

test('physical grades are optional, bounded and cannot contain conflicting conditions',()=>{
 const {validatePhysicalGrades}=require('../src/import/mapping/profiles.js');
 assert.deepEqual(validatePhysicalGrades(),[]);
 assert.throws(()=>validatePhysicalGrades([{code:'C',condition:'SELLABLE'},{code:'C',condition:'NON_SELLABLE'}]));
 for(const entry of [{code:'A',condition:'reason only'},{code:' B',condition:'SELLABLE'},{code:'C\u001fD',condition:'NON_SELLABLE'}]){
  assert.throws(()=>validatePhysicalGrades([entry]));
 }
 assert.deepEqual(validatePhysicalGrades([{code:'0009',condition:'NON_SELLABLE'}]),
  [{code:'0009',condition:'NON_SELLABLE'}]);
});

test('grade editor persists exact code and condition without altering another profile',async()=>{
 const profile={name:'Warehouse',file:{},paste:{}};
 const other={name:'Other',file:{},paste:{},physicalGrades:[{code:'X',condition:'SELLABLE'}]};
 const {c,details,document,read}=boot({field:profile,other},'field');
 const editing=details.find(el=>el.id==='physicalGradesProfileButton').click();
 const dialog=document.body.find(el=>el.tag==='dialog'&&el.open);
 const [sellable,nonSellable]=dialog.children[2].children.slice(1).map(label=>label.children[1]);
 sellable.value='0009\n A-1 ';nonSellable.value=' B-1 ';
 await dialog.find(el=>el.tag==='button'&&el.textContent==='저장').click();
 await editing;
 const definition=[{code:'0009',condition:'SELLABLE'},{code:'A-1',condition:'SELLABLE'},{code:'B-1',condition:'NON_SELLABLE'}];
 assert.deepEqual(c.api.physicalGrades(),definition);
 assert.deepEqual(read().profiles.field.physicalGrades,definition);
 assert.deepEqual(read().profiles.other.physicalGrades,other.physicalGrades);
});

test('portable lineage updates the original local identity and protects distinct same-name profiles',async()=>{
 const {mergeLocalProfiles}=await import('../src/import/mapping/profiles.js');
 const lineage='11111111-1111-4111-8111-111111111111',otherLineage='22222222-2222-4222-8222-222222222222';
 const current={version:1,active:'site',profiles:{
  site:{...profile('Warehouse'),lineage,locationRules:{eligibleTypes:['RESERVE']}},
  other:{...profile('Other'),lineage:otherLineage},
 }};
 const changed={version:1,active:'renamedKey',profiles:{renamedKey:{...profile('Updated Warehouse'),lineage,locationRules:{eligibleTypes:['HOLD']}}}};
 const first=mergeLocalProfiles(current,changed);
 assert.equal(first.store.active,'site');
 assert.deepEqual(Object.keys(first.store.profiles),['site','other']);
 assert.deepEqual(first.store.profiles.site.locationRules.eligibleTypes,['HOLD']);
 assert.equal(first.store.profiles.site.name,'Updated Warehouse');
 assert.deepEqual(first.store.profiles.other,current.profiles.other);
 assert.deepEqual(mergeLocalProfiles(first.store,changed).store,first.store);
 const conflict={version:1,active:'site',profiles:{site:{...changed.profiles.renamedKey,lineage:'33333333-3333-4333-8333-333333333333'}}};
 const copy=mergeLocalProfiles(first.store,conflict);
 assert.notEqual(copy.store.active,'site');
 assert.deepEqual(copy.store.profiles.site,first.store.profiles.site);
 assert.equal(Object.keys(copy.store.profiles).length,3);
});
test('legacy modified profile can be explicitly updated; default merge remains non-destructive',async()=>{
 const {mergeLocalProfiles,legacyProfileUpdateCandidates}=await import('../src/import/mapping/profiles.js');
 const current={version:1,active:'site',profiles:{site:{...profile('Warehouse'),locationRules:{eligibleTypes:['RESERVE'],zoneSeparator:''}}}};
 const incoming={version:1,active:'site',profiles:{site:{...profile('Warehouse'),locationRules:{eligibleTypes:['HOLD'],zoneSeparator:''}}}};
 assert.deepEqual(legacyProfileUpdateCandidates(current,incoming),[{id:'site',name:'Warehouse'}]);
 assert.equal(mergeLocalProfiles(current,incoming).store.active,'site_import_2');
 const changed=mergeLocalProfiles(current,incoming,{replaceLegacyIds:['site']});
 assert.equal(changed.store.active,'site');
 assert.deepEqual(Object.keys(changed.store.profiles),['site']);
 assert.deepEqual(changed.store.profiles.site.locationRules.eligibleTypes,['HOLD']);
 const {document,read,c}=boot(current.profiles,'site');
 const pending=importProfile(c,async()=>new TextEncoder().encode(JSON.stringify(incoming)).buffer);
 await respondToProfileImport(document,'불러오기');
 assert.equal(await pending,true);
 assert.deepEqual(Object.keys(read().profiles),['site']);
 assert.deepEqual(read().profiles.site.locationRules.eligibleTypes,['HOLD']);
});

test('work preference is validated, defaults to original recovery, and does not affect source mapping identity',async()=>{
 const {validateWorkPreferences,profileConnectionSignature,cartonConnectionSignature,mergeLocalProfiles}=await import('../src/import/mapping/profiles.js');
 assert.deepEqual(validateWorkPreferences(undefined),{primary:'returns',recovery:'original'});
 for(const primary of ['returns','outbound','inventory'])for(const recovery of ['original','primary','ask'])
  assert.deepEqual(validateWorkPreferences({primary,recovery}),{primary,recovery});
 for(const value of [null,{},[],{primary:'inbound',recovery:'ask'},{primary:'returns',recovery:'different'},{primary:'returns',recovery:'original',hidden:true}])
  assert.throws(()=>validateWorkPreferences(value));
 const p={name:'QA',file:{},paste:{},lineage:'12345678-1234-4234-8234-123456789abc'};
 const changed={...p,workPreferences:{primary:'inventory',recovery:'ask'}};
 assert.equal(profileConnectionSignature(p),profileConnectionSignature(changed));
 assert.equal(cartonConnectionSignature(p),cartonConnectionSignature(changed));
 const current={version:1,active:'qa',profiles:{qa:p}},incoming={version:1,active:'other',profiles:{other:changed}};
 const result=mergeLocalProfiles(current,incoming).store;
 assert.deepEqual(Object.keys(result.profiles),['qa']);
 assert.deepEqual(result.profiles.qa.workPreferences,changed.workPreferences);
});

test('carton admission distinguishes a previously saved equivalent from review drift or unverified storage',()=>{
 const {c,read,replaceStorage}=boot({a:profile('Alpha'),b:profile('Beta')},'a');
 const mapping={sheet:'Inventory Cartons',headers:{receipt:'Location',id:'Carton ID',sku:'SKU',name:'Product Name',qty:'Expected Units'}};
 const prefs=c.api.cartonProfile();
 const original=read();
 const changed=structuredClone(original);
 changed.profiles.a.cartonMappings={inventory:mapping};
 const admit=prefs.beginConnection();
 assert.equal(admit('inventory',mapping),'save');
 replaceStorage(JSON.stringify(changed));
 assert.equal(admit('inventory',mapping),null);
 assert.equal(prefs.current(),false);
 const reuse=prefs.beginConnection();
 assert.equal(reuse('inventory',mapping),'reuse');
 assert.equal(reuse('inventory',null),null);
 assert.equal(reuse('inventory',{...mapping,sheet:'Other'}),null);
 assert.equal(reuse('inventory',{...mapping,headers:{...mapping.headers,barcode:'Barcode'}}),null);
 assert.equal(reuse('outbound',mapping),null);
 c.api.saveCartonMapping('a','inventory',{...mapping,sheet:'Other'});
 assert.deepEqual(read(),changed);
 for(const raw of [null,'{',JSON.stringify({...changed,active:'b'}),JSON.stringify({...changed,profiles:{a:{...changed.profiles.a,file:null}}})]){
  replaceStorage(raw);
  assert.equal(prefs.beginConnection()('inventory',mapping),null);
 }
 const catalogChanged=structuredClone(changed);
 catalogChanged.profiles.a.file=profile('Alpha','New Master').file;
 replaceStorage(JSON.stringify(catalogChanged));
 assert.equal(prefs.beginConnection()('inventory',mapping),null);
});

test('a different remembered carton mapping cannot be replaced by a matching proposal from stale storage',()=>{
 const mapping={sheet:'Inventory Cartons',headers:{receipt:'Location',sku:'SKU',name:'Product Name',qty:'Expected Units'}};
 const {c,read,replaceStorage}=boot({a:{...profile('Alpha'),cartonMappings:{inventory:mapping}}},'a');
 const updated=read();
 const proposed={...mapping,headers:{...mapping.headers,barcode:'Product Barcode'}};
 updated.profiles.a.cartonMappings.inventory=proposed;
 replaceStorage(JSON.stringify(updated));
 assert.equal(c.api.cartonProfile().beginConnection()('inventory',proposed),null);
});
