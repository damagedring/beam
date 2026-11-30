// Three repeats of the complete word share a single cylindrical surface.
export function mountHomeDrum(document) {
 const drum=document.getElementById('beamHomeBack').querySelector('.beam-home-drum');
 const word=document.getElementById('beamHomeBack').querySelector('.beam-home-word-static').textContent;
 const cuts=16,arc=106;
 const surface=document.createDocumentFragment();
 for(let face=0;face<3;face++)for(let cut=0;cut<cuts;cut++){
  const slice=document.createElement('span'),texture=document.createElement('span');
  slice.className='beam-home-drum-slice';
  slice.style.setProperty('--drum-angle',(face*120+((cut+.5)/cuts-.5)*arc)+'deg');
  slice.style.setProperty('--drum-offset',String(cut));
  texture.textContent=word;slice.append(texture);surface.append(slice);
 }
 drum.append(surface);drum.hidden=false;
}

export function attachSettingsMenu({$,document,window}){
function closeFileMenu(returnFocus=false){$('fileMenuPanel').hidden=true;$('fileMenuButton').setAttribute('aria-expanded','false');if(returnFocus)$('fileMenuButton').focus();}
function openFileMenu(){$('fileMenuPanel').hidden=false;$('fileMenuButton').setAttribute('aria-expanded','true');}
$('fileMenuButton').onclick=()=>{if($('fileMenuPanel').hidden)openFileMenu();else closeFileMenu();};
$('fileMenuButton').onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();openFileMenu();$('dataLauncher').focus();}else if(e.key==='Escape'){e.preventDefault();closeFileMenu(true);}};
$('fileMenuPanel').onkeydown=e=>{const ids=['dataLauncher','restore','save','beamDriveExport','beamOneDriveExport','newWork','clearCompletionsLauncher','language','helpLauncher'].filter(id=>!$(id).hidden&&!$(id).disabled);const index=ids.indexOf(document.activeElement.id);if(e.key==='Escape'){e.preventDefault();closeFileMenu(true);}else if(index>=0&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?ids.length-1:(index+(e.key==='ArrowDown'?1:-1)+ids.length)%ids.length;$(ids[next]).focus();}};
$('fileMenu').onfocusout=e=>{if(!e.relatedTarget||!$('fileMenu').contains(e.relatedTarget))closeFileMenu();};
window.addEventListener('pointerdown',e=>{if(!$('fileMenu').contains(e.target))closeFileMenu();});
for(const [id,dialog] of [['dataLauncher','dataDialog'],['restore',null],['save',null],['newWork','newWorkDialog'],['clearCompletionsLauncher','clearCompletionsDialog'],['helpLauncher','helpDialog']]){const action=$(id).onclick;$(id).onclick=e=>{closeFileMenu(true);action(e);if(dialog&&$(dialog).open)$(dialog).returnFocus='fileMenuButton';};}

 return { close:closeFileMenu };
}
