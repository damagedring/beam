import { expect } from '@playwright/test';
import { test } from './beam-fixture.mjs';

test('saved return work reads 0.14-style split sheets without applying them and exports only reviewed scans', async ({beam:page})=>{
  const result=await page.evaluate(async()=>{
    const load=path=>import(new URL(path,document.baseURI));
    const [{createReturnWorkReader},{selectReturnWork,reviewReturnWork,exportReturnWork,createReturnWorkStore},
      {createWorkDelta},{workFields},{validateReturnsWorkSession},{getIndex},{MappingCore},{checkedWorkJSONSize},
      {createReturnsRecoveryScope},{createWorkbookSource}]=await Promise.all([
      load('features/returns/work-management-source.js'),load('features/returns/work-management.js'),
      load('features/returns/work-delta.js'),load('features/returns/work-session.js'),load('features/returns/work-session-codec.js'),
      load('domain/reconcile.js'),load('import/mapping/profiles.js'),load('features/returns/work-size.js'),
      load('features/returns/recovery.js'),load('import/workbook-source.js'),
    ]);
    const at='2026-04-20T02:30:00.000Z';
    const scan=(id,batch,barcode,receipt,qty=1)=>({id,batch,barcode,...(receipt?{receipt}:{}),kind:'barcode',at,qty});
    const checkpoint={version:1,workNumber:1,currentBatch:'first',searchMode:'b2b',receipt:'ASN-A',
      data:{raw:[
        {receipt:'ASN-A',seller:'Fiction Store',storeCode:'0007',returnTracking:'0011',barcode:'0001',sku:'SKU-A',qty:8},
        {receipt:'ASN-C',seller:'Fiction Store',storeCode:'0007',returnTracking:'0022',barcode:'0001',sku:'SKU-A',qty:6},
        {receipt:'B2C',returnChannel:'b2c',barcode:'0001',sku:'SKU-A',qty:1},
      ],sku:[
        {sku:'SKU-A',barcode:'0001'},{sku:'SKU-PACK',barcode:'0003',intakeItemType:'PACKAGING'},
        {sku:'SKU-X',barcode:'0002'},
      ],loc:[]},customerNames:{},scans:[scan('same-a','first','0001','ASN-A'),scan('same-b','first','0001','ASN-A'),
        scan('pack','first','0003','ASN-A')],
      archivedScans:[scan('archived','previous','0001','ASN-A')],pending:[],audit:[
        {id:'history-undo',at,action:'오더 최근 입력 취소',receipt:'ASN-A',events:[scan('undone','first','0001','ASN-A')]},
      ],workSheets:[
        {workNumber:2,currentBatch:'third',workName:'Parcel recount',workWaybill:'00003150',searchMode:'b2b',receipt:'ASN-C',scans:[scan('moved','third','0001','ASN-A',2)],
          pending:[{...scan('outside','third','0002',''),holdOrigin:'ASN-C',holdForStore:'Fiction Store'}],
          audit:[{id:'history',at,action:'스캔',receipt:'ASN-C',events:[scan('moved','third','0001','ASN-C',2)]}]},
        {workNumber:3,currentBatch:'customer',searchMode:'b2c',receipt:'B2C',scans:[scan('customer-scan','customer','0001','B2C')],pending:[],audit:[]},
      ]};
    let live=structuredClone(checkpoint);
    const original=JSON.stringify(live);
    let fingerprint={status:'ready',root:'a'.repeat(64)};
    const args={getState:()=>live,isEnglish:()=>true,workFields,Engine:{getIndex,validateSession:validateReturnsWorkSession},
      MappingCore,ReferenceFingerprint:{request:()=>fingerprint,domain:'test-reference-v1'},awaitReferenceFingerprint:async()=>fingerprint.root,
      checkedWorkJSONSize};
    const workDelta=createWorkDelta(args);
    const recoveryScope=createReturnsRecoveryScope({state:()=>live,preparePayload:workDelta.preparePayload,validateEnvelope:workDelta.validateEnvelope,
      validateSession:validateReturnsWorkSession,index:data=>getIndex(data).rawByReceipt,finish(){throw Error('Must not change active work');}});
    const reader=createReturnWorkReader({workDelta,recoveryScope});
    const file=value=>new File([typeof value==='string'?value:JSON.stringify(value)],'0.14 work.json');
    const parts=await reader.fromFile(file(checkpoint));
    const delta=await workDelta.prepareSave();
    const fromDelta=await reader.fromFile(file(delta.text));
    const recovery=await recoveryScope.prepare();
    const fromRecovery=reader.fromRecovery(JSON.parse(recovery.text));
    fingerprint={status:'ready',root:'b'.repeat(64)};
    let mismatched=false;
    try{await reader.fromFile(file(delta.text));}catch{mismatched=true;}
    const selection=selectReturnWork([...parts,...fromDelta],['first','third']);
    const distinct=selectReturnWork(parts,['first','third']);
    let conflicting=false;
    const edited=structuredClone(parts[0]);edited.observations=edited.observations.slice(1);
    try{selectReturnWork([...parts,edited],['first','third']);}catch{conflicting=true;}
    const before=reviewReturnWork(distinct);
    const decision=new Map([
      ['same-a',{grades:[{code:'A',condition:'SELLABLE',qty:1}]}],
      ['same-b',{grades:[{code:'A',condition:'SELLABLE',qty:1}]}],
      ['moved',{grades:[{code:'A',condition:'SELLABLE',qty:1},{code:'DP',condition:'NON_SELLABLE',qty:1}]}],
      ['outside',{include:true,grades:[{code:'DP',condition:'NON_SELLABLE',qty:1}]}],
    ]);
    const header=['ASN','SKU','Store Code','Inventory State','Return Reason Code','Quantity','Shipping label'];
    const layout={header,columns:{receipt:0,sku:1,storeCode:2,expectedInventoryStatus:3,returnReasonCode:4,qty:5,returnTracking:6}};
    let blocked=false;
    try{exportReturnWork(distinct,new Map(),layout);}catch{blocked=true;}
    const evidence=reviewReturnWork(selection,decision);
    const book=exportReturnWork(selection,decision,layout,true);
    const read=await createWorkbookSource(new File([book],'new-asn.xlsx')).openRead({MetadataParser:DOMParser,language:'en'});
    const sheets=[];
    for(let i=1;i<=2;i++){
      const xml=await read.xml('xl/worksheets/sheet'+i+'.xml');
      sheets.push([...xml.getElementsByTagNameNS('*','row')].map(row=>[...row.children].map(cell=>[cell.textContent,cell.getAttribute('t')])));
    }
    const a=createReturnWorkStore('personal-one'), b=createReturnWorkStore('personal-two');
    const draft={id:'fictional-job',name:'Fiction return',selection,decisions:decision};
    const first=await a.save(draft);
    const overlap=await a.save({...draft,name:'Different'},null);
    const reloaded=await createReturnWorkStore('personal-one').read(draft.id);
    return {
      workDetails:[parts,fromDelta,fromRecovery].map(list=>[list[1].link.workName,list[1].link.workWaybill]),
      parts:parts.map(p=>[p.batch,p.scanUnits]), restored:fromRecovery.map(p=>p.scanUnits), same:original===JSON.stringify(live),
      mismatched, conflicting, blocked, before:before.unresolved.map(x=>x.reason), observed:evidence.observed,
      included:evidence.included, excluded:evidence.excluded, sheets, first, overlap,
      preserved:reloaded.name, qty:reviewReturnWork(reloaded.selection,reloaded.decisions).included,
      other:await b.list(), size:(await a.list()).length,
    };
  });
  expect(result).toMatchObject({workDetails:Array(3).fill(['Parcel recount','00003150']),parts:[['first',3],['third',3]],restored:[3,3],same:true,mismatched:true,conflicting:true,
    blocked:true,before:['grade','grade','grade','pending'],observed:6,included:5,excluded:1,first:true,overlap:false,
    preserved:'Fiction return',qty:5,other:[],size:1});
  const [order,trace]=result.sheets;
  expect(order[0].map(c=>c[0])).toEqual(['ASN','SKU','Store Code','Inventory State','Return Reason Code','Quantity','Shipping label']);
  expect(order.slice(1).map(r=>r.slice(0,6).map(c=>c[0]))).toEqual([
    ['','SKU-A','0007','SELLABLE','A','3'],
    ['','SKU-A','0007','NON_SELLABLE','DP','1'],['','SKU-X','0007','NON_SELLABLE','DP','1'],
  ]);
  expect(order.slice(1).every(r=>r[2][1]==='inlineStr'&&r[5][1]==='n'&&r[6][0]==='')).toBe(true);
  expect(trace[3].slice(0,3).map(c=>c[0])).toEqual(['','','third']);
  expect(trace[3].slice(7).map(c=>c[0])).toEqual(['ASN-C','ASN-A','0022']);
});
