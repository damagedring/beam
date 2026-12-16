import {compareLegacyChecks} from './physical-legacy-comparison.js';
import {exportBlindFolderXlsx} from './work-folder-blind-export.js';
import {historyRowText,returnHistoryRow,returnHistorySummary} from '../../components/inspection-console/history-row.js';
import { createReturnWorkSplitPanel } from './work-folder-split.js';
import { getIndex } from '../../domain/reconcile.js';
import { exportWorkFolderScans, projectWorkFolderScans, summarizeWorkOrderIds } from './work-folder-scan-export.js';
import { bindReceiptPaging } from '../../components/folder-reel/touch.js';
import { currentBlindFolderParts, finishedCountParts, readFinishedCounts } from './work-folder-sources.js';
import { createReturnWorkReader } from './work-management-source.js';
import { createReturnWorkStore, selectReturnWork, reviewReturnWork, exportReturnWork, overlappingReturnScan } from './work-management.js';
import { unfiledReturnWorkId } from './work-folder-move.js';
import { combineFolderReferences, selectFolderSubset } from './work-folder-reference.js';
import { pinInnerCartonReferences } from './inner-carton-mix.js';
import { refreshLinkedReturnWork } from './work-folder-live.js';
import { bindWorkFolderSurface, createWorkFolderView, matchFolderText } from './work-folder-view.js';

const labelFor=(p,l)=>p.link?.label || p.stores.join(' · ') || l('매장 미기재','Store not recorded');
const recordMeta=p=>[p.retainedLabel,p.link?.mode,p.link?.workWaybill,...p.waybills,...p.asns,p.scanUnits?p.scanUnits+' Units':''].filter(Boolean).join(' · ');
const fieldCount=part=>Boolean(part.blindCheck?.untracked||part.blindCheck?.fieldInspection||part.blindCheck?.productBarcodes);
function folderRecordRow(part,l){
 const {at,quantity}=returnHistorySummary({currentBatch:part.batch,scans:part.observations});
 return historyRowText({at,quantity,name:part.link?.workName,
  workflow:fieldCount(part)?l('ASN 없는 반품','ASN-less return'):l('반품 기록','Returns record'),party:part.stores.join(' · '),
  quantityLabel:l('기록 수량','Recorded'),
  scope:[part.blindCheck?.operatorName,part.retainedLabel,part.link?.mode,part.link?.workWaybill,...part.waybills,...part.asns].filter(Boolean).join(' · '),
  reference:part.link?.workName?'':part.link?.label,
 },l);
}
const normalizeCode=value=>/^[\p{L}\p{N}_.-]{1,40}$/u.test(value.trim()) ? value.trim() : '';

export function attachReturnWorkFolders({$,document,window,l,getState,workDelta,workspaceId,download,workList,confirmSplit,beforeShortcut,newWork,navigation,showHome,physicalWorkspace=()=>workspaceId,historyView,localExport,canLocalExport,printWorkTotals,archives,openBlindRecord,exportBlindFolder,canExportBlind=()=>!!exportBlindFolder}) {
  const dialog=$('workFolderDialog'), launcher=$('beamWorkFolder');
  const view=createWorkFolderView({document,l,dialog});
  const {body,el,input,row,button,moveRecordsButton,page:showPage,folder,receipt,folderRow,status}=view;
  const saveArea=$('workFolderSaveArea');
  const history=historyView({view,l,workspaceId,run,page,isOpen:()=>dialog.open,matchFolderText});
  function page(title,back,unfiled=false){saveArea.hidden=!unfiled;showPage(title,back);}
  let afterClose=null, blindFiling=null;
  const reader=createReturnWorkReader({workDelta});
  const repo=createReturnWorkStore(workspaceId);
  let active=null, imported=[], parts=[], index=0, busy=false;
  let selectedBatches=new Set(), blindProjection=null;
  const selectFolder=()=>{selectedBatches=new Set(active?.selection.batches);};
  const surface=bindWorkFolderSurface({$,document,window,navigation,showHome,dialog,launcher,l,isBusy:()=>busy,
    loadDirectory:(focusSearch=false)=>void run(()=>directory(null,focusSearch)),onClose:()=>{
      active=null;imported=[];parts=[];blindFiling=null;
      const next=afterClose;afterClose=null;return next;
    }});
  function error(message) { status.textContent=message; }
  async function run(action) {
    if(busy)return;
    busy=true; body.inert=true;
    try{await action();}
    catch(cause){
      error(cause?.message===overlappingReturnScan
        ? l('같은 스캔에서 나온 기록이 겹쳐요. 원본이나 그 스캔을 가져온 반송장 기록 중 하나만 선택해 주세요.',
            'These records share the same scans. Choose either the original or one inspection that imported it.')
        : l('작업폴더를 열거나 저장하지 못했어요. 최신 기록인지 확인하고 다시 시도해 주세요.',
            'Could not open or save the folder. Check your latest records and try again.'));
    }
    finally{busy=false; body.inert=false;}
  }
  function currentParts() {
    const state=getState();
    const snapshots=state.scans.length || state.pending?.length || state.workSheets?.length ? reader.fromState(state) : [];
    const known=new Map(snapshots.map(part=>[part.batch,part]));
    for(const job of workList.list()){
      const part=known.get(job.batch)??{batch:job.batch,stores:[],waybills:[],asns:[],scanUnits:0,observations:[]};
      known.set(job.batch,{...part,link:{label:job.mode==='B2C'?(job.workName||l('작업 ','Work ')+job.number):job.label,mode:job.mode,workName:job.workName,workWaybill:job.workWaybill}});
    }
    return [...known.values()];
  }
  function folderParts() {
    if(!active)return [];
    const links=new Map(active.selection.workLinks??[]), live=new Map(workList.list().map(job=>[job.batch,job]));
    const latest=new Map(links.size ? currentParts().map(part=>[part.batch,part]) : []);
    const blindChecks=new Map((active.selection.blindChecks??[]).map(check=>[check.batch,check]));
    return active.selection.batches.map(batch=>{
      const source=links.get(batch)?.mode==='B2B'&&latest.get(batch)?.link?.mode==='B2B' ? latest.get(batch) : null;
      const events=source?.observations??active.selection.observations.filter(e=>e.batch===batch);
      const distinct=xs=>[...new Set(xs.filter(Boolean))];
      const retainedLabel=!source&&links.get(batch)?.mode==='B2B'?l('보관본','Saved snapshot'):'';
      const blindCheck=blindChecks.get(batch);
      return {batch,blindCheck,retainedLabel,link:links.has(batch) ? live.get(batch)??links.get(batch) : null,observations:events,stores:distinct(events.map(e=>e.store)),waybills:blindCheck?.untracked?[]:distinct(events.map(e=>e.physicalWaybill||e.waybill)),
        asns:distinct(events.map(e=>e.assignedAsn||e.observedAsn)),scanUnits:events.reduce((a,e)=>a+e.qty,0)};
    }).filter(p=>p.observations.length||p.link);
  }
  const inboxName=()=>l('미분류 작업','Unfiled work');
  const movedRecordsName=()=>l('미분류로 옮긴 기록','Records moved to Unfiled');
  const unfiledFrom=folders=>{
    const filed=new Set(folders.flatMap(folder=>folder.batches));
    return workList.list().filter(job=>!filed.has(job.batch));
  };
  function reopen(job,asn){
    if(!workList.open(job.batch,asn)){
      error(l('작업을 열지 못했어요. 입력 중인 스캔과 검수 대상 고정을 확인해 주세요.','Check for a pending scan or a locked order before opening work.'));
      return;
    }
    afterClose=workList.focus;
    surface.close();
  }
  function editWorkDetails(job,back){
    page(l('작업 정보','Work details'),back);
    view.workDetailsForm(job,details=>{
      if(!workList.saveDetails(job.batch,details))return false;
      back();
      status.textContent=l('작업 정보를 저장했어요.','Work details saved.');
      return true;
    });
  }
  const selectSplit=createReturnWorkSplitPanel({view,l,workList,confirmSplit,repo,page,run,error,
    isOpen:()=>dialog.open, showCreated:job=>liveDetail(job,()=>void run(()=>inbox()))});
  function liveActions(job,back){
    if(job.workWaybill)body.append(el('p',l('실물 반송장번호','Physical return waybill')+' · '+job.workWaybill));
    body.append(button(l('작업 정보 편집','Edit work details'),()=>editWorkDetails(job,back),'work-folder-tertiary'));
    body.append(button(l('작업 열기','Open work'),()=>reopen(job),'work-folder-primary'));
    if(workList.splitWork(job.batch).orders?.length)body.append(button(l('ASN을 새 작업으로 분리','Split an ASN into new work'),
      ()=>selectSplit(job,back),'work-folder-tertiary'));
    for(const order of job.orders){
      body.append(row(order.label,order.status,()=>reopen(job,order.id)));
    }
  }
  function liveDetail(job,back){
    const current=workList.list().find(item=>item.batch===job.batch);
    if(!current){back();return;}
    page(current.label,back);liveActions(current,()=>liveDetail(current,back));
  }
  async function inbox(checked=new Set()){
    const folders=await repo.list();if(!dialog.open)return;
    const jobs=unfiledFrom(folders), moved=folders.find(record=>record.id===unfiledReturnWorkId);
    page(inboxName(),()=>void run(()=>directory()),true);
    workList.updateSave();
    const search=input(l('작업 이름 · ASN 검색','Search work or ASN'));
    const selected=new Set(jobs.filter(job=>checked.has(job.batch)).map(job=>job.batch));
    const list=el('div','','work-folder-list');
    const file=button(l('폴더에 담기','Add to folder'),()=>void run(()=>directory(selected)),'work-folder-primary');
    const paint=()=>{
      const jobsShown=jobs.map(job=>({job,...returnHistoryRow(job,l)})).filter(({job,title,detail})=>
        matchFolderText([title,detail,job.workWaybill,...job.orders.map(order=>order.label)].join(' '),search.value));
      list.replaceChildren(...jobsShown.map(({job,title,detail})=>{
        const group=el('div','','work-folder-select-row'),label=el('label'),check=el('input');
        check.type='checkbox';check.checked=selected.has(job.batch);check.setAttribute('aria-label',job.label);
        check.onchange=()=>{if(check.checked)selected.add(job.batch);else selected.delete(job.batch);file.disabled=!selected.size;};
        label.append(check);
        group.append(label,row(title,detail,()=>liveDetail(job,()=>void run(()=>inbox(selected)))));
        return group;
      }));
      const showMoved=moved?.batches.length&&matchFolderText(movedRecordsName(),search.value);
      if(showMoved)list.prepend(row(movedRecordsName(),String(moved.batches.length),()=>void run(async()=>{
        active=await repo.read(unfiledReturnWorkId);if(active){selectFolder();detail();}
      })));
      if(!jobsShown.length&&!showMoved)list.append(el('p',search.value?l('검색 결과가 없어요.','No matching work.'):l('미분류 작업이 없어요.','No unfiled work.')));
      file.disabled=!selected.size;
    };
    search.oninput=paint;paint();
    body.append(search,list,file,button(l('＋ 새 작업','＋ New work'),()=>{
      afterClose=newWork;surface.close();
    },'work-folder-tertiary'));
  }
  async function directory(preset=null,focusSearch=false) {
    if(!dialog.open)return;
    active=null;
    page(preset?l('담을 폴더 선택','Choose a folder'):l('작업폴더','Work folders'),preset&&!blindFiling?()=>void run(()=>inbox(preset)):undefined);
    const search=input(l('폴더 이름으로 검색','Search folder names'));
    const list=el('div','','work-folder-list');
    const unfiledCount=preset?null:await repo.unlinkedCount(workList.list().map(job=>job.batch),unfiledReturnWorkId);
    if(!dialog.open)return;
    const unfiled=row(inboxName(),String(unfiledCount??''),()=>void run(()=>inbox()));
    let requestVersion=0,initial=true,searchTimer;
    async function load(after=null) {
      const current=++requestVersion,query=search.value;
      const result=await repo.page({after, limit:40,
        matches:r=>r.id!==unfiledReturnWorkId&&matchFolderText(r.name,query)});
      if(current!==requestVersion||!dialog.open||!list.isConnected)return;
      const choices=result.rows.map(record=>
        row(record.name,new Date(record.updatedAt).toLocaleString(),()=>void run(async()=>{
          active=await repo.read(record.id,record.revision);
          if(!active)throw Error('Saved folder disappeared');
          selectFolder();
          if(preset)picker(false,preset);else detail();
        })));
      const showInbox=!preset&&matchFolderText(inboxName(),query);
      const showHistory=!preset&&matchFolderText(history.title(),query);
      const archive=showHistory?[folderRow(history.title(),l('읽기 전용','Read only'),()=>void run(()=>history.directory(()=>void run(directory))))]:[];
      list.replaceChildren(...(showInbox?[unfiled]:[]),...archive,...choices);
      if(!list.children.length)list.append(el('p',query ? l('검색 결과가 없어요.','No matching folders.') : l('아직 작업폴더가 없어요.','No work folders yet.')));
      if(result.next!==null){
        const more=button(l('이전 폴더 보기','Older folders'),()=>{more.disabled=true;void run(()=>load(result.next));},'work-folder-tertiary');
        list.append(more);
      }
      if(!initial&&after!==null)requestAnimationFrame(()=>choices[0]?.focus());
      initial=false;
    }
    search.oninput=()=>{
      requestVersion++;clearTimeout(searchTimer);
      searchTimer=setTimeout(()=>void load().catch(()=>error(l('폴더를 열지 못했어요.','Could not open folders.'))),100);
    };
    body.append(search,list,button(l('＋ 새 작업폴더','＋ New folder'),()=>picker(true,preset),'work-folder-primary'));
    await load();
    if(!preset&&archives?.enabled())body.append(
      button(l('보관 검수 파일 열기','Open .beam inspection'),event=>archives.open(event.currentTarget),'work-folder-tertiary'),
      button(l('검수 보관 파일 설정','Inspection archive settings'),event=>archives.settings(event.currentTarget),'work-folder-tertiary'),
    );
    if(!preset&&canLocalExport())body.append(button(l('검수 기록 내보내기','Export inspection records'),()=>void run(async()=>{
      const result=await localExport();
      if(!dialog.open||!canLocalExport())return;
      if(!result.size){
        error(result.partial?l('저장된 기록을 모두 읽지 못했어요. 다시 시도해 주세요.','Some saved records could not be read. Try again.')
          :l('내보낼 검수 기록이 없어요.','No inspection records to export.'));
        return;
      }
      const exportedAt=result.at.slice(0,19).replaceAll(':','-');
      download('Beam-inspections-'+exportedAt+'Z.json',result.json,'application/json');
      error(result.partial
        ?l('일부 기록이나 항목이 빠졌어요. 내보낸 파일에서 제외 정보를 확인해 주세요.','Some records or fields were omitted. Check the downloaded file for details.')
        :l('검수 기록을 JSON 한 파일로 내보냈어요.','Inspection records JSON downloaded.'));
    }),'work-folder-tertiary'));
    if(focusSearch)requestAnimationFrame(()=>{if(dialog.open&&search.isConnected)search.focus({preventScroll:true});});
  }
  $('workSidebarToggle').onclick=()=>{beforeShortcut();surface.showShortcut(() => void run(inbox),$('fileMenuButton'));};
  function picker(create,preset=null) {
    page(create?l('새 작업폴더','New folder'):l('기록 추가','Add records'),preset?()=>void run(()=>directory(preset)):create?()=>void run(directory):detail);
    const name=input(l('폴더 이름','Folder name')); name.maxLength=160;
    const search=input(l('매장 · 반송장 · ASN 검색','Search store, tracking, or ASN'));
    const list=el('div','','work-folder-list'),file=el('input');
    file.type='file';file.accept='.json,application/json';file.hidden=true;
    const existing=new Set(active?.selection.batches), selected=new Set([...(preset??[])].filter(id=>!existing.has(id)));
    const pickerParts=()=>preset?parts.filter(part=>preset.has(part.batch)):parts;
    const save=button(create?l('폴더 만들기','Create folder'):l('기록 담기','Add selected records'),()=>void run(async()=>{
      const entries=selectReturnWork(parts,[...selected]);
      const current=active?.selection;
      const selection=current ? {...entries,batches:[...current.batches,...entries.batches],
        observations:[...new Map([...current.observations,...entries.observations].map(e=>[e.id,e])).values()],
        ...combineFolderReferences(current,entries)}:entries;
      selection.workLinks=[...new Map([...(current?.workLinks??[]),...parts.filter(part=>part.link&&entries.batches.includes(part.batch)).map(part=>[part.batch,part.link])])];
      if(current){
        const prior=new Map(current.observations.map(e=>[e.id,e]));
        if(entries.observations.some(e=>prior.has(e.id)&&JSON.stringify(prior.get(e.id))!==JSON.stringify(e))){
          error(l('같은 스캔의 서로 다른 버전이 있어요. 원본 기록을 확인해 주세요.','Conflicting versions of one scan. Check the original work files.'));return;
        }
      }
      const decisions=new Map(active?.decisions);
      for(const e of entries.observations)if(e.physicalGrade)decisions.set(e.id,{waybill:e.physicalWaybill,grades:[e.physicalGrade]});
      const draft={...(active??{}),decisions,id:active?.id??window.crypto.randomUUID(),name:create?name.value.trim():active.name,selection,
        innerCartons:pinInnerCartonReferences(active?.innerCartons??[],current?.reference)};
      const allSelected=!current || current.batches.every(batch=>selectedBatches.has(batch));
      if(await persist(draft,active?.revision??null)){
        if(allSelected)selectFolder();
        if(blindFiling){
          const filed=blindFiling, folder={id:active.id,name:active.name};
          blindFiling=null;
          if(filed.onFiled){afterClose=()=>filed.onFiled(folder);surface.close();return;}
        }
        detail();
      }
    }),'work-folder-primary');
    const sync=()=>{save.disabled=!selected.size || (create&&!name.value.trim());};
    const paint=()=>{
      list.replaceChildren(...pickerParts().filter(p=>matchFolderText([labelFor(p,l),recordMeta(p)].join(' '),search.value)).map(p=>{
        const line=el('label','','work-folder-choice'),check=el('input');
        check.type='checkbox';check.checked=existing.has(p.batch)||selected.has(p.batch);check.disabled=existing.has(p.batch);
        check.onchange=()=>{if(check.checked)selected.add(p.batch);else selected.delete(p.batch);sync();};
        line.append(check,el('span',labelFor(p,l)),el('small',recordMeta(p)));return line;
      }));
      if(!list.children.length)list.append(el('p',l('담을 기록이 없어요. 저장한 작업파일을 불러올 수 있어요.','No records to add. You can import a saved Beam work file.')));
      sync();
    };
    let physical=blindFiling?[blindFiling.part]:[];
    const loadParts=()=>{parts=[...new Map([...currentParts(),...physical,...imported].map(p=>[p.batch,p])).values()];paint();};
    file.onchange=async()=>{
      const chosen=file.files[0];file.value='';if(!chosen)return;
      await run(async()=>{
        let next;
        try{next=await reader.fromFile(chosen);}
        catch{error(l('작업파일을 읽지 못했어요. 기록 전용 파일이면 기존 기준 데이터를 먼저 연결해 주세요.','Could not read the work file. For records-only backups, load the original reference data first.'));return;}
        const known=new Map(parts.map(p=>[p.batch,p.observations]));
        if(next.some(p=>known.has(p.batch)&&JSON.stringify(p.observations)!==JSON.stringify(known.get(p.batch)))){
          error(l('이미 읽은 기록과 내용이 달라요. 원본 작업파일을 확인해 주세요.','An imported record conflicts with a record already loaded. Check the original files.'));return;
        }
        imported.push(...next);loadParts();status.textContent=l('원본은 그대로 두고 기록을 읽었어요.','Read records without changing the originals.');
      });
    };
    if(create)body.append(name);
    search.oninput=paint;name.oninput=sync;
    body.append(search);
    if(!preset)body.append(button(l('0.14 작업파일 불러오기','Import a 0.14 work file'),()=>file.click(),'work-folder-tertiary'),file);
    body.append(list,save);
    if(preset){loadParts();return;}
    void run(async()=>{
      const scope=physicalWorkspace();
      physical=await readFinishedCounts(getState().data,scope);
      if(scope!==physicalWorkspace())return;
      loadParts();
    });
  }
  async function persist(draft,revision) {
    if(!await repo.save(draft,revision)){
      error(l('다른 창에서 이 폴더를 변경했어요. 닫고 다시 열어 주세요.','This folder changed in another tab. Close and reopen it.'));return false;
    }
    active=await repo.read(draft.id);return true;
  }
  function detail(){showDetails(false,selectedBatches);}
  function showDetails(moving,chosen) {
    const fromInbox=active.id===unfiledReturnWorkId;
    page(moving?l('옮길 기록 선택','Select records to move'):fromInbox?movedRecordsName():active.name,
      moving?detail:()=>void run(fromInbox?()=>inbox():directory));
    const records=folderParts(), list=el('div','','work-folder-list');
    const fieldFolder=!moving&&records.length>0&&records.every(fieldCount);
    const fieldTotals=el('p','','work-folder-field-totals');
    const tallyFor=part=>{
      const reference=part.blindCheck.reference?.rows??[];
      const {rows,unresolvedUnits}=compareLegacyChecks(reference,part.observations);
      const stats={actual:BigInt(unresolvedUnits),planned:0n,short:0n,excess:0n,unknown:BigInt(unresolvedUnits),hasPlan:false,partial:reference.some(r=>r.checked===null)};
      for(const r of rows){
        stats.actual+=BigInt(r.actual);
        if(r.planned===null){stats.unknown+=BigInt(r.actual);continue;}
        stats.hasPlan=true;stats.planned+=BigInt(r.planned);
        if(r.delta<0)stats.short+=BigInt(-r.delta);
        if(r.delta>0)stats.excess+=BigInt(r.delta);
      }
      return stats;
    };
    const fieldStats=fieldFolder?new Map(records.map(part=>[part.batch,tallyFor(part)])):null;
    const counts=(actual,planned,hasPlan,partial)=>actual+' / '+(hasPlan?planned+(partial?'+':''):'—')+' EA';
    if(fieldFolder){fieldTotals.setAttribute('aria-live','polite');body.append(fieldTotals);}
    else if(records.length)body.append(folder(records[0],records.length));
    const master=el('input'); master.type='checkbox';
    const selectAll=el('label','','work-folder-select-all');
    const tally=el('small');
    selectAll.append(master,el('span',l('전체 선택','Select all')),tally);
    const items=records.map((p,i)=>{
      const group=el('div','','work-folder-select-row'), hit=el('label'), check=el('input');
      check.type='checkbox';check.setAttribute('aria-label',[labelFor(p,l),recordMeta(p)].join(' · '));
      hit.append(check);
      const recordAction=()=>{if(moving){check.checked=!check.checked;check.onchange();}else{index=i;peek();}};
      const summary=folderRecordRow(p,l);
      if(fieldStats){
        const st=fieldStats.get(p.batch);
        const diffs=[st.short?l('부족 '+st.short,'Short '+st.short):'',st.excess?l('초과 '+st.excess,'Excess '+st.excess):'',
          st.unknown?l('미대조 '+st.unknown,'Uncompared '+st.unknown):''].filter(Boolean);
        const record=row(p.blindCheck.store,[summary.title,summary.detail].filter(Boolean).join(' · '),recordAction);
        const metrics=el('div','','work-folder-field-metrics');
        metrics.append(el('strong',counts(st.actual,st.planned,st.hasPlan,st.partial)),el('small',diffs.join(' · ')||
          (st.hasPlan&&!st.partial?l('일치','Matched'):l('미대조','No comparison'))));
        group.classList.add('work-folder-field-row');group.append(hit,record,metrics);
      }else group.append(hit,row(summary.title,summary.detail,recordAction));
      check.onchange=()=>{if(check.checked)chosen.add(p.batch);else chosen.delete(p.batch);sync();};
      return {group,check,batch:p.batch};
    });
    const confirm=button(l('합산 확인','Review totals'),()=>void run(review),'work-folder-primary');
    const move=button(l('옮길 곳 선택','Choose destination'),()=>void run(()=>moveDestination(chosen)),'work-folder-primary');
    const hint=el('small',l('합산할 반품 검수 기록을 선택해 주세요.','Select return inspection records to review totals.'));
    hint.id='workFolderTotalsHint';
    confirm.setAttribute('aria-describedby',hint.id);
    const exportActions=el('div','','work-folder-export'), formats=el('fieldset'),beamLabel=el('label'), xlsxLabel=el('label');
    const xlsx=el('input'),beam=el('input'),formatHelp=el('small');
    xlsx.type=beam.type='radio';xlsx.name=beam.name='workFolderFormat';xlsx.checked=true;
    const beamText=el('span','.beam');
    xlsxLabel.append(xlsx,el('span',l('합산 XLSX','Combined XLSX')));beamLabel.append(beam,beamText);
    formats.append(el('legend',l('파일 형식','File format')),xlsxLabel,beamLabel);
    const updateFormat=()=>{formatHelp.textContent=beam.checked?l('Beam에서 원래 검수 기록을 열 때','To open the original count in Beam'):
      l('매장별 대조와 SKU 합계를 볼 때','To review stores and SKU totals');};
    formats.onchange=updateFormat;updateFormat();
    const scope=()=>selectedBatches.size>0&&[...selectedBatches].every(batch=>records.some(p=>p.batch===batch&&fieldCount(p)));
    const dl=button(l('다운로드','Download'),event=>void run(async()=>{
      if(!scope())return;
      const folder=active, batches=new Set(selectedBatches), chosenFormat=beam.checked?'beam':'xlsx';
      const current=await repo.read(folder.id);
      if(active!==folder||current?.revision!==folder.revision||!dl.isConnected||
        batches.size!==selectedBatches.size||[...batches].some(batch=>!selectedBatches.has(batch)))return;
      if(chosenFormat==='beam'){
        if(!canExportBlind()||batches.size!==1)return;
        const check=folder.selection.blindChecks.find(c=>batches.has(c.batch));
        await exportBlindFolder(check,dl,()=>dialog.open&&dl.isConnected&&active===folder&&
          selectedBatches.size===batches.size&&[...batches].every(batch=>selectedBatches.has(batch)));
        return;
      }
      download('Beam-Store-Return-Totals.xlsx',exportBlindFolderXlsx(folder.selection,batches,l('ko','en')==='en'),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      status.textContent=l('XLSX 다운로드를 확인해 주세요.','Check your XLSX download.');
    }),'work-folder-primary');
    const sync=()=>{
      for(const {check,batch} of items) check.checked=chosen.has(batch);
      const count=items.filter(({check})=>check.checked).length;
      master.checked=items.length>0 && count===items.length;
      master.indeterminate=count>0 && count<items.length;
      master.disabled=!items.length;
      tally.textContent=l(count+' / '+items.length+'건',count+' / '+items.length+' records');
      move.disabled=!count;
      if(fieldStats){
        const selected=records.filter(p=>chosen.has(p.batch)), stores=new Set(selected.map(p=>p.blindCheck.store)).size;
        let actual=0n,planned=0n,hasPlan=false,partial=false;
        for(const p of selected){
          const t=fieldStats.get(p.batch);
          actual+=t.actual;planned+=t.planned;hasPlan||=t.hasPlan;partial||=t.partial||!t.hasPlan;
        }
        const quantity=counts(actual,planned,hasPlan,partial);
        fieldTotals.textContent=count?l('선택한 '+stores+'개 매장 · 실물 / 예정 '+quantity,'Selected '+stores+' stores · Actual / Planned '+quantity):
          l('내보낼 매장 기록을 선택해 주세요.','Select store records to export.');
      }
      const canReview=records.some(part=>selectedBatches.has(part.batch)&&part.observations.length)||
        active.selection.observations.some(event=>selectedBatches.has(event.batch));
      confirm.disabled=!canReview;hint.hidden=canReview;
      const blind=scope();exportActions.hidden=!blind;
      confirm.hidden=blind;
      beam.disabled=!canExportBlind()||selectedBatches.size!==1;
      beamLabel.hidden=!canExportBlind();
      beamText.textContent=selectedBatches.size===1?'.beam':l('.beam · 검수 1건 선택','.beam · select one inspection');
      if(beam.disabled)xlsx.checked=true;
      updateFormat();
    };
    master.onchange=()=>{chosen.clear();if(master.checked)for(const part of records)chosen.add(part.batch);sync();};
    list.append(...items.map(({group})=>group));
    body.append(selectAll,list);
    if(moving){body.append(move);sync();return;}
    const actions=el('div','','work-folder-nav');
    if(!fromInbox)actions.append(button(l('＋ 기록 추가','＋ Add records'),()=>picker(false),'work-folder-tertiary'));
    if(records.length)actions.append(moveRecordsButton(()=>showDetails(true,new Set())));
    if(actions.children.length)body.append(actions);
    exportActions.append(formats,dl,formatHelp);
    body.append(hint,confirm,exportActions);
    sync();
  }
  async function moveDestination(chosen,query='') {
    const folders=await repo.list();
    if(!dialog.open)return;
    const origin=active, existing=folders.filter(folder=>folder.id!==origin.id&&folder.id!==unfiledReturnWorkId);
    const unfiled=folders.find(folder=>folder.id===unfiledReturnWorkId);
    page(l('옮길 곳 선택','Choose destination'),()=>showDetails(true,chosen));
    const search=input(l('폴더 이름으로 검색','Search folder names')),list=el('div','','work-folder-list');
    search.value=query;
    const render=()=>{
      const targets=existing.filter(folder=>matchFolderText(folder.name,search.value));
      const options=targets.map(folder=>folderRow(folder.name,l(folder.batches.length+'건',folder.batches.length+' records'),()=>confirmMove(folder,chosen,search.value)));
      if(origin.id!==unfiledReturnWorkId&&matchFolderText(inboxName(),search.value)){
        options.unshift(folderRow(inboxName(),l('폴더에서 빼기','Remove from folder'),()=>confirmMove(unfiled??{id:unfiledReturnWorkId,name:inboxName()},chosen,search.value)));
      }
      list.replaceChildren(...options);
      if(!options.length)list.append(el('p',l('해당하는 폴더가 없어요.','No matching folders.')));
    };
    search.oninput=render;render();
    body.append(search,list,button(l('＋ 새 작업폴더','＋ New folder'),()=>confirmMove(null,chosen,search.value),'work-folder-tertiary'));
    if(focusSearch)requestAnimationFrame(()=>{if(dialog.open&&search.isConnected)search.focus({preventScroll:true});});
  }
  function confirmMove(target,chosen,query) {
    page(l('기록 이동','Move records'),()=>void run(()=>moveDestination(chosen,query)));
    const name=target?null:input(l('폴더 이름','Folder name'));
    body.append(el('p',l(chosen.size+'건을 '+(target?.name??'새 작업폴더')+'에 옮겨요.',`Move ${chosen.size} record(s) to ${target?.name??'a new folder'}.`)));
    const save=button(l('여기로 이동','Move here'),()=>void run(async()=>{
      const destination=(target&&await repo.read(target.id))??{id:target?.id??window.crypto.randomUUID(),name:target?.name??name.value.trim(),
        revision:null,selection:{batches:[],observations:[],reference:[],workLinks:[]},decisions:new Map()};
      try{
        if(!await repo.move(active,destination,chosen)){
          error(l('다른 창에서 폴더가 바뀌었어요. 닫고 다시 열어 주세요.','A folder changed in another tab. Close and reopen it.'));return;
        }
      }catch(e){
        if(e.message==='split-carton'){
          error(l('같은 소박스에 묶인 기록은 함께 선택해 주세요.','Select all records linked to the same inner carton.'));return;
        }
        if(e.message==='already-filed'){
          error(l('대상 폴더에 같은 기록이 이미 있어요. 다른 폴더를 선택해 주세요.','This destination already has a copy. Choose another folder.'));return;
        }
        throw e;
      }
      active=await repo.read(destination.id);
      selectFolder();detail();
      status.textContent=l(chosen.size+'건을 옮겼어요.','Moved '+chosen.size+' record(s).');
    }),'work-folder-primary');
    if(name){
      name.maxLength=160;name.oninput=()=>{save.disabled=!name.value.trim();};name.oninput();body.append(name);
      name.onkeydown=e=>{if(e.key==='Enter'&&!save.disabled){e.preventDefault();save.click();}};
    }
    body.append(save);
  }

  function peek(selected) {
    const records=folderParts();
    const at=selected ? records.findIndex(record=>record.batch===selected) : index;
    index=Math.max(0, Math.min(at,records.length-1));
    const part=records[index];
    if(!part){detail();return;}
    page(l('검수 기록','Inspection record'),detail);
    const paper=receipt(part), sums=new Map();
    for(const e of part.observations) {const sku=e.sku||e.code;sums.set(sku,(sums.get(sku)??0)+e.qty);}
    for(const [sku,qty] of sums)paper.append(el('span',sku+' · '+qty));
    body.append(paper);
    const live=part.link&&workList.list().find(job=>job.batch===part.batch);
    const nav=el('nav','','work-folder-nav'), step=delta=>{peek(records[(index+delta+records.length)%records.length].batch);return true;};
    if(records.length>1){
      nav.append(button(l('‹ 이전 기록','‹ Previous'),()=>step(-1)),el('span',index+1+' / '+records.length),button(l('다음 기록 ›','Next ›'),()=>step(1)));
      bindReceiptPaging(paper,paper,{window,canPage:()=>paper.isConnected,step});
      paper.classList.add('work-folder-paged-paper');
      paper.tabIndex=0;
      paper.setAttribute('aria-label',l('검수 기록','Inspection record'));
      paper.focus({preventScroll:true});
      body.append(nav);
    }
    if(live)liveActions(live,()=>peek(part.batch));
    const saved=active.selection.blindChecks?.find(check=>check.batch===part.batch);
    if(saved&&openBlindRecord)body.append(button(l('검수 열기','Open inspection'),()=>{
      const folderId=active?.id;afterClose=()=>openBlindRecord({...saved,folderId});surface.close();
    },'work-folder-primary'));
  }
  async function refreshLinked() {
    if(!active.selection.workLinks?.length)return 'unchanged';
    const update=refreshLinkedReturnWork(active,currentParts(),selectedBatches);
    if(!update)return 'unchanged';
    if(update.cartonConflict){
      detail();
      error(l('소박스 혼입 기록에 연결된 스캔이 바뀌었어요. 해당 기록을 확인하거나 선택 해제한 뒤 다시 시도해 주세요.','A scan linked to inner-carton evidence changed. Check that record or deselect it and try again.'));
      return 'blocked';
    }
    return await persist(update.draft,active.revision) ? 'updated' : 'blocked';
  }
  async function readBlindProjection() {
    const folder=active,data=getState().data,workspace=physicalWorkspace(),batches=[...selectedBatches];
    const current=await currentBlindFolderParts(data,workspace,batches);
    if (active!==folder||data!==getState().data||workspace!==physicalWorkspace()||
        batches.length!==selectedBatches.size||batches.some(batch=>!selectedBatches.has(batch)))throw Error('Work changed');
    return {folder,data,...current};
  }
  async function refresh() {
    const linked=await refreshLinked();
    if(linked==='blocked')return linked;
    const current=await readBlindProjection();
    const changed=current.revision!==(blindProjection?.folder===active?blindProjection.revision:'[]');
    blindProjection=current;
    return changed?'updated':linked;
  }
  async function review() {
    if(await refresh()!=='blocked')renderTotals();
  }
  function selectedTotals() {
    const {selection:stored,decisions:originalDecisions}=active, layout=getState().data.raw.returnOrderLayout;
    let selection=selectFolderSubset(stored,selectedBatches),decisions=originalDecisions;
    const filedIds=new Set(selection.observations.map(event=>event.id));
    const corrected=new Map((blindProjection?.folder===active?blindProjection.parts:[]).map(part=>[part.batch,part]));
    if(corrected.size){
      const filed=new Map(),byBatch=new Map();
      for(const event of selection.observations){
        filed.set(event.id,event);
        if(!corrected.has(event.batch)){
          const group=byBatch.get(event.batch)??[];
          group.push(event);byBatch.set(event.batch,group);
        }
      }
      const observations=selectReturnWork(selection.batches.map(batch=>corrected.get(batch)??
        {batch,observations:byBatch.get(batch)??[]}),selection.batches).observations;
      decisions=new Map();
      for(const event of observations){
        const saved=filed.get(event.id);
        if(saved&&JSON.stringify(saved)===JSON.stringify(event)&&originalDecisions.has(event.id))
          decisions.set(event.id,originalDecisions.get(event.id));
        else if(event.physicalGrade)decisions.set(event.id,{waybill:event.physicalWaybill,grades:[event.physicalGrade]});
      }
      selection={...selection,observations};
    }
    const selectedById=new Map(selection.observations.map(event=>[event.id,event]));
    const innerCartons=pinInnerCartonReferences(active.innerCartons??[],stored.reference)
      .filter(carton=>carton.entries.some(e=>filedIds.has(e.id)));
    const splitCarton=innerCartons.some(carton=>carton.entries.some(e=>!selectedById.has(e.id)||
      corrected.has(selectedById.get(e.id).batch)));
    return {selection,decisions,layout,selectedById,innerCartons,splitCarton,corrected};
  }
  function renderTotals() {
    page(l('합산 확인','Review totals'),detail);
    const {selection,decisions,layout,innerCartons,splitCarton,corrected}=selectedTotals();
    if(corrected.size)body.append(el('p',l('재검수 최신본 · 폴더에 담은 원본 기록은 그대로 보관돼요.',
      'Latest correction · The original filed record is retained.')));
    const scope=summarizeWorkOrderIds(selection,getIndex(getState().data).rawByReceipt);
    const list=el('div','','work-folder-list');
    list.setAttribute('role','list');
    for(const {number,ids,workName,workWaybill} of scope.works){
      const item=el('div','','work-folder-row-copy work-folder-order');
      item.setAttribute('role','listitem');
      item.append(el('strong',workName||l('작업 ','Work ')+number),
        el('small',[...ids].sort().join(' · ')||l('외부 오더 식별자 없음','No external order ID')));
      if(workWaybill)item.append(el('small',l('실물 반송장번호','Physical return waybill')+' · '+workWaybill));
      list.append(item);
    }
    body.append(el('p',l('외부 오더 식별자','External order IDs')),list);
    if(splitCarton)body.append(el('p',l('같은 소박스에 속한 검수 기록을 모두 선택해야 저장할 수 있어요.','Select every record from the same inner carton to save.')));
    const folder=active, batches=[...selectedBatches], data=getState().data;
    const stillCurrent=()=>active===folder&&getState().data===data&&save.isConnected&&
      batches.length===selectedBatches.size&&batches.every(batch=>selectedBatches.has(batch));
    const verifyCurrent=async()=>{
      const freshness=await refresh();
      if(freshness!=='unchanged'){if(freshness==='updated')renderTotals();return false;}
      if(!stillCurrent())return false;
      const stored=await repo.read(folder.id);
      if(!stillCurrent())return false;
      if(stored?.revision!==folder.revision){
        error(l('다른 창에서 이 폴더를 변경했어요. 닫고 다시 열어 주세요.','This folder changed in another tab. Close and reopen it.'));return false;
      }
      const checked=await readBlindProjection();
      if(!stillCurrent())return false;
      if(checked.revision!==blindProjection.revision){blindProjection=checked;renderTotals();return false;}
      return true;
    };
    const save=button(l('스캔 합산 XLSX 저장','Save scan totals XLSX'),()=>void run(async()=>{
      if(!await verifyCurrent())return;
      const blob=exportWorkFolderScans(selection,decisions,scope,innerCartons,
        {layout,english:l('ko','en')==='en',index:getIndex(getState().data)});
      download('Return-Scan-Totals.xlsx',blob,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      status.textContent=l('XLSX 다운로드를 확인해 주세요.','Check your XLSX download.');
    }),'work-folder-primary');
    save.disabled=splitCarton||!selection.observations.length;
    const print=button(l('작업 합산 PDF 저장·인쇄','Print or save work totals PDF'),()=>void run(async()=>{
      const state=getState(),revision=workList.workRevision();
      const current=()=>stillCurrent()&&getState()===state&&workList.workRevision()===revision;
      // Wait before the final durable read so no stale report is mounted while fonts are pending.
      try{await document.fonts?.ready;}catch{/* The existing print fallback permits a failed font load. */}
      const checkLocal=()=>{
        if(current())return true;
        if(stillCurrent())error(l('작업이 바뀌었어요. 합산을 다시 확인해 주세요.','Work changed. Review the totals again.'));
        return false;
      };
      if(!checkLocal()||!await verifyCurrent()||!checkLocal())return;
      const {evidence}=projectWorkFolderScans(selection,decisions,scope,{layout,index:getIndex(data)});
      if(evidence.every(row=>row[11]==='Excluded')){
        error(l('인쇄할 실물 스캔이 없어요.','There are no included scans to print.'));return;
      }
      printWorkTotals({works:scope.works,evidence},current,error);
    }),'work-folder-tertiary');
    print.disabled=save.disabled;
    body.append(save,print,el('p',l('기록된 스캔을 저장해요. 미확인 SKU나 등급은 확정하지 않아요.','Saves recorded scans without confirming unknown SKUs or grades.')),
      button(l('ASN 작성용 상세 검토','Review for ASN preparation'),()=>renderReview(),'work-folder-tertiary'));
  }
  function renderReview(offset=0) {
    page(l('ASN 작성용 상세 검토','Review for ASN preparation'),renderTotals);
    const {selection,decisions,layout,selectedById,innerCartons,splitCarton,corrected}=selectedTotals();
    const result=reviewReturnWork(selection,decisions,{requireStoreCode:Number.isInteger(layout?.columns?.storeCode)});
    const readyLayout=layout&&['sku','qty','returnReasonCode'].every(role=>Number.isInteger(layout.columns[role]));
    body.append(el('p',l('확정 수량','Reviewed units')+' · '+result.included+' / '+result.observed+' Units'));
    const pendingCount=result.unresolved.length, position=Math.min(offset,Math.max(0,pendingCount-1));
    if(pendingCount>1){
      const nav=el('nav','','work-folder-nav');
      const prev=button(l('‹ 이전','‹ Previous'),()=>renderReview(position-1));
      const next=button(l('다음 ›','Next ›'),()=>renderReview(position+1));
      prev.disabled=!position;next.disabled=position+1>=pendingCount;
      nav.append(prev,el('small',(position+1)+' / '+pendingCount),next);body.append(nav);
    }
    for(const pending of result.unresolved.slice(position,position+1)) {
      const e=selectedById.get(pending.id);
      if(corrected.has(e.batch)){
        body.append(el('p',l('재검수에 연결된 항목은 원본 검수에서 수정해 주세요.',
          'Resolve any missing information on this item in its inspection correction.')));
        continue;
      }
      const form=el('form','','work-folder-review');
      const title=el('strong',[e.sku||e.code,e.store,e.qty+' Units'].filter(Boolean).join(' · '));
      const previous=decisions.get(e.id), sku=input('SKU'), code=input(l('내부 등급 코드','Internal grade code'));
      sku.value=previous?.sku||e.sku||'';sku.required=true;sku.maxLength=160;
      code.value=previous?.grades?.[0]?.code||'';code.required=true;code.maxLength=40;
      const condition=el('select');condition.setAttribute('aria-label',l('실물 상태','Physical condition'));
      condition.append(new Option(l('실물 상태 선택','Select physical condition'),''),new Option(l('가용','Sellable'),'SELLABLE'),new Option(l('불용','Non-sellable'),'NON_SELLABLE'));
      condition.value=previous?.grades?.[0]?.condition||'';condition.required=true;
      const store=input(l('매장명','Store')), storeCode=input(l('매장 코드','Store code')), waybill=input(l('실제 반송장번호','Observed tracking number'));
      store.value=previous?.store??e.store;storeCode.value=previous?.storeCode??e.storeCode;waybill.value=previous?.waybill??e.physicalWaybill??'';
      const applies=el('button',l('이 기록 확인','Confirm record')); applies.type='submit';
      form.append(title);
      for(const [label,control] of [[l('SKU','SKU'),sku],[l('매장명','Store'),store],[l('매장 코드','Store code'),storeCode],
        [l('실제 반송장번호','Observed tracking number'),waybill],[l('내부 등급 코드','Internal grade code'),code],
        [l('실물 상태','Physical condition'),condition]]){
        const field=el('label','','work-folder-review-field');field.append(el('span',label),control);form.append(field);
      }
      form.append(applies);
      form.onsubmit=event=>{event.preventDefault();void run(async()=>{
        const freshness=await refresh();
        if(freshness!=='unchanged'){if(freshness==='updated')renderReview();return;}
        const grade=normalizeCode(code.value);
        if(!grade||(!store.value.trim()&&!storeCode.value.trim())||(Number.isInteger(layout?.columns?.storeCode)&&!storeCode.value.trim())){
          error(l('매장 정보와 등급 코드를 확인해 주세요.','Check the store information and grade code.'));return;
        }
        const updated=new Map(active.decisions);
        updated.set(e.id,{include:true,sku:sku.value.trim(),store:store.value.trim(),storeCode:storeCode.value.trim(),
          waybill:waybill.value.trim(),grades:[{qty:e.qty,code:grade,condition:condition.value}]});
        if(await persist({...active,decisions:updated},active.revision))renderReview(position);
      });};
      body.append(form);
    }
    if(result.lines.length){
      const rows=el('ul','','work-folder-totals');
      for(const line of result.lines.slice(0,20))rows.append(el('li',[line.sku,line.returnReasonCode,line.qty+' Units'].join(' · ')));
      body.append(rows);
      if(result.lines.length>20)body.append(el('p',l('나머지 확인 항목은 XLSX에 포함돼요.','The remaining reviewed lines are included in the XLSX.')));
    }
    if(!readyLayout)body.append(el('p',l('기존과 같은 열 순서로 저장하려면 Return Orders가 있는 기준 데이터를 연결해 주세요.','Link reference data containing Return Orders to export in the original column order.')));
    if(splitCarton)body.append(el('p',l('같은 소박스에 속한 검수 기록을 모두 선택해야 저장할 수 있어요.','Select every record from the same inner carton to save.')));
    const out=button(l('XLSX 저장','Save XLSX'),()=>void run(async()=>{
      const freshness=await refresh();
      if(freshness!=='unchanged'){if(freshness==='updated')renderReview();return;}
      const blob=exportReturnWork(selection,decisions,layout,l('ko','en')==='en',{innerCartons});
      download('Return-Orders.xlsx',blob,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      status.textContent=l('XLSX 다운로드를 확인해 주세요.','Check your XLSX download.');
    }),'work-folder-primary');
    out.disabled=splitCarton||!readyLayout||result.unresolved.length>0||!result.lines.length;body.append(out);
  }
  return {openBlindFiling(record,{source,onFiled,folderId}={}){
    const workspace=physicalWorkspace();
    if(!record||dialog.open||workspace!==workspaceId||record.workspaceId&&record.workspaceId!==workspace)return false;
    const [part]=finishedCountParts(getState().data,[record],workspace);
    if(!part?.blindCheck)return false;
    beforeShortcut();
    surface.showShortcut(()=>{blindFiling={part,onFiled};void run(async()=>{
      const preset=new Set([part.batch]);
      if(folderId){
        active=await repo.read(folderId);
        if(active){selectFolder();picker(false,preset);return;}
      }
      await directory(preset);
    });},source);
    return true;
  },openDirectory(source,folderId){
    if(folderId){
      beforeShortcut();
      surface.showShortcut(()=>void run(async()=>{
        active=await repo.read(folderId);
        if(!active){await directory();return;}
        selectFolder();detail();
      }),source);
      return;
    }
    beforeShortcut();
    surface.showShortcut(()=>void run(directory),source);
  }};

}
