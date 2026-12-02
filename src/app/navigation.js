export function createNavigation(doc, cartons) {
  const element = id => doc.getElementById(id);
  const screens = { home: element('beamHome'), search: element('beamSearch'), inspection: element('sheetWorkspace') };
  let view = 'home';
  let onViewChange = () => {};

  function show(next, cartonMode) {
    if (next !== 'carton') cartons.hide();
    view = next;
    for (const [name, screen] of Object.entries(screens)) {
      screen.hidden = screen.inert = name !== next;
    }
    element('beamBack').hidden = next !== 'inspection';
    element('beamWorkNav').hidden = next === 'home';
    element('cartonBack').hidden = true;
    element('beamWorkStatus').hidden = next === 'inspection';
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

  return { show, isInspection: () => view === 'inspection', watchView(listener) { onViewChange = listener; listener(view); } };
}
