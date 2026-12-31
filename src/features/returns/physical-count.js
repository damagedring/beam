import {attachInspectionTable} from '../../components/inspection-console/inspection-table.js';
import {inspectionTableProjection} from '../../components/inspection-console/inspection-table-model.js';
import {physicalScanHistory} from '../../export/scan-history-xlsx.js';
import {compareLegacyChecks,summarizeLegacyComparison} from './physical-legacy-comparison.js';
import {bindPhysicalStoreProducts} from './physical-store-product.js';
import {bindPhysicalStoreGate} from './physical-store-gate.js';
import {bindPhysicalStoreLayout} from './physical-store-layout.js';
import {bindPhysicalFinishGrade,physicalPlannedTotal} from './physical-finish-grade.js';
import {bindPhysicalLegacyReference} from './physical-legacy-view.js';
import { bindInspectionShareMenu } from '../../components/inspection-console/share-menu.js';
import { bindResultsDisclosure } from '../../components/inspection-console/scope-info.js';
import { acknowledgeInspectionUndo, paintInspectionCount } from '../../components/inspection-console/status-summary.js';
import {bindReferenceReturnsConsole} from './reference-console-view.js';
import { bindScanSequence, paintSequenceHeading, renderScanSequence, scanSequencePreview, scanSequenceOrdinal, scanSequenceSize, desktopRecentSize, desktopRecentQuery } from '../../components/inspection-console/sequence.js';
import { isInnerBoxCommand } from '../../domain/scanner-input.js';
import { paintScanIdentity } from '../../components/product-identity/view.js';
import { attachMobileCamera } from '../../platform/camera-scan.js';
import { watchScanDock } from '../../platform/scan-dock.js';
import { saveWorkCopy } from '../../platform/work-copy-file.js';
import { portableSelection as portableBlindSelection, projectPortableBlind } from '../../inspection-archive/blind-returns.js';
import { downloadPhysicalCounts } from './physical-count-export.js';
import { appendPhysicalEvents, correctPhysicalAllocations, newPhysicalCount, physicalGrade, physicalGradeSheets, physicalProduct, physicalWaybill, suggestedPhysicalStores, summarizePhysicalCount } from './physical-count-model.js';
import { createPhysicalCountStore, scopedPhysicalCountKey } from './physical-count-store.js';
import {createPhysicalRecentPainter,physicalComparisonText,physicalRecentRow,physicalReviewRow} from './physical-review-view.js';
import { createPhysicalScanProjection } from './physical-scan-projection.js';
import { createPhysicalScanQueue } from './physical-scan-queue.js';
import {physicalAdmission, physicalRevision, physicalWorkspaceFor} from './physical-publication.js';

import {createInspectionExceptionShelf} from '../../components/inspection-console/exception-shelf.js';
import { showInspectionCompletion } from '../../components/inspection-console/completion-feedback.js';

export function attachPhysicalReturns({ entryProfile, $, document, window, l, getState, Engine, trackingMatches, openUtilityDialog, askToConfirm, navigation, audio, openScanHistory, drawPhysicalPickingLocation, workspaceId, archives, capturePublication, publicationQueued, prepareArchive,openCompleted=()=>false, getPhysicalGrades=()=>[], getReferenceHeaders=()=>undefined, openFiling=()=>{}, openFolders=()=>{} }) {
  const dialog = $('physicalReturns'), launch = $('physicalReturnsLaunch'), waybill = $('physicalWaybill'), storeField = $('physicalStore');
  if (!dialog || !launch) return { update: () => {}, readiness: () => ({ mayReload: true }) };
  const screen = $('physicalActive'), wideRecent=window.matchMedia(desktopRecentQuery);
  bindScanSequence($('physicalScanSequence'),$('physicalRecent'));
  const paintRecent=createPhysicalRecentPainter($('physicalRecent'));
  let scope = workspaceId, records = createPhysicalCountStore(scope);
  const referenceConsole=bindReferenceReturnsConsole({$,screen,l});
  const input = $('physicalScan'), grade = $('physicalGrade'), choice = $('physicalImportChoice');
  const results=bindResultsDisclosure({button:$('physicalResultsTrigger'),pane:$('physicalResultsPopover'),
    closeButton:$('physicalResultsClose'),scanner:input,beforeOpen:()=>{
      if(!active||screen.hidden)return false;
      referenceConsole.showResults(active.fieldInspection);legacy.openReceipt();return true;
    },onClose:()=>{referenceConsole.hideResults();legacy.closeReceipt();}});
  let sourceTable;
  let active = null, historical = false, resumeCorrection = false, busy = false, draining = false, composingStore = false;
  let scheduledGrade = null;
  let selectedStore = '', selectedGrade = '', knownStores = [], storeButtons = [];
  const queue = createPhysicalScanQueue();
  let refusal = false;
  let projectionOwner, projectionReference, projection, referenceEdition=0;
  function project() {
    if (projectionOwner !== active?.events || projectionReference !== active?.legacyReference || !projection) {
      projectionOwner = active?.events;
      if(projectionReference!==active?.legacyReference)referenceEdition++;
      projectionReference = active?.legacyReference;
      projection = createPhysicalScanProjection(projectionOwner ?? [], desktopRecentSize, projectionReference);
    }
    return projection;
  }
  let finishedStore = '', exportCheck = 0;
  const renderExport = () => { $('physicalExport').disabled = !(selectedStore && selectedStore === finishedStore); };
  async function refreshExport() {
    const store=selectedStore, source=records, token=++exportCheck;
    if(!store){finishedStore='';renderExport();return;}
    const result=await source.page({limit:1,matches:r=>r.store===store&&!!r.finishedAt});
    if(source===records&&selectedStore===store&&token===exportCheck){
      finishedStore=result.rows.length?store:'';
      renderExport();
    }
  }
  const notice = message => { $('physicalNotice').textContent = message; };
  const queueRefusalNotice=()=>notice(l('저장 대기가 가득 찼어요. 이 스캔은 기록하지 않았어요. 대기 중인 스캔을 저장한 뒤 다시 찍어 주세요.',
    'The save queue was full. This scan was not recorded. Save pending scans, then rescan.'));

  const node = (tag, value) => { const e = document.createElement(tag); if (value != null) e.textContent = value; return e; };
  const focus = e => { if (dialog.open || navigation.isPhysical()) e.focus({ preventScroll: true }); };
  let filedFolder=null, targetFolder=null, openGeneration=0;
  navigation.watchView(()=>{openGeneration++;});
  const storeGate=bindPhysicalStoreGate({$,l,node,getReferenceHeaders,notices:notice,live:()=>dialog.open,changed:reset=>{
    if(reset){selectedStore='';storeField.value='';renderStores();}
    render();
  }});
  const storeLayout=bindPhysicalStoreLayout({$,window,l,focus,refresh:render,repaintStores:renderStores});
  const gradePicker=bindPhysicalFinishGrade({$,l,node,getProfile:getPhysicalGrades,active:()=>active,openDialog:openUtilityDialog,
    onApply:(record,grade)=>void run(async()=>{
      if(active!==record||!active.events.some(e=>!e.grade)||!getPhysicalGrades().some(g=>g.code===grade.code&&g.condition===grade.condition))return;
      const existing=(record.gradeSheets??[]).find(g=>g.code===grade.code);
      if(existing&&existing.condition!==grade.condition){notice(l('저장된 등급의 가용·불용 설정이 현재 프로필과 달라요.','The saved grade differs from the active profile.'));return;}
      const events=record.events.map(e=>e.grade?e:{...e,grade:grade.code});
      if(await save({...record,events,gradeSheets:existing?record.gradeSheets:[...(record.gradeSheets??[]),grade]})){
        render();focusScan();notice(l('등급을 적용했어요. 수량을 확인한 뒤 검수를 완료하세요.','Grade applied. Check the quantities and finish.'));
      }
    })
  });
  const scopeLabel=record=>record.untracked?record.store:record.waybill;
  const productFor=bindPhysicalStoreProducts(()=>active);
  async function run(action, { allowPending = false } = {}) {
    if (busy || draining) { notice(l('스캔을 저장하고 있어요. 잠시 뒤 다시 눌러 주세요.', 'Saving scans. Try again in a moment.')); return; }
    if (queue.length && !allowPending) { await drain(); if (queue.length) return; }
    busy = true;
    // Keep the scan input focused during writes. The pending value stays until saved.
    try { await action(); } catch { notice(l('기록을 처리하지 못했어요. 입력은 남아 있어요. 다시 시도해 주세요.', 'Could not process the record. Your input was kept; try again.')); }
    finally {
      scheduledGrade = null;
      busy = false;
      if (queue.length) void drain();
    }
  }
  async function save(next, expected = active?.revision ?? null, entries = [], appended = []) {
    const result = await records.save(next, expected, entries);
    if (result === 'saved') {
      if (appended.length && projectionOwner === active?.events) {
        for (const event of appended) projection.append(event);
        projectionOwner = next.events;
      }
      active = { ...next, version:2, workspaceId:scope, revision: (expected ?? 0) + 1 };
      if (entries.length) publicationQueued(entries.map(entry=>entry.route));
      return true;
    }
    if (result === 'capacity') {
      notice(l('대기 중인 검수 이력이 가득 찼어요. 이전 이력을 전송한 뒤 다시 완료해 주세요.', 'The history queue is full. Retry Finish after pending history syncs.'));
      return false;
    }
    active = await records.read(next.key);
    render();
    notice(l('다른 탭에서 기록이 바뀌었어요. 불러온 기록을 확인한 뒤 다시 시도하세요.', 'Another tab changed this count. Check the refreshed record, then retry.'));
    return false;
  }
  const legacy=bindPhysicalLegacyReference({$,node,l,getActive:()=>active,apply:(key,ref)=>void run(async()=>{
    if(!active||active.key!==key||active.finishedAt)return;
    const next={...active};
    if(ref)next.legacyReference=ref;else delete next.legacyReference;
    if(await save(next)){legacy.resetPreview();render();}
  })});
  function candidates() {
    if(active.fieldInspection)return new Map();
    const { scans, currentBatch } = getState();
    const matching = new Set(trackingMatches(active.waybill, () => true, true));
    const map = new Map();
    for (const e of scans) {
      if (typeof e.id !== 'string' || !e.id.trim() || e.id.length > 256 || e.batch !== currentBatch || !matching.has(e.receipt) || e.holdForStore) continue;
      const group = map.get(e.receipt) ?? [];
      group.push(e); map.set(e.receipt, group);
    }
    return map;
  }
  $('physicalSelectProfileGrade').onclick=()=>{if(active?.fieldInspection&&mayLeave())gradePicker.open();};
  const gradeForm = $('physicalGradeForm'), gradeAdd = $('physicalAddGrade');
  function editGrade(open) {
    if(active?.fieldInspection&&open){gradePicker.open();return;}
    gradeForm.hidden = !open;
    gradeAdd.setAttribute('aria-expanded', String(open));
    if (!open) grade.value = '';
  }
  const conditionLabel = value => value === 'SELLABLE' ? l('가용', 'Sellable') :
    value === 'NON_SELLABLE' ? l('불용', 'Non-sellable') : '';
  function focusScan() { focus(input); }
  function renderSheets(finished) {
    const sheets = physicalGradeSheets(active);
    if (!sheets.some(sheet => sheet.code === selectedGrade)) selectedGrade = '';
    const buttons = [{code:'', label:l('전체','All')}, ...sheets.map(sheet => ({
      code:sheet.code, label:[conditionLabel(sheet.condition),sheet.code].filter(Boolean).join(' · ')
    }))];
    const rail = $('physicalSheets');
    rail.replaceChildren(...buttons.map(({code,label}) => {
      const button = node('button');
      const key = node('span', label); key.className = 'order-key'; button.append(key);
      button.className = 'inspection-sheet-tab'; button.title = label;
      button.type = 'button'; button.dataset.grade = code;
      button.setAttribute('aria-pressed', String(code === selectedGrade));
      button.onclick = () => {
        if (input.value.trim()) { notice(l('입력 중인 제품부터 스캔해 주세요.', 'Record the pending product first.')); focus(input); return; }
        selectedGrade = code; notice(''); render();
        if (!finished) focusScan();
        else focus([...$('physicalSheets').children].find(b => b.dataset.grade === code));
      };
      return button;
    }));
    keepSelectedGradeVisible();
    gradeAdd.hidden = finished || !!active?.fieldInspection;
    $('physicalSelectProfileGrade').hidden=finished||!active?.fieldInspection||!active.events.some(e=>!e.grade);
    if (finished) editGrade(false);
    input.disabled = $('physicalScanSubmit').disabled = finished;
  }
  function keepSelectedGradeVisible() {
    const rail = $('physicalSheets'), tab = rail.querySelector('[aria-pressed=true]');
    if (!tab || !rail.clientWidth) return;
    const left = tab.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    if (left < 0) rail.scrollLeft += left - 4;
    else if (left + tab.offsetWidth > rail.clientWidth) rail.scrollLeft += left + tab.offsetWidth - rail.clientWidth + 4;
  }
  new window.ResizeObserver(keepSelectedGradeVisible).observe($('physicalSheets'));
  gradeAdd.onclick = () => {
    if (input.value.trim()) { notice(l('입력 중인 제품부터 스캔해 주세요.', 'Record the pending product first.')); focus(input); return; }
    const open = gradeForm.hidden;
    if (open) {
      const labels = new Map();
      for (const row of getState().data.raw) {
        const code = row.returnReasonCode;
        if (!code || code !== physicalGrade(code)) continue;
        if (!labels.has(code)) {
          if (labels.size >= 50) continue;
          labels.set(code, row.returnReason || '');
        } else if (labels.get(code) !== row.returnReason) labels.set(code, '');
      }
      $('physicalGradeCodes').replaceChildren(...[...labels].sort().map(([code, label]) => {
        const option = node('option'); option.value = code; option.label = label; return option;
      }));
    }
    editGrade(open); focus(open ? grade : gradeAdd);
  };
  gradeForm.onsubmit = event => {
    event.preventDefault();
    if(active?.fieldInspection)return;
    const code = physicalGrade(grade.value), condition = $('physicalCondition').value;
    if (!code || !['SELLABLE','NON_SELLABLE'].includes(condition)) return;
    if (!active || active.finishedAt || busy || draining || queue.some(entry => !entry.gradeCommand || entry.event.grade !== code)) return;
    scheduledGrade = {code, previous:selectedGrade};
    void run(async () => {
      if (!active || active.finishedAt) return;
      const exists = physicalGradeSheets(active).find(sheet => sheet.code === code);
      if (exists?.condition && exists.condition !== condition) {
        notice(l('이 코드는 다른 제품 상태로 이미 추가했어요.', 'This code already belongs to another condition.'));
        return;
      }
      if (!exists?.condition && !await save({...active, gradeSheets:[...(active.gradeSheets ?? []), {code,condition}]})) return;
      selectedGrade = code; editGrade(false); notice(''); render(); focusScan();
    },{allowPending:true});
  };
  const dockLifetime = new window.AbortController();
  watchScanDock(screen.querySelector('.physical-dock-zone'),screen,dockLifetime.signal);
  window.addEventListener('pagehide',event=>{if(!event.persisted)dockLifetime.abort();});
  navigation.protectPhysical(() => !active || mayLeave());
  const viewport = window.visualViewport;
  function fitSetup() {
    if (!dialog.open || !viewport?.width || !viewport.height) return;
    // iOS can pan or shrink the visible viewport without changing 100vw.
    dialog.style.setProperty('--physical-setup-width',viewport.width+'px');
    dialog.style.setProperty('--physical-setup-height',viewport.height+'px');
    dialog.style.setProperty('--physical-setup-x',(viewport.offsetLeft+viewport.width/2)+'px');
    dialog.style.setProperty('--physical-setup-y',(viewport.offsetTop+viewport.height/2)+'px');
  }
  for (const event of ['resize','scroll']) viewport?.addEventListener(event,fitSetup,{signal:dockLifetime.signal});
  attachMobileCamera({
    field:waybill,setupDialog:dialog,oneShot:true,l,
    scope:()=>dialog.open&&!active&&!storeGate.noWaybill()?selectedStore:null,
    submit(value){
      const number=physicalWaybill(value);
      if(!number||busy||storeGate.noWaybill())return false;
      waybill.value=number;
      notice('');
      return true;
    },
  });

  attachMobileCamera({
    field:input,manageDock:false,focusFrame:()=>true,l,unlockAudio:audio.unlock,
    scope:()=>navigation.isPhysical()&&active&&!active.finishedAt ? JSON.stringify([active.key,selectedGrade]) : null,
    submit:code=>!queue.length&&!busy&&submitProduct(code,false),
  });
  let setupOrigin=null;
  function openSetup(field, origin=null) {
    setupOrigin=origin;
    const coarse = window.matchMedia('(hover:none) and (pointer:coarse)').matches;
    openUtilityDialog('physicalReturns','physicalReturnsLaunch',coarse?'physicalReturnsTitle':field);
    fitSetup();
  }

  const completion=$('physicalNextActions');
  let resumed=null;
  function openInspection(resume=false) {
    resumed=resume&&active?.fieldInspection&&!active.finishedAt&&active.events.length
      ?{key:active.key,count:active.events.length}:null;
    navigation.show('physical');
    dialog.close();
    window.scrollTo(0,0);
    $('physicalImport').open = false;
    $('physicalReview').open = true;
    render();
    // A scanner's trailing Enter must not start a correction on open.
    if(active.finishedAt)results.openPinned($('physicalRows'));
    else focus(input);
    void syncRevisionActions();
  }
  async function syncRevisionActions(){
    const record=active,source=records,history=$('physicalRevisionHistory'),list=$('physicalRevisionList');
    history.ontoggle=null;
    history.hidden=true;
    history.open=false;
    list.replaceChildren();
    if(!record?.finishedAt||historical)return;
    const current=()=>active===record&&records===source&&navigation.isPhysical();
    const historyError=()=>{if(current())notice(l('이전 완료 기록을 열지 못했어요.','Failed to load earlier completions.'));};
    if(record.predecessor){
      history.hidden=false;
      history.ontoggle=async()=>{
        if(!history.open||!current()||list.children.length)return;
        try{
          const base=scopedPhysicalCountKey(record.waybill,scope);
          const versions=await source.history(base);
          if(!current()||!history.open)return;
          const previous=versions.slice(versions.findIndex(version=>version.key===record.key)+1);
          for(const prior of previous){
            const button=node('button',prior.finishedAt+' · '+summarizePhysicalCount(prior).total+' EA');
            button.type='button';
            button.onclick=()=>{if(!mayLeave())return;active=prior;historical=true;selectedGrade='';openInspection();};
            list.append(button);
          }
        }catch{historyError();}
      };
    }
    try{
      const resume=await source.hasCorrection(record);
      if(!current())return;
      resumeCorrection=resume;
      paintCorrectionAction();
    }catch{historyError();}
  }
  function paintCorrectionAction(){
    const button=$('physicalReopen');
    button.hidden=!active?.finishedAt||historical;
    $('physicalRecount').hidden=button.hidden||resumeCorrection;
    button.textContent=resumeCorrection?l('재검수 이어서','Resume correction'):l('재검수 시작','Start correction');
  }
  function returnToSetup(message) {
    next(message);
    navigation.show('search');
    openSetup('physicalWaybill');
    void renderHistory().catch(()=>notice(l('저장된 기록을 열지 못했어요.','Could not load saved work.')));
  }
  function renderLastLocation(last = project().history(selectedGrade).tail.at(-1)) {
    drawPhysicalPickingLocation(last ? {sku:last.sku,barcode:last.code === last.sku ? '' : last.code} : null);
  }
  const recentViewport=$('physicalRecentViewport'), actions=$('physicalPrimaryActions');
  const pins=createInspectionExceptionShelf(recentViewport,l);
  const referenceRecentLane=window.matchMedia('(min-width:960px)');
  function sizeRecent(){
    const bounded=wideRecent.matches||(referenceRecentLane.matches&&screen.hasAttribute('data-reference-returns'));
    const available='--inspection-ledger-available';
    if(!bounded||!recentViewport.getClientRects().length||actions.hidden||window.getComputedStyle(actions).position!=='fixed'){
      recentViewport.style.removeProperty(available);return;
    }
    const height=Math.max(48,Math.floor(actions.getBoundingClientRect().top-recentViewport.getBoundingClientRect().top-12))+'px';
    if(recentViewport.style.getPropertyValue(available)===height)return;
    const following=recentViewport.scrollHeight-recentViewport.clientHeight-recentViewport.scrollTop<2;
    recentViewport.style.setProperty(available,height);
    if(following)recentViewport.scrollTop=recentViewport.scrollHeight;
  }
  const recentSizer=new window.ResizeObserver(sizeRecent);
  for(const node of [pins.root,actions,$('physicalRecentTitle'),$('physicalStoreName')])recentSizer.observe(node);
  addRecentLayoutListeners();
  function addRecentLayoutListeners(){
    const options={signal:dockLifetime.signal};
    dockLifetime.signal.addEventListener('abort',()=>recentSizer.disconnect(),{once:true});
    window.addEventListener('resize',sizeRecent,options);
    $('physicalRecentPanel').addEventListener('toggle',sizeRecent,options);
    wideRecent.addEventListener('change',()=>{if(active&&!screen.hidden)render();},options);
  }
  function render() {
    share.closeWhenStale();
    sourceTable?.update();
    const waybillStep = !active && !!selectedStore;
    $('physicalStoreGate').hidden = !!active;
    $('physicalWaybillGate').hidden = !waybillStep;
    storeGate.render(selectedStore);
    $('physicalHistory').hidden = !waybillStep && !storeGate.isNew();
    $('physicalExport').hidden = !waybillStep || storeGate.isNew();
    if(!active)storeLayout.render({isField:storeGate.isNew(),hasSelection:waybillStep,hasReference:storeGate.hasReference(),store:selectedStore});
    if (waybillStep) renderExport();
    else if(!storeGate.isNew()) $('physicalHistory').open = false;
    const statusArea = $(active ? 'physicalDockStatus' : 'physicalGateStatus');
    if ($('physicalNotice').parentNode !== statusArea) statusArea.append($('physicalRetry'), $('physicalNotice'));
    results.setScope(active?.id??active?.waybill??null);
    referenceConsole.scope(active);
    if (!active) {legacy.paint(null,()=>[]);return;}
    const currentProjection = project(), { total, review } = currentProjection;
    const finished = !!active.finishedAt;
    $('physicalStoreName').textContent = active.store;
    $('physicalWaybillCaption').textContent=active.untracked?l('반품 검수','Returns inspection'):'Tracking no.';
    const gradeOrder=active.legacyReference?.order;
    $('physicalWaybillName').textContent=gradeOrder?[gradeOrder.grade,gradeOrder.id].filter(Boolean).join(' · '):active.untracked?l('ASN 없음','No ASN'):active.waybill;
    $('physicalRecentScopeName').textContent = $('physicalRecentScopeName').title = scopeLabel(active);
    const resume=active.fieldInspection&&!finished&&resumed?.key===active.key;
    $('physicalResumeStatus').hidden=!resume;
    if(resume)$('physicalResumeDetails').textContent=active.store+' · '+l('기존 스캔 ','Saved scans: ')+resumed.count+
      (active.legacyReference?l('건 · 기준 엑셀 연결 유지',' · Reference workbook retained'):l('건',''));
    $('physicalCompletedOpen').hidden=!finished||!active.fieldInspection||historical;
    $('physicalNextWorkspaceText').textContent=filedFolder?l('작업폴더 열기','Open Workspace'):l('작업폴더에 담기','Add to work folder');
    renderSheets(finished);
    const { tail: events, length: eventCount, unknown, units } = currentProjection.history(selectedGrade);
    const rail=$('physicalScanSequence');
    const index=Engine.getIndex(getState().data);
    const itemFor=e=>{
      const original=productFor(e.code,index);
      if(!e.sku||e.sku===original.sku)return original;
      const stored=productFor(e.code,index,e.sku);
      return {...stored,sku:e.sku};
    };
    function paintReadout(preview){
      const last=preview?.entry??events.at(-1);
      paintSequenceHeading($('physicalLast'),preview,l('ko','en')==='en',preview?.number??scanSequenceOrdinal(rail));
      $('physicalLast').toggleAttribute('data-scan-empty',!last);
      $('physicalLastQuantity').parentElement.hidden=!last;
      renderLastLocation(last);
      const item=last ? itemFor(last) : null;
      if(last?.sku)item.sku=last.sku;
      if(last&&!item.sku)item.barcode=last.code;
      paintScanIdentity({name:$('physicalLastProduct'),badge:$('physicalLastBrand'),sku:$('physicalLastSku'),barcode:$('physicalLastBarcode')},
        item,{barcodeLabel:item?.sku?l('상품 바코드','Barcode'):l('입력 코드','Scanned code'),fallback:l('상품 정보 확인 필요','Product information unavailable')});
      $('physicalLastGrade').textContent=last?.grade || '';
      const skuTotal=preview?last.qty:last ? units(last) : 0;
      $('physicalLastQuantity').textContent=last ? skuTotal.toLocaleString()+' EA' : '';
      $('physicalLastCountScope').textContent=preview?l('이 스캔의 수량','Units in this scan'):selectedGrade ? l('이 등급 실물','Counted in this grade') : l('실물','Counted');
      const comparison=!preview&&last&&currentProjection.comparison(last);
      referenceConsole.quantity(comparison);
      if(comparison){
        const {actual,expected}=comparison;
        $('physicalLastQuantity').textContent=expected==null?actual.toLocaleString()+' EA':actual.toLocaleString()+' / '+expected.toLocaleString()+' EA';
        $('physicalLastCountScope').textContent=physicalComparisonText(comparison,l);
      }
      $('physicalLast').title=last ? l('마지막 입력: ','Last input: ')+last.code : '';
    }
    const recentSize=wideRecent.matches?desktopRecentSize:5;
    const sequence=events.slice(-Math.max(scanSequenceSize,recentSize)),scope=JSON.stringify([active.key,selectedGrade,referenceEdition]);
    $('recentScanLabelPhysical').textContent=l('최근 입력 '+recentSize+'건','Last '+recentSize+' scans');
    const recentContext=entry=>({document,item:itemFor(entry),l,comparison:currentProjection.comparison(entry)});
    const recentRow=entry=>physicalRecentRow(entry,recentContext(entry));
    const omit=pins.update(scope,unknown,{
      project:items=>items,displayContext:index,total:eventCount,latest:eventCount,onPreview:paintReadout,
      draw:(surface,recent)=>{
        const copy=$('physicalRecentLedger').cloneNode(false),body=document.createElement('tbody');
        copy.removeAttribute('id');body.append(...recent.map(recentRow));
        copy.append(body);surface.replaceChildren(copy);
      },
    });
    renderScanSequence(rail,sequence.map(e=>{
     const kind=currentProjection.comparison(e)?.kind;
     return kind==='unexpected'?'unknown':kind==='progress'||kind==='complete'?'accepted':kind??(!e.sku?'unknown':e.grade?'accepted':'review');
    }),eventCount,l('ko','en')==='en',
     {records:sequence,scope,omit,recentSize,scrollViewport:wideRecent.matches?recentViewport:null,onPreview:paintReadout,drawRows:recent=>paintRecent(recent,recentContext)});
    paintReadout(scanSequencePreview(rail));
    sizeRecent();
    const expected = physicalPlannedTotal(active.legacyReference);
    $('physicalTotal').textContent = l('실물 ', 'Counted ') + total.toLocaleString() + (expected===null?l('개', ' units'):
      ' EA / '+l('예정 ','expected ')+expected.toLocaleString()+' EA');
    const countPill=$('physicalInspectionCount'),en=l('ko','en')==='en';
    const compared=currentProjection.counts;
    $('physicalResultsUnits').textContent=referenceConsole.coverage(expected,compared,finished,total);
    actions.toggleAttribute('data-quantity-excess',Boolean(compared?.excess));
    const exceptionText=compared?[[compared.excess,l('초과','Excess')],[compared.unexpected,l('예정 외','Not in reference')],[compared.unverified,l('미확인','Unverified')]]
      .filter(([qty])=>qty).map(([qty,label])=>label+' '+qty.toLocaleString()+' EA').join(' · '):'';
    if(exceptionText)$('physicalTotal').append(' · '+exceptionText);
    paintInspectionCount(countPill,expected===null?total:compared?.matched??total,expected,en,{excess:compared?.excess??0});
    const reviewStatus = $('physicalReviewStatus');
    reviewStatus.hidden = !finished && !review;
    reviewStatus.dataset.review = String(!finished && review > 0);
    reviewStatus.textContent = finished ? (historical ? l('이전 완료본','Earlier completion') : l('검수 완료','Recorded')) :
      review ? l('확인 필요 ','To review: ') + review.toLocaleString() : '';
    $('physicalScanForm').hidden = finished;
    screen.dataset.complete = String(finished);
    $('physicalFinish').hidden = finished;
    $('physicalFinish').disabled = !total;
    $('physicalUndo').hidden = finished;
    $('physicalUndo').disabled = !currentProjection.canUndo;
    paintCorrectionAction();
    $('physicalExportCurrent').disabled = !finished;
    $('physicalPortableExport').hidden=!finished||!archives?.enabled();
    const imports = finished ? new Map() : candidates();
    const old = choice.value;
    choice.replaceChildren(node('option', l('기존 검수 선택', 'Select earlier inspection')), ...[...imports].map(([id, entries]) => {
      const label = Engine.getIndex(getState().data).rawByReceipt.get(id)?.[0]?.seller;
      const option = node('option', [label, id, entries.reduce((n, e) => n + Engine.units(e), 0)].filter(Boolean).join(' · '));
      option.value = id; return option;
    }));
    choice.options[0].value = '';
    if (imports.has(old)) choice.value = old;
    $('physicalImport').hidden = !imports.size;
    const reviewView={finished,node,l,sheets:physicalGradeSheets(active),conditionLabel,onCorrect:correctRows};
    legacy.paint(active,()=>currentProjection.rows(''),sku=>productFor(sku,index,sku));
    const scopedRows=currentProjection.rows(selectedGrade);
    $('physicalRows').replaceChildren(...scopedRows.reverse().map(row => physicalReviewRow(row,{...reviewView,item:itemFor(row)})));
  }
  function profileGradeStillValid(code){
    const prior=(active?.gradeSheets??[]).find(entry=>entry.code===code);
    return !!prior&&getPhysicalGrades().some(g=>g.code===code&&g.condition===prior.condition);
  }
  function correctRows(ids, correction) {
    void run(async () => {
      if (!active || active.finishedAt) return;
      if(active.fieldInspection&&correction.grade&&!profileGradeStillValid(correction.grade)){
        notice(l('현재 프로필에 같은 가용·불용으로 등록된 등급만 선택해 주세요.','Choose a grade with the same condition from the active profile.'));
        return;
      }
      const events = correctPhysicalAllocations(active.events, ids, correction, () => window.crypto.randomUUID());
      if (await save({...active,events})) {
        notice(l('수정했어요.', 'Correction saved.')); render(); results.close(); focus(input);
      }
    });
  }
  async function renderHistory() {
    const source = records, host = $('physicalSaved');
    const build = r => {
      const b = node('button', [r.store,r.referenceOrder?[r.referenceOrder.grade,r.referenceOrder.id].filter(Boolean).join(' · '):r.untracked?l('ASN 없음','No ASN'):r.waybill, r.finishedAt ? l('완료','Finished') : l('작업 중','In progress')].join(' · '));
      b.type = 'button';
      b.onclick = () => { if (!mayLeave()) return; void run(async () => {
        const token=++openGeneration,workspace=scope;
        const current=()=>token===openGeneration&&source===records&&dialog.open&&workspace===currentScope();
        const saved=await source.read(r.id,r.revision);
        if(!saved||!current())return;
        const next=saved.finishedAt?await source.resumeCorrection(saved)??saved:saved;
        if(!current())return;
        const catalog=next.fieldInspection?await recoverCatalog(next,workspace,current):true;
        if(!current())return;
        active=next;historical=false;resumeCorrection=false;filedFolder=null;
        selectedStore=next.store;selectedGrade='';editGrade(false);input.value='';
        notice(catalog?'':referenceRecoveryNote());openInspection(true);
      }); };
      return b;
    };
    const read = async (after=null) => {
      const result=await source.page({after,limit:40,matches:r=>!storeGate.isNew()||r.fieldInspection});
      if(source!==records)return;
      knownStores=[...new Set([...knownStores,...result.rows.map(r=>r.store)])];
      if(!selectedStore&&!active&&storeField.value&&!composingStore&&document.activeElement===storeField)renderStores();
      const rows=result.rows.map(build);
      host.replaceChildren(...rows);
      if(result.next!==null){
        const more=node('button',l('이전 기록 보기','Older records'));
        more.type='button';
        more.onclick=()=>void run(async()=>{await read(result.next);host.firstElementChild?.focus();});
        host.append(more);
      }
    };
    await read();
    await refreshExport();
  }
  function selectStore(name) {
    if (!name) return;
    selectedStore = name; storeField.value = name;
    notice('');renderStores();render();
    focus(storeGate.isNew()?($('physicalStart').disabled&&!$('physicalSetupOrderLabel').hidden?$('physicalSetupOrder'):$('physicalStart')):waybill);
    void refreshExport().catch(()=>notice(l('저장된 기록을 열지 못했어요.','Could not load saved work.')));
  }
  function renderStores() {
    const query = storeField.value.trim(), list = $('physicalStoreOptions');
    const choices = storeGate.hasReference()?storeGate.select(query):suggestedPhysicalStores(knownStores,query);
    const settled=!!selectedStore&&query===selectedStore;
    const visibleChoices=storeLayout.windowStores(settled?[]:choices,query);
    storeButtons = visibleChoices.map(name => {
      const button = node('button',name); button.type = 'button';
      if(storeGate.isNew()){
        button.setAttribute('aria-pressed',String(name===selectedStore));
        if(name===selectedStore){const mark=node('span','✓');mark.setAttribute('aria-hidden','true');button.append(mark);}
      }
      button.onclick = () => selectStore(name);
      return button;
    });
    if (!settled && !storeGate.hasReference() && query && !choices.some(name => name.localeCompare(query,'ko',{ sensitivity:'base' }) === 0)) {
      const add = node('button',l('이 매장명 사용: ', 'Use this store: ')+query);
      add.type = 'button'; add.onclick = () => selectStore(query); storeButtons.push(add);
    }
    list.replaceChildren(...storeButtons); list.hidden = !storeButtons.length;
  }
  function updateStoreOptions() {
    renderStores();
    const source=records, query=storeField.value.trim();
    if(!query||storeGate.hasReference())return;
    void source.page({limit:30,matches:r=>suggestedPhysicalStores([r.store],query).length>0}).then(result=>{
      if(source!==records||storeField.value.trim()!==query||composingStore||document.activeElement!==storeField)return;
      knownStores=[...new Set([...knownStores,...result.rows.map(row=>row.store)])];
      renderStores();
    }).catch(()=>{});
  }
  function editStoreQuery(){
    if(selectedStore&&storeField.value.trim()!==selectedStore){
      selectedStore='';notice('');waybill.value='';
      if(storeGate.isNew())storeGate.resetWaybill();
      render();
    }
    updateStoreOptions();
  }
  storeField.oninput = () => { if (!composingStore) editStoreQuery(); };
  storeField.oncompositionstart = () => { composingStore = true; };
  storeField.oncompositionend = () => { composingStore = false; editStoreQuery(); };
  storeField.onkeydown = e => {
    if (!e.isComposing && !composingStore && e.key === 'ArrowDown' && storeButtons.length) { e.preventDefault(); focus(storeButtons[0]); }
  };
  $('physicalStoreOptions').onkeydown = e => {
    const at = storeButtons.indexOf(e.target);
    if (at < 0 || !['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    focus(e.key === 'ArrowUp' ? storeButtons[at-1] ?? storeField : storeButtons[at+1] ?? storeButtons[at]);
  };
  $('physicalStoreForm').onsubmit = e => {
    e.preventDefault();
    if (composingStore) return;
    const query = storeField.value.trim(), choices = storeGate.hasReference()?storeGate.select(query):suggestedPhysicalStores(knownStores,query);
    if (!query) return;
    if(!choices.length){if(!storeGate.hasReference())selectStore(query);return;}
    const exact=choices.filter(name=>name===query);
    const equivalent=exact.length?exact:choices.filter(name=>name.localeCompare(query,'ko',{sensitivity:'base'})===0);
    if(equivalent.length===1)selectStore(equivalent[0]);
    else if(choices.length===1)selectStore(choices[0]);
    else if(storeButtons.length)focus(storeButtons[0]);
  };
  function next(message, keepStore = true) {
    active = null; historical=false;resumeCorrection=false; waybill.value = ''; input.value = ''; selectedGrade = ''; editGrade(false);
    if (!keepStore) { selectedStore = ''; storeField.value = ''; renderStores(); }
    notice(message); render(); focus(selectedStore ? waybill : storeField);
  }
  function open({newFlow=false,keep=false,folder=null,origin=null}={}) {
    if (dialog.open || !readiness().mayReload) return;
    if(completion.open)completion.close();
    const workspace=currentScope();
    if(keep&&workspace!==scope){keep=false;folder=null;}
    ++openGeneration;filedFolder=null;targetFolder=folder;storeGate.enable(newFlow,{keep,folder});storeLayout.reset(newFlow);
    if(newFlow&&navigation.isPhysical()&&navigation.show('search')===false)return;
    scope = workspace; records = createPhysicalCountStore(scope); finishedStore = ''; exportCheck++;
    const raw = $('beamQuery').value;
    const exact = trackingMatches(raw, () => true, true);
    const incoming = exact.length || /^[0-9]/.test(raw.trim()) ? physicalWaybill(raw) : '';
    knownStores = [...new Set([...Engine.getIndex(getState().data).stores.values()].map(s => s.name).filter(Boolean))];
    next('',false);
    waybill.value = newFlow?'':incoming;
    openSetup('physicalStore',origin);
    // Legacy history indexing is independent of starting the current count.
    // Only an admitted mutation/write owns the foreground busy state.
    const source=records;
    void renderHistory().catch(()=>{
      if(dialog.open&&source===records)notice(l('저장된 기록을 열지 못했어요.','Could not load saved work.'));
    });
  }
  function readiness() {
    const pending = !!input.value.trim(), queued = queue.length, saving = busy || draining;
    const checkpoint = active?.revision > 0;
    return {pending, queued, saving, checkpoint, mayReload: !pending && !queued && !saving && (!active || checkpoint)};
  }
  function mayLeave() {
    if (readiness().mayReload) return true;
    notice(l('스캔 입력을 기록한 뒤 이동해 주세요.', 'Save the pending scan before leaving.'));
    return false;
  }
  $('physicalClose').onclick = () => { if (mayLeave()) dialog.close(); };
  dialog.oncancel = e => { if (!mayLeave()) e.preventDefault(); };
  dialog.onclose = () => {
    if(navigation.isPhysical()||dialog.open)return;
    const target=setupOrigin?.getClientRects().length?setupOrigin:launch;
    target.focus({preventScroll:true});
  };
  $('physicalWaybillForm').onsubmit = e => {
    e.preventDefault();
    const manual = waybill.value.trim(), fieldInspection=storeGate.isNew(), store = selectedStore;
    if(composingStore||!store||storeField.value.trim()!==store){
      notice(l('검색 결과에서 검수할 매장을 선택해 주세요.','Choose the store from the search results.'));focus(storeField);return;
    }
    const untracked=storeGate.noWaybill(), currentInput=fieldInspection?storeGate.admit(store):{};
    const generation=storeGate.generation(), validAdmission=()=>!fieldInspection||
      generation===storeGate.generation()&&scope===currentScope()&&dialog.open&&selectedStore===store&&
      storeField.value.trim()===store&&storeGate.noWaybill()===untracked&&waybill.value.trim()===manual;
    if(currentInput===null)return;
    const number = untracked?physicalWaybill('LOCAL '+window.crypto.randomUUID()):physicalWaybill(manual);
    if (!number) { notice(l('반송장번호를 확인해 주세요.', 'Check the return waybill.')); focus(waybill); return; }
    const publication = capturePublication?.();
    if(busy)return;
    storeField.disabled=true;
    void run(async () => {
      if (scope !== currentScope(publication)) {
        notice(l('연결이 바뀌었어요. 반품 검색에서 검수를 다시 열어 주세요.', 'The connection changed. Reopen inspection from Returns search.'));
        return;
      }
      const key = scopedPhysicalCountKey(number, scope);
      const previous = await records.read(key);
      if(!validAdmission())return;
      if (previous && store && previous.store !== store) {
        notice(l('이 반송장은 다른 매장으로 이미 기록되어 있어요. 저장된 기록을 확인해 주세요.', 'This waybill is already recorded under another store. Check the saved record.'));
        return;
      }
      const order=currentInput.legacyReference?.order;
      if(previous&&order&&(previous.legacyReference?.file!==currentInput.legacyReference.file||
        previous.legacyReference?.order?.id!==order.id||previous.legacyReference?.order?.grade!==order.grade)){
        notice(l('이 반송장은 다른 등급 오더의 검수 기록에 연결돼 있어요.','This waybill belongs to a different grade order.'));
        return;
      }
      if (!previous && !store) { notice(l('매장명을 입력해 주세요.', 'Enter the store name.')); focus(storeField); return; }
      historical=false;resumeCorrection=false;let catalog=true;
      if (previous) {
        const source=records, next=previous.finishedAt?await records.resumeCorrection(previous)??previous:previous;
        if(!dialog.open||source!==records||scope!==currentScope()||selectedStore!==store)return;
        const current=()=>dialog.open&&source===records&&scope===currentScope()&&selectedStore===store&&waybill.value.trim()===manual;
        if(!validAdmission())return;
        if(next.fieldInspection)catalog=await recoverCatalog(next,scope,()=>current()&&validAdmission());
        if(!current())return;
        active=next;
      }
      else {
        let referenceKey=null;
        if(fieldInspection&&currentInput.legacyReference){
          try{referenceKey=await storeGate.retain(scope);}catch{/* Report failure only if this is still the requested store. */}
          if(!validAdmission())return;
          if(!referenceKey){
            notice(l('기준 엑셀을 이 브라우저에 저장하지 못했어요. 잠시 뒤 검수 시작을 다시 눌러 주세요.',
              'Could not save the reference workbook in this browser. Wait a moment, then try Start inspection again.'));
            focus($('physicalStart'));return;
          }
        }
        if(!validAdmission()||!dialog.open||scope!==currentScope()||selectedStore!==store)return;
        const record={...newPhysicalCount(number,store),key,workspaceId:scope,...currentInput,
          ...(referenceKey?{referenceKey}:{}),...(fieldInspection?{fieldInspection:true,...(untracked?{untracked:true}:{})}:{})};
        if(!await save(physicalAdmission(record,publication?.routes??[],publication?.reference),null))return;
      }
      selectedStore = active.store;
      selectedGrade = ''; editGrade(false); notice(catalog?'':referenceRecoveryNote()); openInspection();
    }).finally(()=>{storeField.disabled=false;});
  };
  async function drain() {
    if (draining || busy || !queue.length) return;
    draining = true;
    try {
      while (queue.length) {
        const batch = queue.peek(), entry = batch[0];
        if (active?.key !== entry.key || active.finishedAt) {
          notice(l('다른 탭에서 이 반송장을 완료했어요. 대기 중 입력이 있어요.', 'This waybill was finished in another tab. Scans remain pending.'));
          break;
        }
        const confirmedGrades = new Set((active.gradeSheets ?? []).map(sheet => sheet.code));
        const count = batch.findIndex(item => item.key !== entry.key ||
          (item.gradeCommand && !confirmedGrades.has(item.event.grade)));
        if (count === 0) {
          notice(l('등급 시트를 저장한 뒤 스캔 기록을 다시 시도하세요.', 'Save the grade sheet, then retry the queued scan.'));
          break;
        }
        const ready = count < 0 ? batch : batch.slice(0, count);
        const currentProjection = project();
        const events = ready.map(item => item.event).filter(event => !currentProjection.has(event.id));
        if (events.length && !await save({...active, events: [...active.events, ...events]}, active.revision, [], events)) break;
        queue.release(ready);
        for(const event of events)if(event.sku)sourceTable?.accepted(event);
        if (!refusal) notice('');
        for (const item of ready) audio.play(item.event.sku ? 'accepted' : 'review');
      }
    } catch {
      audio.play('review');
      if (!refusal) notice(l('스캔을 저장하지 못했어요. 기록을 눌러 다시 시도하세요.', 'Could not save a scan. Press Record to retry.'));
    } finally {
      draining = false;
      $('physicalRetry').hidden = !queue.length;
      if(refusal)queueRefusalNotice();
      render();
    }
  }
  $('physicalRetry').onclick = () => { void drain(); };
  function submitProduct(value,focusField) {
    if(sourceTable?.entering())return false;
    if (!active || active.finishedAt) return false;
    const code=value.trim();
    if(!code || code.length>input.maxLength) return false;
    input.value = '';
    if (isInnerBoxCommand(code)) return false;
    if (physicalWaybill(code) === active.waybill) { notice(l('반송장이 아닌 제품을 스캔해 주세요.', 'Scan the product, not the waybill.')); return false; }
    audio.unlock();
    const product = productFor(code, Engine.getIndex(getState().data));
    if (focusField) focus(input);
    if (product.packaging) { notice(l('포장재는 건너뛰었어요.', 'Packaging skipped.')); return false; }
    const requested=scheduledGrade?.code??selectedGrade;
    const gradeCode=active.fieldInspection&&!profileGradeStillValid(requested)?'':requested;
    const entry = {key:active.key,gradeCommand:scheduledGrade,event:{id:window.crypto.randomUUID(),code,
      sku:product.sku,grade:gradeCode,qty:1,at:new Date().toISOString()}};
    if (!queue.admit(entry)) {
      refusal = true;
      queueRefusalNotice();
      $('physicalRetry').hidden = false;
      return false;
    }
    refusal = false;
    notice(product.legacyConflict?l('기준 엑셀과 SKU 마스터가 달라 미확인으로 기록해요.','The workbook and SKU master disagree; recorded for review.'):l('스캔 저장 중…', 'Saving scans…'));
    void drain();
    return true;
  }
  $('physicalScanForm').onsubmit = event => {
    event.preventDefault();
    submitProduct(input.value,true);
  };
  $('physicalImportSubmit').onclick = () => {
    if (!active || active.finishedAt || !choice.value) return;
    const selected = candidates().get(choice.value) || [];
    const index = Engine.getIndex(getState().data);
    const items = selected.flatMap(e => {
      const code = Engine.eventCode(e), qty = Engine.units(e);
      if (!code || !Number.isSafeInteger(qty) || qty < 1) return [];
      const product = physicalProduct(code,index);
      return product.packaging ? [] : [{ id: window.crypto.randomUUID(), source: e.id, code, sku: product.sku, qty, grade: '', at: e.at }];
    });
    void run(async () => {
      const nextRecord = appendPhysicalEvents(active,items);
      if (nextRecord === active) { notice(l('새로 가져올 스캔이 없어요.', 'No new scans to import.')); return; }
      if (await save(nextRecord)) { $('physicalImport').open = false; render(); }
    });
  };
  $('physicalActivityExpand').onclick = e => {
    if(!active||screen.hidden)return;
    const events=selectedGrade?active.events.filter(event=>event.grade===selectedGrade):active.events;
    const index=Engine.getIndex(getState().data);
    openScanHistory(e.currentTarget,{scope:[active.waybill,selectedGrade].filter(Boolean).join(' · '),total:events.length,
     entries:(first,last)=>events.slice(first,last).map(event=>{
      const item=productFor(event.code,index,event.sku||null);
      return {...event,name:item.name,brand:item.brand,barcode:item.barcode||event.code,
       scanOutcome:event.sku?event.grade?'accepted':'conflict':'unknown'};
     }),
    });
  };
  $('physicalPause').onclick = () => { if (mayLeave()) returnToSetup(l('기록을 이 기기에 저장했어요.', 'Saved on this device.')); };
  $('physicalUndo').onclick = () => { void run(async () => {
    const event = active?.events.findLast(e => !e.source);
    if (!event || active.finishedAt) return;
    if (await save({ ...active, events: active.events.filter(e => e.id !== event.id) })) {
      render();focus(input);
      const count=event.qty.toLocaleString();
      acknowledgeInspectionUndo(screen,l('입력 취소 · '+count+' EA','Scan undone · '+count+' EA'));
    }
  }); };
  $('physicalFinish').onclick = () => { void run(async () => {
    if (!active || active.finishedAt) return;
    const { total, review } = summarizePhysicalCount(active);
    if(active.fieldInspection&&total&&active.events.some(e=>!e.grade)&&!active.events.some(e=>!e.sku)){
      gradePicker.open();return;
    }
    if (!total || review) { notice(l('완료 전에 목록의 SKU와 등급을 확인해 주세요.', 'Confirm the SKU and grade in the list before finishing.')); return; }
    if (input.value.trim()) { notice(l('입력란에 남은 제품부터 기록해 주세요.', 'Record the product still in the input first.')); focus(input); return; }
    const original=active,source=records;
    const accepted=await askToConfirm(scopeLabel(original)+' · '+total.toLocaleString()+' EA',{
      title:l('검수를 완료할까요?','Finish this inspection?'),accept:l('검수 완료','Finish inspection'),
    });
    if(!accepted||active!==original||source!==records||!navigation.isPhysical()||queue.length||input.value.trim())return;
    const at = new Date().toISOString();
    const completed = physicalRevision({...active,finishedAt:at},at);
    if(original.archiveDelivery){
      const archiveRoute=()=>capturePublication?.().routes.find(route=>route.provider==='archive-inbox'&&
        route.destination===original.archiveDelivery.destination&&route.generation===original.archiveDelivery.generation);
      const route=archiveRoute();
      const previous=original.predecessor?await source.history(scopedPhysicalCountKey(original.waybill,scope)):[];
      const record={...completed.record,revision:original.revision+1};
      const projection=route&&await projectPortableBlind({record,original:previous.at(-1)??record,parent:previous[0]});
      if(!projection||!archiveRoute()||active!==original||source!==records){
        notice(l('인박스 연결을 확인한 뒤 다시 완료해 주세요. 스캔은 유지돼요.','Check the inbox connection and retry Finish. Your scans are kept.'));return;
      }
      completed.entries.push(prepareArchive(route,{
        workspaceId:scope,workflow:'blind-return',runId:completed.record.publication.runId,
        revision:completed.record.publication.previous,
      },at,projection));
    }
    if (await save(completed.record,active.revision,completed.entries)) {
      if(screen.hidden)return;
      render();
      const saved=active;
      const current=()=>navigation.isPhysical()&&records===source&&active===saved;
      const next=()=>{
        if(!current())return;
        if(completed.record.fieldInspection)showFieldCompletion(completed.record,total);
        else returnToSetup(l('완료했어요. 다음 반송장을 스캔하세요.', 'Finished. Scan the next waybill.'));
      };
      const opened=openCompleted({
        scope:scopeLabel(completed.record),quantity:total.toLocaleString()+' EA',
        label:l('검수 완료','Inspection complete'),next,
        rows:summarizePhysicalCount(completed.record).rows.map(row=>[[row.sku||row.code,row.grade].filter(Boolean).join(' · '),row.qty.toLocaleString()+' EA']),
      },current);
      if(opened)return;
      if(completed.record.fieldInspection){
        render();
        showFieldCompletion(completed.record,total);
      }else{
        await showInspectionCompletion($('physicalFinish').closest('.inspection-action-widget'),{
          scope:scopeLabel(completed.record),quantity:total.toLocaleString()+' EA',label:l('검수 완료','Inspection complete'),
        });
        if(!screen.hidden)returnToSetup(l('완료했어요. 다음 반송장을 스캔하세요.', 'Finished. Scan the next waybill.'));
      }
    }
  }); };
  function showFieldCompletion(record,total){
    const planned=physicalPlannedTotal(record.legacyReference);
    const comparisons=record.legacyReference?compareLegacyChecks(record.legacyReference.rows,record.events):null;
    const difference=$('physicalCompletedDifference');
    const labels=[];
    if(comparisons){
      const {short,extra,unplanned,unknownPlanRows,unresolved}=summarizeLegacyComparison(comparisons);
      for(const [qty,label] of [[short,l('부족','Short')],[extra,l('초과','Excess')],[unplanned,l('예정 외','Unplanned')],[unresolved,l('미확인','Unverified')]])
        if(qty)labels.push(label+' '+qty.toLocaleString()+' EA');
      if(unknownPlanRows)labels.push(l('예정수량 미정 ','Expected quantity unknown: ')+unknownPlanRows.toLocaleString()+ ' SKU');
    }
    difference.hidden=!labels.length;difference.textContent=labels.join(' · ');
    $('physicalCompletedTitle').textContent=record.store+l(' 검수 완료',' inspection complete');
    $('physicalCompletedIdentity').textContent=[l('ASN 없는 반품','Returns without ASN'),record.legacyReference?.order?.grade,record.legacyReference?.order?.id,record.operatorName].filter(Boolean).join(' · ');
    $('physicalCompletedCountLabel').textContent=planned===null?l('실물','Counted'):l('실물 / 예정','Counted / Expected');
    $('physicalCompletedCount').textContent=total.toLocaleString()+(planned===null?'':' / '+planned.toLocaleString())+' EA';
    openUtilityDialog('physicalNextActions','physicalCompletedOpen','physicalCompletedTitle');
  }
  $('physicalCompletedOpen').onclick=()=>{if(active?.finishedAt&&active.fieldInspection&&!historical)showFieldCompletion(active,project().total);};
  $('physicalCompletedClose').onclick=()=>completion.close();
  completion.addEventListener('close',()=>{if(navigation.isPhysical()&&!$('physicalCompletedOpen').hidden&&!dialog.open)
    $('physicalCompletedOpen').focus({preventScroll:true});});
  $('physicalNextCount').onclick=()=>{
    if(!active?.finishedAt||!mayLeave())return;
    open({newFlow:true,keep:storeGate.isNew(),folder:filedFolder});
  };
  $('physicalNextWorkspace').onclick=()=>{
    if(!active?.finishedAt||!mayLeave())return;
    if(filedFolder){openFolders($('physicalNextWorkspace'),filedFolder.id);return;}
    if(!openFiling(active,{source:$('physicalNextWorkspace'),folderId:targetFolder?.id,onFiled:folder=>{filedFolder=folder;render();}}))
      notice(l('현재 작업 범위에서는 이 기록을 로컬 작업폴더에 담을 수 없어요.','This workspace cannot file this record in the local folder.'));
  };
  const referenceRecoveryNote=()=>l('현재 매장의 기준은 복구했어요. 다른 매장은 기준 엑셀을 다시 연결해 주세요.',
    'This store’s reference was restored. Reattach the workbook for other stores.');
  async function recoverCatalog(record,id,current){
    try{return await storeGate.recover(record,id,current);}
    catch{if(current())storeGate.enable(true);return false;}
  }
  async function openFiled(saved){
    if(!mayLeave()||!saved?.recordKey||saved.workspace&&saved.workspace!==currentScope())return false;
    const token=++openGeneration,workspace=currentScope(),source=createPhysicalCountStore(workspace);
    const prior=active;
    const current=()=>token===openGeneration&&active===prior&&workspace===currentScope()&&
      mayLeave()&&!document.querySelector('dialog:modal');
    try{
      const record=await source.read(saved.recordKey,saved.revision);
      if(!record?.finishedAt||record.key!==saved.recordKey||record.revision!==saved.revision||record.waybill!==saved.waybill||
          record.store!==saved.store||!current())return false;
      const catalog=record.fieldInspection?await recoverCatalog(record,workspace,current):true;
      if(!current())return false;
      active=record;records=source;scope=workspace;historical=false;filedFolder=saved.folderId?{id:saved.folderId}:null;
      selectedStore=record.store;selectedGrade='';editGrade(false);input.value='';notice(catalog?'':referenceRecoveryNote());openInspection();
      return true;
    }catch{if(current())notice(l('저장된 검수를 열지 못했어요.','Could not open the saved inspection.'));return false;}
  }
  function exportFiled(saved,trigger,stillSelected){
    if(!archives?.enabled()||!saved?.recordKey||typeof stillSelected!=='function')return;
    const source=createPhysicalCountStore(currentScope());
    archives.exportSelected(trigger??$('beamHomeCommand'),options=>portableBlindSelection({repository:source,key:saved.recordKey,waybill:saved.waybill,revision:saved.revision,isSelected:stillSelected},options),stillSelected);
  }
  function reopenCorrection(method){
    void run(async()=>{
      if(!active?.finishedAt||historical)return;
      const original=active,source=records;
      if(method==='recount'){
        const accepted=await askToConfirm(l('0개부터 다시 셀까요? 이전 완료본은 보관되고 재완료할 때까지 집계는 그대로예요.',
          'Recount from zero? The last completion stays intact and effective until you finish.'));
        if(!accepted||active!==original||source!==records||!navigation.isPhysical())return;
      }
      const draft=await source.openCorrection(original,method);
      if(!draft){
        active=await source.read(scopedPhysicalCountKey(original.waybill,scope));
        resumeCorrection=false;
        render();
        void syncRevisionActions();
        notice(l('완료 기록이 바뀌었어요. 최신 기록을 확인한 뒤 재검수를 시작하세요.',
          'The completion changed. Review the latest record before starting a correction.'));
        return;
      }
      active=draft;resumeCorrection=false;
      $('physicalRevisionHistory').hidden=true;
      selectedGrade='';editGrade(false);input.value='';
      notice(method==='recount'&&draft.events.length?
        l('이미 저장된 재검수를 열었어요. 스캔은 초기화하지 않았어요.','Opened the existing correction without clearing its scans.'):
        l('재검수 중 · 이전 완료 기록은 그대로 유지돼요.','Correction in progress. The earlier completion stays intact.'));
      render();focusScan();
    },{allowPending:true});
  }
  $('physicalReopen').onclick=()=>reopenCorrection('seed');
  $('physicalRecount').onclick=()=>reopenCorrection('recount');
  $('physicalExport').onclick = () => { void run(async () => {
    const store=selectedStore,source=records,reference=getState().data;
    const isCurrent=()=>dialog.open&&records===source&&selectedStore===store&&!active&&getState().data===reference;
    const saved=await source.list(record=>record.store===store&&!!record.finishedAt,isCurrent);
    if (!isCurrent()) return;
    if (!saved.length) { notice(l('이 매장의 완료된 검수가 없어요.', 'No finished counts for this store.')); return; }
    const result = await downloadPhysicalCounts({ saved, isCurrent, host:dialog, getData:()=>reference, language:()=>l('ko','en'), getIndex:Engine.getIndex });
    if (result) notice(result.fallback
      ? l('반품 사유 코드 열이 연결되지 않아 기본 검수 양식으로 내보냈어요.', 'Exported the count summary because the return reason code column is not mapped.')
      : l('선택한 매장의 완료 기록만 내보냈어요.', 'Exported finished counts for the selected store only.'));
  }); };
  const canShare=({record,source,reference})=>active===record&&records===source&&getState().data===reference&&!screen.hidden;
  const share=bindInspectionShareMenu({
    trigger:$('physicalExportCurrent'),pane:$('physicalShareDialog'),closeButton:$('physicalShareClose'),
    action:$('physicalShareDownload'),extraAction:$('physicalScanXlsx'),onExtraAction:exportScanHistory,scopeLabel:$('physicalShareScope'),isCurrent:canShare,
    capture:()=>active?.finishedAt&&!screen.hidden
      ?{record:active,source:records,reference:getState().data,label:active.waybill}:null,
    onAction:target=>run(async()=>{
      if(!canShare(target))return;
      const result=await downloadPhysicalCounts({saved:[target.record],isCurrent:()=>canShare(target),host:screen,
        getData:()=>target.reference,language:()=>l('ko','en'),getIndex:Engine.getIndex});
      if(result)notice(result.fallback
        ?l('이 검수를 기본 검수 양식으로 저장했어요.','Downloaded this count in the summary format.')
        :l('이 검수만 저장했어요.','Downloaded this count only.'));
    }),
  });
  sourceTable=attachInspectionTable({
   entryProfile,
   entrySession(){
    const record=active;
    const allowed=()=>record&&record===active&&navigation.isPhysical()&&!historical&&!record.finishedAt&&!busy&&!draining&&!queue.length;
    if(!allowed())return null;
    return {events:record.events,async commit(updates,profile){
     if(!allowed())return false;
     const gradeSheets=[...(record.gradeSheets??[])];
     for(const event of updates.values()){
      if(!event.grade)continue;
      const existing=gradeSheets.find(g=>g.code===event.grade),grade=profile.grades.find(g=>g.code===event.grade);
      if(existing&&grade&&existing.condition!==grade.condition)return false;
      if(!existing&&grade)gradeSheets.push(grade);
     }
     busy=true;
     try{return await save({...record,gradeSheets,events:record.events.map(e=>updates.get(e.id)??e)},record.revision);}
     finally{busy=false;render();}
    }};
   },
   root:screen,identity:()=>$('physicalCountSheet').querySelector('.physical-scope-context'),
   docks:()=>[screen.querySelector('.physical-dock-zone'),$('physicalPrimaryActions')],scanner:()=>input,l,
   capture:()=>active&&navigation.isPhysical()&&!screen.hidden?{key:JSON.stringify([active.key,historical]),token:active.revision,source:getState().data.raw,record:active}:null,
   project({record}){
    // Blind counts intentionally have no assigned planned RAW. Only a positively
    // known waybill matching one ASN can provide an actual source row.
    const ids=record.fieldInspection?[]:trackingMatches(record.waybill,()=>true,true);
    const rows=ids.length===1?getState().data.raw.filter(row=>row.receipt===ids[0]):[];
    const history=physicalScanHistory(record);
    return inspectionTableProjection(history,rows,()=>record.waybill,()=>record.waybill,{l});
   }
  });
  function exportScanHistory(target){
    return run(async()=>{
      const {downloadScanHistory,physicalScanHistory}=await import('../../export/scan-history-xlsx.js');
      const saved=await downloadScanHistory({host:screen,scope:target.record.waybill,english:l(false,true),
        isCurrent:()=>canShare(target),project:()=>physicalScanHistory(target.record)});
      if(!saved)notice(l('검수 기록이 바뀌었어요. 공유를 다시 열어 주세요.','Inspection changed. Reopen Share.'));
    });
  }
  $('physicalPortableExport').onclick=()=>{
    const record=active,source=records,pane=$('physicalShareDialog'),earlier=historical;
    if(!pane.open||!record?.finishedAt||!archives?.enabled())return;
    const isSelected=()=>active===record&&records===source&&historical===earlier&&!screen.hidden&&navigation.isPhysical();
    pane.close();
    archives.exportSelected($('physicalExportCurrent'),options=>portableBlindSelection({repository:source,key:record.key,
      waybill:record.waybill,revision:record.revision,historical:earlier,isSelected},options),isSelected);
  };
  screen.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.isComposing||event.defaultPrevented||event.target.tagName==='SELECT'||document.querySelector('dialog[open]'))return;
    event.preventDefault(); if(navigation.show('search')!==false)launch.focus({preventScroll:true});
  });
  function update(phase) {
    launch.hidden = phase !== 'search';
    if (navigation.isPhysical()) renderLastLocation();
  }
  function currentScope(publication = capturePublication?.()) {
    return physicalWorkspaceFor(publication?.routes?.find(route=>route.provider==='organization-drive'),workspaceId);
  }
  const recoveryRoute = () => capturePublication?.()?.routes?.find(route=>route.provider==='organization-drive');
  function sameRecoveryBinding(actual, expected) {
    return !expected ? !actual : actual?.destination === expected.destination &&
      actual.profile?.fileId === expected.profile?.fileId && actual.profile?.revision === expected.profile?.revision;
  }
  async function listRecovery({after, limit}, correction, authorized, configured) {
    const route = configured ? recoveryRoute() : null;
    const workspace = physicalWorkspaceFor(route, workspaceId);
    if (!authorized() || configured && workspace === workspaceId) throw Error('Unavailable blind recovery scope');
    const source = createPhysicalCountStore(workspace);
    const current = () => authorized() && (!configured || sameRecoveryBinding(recoveryRoute(),route));
    const matches = entry => !entry.finishedAt && sameRecoveryBinding(entry.binding, route);
    const page = correction ? await source.correctionPage({after, limit}) : await source.page({after, limit, matches});
    if (!current()) return {entries: [], next: null};
    return {
      next: page.next,
      entries: page.rows.filter(matches).map(row => ({
        id: row.id, label: row.store, savedAt: row.updatedAt,
        detail: row.untracked ? [l('ASN 없음','No ASN'),row.waybill.slice(-8)].join(' · ') : row.waybill,
        progress: Number.isSafeInteger(row.quantity) ? row.quantity.toLocaleString()+' EA' : '',
        resume: still => openRecovery(row, source, workspace, route, () => current() && still(), correction),
        ...(!configured&&!correction&&!row.referenceOrder?{saveCopy:async still=>{
          const record=await source.read(row.id,row.revision);
          if(!current()||!still()||!record||record.revision!==row.revision||record.finishedAt||
             record.legacyReference||record.publication||!record.events.length)return false;
          saveWorkCopy('beam-blind-work',{record:blindCopy(record)});
          return true;
        }}:{}),
      })),
    };
  }
  function blindCopy(record){
    return {key:record.key,version:2,workspaceId,kind:'physical-return-count',revision:record.revision,
      waybill:record.waybill,store:record.store,finishedAt:null,
      ...(record.fieldInspection?{fieldInspection:true}:{}),...(record.untracked?{untracked:true}:{}),
      events:record.events.map(({id,sku,code,grade,qty,at,source,entries})=>({id,sku,code,grade,qty,at,...(entries?{entries}:{}),...(source?{source}:{})})),
      gradeSheets:(record.gradeSheets??[]).map(({code,condition})=>({code,condition}))};
  }
  async function restoreWorkCopy(copy,still) {
    if(!still()||!mayLeave()||currentScope()!==workspaceId)return false;
    const record=copy?.record;
    if(!record||record.workspaceId!==workspaceId||record.finishedAt!==null||record.predecessor||
       record.legacyReference||record.publication||!Array.isArray(record.events)||!record.events.length||
       record.key!==scopedPhysicalCountKey(record.waybill,workspaceId))return false;
    const source=createPhysicalCountStore(workspaceId);
    if(await source.read(record.key)||!still()||currentScope()!==workspaceId)return false;
    return await source.save(blindCopy(record),null,[],still)==='saved';
  }
  async function openRecovery(row, source, workspace, route, still, correction) {
    if (!mayLeave() || !still() || dialog.open) return false;
    const token=++openGeneration, prior=active;
    const current=()=>still()&&token===openGeneration&&active===prior&&mayLeave()&&!document.querySelector('dialog:modal');
    const read=()=>correction?source.readCorrectionDraft(row.id,row.revision):source.read(row.id,row.revision);
    const record=await read();
    if(!current()||!record||record.finishedAt||record.key!==row.id||record.revision!==row.revision||
       record.store!==row.store||!sameRecoveryBinding(record.publication?.route,route))return false;
    const catalog=record.fieldInspection?await recoverCatalog(record,workspace,current):true;
    if(!current())return false;
    const latest=await read();
    if(!current()||!latest||latest.finishedAt||latest.revision!==record.revision||latest.key!==record.key)return false;
    active=record;records=source;scope=workspace;historical=false;resumeCorrection=false;filedFolder=null;targetFolder=null;
    selectedStore=record.store;selectedGrade='';editGrade(false);input.value='';
    notice(catalog?'':referenceRecoveryNote());openInspection(true);
    return true;
  }
  let recentStore;
  async function recentCompleted(){
    const workspace=currentScope();
    // Reuse the database connection, never the saved work rows.
    if(recentStore?.workspace!==workspace)recentStore={workspace,source:createPhysicalCountStore(workspace)};
    const {source}=recentStore;
    const {rows}=await source.page({limit:5,matches:entry=>!!entry.finishedAt&&!!entry.store});
    if(currentScope()!==workspace)return [];
    return rows.map(row=>({...row,recordKey:row.id,workspace}));
  }
  return { open, openFiled, recentCompleted, listRecovery, restoreWorkCopy, exportFiled, update, readiness, currentScope, refreshReference:()=>{if(navigation.isPhysical()&&active)render();} };
}
