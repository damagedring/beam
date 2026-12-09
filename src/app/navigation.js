import { attachInspectionContext } from './inspection-context.js';
import { bindInspectionLedgerDecks } from '../components/inspection-console/ledger-deck.js';
export function createNavigation(doc, cartons) {
  const element = id => doc.getElementById(id);
  const screens = { home: element('beamHome'), search: element('beamSearch'), inspection: element('sheetWorkspace'), physical: element('physicalActive'), folders: element('workFolderScreen') };
  const context=attachInspectionContext(doc);
  bindInspectionLedgerDecks(doc);
  let view = 'home', returnsIntake = false;
  const viewListeners = new Set();
  let mayLeavePhysical = () => true;

  function syncReturnControls() {
    const canReturn = view === 'inspection' || view === 'physical' || (view === 'search' && returnsIntake);
    element('beamBack').hidden = !canReturn;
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

  function setReturnsIntake(active) { returnsIntake = active; syncReturnControls(); }

  return { show, setReturnsIntake, isPhysical: () => view === 'physical', protectPhysical(leave) { mayLeavePhysical = leave; }, isInspection: () => view === 'inspection', watchView(listener) { viewListeners.add(listener); listener(view); } };
}
