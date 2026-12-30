import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindResultsDisclosure } from '../src/components/inspection-console/scope-info.js';

test('scope results preview on mouse only; activation pins and close restores focus',()=>{
 const browser={
  addEventListener(){},innerHeight:720,innerWidth:390,ResizeObserver:class{observe(){}},
 };
 const document={defaultView:browser,activeElement:null,addEventListener(){},querySelector(){return null;}};
 const node=()=>({
  ownerDocument:document,handlers:new Map(),attributes:new Map(),
  addEventListener(type,fn){this.handlers.set(type,fn);},
  emit(type,event={}){this.handlers.get(type)(event);},
  setAttribute(key,value){this.attributes.set(key,value);},
  getClientRects(){return [1];},focus(){document.activeElement=this;},
 });
 const styles=new Map(),writes=[];
 const button=node(),closeButton=node(),pane={
  ...node(),hidden:true,dataset:{},style:{setProperty(name,value){styles.set(name,value);writes.push(name);},getPropertyValue(name){return styles.get(name)??'';}},contains(candidate){return candidate===closeButton;},
 };
 bindResultsDisclosure({button,pane,closeButton});
 button.emit('pointerenter',{pointerType:'touch'});
 assert.equal(pane.hidden,true);
 button.emit('pointerenter',{pointerType:'mouse'});
 assert.equal(pane.hidden,false);
 assert.equal(pane.inert,true);
 assert.equal(pane.dataset.preview,'true');
 assert.equal(styles.get('--results-view-width'),'390px');assert.equal(writes.length,4);
 assert.equal(document.activeElement,null);
 button.emit('click',{detail:0});
 assert.equal(pane.inert,false);
 assert.equal(pane.dataset.preview,'false');assert.equal(writes.length,4);
 assert.equal(document.activeElement,closeButton);
 closeButton.emit('click');
 assert.equal(pane.hidden,true);
 assert.equal(document.activeElement,button);
 assert.equal(button.attributes.get('aria-expanded'),'false');
});
