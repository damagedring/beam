// Count the exact UTF-8 bytes of the formatted work JSON before allocating it.
export function checkedWorkJSONSize(value, limit = 50e6, isEnglish = false) {
  const encoder = new TextEncoder();
  const active = new Set();
  let bytes = 0;

  function add(text) {
    bytes += encoder.encode(text).byteLength;
    if (bytes > limit) {
      const error = Error(isEnglish
        ? 'This work file exceeds the 50 MB restore limit. Nothing was downloaded; current data is retained.'
        : '작업파일이 복원 가능한 50MB를 넘습니다. 다운로드하지 않았으며 현재 데이터는 유지합니다.');
      error.code = 'WORK_SIZE_LIMIT';
      throw error;
    }
  }

  function walk(item, depth, inArray = false) {
    if (item === null) {
      add('null');
      return;
    }
    const type = typeof item;
    if (type === 'string' || type === 'number' || type === 'boolean') {
      add(JSON.stringify(item));
      return;
    }
    if (type === 'undefined' || type === 'function' || type === 'symbol') {
      if (inArray) {
        add('null');
        return;
      }
      throw Error('Unsupported work-file value');
    }
    if (type !== 'object' || active.has(item) || typeof item.toJSON === 'function') {
      throw Error('Unsupported work-file structure');
    }

    active.add(item);
    const array = Array.isArray(item);
    const keys = array ? null : Object.keys(item).filter(key =>
      !['undefined', 'function', 'symbol'].includes(typeof item[key]));
    const length = array ? item.length : keys.length;
    add(array ? '[' : '{');
    for (let index = 0; index < length; index++) {
      add((index ? ',\n' : '\n') + '  '.repeat(depth + 1));
      if (!array) add(JSON.stringify(keys[index]) + ': ');
      walk(array ? item[index] : item[keys[index]], depth + 1, array);
    }
    if (length) add('\n' + '  '.repeat(depth));
    add(array ? ']' : '}');
    active.delete(item);
  }

  walk(value, 0);
  return bytes;
}
