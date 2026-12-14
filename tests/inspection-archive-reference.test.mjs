import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {identityToRecipient} from 'age-encryption';
import {bech32} from '@scure/base';
import {createHybridAgeSuite} from '../src/inspection-archive/age-suite.js';
import {archiveFormat} from '../src/inspection-archive/frame.js';
import {createInspectionFileCodec} from '../src/inspection-archive/protected-file.js';
import {validatePortableBlind} from '../src/inspection-archive/blind-returns.js';
import {validatePortableInventory} from '../src/inspection-archive/inventory.js';
import {validatePortableOutbound} from '../src/inspection-archive/outbound.js';
import {validatePortableReturns} from '../src/inspection-archive/returns.js';
import {validatePortableIntake} from '../src/features/returns/intake-portable.js';

const validators={
  outbound:validatePortableOutbound, inventory:validatePortableInventory,
  returns:validatePortableReturns, 'blind-returns':validatePortableBlind, 'b2c-intake':validatePortableIntake,
};
const fixtures=JSON.parse(await readFile(new URL('./fixtures/inspection-archive-reference.v1.json',import.meta.url),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function exampleIdentity(role){
  // Both keys are deliberately public protocol examples, never vault credentials.
  const seed=createHash('sha256').update('Beam public wire conformance v1 / '+role).digest();
  return bech32.encodeFromBytes('AGE-SECRET-KEY-PQ-',seed).toUpperCase();
}

test('frozen public-example S2 archive bytes independently retain all five projected schema bodies',async()=>{
  assert.deepEqual(fixtures.format,archiveFormat);
  assert.deepEqual(fixtures.examples.map(file=>file.expected.workflow),Object.keys(validators));
  for(const item of fixtures.examples){
    const bytes=Buffer.from(item.wireBase64,'base64'),validateProjection=validators[item.expected.workflow];
    assert.equal(sha(bytes),item.fileSHA256);
    for(const role of ['reader','recovery']){
      const identity=exampleIdentity(role),recipient=await identityToRecipient(identity);
      const suite=createHybridAgeSuite({recipient,withIdentity:use=>use(identity)});
      const codec=createInspectionFileCodec({suite,validateProjection});
      const opened=await codec.open(new Blob([bytes]),{scope:fixtures.scope,generation:1,authorize:()=>true});
      assert.deepEqual(opened.record,item.expected,role+' '+item.expected.workflow);
      assert.equal(opened.contentHash,item.contentHash);
    }
  }
});

test('frozen plain reference files open without keys and match encrypted evidence across all five workflows',async()=>{
  const plain=JSON.parse(await readFile(new URL('./fixtures/inspection-archive-plain-reference.v1.json',import.meta.url),'utf8'));
  assert.deepEqual(plain.format,{...archiveFormat,suite:0});
  assert.deepEqual(plain.examples.map(file=>file.workflow),Object.keys(validators));
  for(const [index,item] of plain.examples.entries()){
    const expected=fixtures.examples[index];
    const bytes=Buffer.from(item.wireBase64,'base64');
    assert.equal(sha(bytes),item.fileSHA256);
    assert.notEqual(item.fileSHA256,expected.fileSHA256);
    const codec=createInspectionFileCodec({validateProjection:validators[item.workflow]});
    const opened=await codec.open(new Blob([bytes]),{authorize:()=>true,mode:'plain',representation:true});
    assert.deepEqual(opened.record,expected.expected);
    assert.equal(opened.contentHash,item.contentHash);
    assert.equal(opened.contentHash,expected.contentHash);
    assert.equal(opened.representation.mode,'plain');
    assert.equal(opened.representation.fileHash,item.fileSHA256);
    // An unkeyed checksum is a consistency check, not evidence of who created the file.
    assert.deepEqual(Object.keys(opened.representation).sort(),['fileHash','mode','packageId']);
  }
});
