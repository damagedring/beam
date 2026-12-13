import { archiveCanonicalBytes, readArchiveCanonical } from './canonical-json.js';
import { compressInspectionBytes, decompressInspectionBytes } from './deflate.js';
import { archiveFormat, formatInspectionFrame, readInspectionFrame } from './frame.js';

const manifestLimit = 2048;
const operationLimitMs = 25_000;
const prefixBytes = 4;
const manifestKeys = ['bytes','contentHash','framing','generation','kind','packageId','schema','scope','suite'];
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2,'0')).join('');
const digest = async bytes => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));

function fail(code) {
  throw Object.assign(Error('Beam inspection file '+code),{code});
}

function joinProtected(manifest,recordBytes) {
  const meta = archiveCanonicalBytes(manifest);
  const plain = new Uint8Array(prefixBytes+meta.byteLength+recordBytes.byteLength);
  new DataView(plain.buffer).setUint32(0,meta.byteLength);
  plain.set(meta,prefixBytes);
  plain.set(recordBytes,prefixBytes+meta.byteLength);
  return plain;
}

function splitProtected(plain,frame,scope,generation) {
  if (!(plain instanceof Uint8Array) || plain.byteLength <= prefixBytes) fail('invalid');
  const length = new DataView(plain.buffer,plain.byteOffset,prefixBytes).getUint32(0);
  if (!length || length>manifestLimit || length>=plain.byteLength-prefixBytes) fail('invalid');
  const manifest = readArchiveCanonical(plain.subarray(prefixBytes,prefixBytes+length));
  const recordBytes = plain.subarray(prefixBytes+length);
  if (!manifest || Object.keys(manifest).sort().join(',')!==manifestKeys.join(',') ||
      manifest.packageId!==hex(frame.packageId) || manifest.bytes!==recordBytes.byteLength || manifest.scope!==scope || manifest.generation!==generation ||
      typeof manifest.contentHash!=='string' || !/^[0-9a-f]{64}$/.test(manifest.contentHash) ||
      Object.keys(archiveFormat).some(key=>manifest[key]!==frame.format[key])) fail('invalid');
  return {manifest,recordBytes};
}

// Transport only. An explicitly supplied projection validator owns schema and
// disclosure. The suite holds a scoped capability, never an embedded key.
// Both authorities must still be current when a finished result is returned.
export function createInspectionFileCodec({suite,validateProjection}) {
  if (!suite || suite.id!==archiveFormat.suite ||
      typeof suite.seal!=='function' || typeof suite.open!=='function' ||
      typeof validateProjection!=='function') throw TypeError('Inspection file codec requires its suite and schema');
  let operating = false;

  async function exclusive(signal,operation) {
    signal?.throwIfAborted();
    if (operating) fail('busy');
    operating = true;
    const expiry = AbortSignal.timeout(operationLimitMs);
    const bounded = signal ? AbortSignal.any([signal,expiry]) : expiry;
    try { return await operation(bounded); }
    finally { operating = false; }
  }

  async function checkAuthority(authorize,signal) {
    signal.throwIfAborted();
    if (typeof authorize!=='function' || await authorize()!==true) fail('locked');
    signal.throwIfAborted();
  }

  function validate(record) {
    if (validateProjection(record)!==true) fail('invalid');
  }

  function guardScope(scope,generation) {
    if (typeof scope!=='string'||!scope.length||scope.length>128||!scope.isWellFormed()||scope.includes('\0')||!Number.isSafeInteger(generation)||generation<1||generation>0x7fffffff) fail('invalid');
  }

  function seal(record,{authorize,scope,generation=1,signal}={}) {
    return exclusive(signal,async bounded=>{
      let recordBytes,plain,packed,ciphertext;
      try {
        guardScope(scope,generation);
        await checkAuthority(authorize,bounded);
        recordBytes = archiveCanonicalBytes(record);
        validate(readArchiveCanonical(recordBytes));
        const packageId = crypto.getRandomValues(new Uint8Array(16));
        const manifest = {...archiveFormat,packageId:hex(packageId),scope,generation,bytes:recordBytes.byteLength,contentHash:await digest(recordBytes)};
        bounded.throwIfAborted();
        plain = joinProtected(manifest,recordBytes);
        packed = await compressInspectionBytes(plain,{signal:bounded});
        ciphertext = await suite.seal(packed,{signal:bounded});
        const file = formatInspectionFrame(packageId,ciphertext);
        // Scope, revision, consent, or key generation may have changed since
        // the caller selected its snapshot. Never release those stale bytes.
        await checkAuthority(authorize,bounded);
        return {file,filename:'inspection-'+manifest.packageId+'.beam'};
      } finally {
        for (const bytes of [recordBytes,plain,packed,ciphertext]) bytes?.fill(0);
      }
    });
  }

  function open(file,{authorize,scope,generation=1,signal}={}) {
    return exclusive(signal,async bounded=>{
      const frame = await readInspectionFrame(file);
      guardScope(scope,generation);
      await checkAuthority(authorize,bounded);
      let packed,plain;
      try {
        // The suite must authenticate the bounded ciphertext before it returns
        // any cleartext. Nothing parsed here can be previewed or persisted.
        packed = await suite.open(frame.ciphertext,{signal:bounded});
        bounded.throwIfAborted();
        plain = await decompressInspectionBytes(packed,{signal:bounded});
        const {manifest,recordBytes} = splitProtected(plain,frame,scope,generation);
        if (await digest(recordBytes)!==manifest.contentHash) fail('invalid');
        const record = readArchiveCanonical(recordBytes);
        validate(record);
        await checkAuthority(authorize,bounded);
        return {record,contentHash:manifest.contentHash};
      } finally {
        for (const bytes of [packed,plain]) bytes?.fill(0);
      }
    });
  }
  return Object.freeze({seal,open});
}
