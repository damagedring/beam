import { Decrypter, Encrypter, identityToRecipient } from './age-library.js';
import { archiveFormat, maxArchiveBodyBytes } from './frame.js';

const maxHeaderBytes = 4096;
const minPayloadBytes = 16 + 16; // age v1 nonce and final authentication tag
const publicKeyPattern = /^age1pq1[023456789acdefghjklmnpqrstuvwxyz]{1952}$/;
const secretKeyPattern = /^AGE-SECRET-KEY-PQ-1[023456789ACDEFGHJKLMNPQRSTUVWXYZ]{58}$/;
const stanza = /^-> mlkem768x25519 [A-Za-z0-9+/]{1494}$/;
const wrap = /^[A-Za-z0-9+/]{43}$/;
const mac = /^--- [A-Za-z0-9+/]{43}$/;
const readText = new TextDecoder('utf-8',{fatal:true});

function fail(code) {
  throw Object.assign(Error('Beam inspection file '+code),{code});
}

export function isHybridRecipient(value) {
  if (typeof value!=='string' || !publicKeyPattern.test(value)) return false;
  try {
    // Typage checks the actual Bech32 checksum and key size.
    new Encrypter().addRecipient(value);
    return true;
  } catch { return false; }
}

// Reject unsupported envelopes before requesting a credential and again at open.
// This recognizer is suite policy only; Typage authenticates the entire age
// header and every payload chunk, including the final-chunk marker.
export async function checkHybridEnvelope(blob,signal,maxBodyBytes=maxArchiveBodyBytes) {
  signal?.throwIfAborted();
  if (!(blob instanceof Blob) || !blob.size || blob.size>maxBodyBytes) fail('size');
  const prefix = new Uint8Array(await blob.slice(0,maxHeaderBytes).arrayBuffer());
  const lines = [];
  let start=0;
  for (let i=0;i<prefix.length && lines.length<6;i++) {
    if (prefix[i]===10) {
      try { lines.push(readText.decode(prefix.subarray(start,i))); }
      catch { fail('unsupported'); }
      start=i+1;
    }
  }
  if (lines.length!==6 || lines[0]!=='age-encryption.org/v1' ||
      !stanza.test(lines[1]) || !wrap.test(lines[2]) ||
      !stanza.test(lines[3]) || !wrap.test(lines[4]) || !mac.test(lines[5])) fail('unsupported');
  if (blob.size-start<minPayloadBytes) fail('size');
  signal?.throwIfAborted();
}

export function createHybridAgeSuite({readAudience,withIdentity,recipient,maxBodyBytes}={}) {
  return Object.freeze({
    id: archiveFormat.suite,
    async seal(bytes,{signal}={}) {
      signal?.throwIfAborted();
      // This callback is supplied only by a previously verified scope, never by
      // an inspection, adjacent profile, or arbitrary file metadata.
      const {reader,recovery} = await readAudience?.() ?? {};
      if (!isHybridRecipient(reader) || !isHybridRecipient(recovery) || reader===recovery) fail('locked');
      signal?.throwIfAborted();
      const encrypter=new Encrypter();
      encrypter.addRecipient(reader);
      encrypter.addRecipient(recovery);
      return encrypter.encrypt(bytes);
    },
    async open(blob,{signal}={}) {
      await checkHybridEnvelope(blob,signal,maxBodyBytes);
      if (!isHybridRecipient(recipient) || typeof withIdentity!=='function') fail('locked');
      // 'withIdentity' controls explicit unlock and expiry. Its output is
      // scoped to this read; it must never expose the key to the renderer.
      return withIdentity(async identity=>{
        signal?.throwIfAborted();
        if (typeof identity!=='string' || !secretKeyPattern.test(identity) ||
            await identityToRecipient(identity).catch(()=>null)!==recipient) fail('locked');
        signal?.throwIfAborted();
        const bytes=new Uint8Array(await blob.arrayBuffer());
        const decrypter=new Decrypter();
        try {
          decrypter.addIdentity(identity);
          return await decrypter.decrypt(bytes);
        } catch { fail('locked-or-damaged'); }
        finally { bytes.fill(0); }
      });
    },
  });
}
