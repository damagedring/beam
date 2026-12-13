const isScannerCharacter=key=>/^[A-Za-z0-9_./-]$/.test(key);

// Keyboard-wedge scanners often send a short burst ending in Enter.
// Outside the scan field, recognize only recognizably fast barcode-like bursts.
// Ordinary keystrokes and editable controls are not intercepted.
export function createScannerBurst({ minimum = 6, maximum = 128, interval = 45, endInterval = 110, commands = [] } = {}) {
 let code = '', previous = -Infinity, started = 0;
 function clear() { code = ''; previous = -Infinity; }
 function consume(key, now) {
  const gap = now - previous;
  if (key === 'Enter') {
   const value = gap >= 0 && gap <= endInterval && (commands.includes(code) || (code.length >= minimum && /\d/.test(code) &&
     (previous - started) / (code.length - 1) <= interval)) ? code : '';
   clear();
   return value;
  }
  if (!isScannerCharacter(key) && !commands.includes(key)) { clear(); return ''; }
  if (gap < 0 || gap > interval || code.length >= maximum) { clear(); started = now; }
  code += key;
  previous = now;
  return '';
 }
 return { consume, clear };
}

const ignoredRouteInput = Object.freeze({value:'',interrupted:false});
const interruptedRouteInput = Object.freeze({value:'',interrupted:true});

// Short resets in the recognizer still distinguish ordinary typing, but a
// restart inside one closely spaced packet must not turn a tail into a scan.
// The longer gap only clears abandoned intent; it never admits a slow scan.
export function createRoutedScannerBurst({minimum=6,maximum=128,interval=45,commands=[],...options}={}){
 const candidate=createScannerBurst({minimum,maximum,interval,commands,...options});
 const idleBoundary=1_000;
 let packet='',last=-Infinity,overflow=false,cancelled=false,hasDigit=false,fastEdges=0;
 function clear(){candidate.clear();packet='';last=-Infinity;overflow=false;cancelled=false;hasDigit=false;fastEdges=0;}
 const pending=()=>packet.length>0;
 const plausible=()=>hasDigit&&packet.length>=minimum&&fastEdges>=minimum-2||commands.includes(packet);
 const expired=now=>last!==null&&(now<last||now-last>idleBoundary);
 // Cancellation preserves an observed physical prefix, but can't authorize it
 // to another input or scope. A real idle boundary or Enter clears it.
 function cancel(){if(pending())cancelled=true;}
 function discontinue(){candidate.clear();cancel();last=null;}
 function consume(key,now,{reliable=true}={}){
  if(expired(now))clear();
  if(key==='Enter'){
   const value=candidate.consume(key,now);
   const frameCouldBeScan=plausible();
   const broken=cancelled||overflow||!reliable||packet!==value;
   const result=value&&!broken?{value,interrupted:false}:value||frameCouldBeScan?interruptedRouteInput:ignoredRouteInput;
   clear();return result;
  }
  if(key==='Shift'||key==='CapsLock')return ignoredRouteInput;
  const printable=[...key].length===1,scanKey=isScannerCharacter(key)||commands.includes(key);
  if(!scanKey&&!printable){
   // Navigation keys can move focus/scope while a scanner is still sending.
   // Keep an observed prefix cancelled until the packet ends or goes idle.
   candidate.clear();cancel();return ignoredRouteInput;
  }
  if(!scanKey&&key===' '&&!pending())return ignoredRouteInput;
  if(pending()&&last!==null&&now-last<=interval)fastEdges++;
  hasDigit||=/\d/.test(key);
  cancelled||=!reliable||!scanKey;
  if(packet.length>=maximum)overflow=true;else packet+=key;
  last=now;
  if(scanKey)candidate.consume(key,now);else candidate.clear();
  return ignoredRouteInput;
 }
 return {consume,clear,cancel,pending,plausible,expired,discontinue};
}

// A queued trusted event represents when the stroke was made, not when a
// busy render finally let this listener run. Never splice different clocks.
export function createScanEventClock(processingTime){
 let kind=null,previous=-Infinity;
 function read(event,onDiscontinuity){
  const now=processingTime(),time=event.timeStamp,trusted=event.isTrusted===true;
  const native=trusted&&Number.isFinite(time)&&time>0&&time<=now+2;
  const selected=native?'native':trusted?'invalid-native':'processing';
  const chosen=native?time:now;
  if(kind!==null&&(kind!==selected||chosen<previous))onDiscontinuity();
  kind=selected;previous=chosen;
  return {now:chosen,reliable:!trusted||native};
 }
 return {read};
}

// Observe probable badge input separately from scan admission. A rejected full
// code must neither turn into a clipboard action nor admit a later suffix.
export function createBadgeScanIntent(){
 const minimum=6,maximum=128,recent=250;
 let badge=null,value='',last=-Infinity,overflow=false,hasDigit=false;
 function clear(){badge=null;value='';last=-Infinity;overflow=false;hasDigit=false;}
 function consume(target,key,now){
  if(!target||target!==badge||now<last||now-last>recent)clear();
  if(key==='Enter'){
   const intent=value.length>=minimum&&hasDigit?{value,overflow}:null;
   clear();return intent;
  }
  if(!target||!isScannerCharacter(key)){clear();return null;}
  badge=target;last=now;hasDigit||=/\d/.test(key);
  if(value.length<maximum)value+=key;else overflow=true;
  return null;
 }
 return {consume,clear};
}

export const isInnerBoxCommand=value=>value==='['||value===']';

// SKU alphabets vary by source: a shape hint never decides catalog membership.
export function inspectScanShape(code, maxLength) {
 const value=String(code??'').trim();
 if(!value)return 'empty';
 if(value.length>maxLength||/[\x00-\x1f\x7f]/u.test(value))return 'invalid';
 return /[\p{L}\p{N}]/u.test(value)?'code':'symbols';
}
