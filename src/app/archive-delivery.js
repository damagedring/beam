import {protectedArchives,readInspectionFrame} from '../inspection-archive/frame.js';
import {decodeManagedInventoryState} from '../platform/managed-inventory-record.js';
import { completionDelivery } from '../platform/completion-deliveries.js';
import { actionsPerPage } from '../platform/inspection-action-history.js';
import { archiveCanonicalBytes } from '../inspection-archive/canonical-json.js';
import { archiveRecipientFingerprint } from '../inspection-archive/audience.js';
import { createHybridAgeSuite } from '../inspection-archive/age-suite.js';
import { createInspectionFileCodec } from '../inspection-archive/protected-file.js';
import { loadPortableInventory, validatePortableInventory } from '../inspection-archive/inventory.js';
import { loadPortableOutbound, validatePortableOutbound } from '../inspection-archive/outbound.js';
import { validatePortableReturns } from '../inspection-archive/returns.js';
import { validatePortableBlind } from '../inspection-archive/blind-returns.js';
import { validatePortableIntake } from '../features/returns/intake-portable.js';

const schemas = {
  inventory: validatePortableInventory,
  outbound: validatePortableOutbound,
  returns: validatePortableReturns,
  'blind-returns': validatePortableBlind,
  'b2c-intake': validatePortableIntake,
};
const archiveProvider = 'archive-inbox';
const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  byte=>byte.toString(16).padStart(2,'0')).join('');
const sameProfile = (left,right) => !!left && !!right &&
  left.fileId===right.fileId && left.revision===right.revision;
const sameRoute = (left,right) => !!left && !!right &&
  left.destination===right.destination && left.generation===right.generation;

// Completion owners use the singular history names. Portable evidence has its own schema names.
function archiveWorkflow(owner){
  if(owner.workflow==='return')return 'returns';
  if(owner.workflow==='blind-return')return 'blind-returns';
  return owner.workflow;
}

function permitted(binding){
  return binding?.mode==='plain'?binding.recipients===null&&binding.assignPlain===true:
    protectedArchives&&binding?.mode==='encrypted';
}

async function checkedPackage(packed,binding){
  try{
    const {body,workflow,revision}=packed;
    if(!permitted(binding)||!binding.workflows.includes(workflow)||
      (packed.mode!==undefined&&packed.mode!==binding.mode)||
      (await readInspectionFrame(body)).mode!==binding.mode||await digest(await body.arrayBuffer())!==packed.digest)return false;
    if(binding.mode==='encrypted')return true;
    const codec=createInspectionFileCodec({validateProjection:schemas[workflow]});
    const {record}=await codec.open(body,{mode:'plain',authorize:()=>true});
    return record.workflow===workflow&&record.revisionId===revision;
  }catch{return false;}
}

export async function verifiedArchiveRoute(organization, binding, profile) {
  if(!permitted(binding)||binding?.projection!=='beam-inspection-v1'||!sameProfile(binding.profile,profile)||
    !Array.isArray(binding.workflows)||!binding.workflows.length||
    binding.workflows.some(workflow=>!Object.hasOwn(schemas,workflow)))return null;
  if(binding.mode==='encrypted'){
    const {generation,reader,recovery,fingerprints}=binding.recipients??{};
    const scope=binding.scope;
    if(!fingerprints||reader===recovery||
      fingerprints.reader!==await archiveRecipientFingerprint(reader,{scope,generation,role:'reader'})||
      fingerprints.recovery!==await archiveRecipientFingerprint(recovery,{scope,generation,role:'recovery'}))return null;
  }else if(binding.mode!=='plain'||binding.recipients!==null||binding.assignPlain!==true)return null;
  return {
    provider:archiveProvider,
    destination:JSON.stringify([organization,binding.scope,binding.actor,binding.inbox,binding.destination]),
    generation:await digest(archiveCanonicalBytes(binding)),
    profile,
  };
}

export function archiveProjectionEntry(route,owner,at,record) {
  if (!Object.hasOwn(schemas,record?.workflow)||!schemas[record.workflow](record)) throw Error('Inspection evidence cannot be scheduled');
  return completionDelivery(route,owner,at,JSON.stringify({version:1,record}));
}

export function cartonArchiveEntry(route,scope,completion,capture) {
  const {workflow,workspaceId,referenceId,runId,groupId,box}=scope;
  const {revision,completedAt,outcome,events,archive,managedInventory,scopedReference}=completion;
  const lineage={root:[workspaceId,workflow,referenceId,runId,groupId,box],
    originalCompletedAt:completion.archiveOriginalAt??completedAt,parent:completion.predecessor?.revision??null};
  const source={revision,completedAt,outcome,events,snapshot:archive,lineage,
    ...(capture?{evidence:capture.evidence}:{}),...(managedInventory?{managedInventory}:{}),...(scopedReference?{scopedReference}:{})};
  if(!archive||workflow==='outbound'&&(!capture||capture.evidence.partial)||
   (archive.version===4)!==!!managedInventory|| (archive.version===5)!==!!scopedReference||
   scopedReference&&(workflow!=='outbound'||capture?.evidence.version!==2)||
   managedInventory&&(workflow!=='inventory'||!decodeManagedInventoryState(managedInventory,events,{completed:true})))throw Error('Inspection evidence is incomplete');
  const evidence={version:1,workflow,source,...(capture?{actions:capture.actions}:{})};
  return completionDelivery(route,{workspaceId,workflow,runId,revision},completedAt,JSON.stringify(evidence));
}

async function project(evidence) {
  if(evidence.version!==1)throw Error('Unsupported queued evidence');
  if(evidence.record)return evidence.record;
  const {workflow,source,actions}=evidence;
  const isCurrent=()=>true; // The transaction pinned these exact bytes.
  const selected=workflow==='inventory'?await loadPortableInventory({source,isCurrent}):
    workflow==='outbound'?await loadPortableOutbound({source,isCurrent,
      readActions:(_manifest,index)=>({status:'ready',actions:actions.slice(index*actionsPerPage,(index+1)*actionsPerPage)})}):null;
  if(selected?.status!=='ready')throw Error('Queued evidence is unavailable');
  return selected.record;
}

async function seal(entry,binding,authorize) {
  if(!permitted(binding))throw Error('Archive held');
  const record=await project(JSON.parse(entry.text));
  if(record.workflow!==archiveWorkflow(entry.owner))throw Error('Archive workflow changed');
  const encrypted=binding.mode==='encrypted';
  const suite=encrypted?createHybridAgeSuite({readAudience:()=>binding.recipients}):undefined;
  const codec=createInspectionFileCodec({suite,validateProjection:schemas[record.workflow]});
  const file=await codec.seal(record,{
    mode:binding.mode,authorize,
    ...(encrypted?{scope:binding.scope,generation:binding.recipients.generation}:{}),
  });
  const body=new Blob([file.file],{type:'application/octet-stream'});
  return {body,digest:await digest(await body.arrayBuffer()),revision:record.revisionId,workflow:record.workflow};
}

async function exactReceipt(receipt, id, packed, generation) {
  return receipt?.id===id && receipt.workflow===packed.workflow && receipt.revision===packed.revision &&
    receipt.digest===packed.digest && receipt.size===packed.body.size && Number.isFinite(Date.parse(receipt.receivedAt)) &&
    await digest(archiveCanonicalBytes(receipt.binding))===generation;
}

export async function verifiedReturnReceipt(proof){
  const {archiveAck,revision,packed,binding}=proof;
  return packed.workflow==='returns'&&await checkedPackage(packed,archiveAck?.binding)&&
    await exactReceipt(archiveAck,revision,packed,binding.generation);
}

export function createArchiveDelivery({store, changed}) {
  let active=null, inFlight=null, requested=false;
  function clear() {
    active=null;
    changed(null);
  }
  function configure({route,binding,client,workerDestination}) {
    if(!permitted(binding)){clear();changed({cause:'locked'});return;}
    if(sameRoute(route,active?.route)&&client===active?.client&&workerDestination===active?.workerDestination)return;
    clear();
    active={route,binding,client,workerDestination};
  }
  function route(workflow,profile) {
    return active?.binding.workflows.includes(workflow)&&sameProfile(active.route.profile,profile)?active.route:null;
  }
  function flush(expected) {
    if(expected&&!sameRoute(active?.route,expected))return null;
    if(!active)return null;
    if(inFlight){requested=true;return inFlight;}
    requested=false;
    const selected=active;
    inFlight=drain(selected).finally(()=>{
      inFlight=null;
      if(active&&(requested||active!==selected))void flush();
    });
    return inFlight;
  }
  async function drain(selected) {
    const {route,binding,client,workerDestination}=selected;
    const current=()=>active===selected;
    const held=new Set();
    const approved=async()=>permitted(binding)&&await digest(archiveCanonicalBytes(binding))===route.generation&&current();
    let cause=null;
    try {
      for(let count=0;current()&&count<150;count++){
        let entry=await store.next(route,false,held);
        if(!entry||!current())break;
        if(!sameRoute(entry.route,route)||!binding.workflows.includes(archiveWorkflow(entry.owner))||!await approved()){cause='locked';break;}
        if(entry.binding&&entry.binding.destination!==workerDestination){cause='access';break;}
        if(!entry.archivePackage){
          let packed;
          try{packed=await seal(entry,binding,current);}
          catch{cause='evidence';break;}
          if(!await approved()){cause='locked';break;}
          entry=await store.packArchive(entry,packed);
          if(!entry){cause='capacity';break;}
        }
        if(!current())break;
        const packed=entry.archivePackage,id=entry.owner.revision;
        if(!sameRoute(entry.route,route)||archiveWorkflow(entry.owner)!==packed.workflow||!await checkedPackage(packed,binding)||!await approved()){
          cause='locked';held.add(id);continue;
        }
        const receipt=await client.lookup(id);
        if(!current())break;
        if(packed!==entry.archivePackage||!await checkedPackage(packed,binding)||!await approved()){
          cause='locked';held.add(id);continue;
        }
        const verified=receipt??await client.submit({...packed,binding,id,authorize:current});
        if(!current())break;
        if(!await exactReceipt(verified,id,packed,route.generation)){cause='receipt';break;}
        if(!current())break;
        if(!await approved()){cause='locked';break;}
        await store.acknowledgeArchive(entry,verified.receivedAt,verified);
      }
    }catch(error){
      cause=error?.status===507?'capacity':[401,403,409].includes(error?.status)?'access':'retry';
    }
    if(current()){
      try{
        const status=await store.archiveStatus(route);
        if(current())changed({...status,cause:cause??(status.pending>status.priorGrant?'access':null)});
      }catch{if(current())changed({cause:'retry'});}
    }
  }
  return {clear,configure,route,flush};
}
