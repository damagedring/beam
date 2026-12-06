import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindScopeInfo } from '../src/components/inspection-console/scope-info.js';

test('the shared scope info binding previews on a mouse but opens touch or keyboard only on activation',()=>{
 const listeners=new Map(),calls=[];
 const child={},button={disabled:false,contains:node=>node===child};
 const host={addEventListener:(type,fn)=>listeners.set(type,fn)};
 const target={closest:()=>button};
 bindScopeInfo(host,{selector:'button',
  open:value=>calls.push(['preview',value]),leave:value=>calls.push(['leave',value]),activate:value=>calls.push(['activate',value]),
 });
 const event=(type,options)=>listeners.get(type)({target,...options});
 event('pointerover',{pointerType:'touch'});
 event('pointerover',{pointerType:'mouse',relatedTarget:child});
 event('pointerover',{pointerType:'mouse',relatedTarget:null});
 event('pointerout',{pointerType:'mouse',relatedTarget:null});
 event('click',{detail:1});event('click',{detail:0});
 button.disabled=true;event('click',{detail:1});
 assert.deepEqual(calls,[['preview',button],['leave',button],['activate',button],['activate',button]]);
});
