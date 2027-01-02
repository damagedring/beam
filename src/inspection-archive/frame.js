// The fixed public prefix has no business identifiers, names, or key strings.
// A later authenticated manifest must repeat the format, kind, suite and package
// ID before any projection is rendered. This file does not authenticate data.
// Source policy. Only the isolated protected regression fixture replaces this module.
export const protectedArchives = false;
const magic = Uint8Array.of(0x42,0x45,0x41,0x4d,0x0d,0x0a,0x1a,0x0a);
const frameBytes = 32;
export const archiveFormat = Object.freeze({framing:1, schema:1, kind:1, suite:1});
const plainFormat = Object.freeze({...archiveFormat,suite:0});
const formats = Object.freeze({plain:plainFormat,encrypted:archiveFormat});
export const maxArchiveBodyBytes = 34 * 1024 * 1024;
const packageIdBytes = 16;
const formatFields = ['framing','schema','kind','suite'];

function fail(code) {
  throw Object.assign(Error('Beam inspection file '+code), {code});
}

function checkedPrefix(prefix) {
  if (prefix.byteLength < frameBytes || !magic.every((byte,i)=>prefix[i]===byte)) fail('not-beam');
  const mode=prefix[11]===0?'plain':'encrypted';
  const format=formats[mode];
  if (formatFields.some((name,i)=>prefix[8+i]!==format[name])) fail('unsupported');
  const bytes = new DataView(prefix.buffer,prefix.byteOffset,frameBytes).getUint32(28);
  if (!bytes || bytes > maxArchiveBodyBytes) fail('size');
  const packageId = prefix.slice(12,28);
  if (!packageId.some(Boolean)) fail('invalid');
  return {bytes,packageId,mode,format};
}

export function formatInspectionFrame(packageId,body,{mode='encrypted'}={}) {
  if (!Object.hasOwn(formats,mode)) fail('unsupported');
  const format=formats[mode];
  if (!(packageId instanceof Uint8Array) || packageId.byteLength!==packageIdBytes || !packageId.some(Boolean)) fail('invalid');
  if (!(body instanceof Uint8Array) || !body.byteLength || body.byteLength > maxArchiveBodyBytes) fail('size');
  const framed=new Uint8Array(frameBytes+body.byteLength);
  framed.set(magic);
  framed.set(formatFields.map(name=>format[name]),8);
  framed.set(packageId,12);
  new DataView(framed.buffer).setUint32(28,body.byteLength);
  framed.set(body,frameBytes);
  return framed;
}

export async function readInspectionFrame(file) {
  if (!(file instanceof Blob) || file.size < frameBytes) fail('not-beam');
  if (file.size > frameBytes+maxArchiveBodyBytes) fail('size');
  const prefix = new Uint8Array(await file.slice(0,frameBytes).arrayBuffer());
  const {bytes,packageId,mode,format} = checkedPrefix(prefix);
  if (file.size !== frameBytes + bytes) fail('size');
  const body=file.slice(frameBytes);
  return {format,mode,packageId,body,...(mode==='encrypted'?{ciphertext:body}:{})};
}
