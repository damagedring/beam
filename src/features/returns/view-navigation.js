export function createReturnsView({$, navigation, returnIntake, beamRender, window, matchMedia, focusBeamInput}) {
 return function showReturnsView(search,animate=false) {
 const wasSearch=!navigation.isInspection(),s=$('beamSearch'),w=$('sheetWorkspace');
 if(navigation.show(search?'search':'inspection')===false)return false;
 s.classList.remove('beam-returning');w.classList.remove('beam-entering');
 if(search)beamRender();
 if(animate&&wasSearch!==search&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  const live=search?s:w;void live.offsetWidth;live.classList.add(search?'beam-returning':'beam-entering');
 }
 window.scrollTo(0,0);
 if(search)focusBeamInput(returnIntake.current()?'returnIntakeScan':'beamQuery',returnIntake.current()?'returnIntake':'beamSearch');
 return true;
 };
}
