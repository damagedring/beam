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

function checkSource(source,mode,packageId) {
  if (!source || typeof source!=='object' || Object.keys(source).sort().join(',')!=='fileHash,mode,packageId' ||
      source.mode!==(mode==='plain'?'encrypted':'plain') ||
      typeof source.packageId!=='string' || !/^[0-9a-f]{32}$/.test(source.packageId) ||
      source.packageId===packageId || !/[1-9a-f]/.test(source.packageId) ||
      typeof source.fileHash!=='string' || !/^[0-9a-f]{64}$/.test(source.fileHash)) fail('invalid');
  return {mode:source.mode,packageId:source.packageId,fileHash:source.fileHash};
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
  const hasSource=manifest && Object.hasOwn(manifest,'source');
  const fields=hasSource?[...manifestKeys,'source'].sort():manifestKeys;
  if (!manifest || Object.keys(manifest).sort().join(',')!==fields.join(',') ||
      manifest.packageId!==hex(frame.packageId) || manifest.bytes!==recordBytes.byteLength || manifest.scope!==scope || manifest.generation!==generation ||
      typeof manifest.contentHash!=='string' || !/^[0-9a-f]{64}$/.test(manifest.contentHash) ||
      Object.keys(archiveFormat).some(key=>manifest[key]!==frame.format[key])) fail('invalid');
  if (hasSource) checkSource(manifest.source,frame.mode,manifest.packageId);
  return {manifest,recordBytes};
}

// Transport only. An explicitly supplied projection validator owns schema and
// disclosure. The suite holds a scoped capability, never an embedded key.
// Both authorities must still be current when a finished result is returned.
export function createInspectionFileCodec({suite,validateProjection}) {
  if (typeof validateProjection!=='function' || suite && (suite.id!==archiveFormat.suite ||
      typeof suite.seal!=='function' || typeof suite.open!=='function')) throw TypeError('Inspection file codec requires its suite and schema');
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

  function guardMode(mode,scope,generation) {
    if (mode==='plain') {
      if (scope!=null || generation!=null) fail('invalid');
    } else if (mode==='encrypted') {
      if (!suite) fail('unsupported');
      guardScope(scope,generation);
    } else fail('unsupported');
  }

  function seal(record,{authorize,scope,mode=suite?'encrypted':'plain',generation=mode==='plain'?null:1,signal,sourceRepresentation}={}) {
    return exclusive(signal,async bounded=>{
      let recordBytes,plain,packed,ciphertext,file,released=false;
      try {
        guardMode(mode,scope,generation);
        const source=sourceRepresentation===undefined?null:checkSource(sourceRepresentation,mode);
        await checkAuthority(authorize,bounded);
        recordBytes = archiveCanonicalBytes(record);
        validate(readArchiveCanonical(recordBytes));
        const packageId = crypto.getRandomValues(new Uint8Array(16));
        const manifest = {...archiveFormat,suite:mode==='plain'?0:archiveFormat.suite,packageId:hex(packageId),
          scope:mode==='plain'?null:scope,generation,bytes:recordBytes.byteLength,contentHash:await digest(recordBytes)};
        if (source) manifest.source=checkSource(source,mode,manifest.packageId);
        bounded.throwIfAborted();
        plain = joinProtected(manifest,recordBytes);
        packed = await compressInspectionBytes(plain,{signal:bounded});
        if (mode==='encrypted') {
          const sealed=await suite.seal(packed,{signal:bounded});
          if (!(sealed instanceof Uint8Array) || !sealed.byteLength) fail('invalid');
          ciphertext=sealed;
        }
        file = formatInspectionFrame(packageId,mode==='encrypted'?ciphertext:packed,{mode});
        const fileHash=await digest(file);
        // Scope, revision, consent, or key generation may have changed since
        // the caller selected its snapshot. Never release those stale bytes.
        await checkAuthority(authorize,bounded);
        released=true;
        return {file,filename:'inspection-'+manifest.packageId+'.beam',packageId:manifest.packageId,fileHash,mode};
      } finally {
        for (const bytes of [recordBytes,plain,packed,ciphertext,released?null:file]) bytes?.fill(0);
      }
    });
  }

  function open(file,{authorize,scope,mode=suite?'encrypted':'plain',generation=mode==='plain'?null:1,signal,representation=false}={}) {
    return exclusive(signal,async bounded=>{
      const frame = await readInspectionFrame(file);
      if (frame.mode!==mode) fail('unsupported');
      guardMode(mode,scope,generation);
      await checkAuthority(authorize,bounded);
      let packed,plain;
      try {
        // The suite must authenticate the bounded ciphertext before it returns
        // any cleartext. Nothing parsed here can be previewed or persisted.
        packed = mode==='encrypted' ? await suite.open(frame.body,{signal:bounded}) : new Uint8Array(await frame.body.arrayBuffer());
        bounded.throwIfAborted();
        plain = await decompressInspectionBytes(packed,{signal:bounded});
        const {manifest,recordBytes} = splitProtected(plain,frame,scope??null,generation??null);
        if (await digest(recordBytes)!==manifest.contentHash) fail('invalid');
        const record = readArchiveCanonical(recordBytes);
        validate(record);
        // Scope and digest are representation details, never provenance of an author.
        const metadata=representation ? {mode,packageId:manifest.packageId,fileHash:await digest(await file.arrayBuffer()),
          ...(manifest.source?{source:manifest.source}:{})}:null;
        await checkAuthority(authorize,bounded);
        return {record,contentHash:manifest.contentHash,...(metadata?{representation:metadata}:{})};
      } finally {
        for (const bytes of [packed,plain]) bytes?.fill(0);
      }
    });
  }
  return Object.freeze({seal,open});
}
