import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoutedScannerBurst,createScanEventClock} from '../src/domain/scanner-input.js';

const barcode='0012345678901';
const send=(scanner,value,start)=>[...value].map((key,n)=>scanner.consume(key,start+n*4));
const empty={value:'',interrupted:false};
const eventKey=(scanner,key,tick)=>scanner.consume(key,tick.now,{reliable:tick.reliable});
const interrupted={value:'',interrupted:true};

test('no routed suffix after interrupted real cadence, or after an oversized frame',()=>{
 for(const gap of [46,80,400,930]){
  const scanner=createRoutedScannerBurst();
  assert.ok(send(scanner,barcode.slice(0,6),10).every(result=>!result.value&&!result.interrupted));
  send(scanner,barcode.slice(6),30+gap);
  assert.deepEqual(scanner.consume('Enter',60+gap),interrupted);
  assert.deepEqual(scanner.consume('Enter',61+gap),empty);
  send(scanner,barcode,100+gap);
  assert.deepEqual(scanner.consume('Enter',156+gap),{value:barcode,interrupted:false});
 }
 const scanner=createRoutedScannerBurst();
 send(scanner,'a'.repeat(128)+'123456',10);
 assert.deepEqual(scanner.consume('Enter',550),interrupted);
 send(scanner,'001234',600);
 send(scanner,barcode,1640);
 assert.deepEqual(scanner.consume('Enter',1700),{value:barcode,interrupted:false});
});

test('ordinary and editable-style characters do not become a routed command; bracket needs a complete frame',()=>{
 const scanner=createRoutedScannerBurst({commands:['[',']']});
 [...'manualtyping'].forEach((key,n)=>scanner.consume(key,n*4));
 assert.deepEqual(scanner.consume('Enter',55),empty);
 [...'001234'].forEach((key,n)=>scanner.consume(key,100+n*140));
 assert.deepEqual(scanner.consume('Enter',818),empty);
 send(scanner,'[',900);assert.deepEqual(scanner.consume('Enter',905),{value:'[',interrupted:false});
 send(scanner,'001234',1000);send(scanner,']',1090);
 assert.deepEqual(scanner.consume('Enter',1100),interrupted);
 send(scanner,']',1200);assert.deepEqual(scanner.consume('Enter',1205),{value:']',interrupted:false});
 send(scanner,'001234',1300);scanner.consume('Escape',1325);send(scanner,barcode,1400);
 assert.deepEqual(scanner.consume('Enter',1460),interrupted);
 send(scanner,barcode,1500);
 assert.deepEqual(scanner.consume('Enter',1560),{value:barcode,interrupted:false});
});

test('trusted event clock preserves an actual tight frame across a busy handler',()=>{
 let now=100;
 const clock=createScanEventClock(()=>now),scanner=createRoutedScannerBurst();
 [...barcode].forEach((key,n)=>{
  now=100+n*60;
  eventKey(scanner,key,clock.read({isTrusted:true,timeStamp:60+n*3},scanner.discontinue));
 });
 now=900;
 assert.deepEqual(eventKey(scanner,'Enter',clock.read({isTrusted:true,timeStamp:103},scanner.discontinue)),{value:barcode,interrupted:false});
});

test('unknown, changed, or backwards clock never authorizes a concatenation or suffix',()=>{
 let now=100,changed=0;
 const clock=createScanEventClock(()=>now),scanner=createRoutedScannerBurst();
 const breakClock=()=>{changed++;scanner.discontinue();};
 const key=(value,time,trusted=true)=>eventKey(scanner,value,clock.read({isTrusted:trusted,timeStamp:time},breakClock));
 [...barcode.slice(0,6)].forEach((digit,n)=>key(digit,70+4*n));
 [...barcode.slice(6)].forEach(digit=>{now+=4;key(digit,now+900);});
 now+=4;assert.deepEqual(key('Enter',now+900),interrupted);
 assert.equal(changed,1);
 now=300;
 key('0',230);key('0',234);key('1',200);
 [...'2345678901'].forEach((digit,n)=>key(digit,240+4*n));
 assert.deepEqual(key('Enter',288),interrupted);
 assert.equal(changed,3);
});

test('cancelled, short-tail, and late credible frames are not native Enter but deliberate Enter stays free',()=>{
 const scanner=createRoutedScannerBurst();
 send(scanner,'001234',10);scanner.cancel();send(scanner,'5678901',70);
 assert.deepEqual(scanner.consume('Enter',100),interrupted);
 assert.deepEqual(scanner.consume('Enter',101),empty);
 send(scanner,'001234',150);send(scanner,'567',250);
 assert.deepEqual(scanner.consume('Enter',264),interrupted);
 send(scanner,barcode,300);
 assert.deepEqual(scanner.consume('Enter',490),interrupted);
 assert.deepEqual(scanner.consume('Enter',500),empty);
 send(scanner,'001234',600);scanner.cancel();send(scanner,barcode,1660);
 assert.deepEqual(scanner.consume('Enter',1720),{value:barcode,interrupted:false});
});

test('fully unusable trusted time cannot claim a fast scanner frame from handler delivery',()=>{
 let now=100;
 const clock=createScanEventClock(()=>now),scanner=createRoutedScannerBurst();
 const key=code=>eventKey(scanner,code,clock.read({isTrusted:true,timeStamp:0},scanner.discontinue));
 [...barcode].forEach(digit=>{key(digit);now+=3;});
 assert.deepEqual(key('Enter'),interrupted);
 assert.deepEqual(key('Enter'),empty);
});

test('Shift cannot erase a cancelled prefix; legitimate uppercase and fresh navigation remain separate',()=>{
 const scanner=createRoutedScannerBurst();
 send(scanner,'001234',10);scanner.cancel();
 scanner.consume('Shift',37);send(scanner,'A5678901',46);
 assert.deepEqual(scanner.consume('Enter',90),interrupted);
 send(scanner,'001234',100);scanner.consume('Tab',122);send(scanner,'5678901',140);
 assert.deepEqual(scanner.consume('Enter',170),interrupted);
 send(scanner,'001234',200);scanner.consume('#',225);send(scanner,'5678901',230);
 assert.deepEqual(scanner.consume('Enter',262),interrupted);
 scanner.consume('#',300);send(scanner,'5678901',310);
 assert.deepEqual(scanner.consume('Enter',345),interrupted);
 scanner.consume('Shift',400);send(scanner,'ABC123456',405);
 assert.deepEqual(scanner.consume('Enter',450),{value:'ABC123456',interrupted:false});
});
