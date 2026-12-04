export function createNavigation(doc, cartons) {
  const element = id => doc.getElementById(id);
  const screens = { home: element('beamHome'), search: element('beamSearch'), inspection: element('sheetWorkspace'), physical: element('physicalActive') };
  let view = 'home';
  let onViewChange = () => {}, mayLeavePhysical = () => true;

  function show(next, cartonMode) {
    if (view === 'physical' && next !== view && !mayLeavePhysical()) return false;
    if (next !== 'carton') cartons.hide();
    view = next;
    for (const [name, screen] of Object.entries(screens)) {
      screen.hidden = screen.inert = name !== next;
    }
    const canReturn = next === 'inspection' || next === 'physical';
    element('beamBack').hidden = !canReturn;
    element('beamWorkNav').hidden = next === 'home';
    element('cartonBack').hidden = true;
    element('beamWorkStatus').hidden = canReturn;
    const [title, subtitle] = next !== 'carton' ? ['Returns', '반품'] :
      cartonMode === 'inventory' ? ['Inventory', '재고관리'] : ['Outbound', '출고'];
    for (const id of ['beamWorkStatus', 'cartonBack']) {
      const [en, ko] = element(id).querySelectorAll('[lang]');
      en.textContent = title;
      ko.textContent = subtitle;
    }
    doc.body.dataset.beamView = next;
    onViewChange(next);
    if (next === 'carton') cartons.open(cartonMode);
  }

  return { show, isPhysical: () => view === 'physical', protectPhysical(leave) { mayLeavePhysical = leave; }, isInspection: () => view === 'inspection', watchView(listener) { onViewChange = listener; listener(view); } };
}
