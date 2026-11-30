const maxWorkbookBytes = 30 * 1024 * 1024;
const maxEntryBytes = 192e6;
const maxReadBytes = 384e6;

export async function openWorkbookArchive(file, ensureOpen) {
  if (file.size > maxWorkbookBytes)
    throw Error("파일은 30MB 이하로 나누어 주세요.");
  let bytes = new Uint8Array(await file.arrayBuffer());
  ensureOpen();
  let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (
    let position = bytes.length - 22;
    position >= Math.max(0, bytes.length - 65558);
    position--
  ) {
    if (view.getUint32(position, true) === 0x06054b50) {
      end = position;
      break;
    }
  }
  if (end < 0) throw Error("유효한 XLSX/XLSM 파일이 아닙니다.");

  const count = view.getUint16(end + 10, true);
  if (count > 10000) throw Error("파일 내부 항목이 너무 많습니다.");
  let position = view.getUint32(end + 16, true);
  const entries = new Map();
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index++) {
    if (
      position + 46 > bytes.length ||
      view.getUint32(position, true) !== 0x02014b50
    ) {
      throw Error("압축파일 구조가 올바르지 않습니다.");
    }
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const commentLength = view.getUint16(position + 32, true);
    const next = position + 46 + nameLength + extraLength + commentLength;
    if (next > bytes.length) throw Error("압축파일 구조가 올바르지 않습니다.");
    const name = decoder.decode(
      bytes.subarray(position + 46, position + 46 + nameLength),
    );
    entries.set(name, {
      flags: view.getUint16(position + 8, true),
      method: view.getUint16(position + 10, true),
      size: view.getUint32(position + 20, true),
      out: view.getUint32(position + 24, true),
      offset: view.getUint32(position + 42, true),
    });
    position = next;
  }

  function charge(name, budget) {
    ensureOpen();
    const entry = entries.get(name);
    if (!entry) return;
    if (entry.flags & 1) throw Error("암호화된 파일은 읽을 수 없습니다.");
    if (
      entry.out > maxEntryBytes ||
      (budget.total += entry.out) > maxReadBytes
    ) {
      throw Error("압축 해제 데이터가 너무 큽니다.");
    }
  }

  async function* chunks(name) {
    ensureOpen();
    const entry = entries.get(name);
    if (!entry) return;
    const offset = entry.offset;
    if (
      offset + 30 > bytes.length ||
      view.getUint32(offset, true) !== 0x04034b50
    ) {
      throw Error("파일 데이터가 손상되었습니다.");
    }
    const start =
      offset +
      30 +
      view.getUint16(offset + 26, true) +
      view.getUint16(offset + 28, true);
    if (start + entry.size > bytes.length)
      throw Error("파일 데이터가 손상되었습니다.");
    let stream = new Blob([bytes.subarray(start, start + entry.size)]).stream();
    if (entry.method === 8) {
      if (typeof DecompressionStream === "undefined") {
        throw Error(
          "브라우저가 파일 압축 해제를 지원하지 않습니다. 복사·붙여넣기를 이용해 주세요.",
        );
      }
      let inflater;
      try {
        inflater = new DecompressionStream("deflate-raw");
      } catch {
        throw Error(
          "이 브라우저는 XLSX 압축 해제를 지원하지 않습니다. 최신 Edge/Chrome 또는 복사·붙여넣기를 이용해 주세요.",
        );
      }
      stream = stream.pipeThrough(inflater);
    } else if (entry.method !== 0) {
      throw Error("지원하지 않는 압축 방식입니다.");
    }
    const reader = stream.getReader();
    const text = new TextDecoder("utf-8", { fatal: true });
    let actual = 0;
    let done = false;
    try {
      for (;;) {
        const chunk = await reader.read();
        ensureOpen();
        if (chunk.done) {
          done = true;
          break;
        }
        actual += chunk.value.length;
        if (actual > entry.out || actual > maxEntryBytes)
          throw Error("압축 해제 데이터가 너무 큽니다.");
        yield text.decode(chunk.value, { stream: true });
      }
      if (actual !== entry.out)
        throw Error("압축 해제 크기가 일치하지 않습니다.");
      const tail = text.decode();
      if (tail) yield tail;
    } finally {
      if (!done) await reader.cancel();
      reader.releaseLock();
    }
  }

  return {
    has: (name) => entries.has(name),
    size: (name) => entries.get(name)?.out,
    charge,
    chunks,
    dispose() {
      entries.clear();
      bytes = null;
      view = null;
    },
  };
}
