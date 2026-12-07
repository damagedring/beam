import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createOrganizationDriveProvider, digest, organizationDriveError, readBoundedText} from '../server/organization-drive-provider.mjs';
import {createOrganizationDocsTransport, googleDocsMime} from '../server/organization-docs-transport.mjs';
import {historyCapacity, historyStream} from '../src/platform/organization-history.js';
import {binding, event, organization, profile, workerA, workspace} from './fixtures/organization-drive.mjs';

const target = {...workerA,format:'google-docs'};
const assignment = {organization,workspace,profile,worker:target};
const recordBinding = binding(target);
const docId = target.fileId;
const viewer = 'fixture-reader', writer = 'fixture-writer', profileText = '{"fixture":"test"}';
const summary = name => event(name,digest(profileText));

function providerFixture() {
  let text = JSON.stringify(historyStream(recordBinding)), version = 1, canEdit = false, allowed = true;
  const writes = [];
  const grantCalls = [];
  function respond(url, options) {
    const at = new URL(url);
    const token = options.headers.Authorization.slice(7);
    assert.ok([viewer, writer].includes(token));
    if (at.origin === 'https://www.googleapis.com') {
      if (at.pathname.endsWith('/about')) return Response.json({user:{permissionId:token===writer?'fixture-editor':workerA.account}});
      assert.equal(token,viewer);
      const fileId = at.pathname.split('/').at(-1);
      if (fileId === profile.fileId) return Response.json({
        id:fileId,driveId:profile.driveId,parents:[profile.folderId],mimeType:'application/json',trashed:false,
        version:'1',headRevisionId:'profile-revision',size:String(profileText.length),capabilities:{canEdit:false},
      });
      assert.equal(fileId,docId);
      return Response.json({
        id:docId,driveId:target.driveId,parents:[target.folderId],mimeType:googleDocsMime,trashed:false,
        version:String(version),capabilities:{canEdit},appProperties:{beamOrganizationStream:digest(recordBinding)},
      });
    }
    assert.equal(at.origin,'https://docs.googleapis.com');
    if (options.method !== 'POST') return Response.json({
      documentId:docId,...(token===writer?{revisionId:'revision-'+version}:{}),
      tabs:[{tabProperties:{tabId:'t.0'},documentTab:{body:{content:[
        {sectionBreak:{}},{paragraph:{elements:[{textRun:{content:text+'\n'}}]}},
      ]}}}],
    });
    assert.equal(token,writer);
    assert.equal(at.pathname,'/v1/documents/'+docId+':batchUpdate');
    const payload=JSON.parse(options.body);
    if (payload.writeControl.requiredRevisionId!=='revision-'+version) return Response.json({}, {status:400});
    assert.deepEqual(payload.requests[0],{deleteContentRange:{range:{tabId:'t.0',startIndex:1,endIndex:text.length+1}}});
    assert.deepEqual(payload.requests[1].insertText.location,{index:1,tabId:'t.0'});
    text=payload.requests[1].insertText.text;
    version++;
    writes.push(JSON.parse(text).events);
    return Response.json({documentId:docId});
  }
  return {
    writes,grantCalls,request:respond,
    editable(value){canEdit=value;},
    allow(value){allowed=value;},
    getDocsWriterToken:()=>writer,docsWriterAccount:'fixture-editor',
    authorizeDocsPublication:args=>{grantCalls.push(args.event.id);return allowed;},
    events:()=>JSON.parse(text).events,
  };
}

test('guarded Google Docs completion preserves competing saves, scopes same-worker retry and uses a separate writer',async()=>{
  const f=providerFixture(),p=createOrganizationDriveProvider({...f,protectedHistory:true});
  const a=summary('A'),b=summary('B');
  const append=record=>p.append(viewer,assignment,record,undefined,()=>{});
  const results=await Promise.allSettled([append(a),append(b)]);
  assert.equal(results.filter(row=>row.status==='fulfilled').length,1);
  assert.equal(results.find(row=>row.status==='rejected').reason.status,409);
  await append(results[0].status==='rejected'?a:b);
  await append(a);
  await append(b);
  assert.deepEqual(new Set(f.events().map(row=>row.id)),new Set([a.id,b.id]));
  assert.equal(f.events().length,2);
  assert.equal(f.writes.length,2);
  f.allow(false);
  await assert.rejects(append(summary('NO-AUTHORITY')),error=>error.status===403);
  f.editable(true);
  await assert.rejects(append(summary('EDITABLE-WORKER')),error=>error.status===403);
  assert.equal(f.writes.length,2);
});

test('worker and writer credentials may not match and unprovisioned native writes stay held',async()=>{
  const f=providerFixture(),p=createOrganizationDriveProvider({...f,protectedHistory:true,getDocsWriterToken:()=>viewer});
  await assert.rejects(p.append(viewer,assignment,summary('SAME-USER'),undefined,()=>{}),error=>error.status===423);
  const wrongIdentity=createOrganizationDriveProvider({...f,protectedHistory:true,docsWriterAccount:'some-other-editor'});
  await assert.rejects(wrongIdentity.append(viewer,assignment,summary('WRONG-EDITOR'),undefined,()=>{}),error=>error.status===423);
  const held=createOrganizationDriveProvider({request:f.request,protectedHistory:true});
  await assert.rejects(held.append(viewer,assignment,summary('NO-WRITER'),undefined,()=>{}),error=>error.status===423);
  assert.equal(f.writes.length,0);
});

test('an unexpected document layout is not edited',async()=>{
  const request=()=>Response.json({
    documentId:docId,revisionId:'fixture',
    tabs:[{tabProperties:{tabId:'t.0'},documentTab:{body:{content:[{sectionBreak:{}},{table:{}}]}}}],
  });
  const adapter=createOrganizationDocsTransport({request,fail:organizationDriveError,readBoundedText});
  await assert.rejects(adapter.read(viewer,target),error=>error.status===422);
});

test('Docs admission rechecks changes during the final policy wait before dispatch',async()=>{
 const f=providerFixture();
 const pending=Promise.withResolvers(), resume=Promise.withResolvers();
 let approved=true;
 const p=createOrganizationDriveProvider({...f,protectedHistory:true,authorizeDocsPublication:async()=>{
  pending.resolve();
  await resume.promise;
  return true;
 }});
 const append=p.append(viewer,assignment,summary('ADMISSION-CHECK'),undefined,()=>{
  if(!approved)throw organizationDriveError(403,'denied');
 });
 await pending.promise;
 approved=false;
 resume.resolve();
 await assert.rejects(append,{status:403});
 assert.equal(f.writes.length,0);
});

test('capacity counts events, encoded UTF-8 and Docs UTF-16 including its newline',()=>{
 assert.deepEqual(historyCapacity('품😀',1,true).measures.map(x=>x.used),[1,7,4]);
 assert.equal(historyCapacity('x'.repeat(899_999),4_501,true).state,'full');
 assert.equal(historyCapacity('x'.repeat(899_999),4_501,true).exceeds,false);
 assert.equal(historyCapacity('x'.repeat(900_000),1,true).exceeds,true);
 assert.equal(historyCapacity('é'.repeat(1_000_001),1,false).exceeds,true);
 assert.equal(historyCapacity('x',4_500,false).state,'near-full');
 assert.equal(historyCapacity('x',5_001,false).exceeds,true);
});
