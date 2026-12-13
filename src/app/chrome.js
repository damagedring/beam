export function attachSettingsMenu({$,document,window,afterOpen=()=>{}}){
function closeFileMenu(returnFocus=false){$('fileMenuPanel').hidden=true;$('fileMenuButton').setAttribute('aria-expanded','false');if(returnFocus)$('fileMenuButton').focus();}
function openFileMenu(){$('fileMenuPanel').hidden=false;$('fileMenuButton').setAttribute('aria-expanded','true');afterOpen();}
$('settingsClose').onclick=()=>closeFileMenu(true);
$('fileMenuButton').onclick=()=>{if($('fileMenuPanel').hidden)openFileMenu();else closeFileMenu();};
$('fileMenuButton').onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();openFileMenu();$('dataLauncher').focus();}else if(e.key==='Escape'){e.preventDefault();closeFileMenu(true);}};
$('fileMenuPanel').onkeydown=e=>{const ids=['settingsClose','dataLauncher','workSidebarToggle','newWork','restore','save','beamOpenPortableArchive','beamPreparePortableReader','clearCompletionsLauncher','beamOrganizationLauncher','scanSound','language','helpLauncher'].filter(id=>!$(id).hidden&&!$(id).disabled);const index=ids.indexOf(document.activeElement.id);if(e.key==='Escape'){e.preventDefault();closeFileMenu(true);}else if(index>=0&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?ids.length-1:(index+(e.key==='ArrowDown'?1:-1)+ids.length)%ids.length;$(ids[next]).focus();}};
$('fileMenu').onfocusout=e=>{if(!e.relatedTarget||!$('fileMenu').contains(e.relatedTarget))closeFileMenu();};
window.addEventListener('pointerdown',e=>{if(!$('fileMenu').contains(e.target))closeFileMenu();});
for(const [id,dialog] of [['dataLauncher','dataDialog'],['restore',null],['save',null],['newWork','newWorkDialog'],['clearCompletionsLauncher','clearCompletionsDialog'],['helpLauncher','helpDialog']]){const action=$(id).onclick;$(id).onclick=e=>{closeFileMenu(true);action(e);if(dialog&&$(dialog).open)$(dialog).returnFocus='fileMenuButton';};}

 return { close:closeFileMenu };
}
