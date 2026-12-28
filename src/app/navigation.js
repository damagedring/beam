import { attachInspectionContext } from './inspection-context.js';
import { bindInspectionLedgerDecks } from '../components/inspection-console/ledger-deck.js';
export function createNavigation(doc, cartons) {
  const element = id => doc.getElementById(id);
  const screens = { home: element('beamHome'), search: element('beamSearch'), inspection: element('sheetWorkspace'), physical: element('physicalActive'), folders: element('workFolderScreen') };
  const context=attachInspectionContext(doc);
  bindInspectionLedgerDecks(doc);
  let view = 'home', returnsIntake = false, intakeProduct = false, intakeSaving = false;
  const viewListeners = new Set();
  let mayLeavePhysical = () => true;

  function syncReturnControls() {
    const canReturn = view === 'inspection' || view === 'physical' || (view === 'search' && returnsIntake);
    const back = element('beamBack');
    back.hidden = !canReturn;
    const stepBack = view === 'search' && returnsIntake && intakeProduct;
    const launches = view === 'inspection';
    const [en, ko] = back.querySelectorAll('[lang]');
    en.textContent = stepBack ? 'Waybill' : 'Returns';
    ko.textContent = stepBack ? '반송장' : '반품';
    back.dataset.koLabel = stepBack ? '반송장 스캔으로 돌아가기' : launches ? '빔 런처에서 반품 검색' : '반품 주문 검색으로 돌아가기';
    back.dataset.enLabel = stepBack ? 'Back to waybill scanning' : launches ? 'Search returns in Beam Launcher' : 'Back to return order search';
    back.setAttribute('aria-label', doc.documentElement.lang === 'en' ? back.dataset.enLabel : back.dataset.koLabel);
    back.setAttribute('aria-controls', stepBack ? 'returnIntake' : launches ? 'beamCommand' : 'beamSearch');
    if (launches) back.setAttribute('aria-haspopup', 'dialog');
    else back.removeAttribute('aria-haspopup');
    if (view === 'search' && returnsIntake && intakeSaving) back.setAttribute('aria-disabled', 'true');
    else back.removeAttribute('aria-disabled');
    element('beamWorkStatus').hidden = canReturn;
  }

  function show(next, cartonMode) {
    if (view === 'physical' && next !== view && !mayLeavePhysical()) return false;
    if (next !== view) context.clear();
    if (next !== 'carton') cartons.hide();
    view = next;
    for (const [name, screen] of Object.entries(screens)) {
      screen.hidden = screen.inert = name !== next;
    }
    syncReturnControls();
    element('beamWorkNav').hidden = next === 'home';
    element('cartonBack').hidden = true;
    const [title, subtitle] = next === 'folders' ? ['Work folders', '작업폴더'] : next !== 'carton' ? ['Returns', '반품'] :
      cartonMode === 'inventory' ? ['Inventory', '재고관리'] : ['Outbound', '출고'];
    for (const id of ['beamWorkStatus', 'cartonBack']) {
      const [en, ko] = element(id).querySelectorAll('[lang]');
      en.textContent = title;
      ko.textContent = subtitle;
    }
    doc.body.dataset.beamView = next;
    for (const listener of viewListeners) listener(next);
    if (next === 'carton') cartons.open(cartonMode);
  }

  function setReturnsIntake(active, product = false, saving = false) {
    if (returnsIntake === active && intakeProduct === product && intakeSaving === saving) return;
    returnsIntake = active;
    intakeProduct = product;
    intakeSaving = saving;
    syncReturnControls();
  }

  return { show, refreshLanguage:syncReturnControls, setReturnsIntake, canQuickLeave:()=>!intakeSaving&&(view!=='physical'||mayLeavePhysical()), isPhysical: () => view === 'physical', protectPhysical(leave) { mayLeavePhysical = leave; }, isInspection: () => view === 'inspection', watchView(listener) { viewListeners.add(listener); listener(view); } };
}
