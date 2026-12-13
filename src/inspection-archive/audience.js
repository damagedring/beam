import { isHybridRecipient } from './age-suite.js';

const roles = ['reader','recovery'];
const fingerprintDomain = new TextEncoder().encode('Beam archive recipient v1\0');
const equalString = (left,right)=>typeof left==='string' && left.length>0 && left.length<=512 && left===right;

function denied() {
  throw Object.assign(Error('Beam archive authority is not current'),{code:'locked'});
}

export async function archiveRecipientFingerprint(key,{scope,role,generation}={}) {
  if (!isHybridRecipient(key)||!equalString(scope,scope)||scope.includes('\0')||
      !roles.includes(role)||!Number.isSafeInteger(generation)||generation<1) denied();
  const encoded=new TextEncoder().encode([scope,role,generation,key].join('\0'));
  const input=new Uint8Array(fingerprintDomain.length+encoded.length);
  input.set(fingerprintDomain);
  input.set(encoded,fingerprintDomain.length);
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',input));
  return Array.from(digest,value=>value.toString(16).padStart(2,'0')).join('');
}

function checkedHost(current,now) {
  const value=current();
  if (!value || value.mode!=='local' || !equalString(value.scope,value.scope) ||
      !equalString(value.actor,value.actor) || !Number.isSafeInteger(value.generation) ||
      value.generation<1 || !Number.isSafeInteger(value.validUntil) || now()>=value.validUntil ||
      !(value.revoked instanceof Set)) denied();
  return value;
}

function consistent(before,after) {
  return before.scope===after.scope && before.actor===after.actor && before.generation===after.generation &&
    before.validUntil===after.validUntil && before.canExport===after.canExport && before.canRead===after.canRead;
}

export function createArchiveAudienceAuthority({current,now=Date.now}) {
  let approved=null,epoch=0;
  const lock = () => { ++epoch; approved=null; };

  // The second argument comes from an independent trusted display/exchange,
  // not the imported offer. No trust is installed from one file alone.
  async function enroll(offer,confirmedFingerprints) {
    const owner=checkedHost(current,now), pending=++epoch;
    if (owner.canExport!==true || !offer || offer.kind!=='beam-archive-recipient-offer' || offer.version!==1 ||
        offer.scope!==owner.scope || offer.generation!==owner.generation || !Number.isSafeInteger(offer.validUntil) ||
        now()>=offer.validUntil || offer.validUntil>owner.validUntil) denied();
    const {reader,recovery}=offer;
    const incoming={reader,recovery};
    const validUntil=offer.validUntil;
    if (reader===recovery || !confirmedFingerprints) denied();
    const confirmations={reader:confirmedFingerprints.reader,recovery:confirmedFingerprints.recovery};
    const fingerprints=await Promise.all(roles.map(role=>archiveRecipientFingerprint(incoming[role],{scope:owner.scope,role,generation:owner.generation})));
    const rechecked=checkedHost(current,now);
    if (pending!==epoch || !consistent(owner,rechecked) || now()>=validUntil ||
        roles.some((role,i)=>confirmations[role]!==fingerprints[i] || rechecked.revoked.has(fingerprints[i]))) denied();
    approved=Object.freeze({reader,recovery,fingerprints,owner:Object.freeze({...rechecked}),validUntil});
  }

  function exportLease(isSelectionCurrent) {
    const active=approved, serial=epoch;
    if (!active || typeof isSelectionCurrent!=='function') denied();
    const authorize=async()=>{
      try {
        const authority=checkedHost(current,now);
        if (approved!==active || epoch!==serial || !consistent(active.owner,authority) ||
            now()>=active.validUntil || active.fingerprints.some(id=>authority.revoked.has(id))) return false;
        const sameSelection=await isSelectionCurrent();
        // Even the selected-source check can yield to lock/account change.
        const latest=checkedHost(current,now);
        return sameSelection===true && active===approved && serial===epoch && consistent(authority,latest) &&
          now()<active.validUntil && !active.fingerprints.some(id=>latest.revoked.has(id));
      } catch { return false; }
    };
    return Object.freeze({
      authorize,
      readAudience:async()=>{if(!await authorize())denied(); return {reader:active.reader,recovery:active.recovery};},
    });
  }

  return Object.freeze({enroll,exportLease,lock});
}
