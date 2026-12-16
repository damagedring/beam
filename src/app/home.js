export function attachHome({$, window, navigation, onBack, onReturns}) {
  $('beamBack').onclick = onBack;
  return {
    showHome(focus = true) {
      if (navigation.show('home') === false) return false;
      if (focus) {
        $('beamCommandChoose').focus({preventScroll: true});
        window.scrollTo(0, 0);
      }
      return true;
    },
    openSearch(kind) {
      if (kind === 'returns') return onReturns();
      if (kind !== 'outbound' && kind !== 'inventory') return false;
      if (navigation.show('carton', kind) === false) return false;
      window.scrollTo(0, 0);
      return true;
    },
  };
}
