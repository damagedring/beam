import { createWorkbookSource } from '../import/workbook.js';

const exampleWorkbookName = 'Cry-Later-Demo.xlsx';
const exampleProfileName = 'Cry-Later-Profile.json';
const exampleWorkbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const loadExampleAssets = () => import('../features/examples/cry-later-assets.js');
const exampleWorkbookBytes = base64 => Uint8Array.from(atob(base64), character => character.charCodeAt(0));

export function attachExampleWorkbook({
  $, getState, getWorkMutation, isDirty, isImportBusy, isEnglish, uiConfirm, beamL, download,
  MappingUI, MappingCore, Engine, readWorkbook, readSpreadsheet, prepareReferencePhones,
  normalizedActiveWork, prepareCartonReferences, cartonWorkspace, commit,
}) {
  const locationRulesByRows = new WeakMap();

  function showStatus(ko, en) {
    const status = $('demoStatus');
    status.hidden = false;
    status.dataset.ko = ko;
    status.dataset.en = en;
    status.textContent = isEnglish() ? en : ko;
  }

  for (const [id, name, type, content] of [
    ['downloadDemoWorkbook', exampleWorkbookName, exampleWorkbookType, assets => exampleWorkbookBytes(assets.workbookBase64)],
    ['downloadDemoProfile', exampleProfileName, 'application/json', assets => assets.profileText],
  ]) {
    $(id).onclick = async () => {
      try { download(name, content(await loadExampleAssets()), type); }
      catch { showStatus('Cry Later 파일을 다운로드하지 못했습니다.', 'Could not download the Cry Later file.'); }
    };
  }

  $('demo').onclick = async () => {
    const button = $('demo'), dialog = $('helpDialog'), original = getState(), revision = getWorkMutation();
    if (button.disabled || isImportBusy() || MappingUI.isBusy()) return;
    if (isDirty() && !await uiConfirm(beamL('예제 데이터로 현재 작업을 바꿀까요? 실제 작업은 먼저 저장해 주세요.', 'Replace the current work with example data? Save any real work first.'))) return;
    if (!dialog.open || getState() !== original || getWorkMutation() !== revision || isImportBusy() || MappingUI.isBusy()) return;
    let cancelled = false, prepared, workbookSource;
    const cancel = () => { cancelled = true; workbookSource?.dispose(); };
    dialog.addEventListener('close', cancel, { once: true });
    button.disabled = true;
    showStatus('Cry Later 예제를 불러오는 중…', 'Loading the Cry Later example…');
    try {
      const { workbookBase64, profileText } = await loadExampleAssets();
      if (cancelled || !dialog.open) return;
      const { hooks, locationRules, cartonMappings } = MappingUI.exampleConnection(profileText);
      const workbook = new File([exampleWorkbookBytes(workbookBase64)], exampleWorkbookName, { type: exampleWorkbookType });
      workbookSource = createWorkbookSource(workbook);
      const parsed = await readWorkbook(workbook, null, null, hooks, workbookSource);
      const { raw, sku, loc } = parsed;
      const phones = await prepareReferencePhones(parsed);
      const data = { raw, sku, loc };
      const customerNames = MappingCore.checkedCustomerNames(raw.customerNames, raw);
      const sources = { raw: workbook.name, sku: workbook.name, loc: workbook.name };
      const next = normalizedActiveWork(Engine.validateSession({ version: 1, data, scans: [], customerNames, sources }));
      delete raw.customerNames;
      delete raw.phoneRecords;
      const cartons = await prepareCartonReferences(workbook, cartonMappings, readSpreadsheet, {
        Engine, language: isEnglish() ? 'en' : 'ko', productCatalog: sku, workbookSource,
      });
      prepared = { next, phones, locationRules, cartons };
    } catch {
      if (!cancelled && dialog.open) showStatus('Cry Later 예제를 불러오지 못했습니다. 현재 작업은 유지됩니다.', 'Could not load the Cry Later example. Your current work is unchanged.');
    } finally {
      workbookSource?.dispose();
      dialog.removeEventListener('close', cancel);
      button.disabled = false;
      if (cancelled || !dialog.open) $('demoStatus').hidden = true;
    }
    if (!prepared || cancelled || !dialog.open || getState() !== original || getWorkMutation() !== revision || isImportBusy() || MappingUI.isBusy()) return;
    const { next, phones, locationRules, cartons } = prepared;
    cartonWorkspace.applyCombined(cartons);
    if (locationRules) locationRulesByRows.set(next.data.raw, locationRules);
    commit(next, phones);
    showStatus('Cry Later 예제를 불러왔습니다.', 'Cry Later example loaded.');
  };

  return { getLocationRules: raw => locationRulesByRows.get(raw) };
}
