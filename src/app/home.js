export function attachHome({$, document, window, performance, matchMedia, ResizeObserver, navigation, onBack, onReturns}) {
function beamShowHome(focus=true){
 if(navigation.show('home')===false)return;
 beamCenterHome(beamHomeAt,focus);
 if(focus)window.scrollTo(0,0);
}
const beamHomeModes=['Inbound','Outbound','Inventory','Returns'];
let beamHomeAt=beamHomeModes.length-1,beamHomeDrag=null,beamHomeIgnoreClick=0;
function beamHomeLayout(index=beamHomeAt){
 const home=$('beamHome');
 if(home.hidden)return;
 const n=beamHomeModes.length,rail=home.querySelector?.('.beam-home-choices');
 const gap=Math.max(15,Math.min(34,(rail?.clientWidth||0)*.026));
 const items=beamHomeModes.map((name,i)=>{
  const d=(i-index+n)%n,delta=d>2?d-n:d;
  const button=$('beamHome'+name),slot=$('beamHomeSlot'+name);
  return {i,delta,slot,button,width:button.offsetWidth||0};
 });
 const [middle,before,after,outer]=[0,-1,1,2].map(d=>items.find(item=>item.delta===d));
 const maxSpan=Math.max(...items.map(({width},i)=>width/2+.82*Math.max(items[(i+1)%n].width,items[(i+n-1)%n].width)));
 const fit=rail?.clientWidth&&maxSpan?Math.max(.1,Math.min(1,(rail.clientWidth/2-gap-8)/maxSpan)):1;
 rail?.style.setProperty('--home-fit',String(fit));
 rail?.style.setProperty('--home-mobile-step',(Math.max(...items.map(({button})=>button.offsetHeight||0))+14)+'px');
 const sideX=item=>fit*(middle.width+.82*item.width)/2+gap;
 const edgeX=item=>sideX(item)+fit*(.82*item.width+.64*outer.width)/2+gap;
 const place=(item,d,x)=>{
  item.slot.dataset.homeSlot=String(d);
  item.slot.style.setProperty('--home-x',x+'px');
  item.slot.style.setProperty('--home-offset',String(d));
  item.slot.style.setProperty('--home-depth',String(Math.abs(d)));
  item.slot.style.setProperty('--home-yaw',(d*-10)+'deg');
 };
 const previous=Number(outer.slot.dataset.homeSlot);
 // The fourth word leaves outwards, not across the other words.
 const exit=previous<0?-1:1;
 const rebased=[];
 for(const [item,side] of [[before,-1],[after,1]]){
  if(Math.abs(Number(item.slot.dataset.homeSlot))!==2)continue;
  item.slot.dataset.rebasing='';
  place(item,side*2,side*edgeX(item));
  rebased.push(item.slot);
 }
 if(rebased.length){
  // Resolve the invisible edge positions before allowing the inward transition.
  void rail?.offsetWidth;
  for(const slot of rebased)delete slot.dataset.rebasing;
 }
 place(outer,exit*2,exit*edgeX(exit<0?before:after));
 place(before,-1,-sideX(before));
 place(middle,0,0);
 place(after,1,sideX(after));
 for(const {i,delta,slot,button} of items){
  slot.dataset.center=String(delta===0);
  slot.inert=delta===2;
  button.setAttribute('aria-current',String(i===index));button.tabIndex=i===index?0:-1;
 }
 if(rail&&!rail.hasAttribute('data-home-ready')){void rail.offsetWidth;rail.dataset.homeReady='';}
}
function beamCenterHome(index,focus=false){
 const n=beamHomeModes.length,next=((index%n)+n)%n;
 const rail=$('beamHome').querySelector?.('.beam-home-choices');
 if(next!==beamHomeAt&&rail?.getAnimations?.({subtree:true}).some(a=>a.transitionProperty==='transform'&&a.playState==='running')){
  // Finish the whole rail together before accepting a new turn. Mixing positions
  // from two turns can put a leaving label in the way of an entering one.
  rail.dataset.settling='';
  void rail.offsetWidth;
  delete rail.dataset.settling;
  void rail.offsetWidth;
 }
 beamHomeAt=next;
 beamHomeLayout();
 if(focus)$('beamHome'+beamHomeModes[beamHomeAt]).focus({preventScroll:true});
}
if(typeof ResizeObserver==='function'){
 const beamHomeResize=new ResizeObserver(()=>beamHomeLayout());
 for(const name of beamHomeModes)beamHomeResize.observe($('beamHome'+name));
 beamHomeResize.observe($('beamHome').querySelector('.beam-home-choices'));
}
$('beamBack').onclick=()=>onBack();
$('beamHomeBack').onclick=()=>beamShowHome();
for(const [i,name] of beamHomeModes.entries())$('beamHome'+name).onclick=()=>{
 if(beamHomeIgnoreClick&&performance.now()<beamHomeIgnoreClick)return;
 if(name==='Returns'&&i===beamHomeAt){onReturns();return;}
 if((name==='Outbound'||name==='Inventory')&&i===beamHomeAt){
  navigation.show('carton',name.toLowerCase());window.scrollTo(0,0);return;
 }
 beamCenterHome(i,true);
};
document.addEventListener('keydown',e=>{
 if(document.body.dataset.beamView!=='home'||e.defaultPrevented||e.isComposing||e.keyCode===229||
    e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
 const step={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key];
 if(!step||document.querySelector('dialog[open]'))return;
 const target=e.target,home=$('beamHome');
 if(target!==document.body&&target!==document.documentElement&&target!==home&&
    !target.closest?.('#beamHome .beam-home-choices .beam-home-word'))return;
 e.preventDefault();
 beamCenterHome(beamHomeAt+step,true);
});
$('beamHome').addEventListener?.('pointerdown',e=>{
 if(e.isPrimary&&e.button===0)beamHomeDrag={id:e.pointerId,x:e.clientX,y:e.clientY};
});
$('beamHome').addEventListener?.('pointercancel',()=>{beamHomeDrag=null;});
$('beamHome').addEventListener?.('pointerup',e=>{
 const from=beamHomeDrag;beamHomeDrag=null;
 if(!from||from.id!==e.pointerId)return;
 const x=e.clientX-from.x,y=e.clientY-from.y;
 const swipe=e.pointerType==='touch'&&matchMedia('(max-width: 720px)').matches&&Math.abs(y)>Math.abs(x)?y:x;
 if(Math.abs(swipe)<32||swipe===x&&Math.abs(x)<Math.abs(y)*1.25)return;
 beamHomeIgnoreClick=performance.now()+400;beamCenterHome(beamHomeAt+(swipe<0?1:-1),true);
});

 return {showHome:beamShowHome};
}
