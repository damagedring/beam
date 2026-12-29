import {readFileSync} from 'node:fs';
import {createLocalArchiveExchange} from '../../src/inspection-archive/local-exchange.js';
import {actionSize} from '../../src/platform/inspection-action-history.js';

export const scope='2d9c8e79-8952-4dbf-945d-c80ef6e882b3';
export const otherScope='11111111-2222-3333-4444-555555555555';
export const examples=JSON.parse(readFileSync(new URL('./inspection-archive-plain-reference.v1.json',import.meta.url))).examples;
export const fixtureBytes=row=>Buffer.from(row.wireBase64,'base64');
export const fixtureBlobs=()=>examples.map(row=>new Blob([fixtureBytes(row)]));
export const exchange=()=>createLocalArchiveExchange({origin:'https://beam.test',canUse:()=>true});
export const saveRecord=async(record,mode='plain',ex=exchange())=>{
 const output=await ex.save({mode,prepare:async()=>({status:'ready',record,isCurrent:async()=>true}),stillSelected:()=>true});
 return new Blob([output.file]);
};
export const records=async(ex=exchange())=>{
 const results=[];
 for(const file of fixtureBlobs())results.push((await ex.open({file})).record);
 return results;
};
export function correctionOf(original){
 const next=structuredClone(original);
 next.revisionId='revision-0001-child';
 next.parentRevisionIds=[original.revisionId];
 next.outcome='difference';
 next.actions.length=1;next.effective.length=1;
 next.actionManifest.bytes=actionSize(next.actions[0]);
 next.actionManifest.count=1;next.actionManifest.lastId=next.actions[0].id;
 next.items[0][4]=6;
 return next;
}
