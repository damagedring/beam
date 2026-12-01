// Keep the mobile folder gestures separate from desktop wheel, drag and keys.
export const phoneFolderReel = '(max-width: 760px) and (any-pointer: coarse)';

export function bindFolderSwipes(stage,{window,canStart,step,onDrag=()=>{}}){
 let gesture=null,blockClickUntil=0;
 const enabled=()=>window.matchMedia(phoneFolderReel).matches;
 const finish=(event,commit)=>{
  if(gesture?.id!==event.pointerId)return;
  const {axis,x,y}=gesture;
  gesture=null;
  if(!axis)return;
  const distance=axis==='x'?event.clientX-x:event.clientY-y;
  blockClickUntil=window.performance.now()+400;
  onDrag(axis,0);
  if(commit&&Math.abs(distance)>=28)step(axis,distance<0?1:-1);
 };
 stage.addEventListener('pointerdown',event=>{
  if(event.pointerType!=='touch'||!enabled())return;
  if(!event.isPrimary){if(gesture)finish({pointerId:gesture.id},false);return;}
  if(event.button!==0)return;
  blockClickUntil=0;
  if(!canStart(event))return;
  gesture={id:event.pointerId,x:event.clientX,y:event.clientY,axis:''};
 });
 stage.addEventListener('pointermove',event=>{
  if(gesture?.id!==event.pointerId)return;
  const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
  if(!gesture.axis){
   if(Math.max(Math.abs(dx),Math.abs(dy))<10)return;
   // Wait for an intentional direction on diagonal starts; never change axes mid-swipe.
   if(Math.max(Math.abs(dx),Math.abs(dy))<1.25*Math.min(Math.abs(dx),Math.abs(dy)))return;
   gesture.axis=Math.abs(dx)>Math.abs(dy)?'x':'y';
  }
  onDrag(gesture.axis,gesture.axis==='x'?dx:dy);
 });
 stage.addEventListener('pointerup',event=>finish(event,true));
 stage.addEventListener('pointercancel',event=>finish(event,false));
 // Touch keeps implicit capture on the touched element until this gesture ends.
 stage.addEventListener('lostpointercapture',event=>finish(event,false));
 stage.addEventListener('click',event=>{
  if(!event.detail||window.performance.now()>=blockClickUntil)return;
  event.preventDefault();event.stopImmediatePropagation();
 },true);
 return enabled;
}
