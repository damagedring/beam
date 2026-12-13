const plainLimit = 32 * 1024 * 1024;
const deflateLimit = 34 * 1024 * 1024;
const ratioFloor = 1024 * 1024;
const ratioLimit = 120;

async function collect(stream, ceiling, signal) {
  signal?.throwIfAborted();
  const reader = stream.getReader();
  const abort = () => { void reader.cancel(signal.reason).catch(()=>{}); };
  signal?.addEventListener('abort',abort,{once:true});
  const chunks=[];
  let length=0;
  try {
    while (true) {
      const {value,done}=await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      length += value.byteLength;
      if (length > ceiling) throw Error('Inspection compression limit exceeded');
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel(error).catch(()=>{});
    throw error;
  } finally {
    signal?.removeEventListener('abort',abort);
    reader.releaseLock();
  }
  const bytes=new Uint8Array(length);
  let offset=0;
  for(const part of chunks){ bytes.set(part,offset);offset+=part.byteLength; }
  return bytes;
}

function checkInput(bytes, ceiling) {
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength>ceiling) throw Error('Invalid inspection compression input');
}

const streamFor = bytes => new Blob([bytes]).stream();

export async function compressInspectionBytes(bytes,{signal}={}) {
  checkInput(bytes,plainLimit);
  const packed = await collect(streamFor(bytes).pipeThrough(new CompressionStream('deflate')),deflateLimit,signal);
  if(bytes.byteLength>Math.max(ratioFloor,packed.byteLength*ratioLimit)) throw Error('Inspection compression limit exceeded');
  return packed;
}

// This stage takes already authenticated cleartext only.
export async function decompressInspectionBytes(bytes,{signal}={}) {
  checkInput(bytes,deflateLimit);
  const ceiling = Math.min(plainLimit,Math.max(ratioFloor,bytes.byteLength*ratioLimit));
  return collect(streamFor(bytes).pipeThrough(new DecompressionStream('deflate')),ceiling,signal);
}
