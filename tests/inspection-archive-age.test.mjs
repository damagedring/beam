import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Encrypter,generateIdentity,generateHybridIdentity,identityToRecipient} from 'age-encryption';
import {createHybridAgeSuite} from '../src/inspection-archive/age-suite.js';
import {createInspectionFileCodec} from '../src/inspection-archive/protected-file.js';
import {readInspectionFrame} from '../src/inspection-archive/frame.js';

async function disposable() {
  const identity=await generateHybridIdentity(),recipient=await identityToRecipient(identity);
  return {identity,recipient};
}
const allow = () => true;
const record = {work:'00021',events:['A','B','A'],scope:'제품 합성',revision:'2',parents:['1']};
const codec = suite => createInspectionFileCodec({suite,validateProjection:value=>typeof value?.work==='string'});
const reader = ({identity,recipient}) => codec(createHybridAgeSuite({recipient,withIdentity:use=>use(identity)}));

test('protected inspection opens independently with either disposable hybrid key',async()=>{
  const [a,b,other]=await Promise.all([disposable(),disposable(),disposable()]);
  const write=codec(createHybridAgeSuite({readAudience:()=>({reader:a.recipient,recovery:b.recipient})}));
  const {file,filename}=await write.seal(record,{scope:'fixture-scope',authorize:allow});
  assert.doesNotMatch(filename,/00021|제품|revision/);
  const asFile=new Blob([file]);
  const frame=await readInspectionFrame(asFile);
  const ciphertext=new Uint8Array(await frame.ciphertext.arrayBuffer());
  assert.equal(new TextDecoder().decode(ciphertext).includes('00021'),false);
  assert.deepEqual((await reader(a).open(asFile,{scope:'fixture-scope',authorize:allow})).record,record);
  assert.deepEqual((await reader(b).open(asFile,{scope:'fixture-scope',authorize:allow})).record,record);
  await assert.rejects(()=>reader(other).open(asFile,{scope:'fixture-scope',authorize:allow}),{code:'locked-or-damaged'});
  const tampered=file.slice();
  tampered[tampered.length-1]^=1;
  await assert.rejects(()=>reader(a).open(new Blob([tampered]),{scope:'fixture-scope',authorize:allow}),{code:'locked-or-damaged'});
});

test('missing, duplicate, weaker, stale or mismatched authority does not release protected data',async()=>{
  const [a,b]=await Promise.all([disposable(),disposable()]);
  const weak=await identityToRecipient(await generateIdentity());
  for (const recovery of [undefined,a.recipient,weak]) {
    const writer=codec(createHybridAgeSuite({readAudience:()=>({reader:a.recipient,recovery})}));
    await assert.rejects(()=>writer.seal(record,{scope:'fixture-scope',authorize:allow}),{code:'locked'});
  }
  const writer=codec(createHybridAgeSuite({readAudience:()=>({reader:a.recipient,recovery:b.recipient})}));
  let call=0;
  await assert.rejects(()=>writer.seal(record,{scope:'fixture-scope',authorize:()=>++call===1}),{code:'locked'});
  const {file}=await writer.seal(record,{scope:'fixture-scope',authorize:allow});
  await assert.rejects(()=>reader({...a,recipient:b.recipient}).open(new Blob([file]),{scope:'fixture-scope',authorize:allow}),{code:'locked'});
  const encrypter=new Encrypter();
  encrypter.addRecipient(a.recipient);
  const single=new Blob([await encrypter.encrypt(new Uint8Array(40))]);
  let unlocked=false;
  const adapter=createHybridAgeSuite({recipient:a.recipient,withIdentity:()=>{unlocked=true;}});
  await assert.rejects(()=>adapter.open(single),{code:'unsupported'});
  assert.equal(unlocked,false);
});
