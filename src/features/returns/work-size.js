const frozenSizes=new WeakMap();

// Count UTF-8 without allocating an encoded array for every JSON token.
export function utf8ByteLength(text) {
  let bytes = text.length;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) continue;
    if (unit < 0x800) { bytes++; continue; }
    bytes += 2;
    const next = text.charCodeAt(i + 1);
    if (unit >= 0xd800 && unit <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) i++;
  }
  return bytes;
}

// Count the exact UTF-8 bytes of formatted work JSON before allocating it.
export function checkedWorkJSONSize(value, limit = 50e6, isEnglish = false) {
  const active = new Set();
  let bytes = 0;

  function add(count) {
    bytes += count;
    if (bytes > limit) {
      const error = Error(isEnglish
        ? 'This work file exceeds the 50 MB restore limit. Nothing was downloaded; current data is retained.'
        : '작업파일이 복원 가능한 50MB를 넘습니다. 다운로드하지 않았으며 현재 데이터는 유지됩니다.');
      error.code = 'WORK_SIZE_LIMIT';
      throw error;
    }
  }

  function walk(item, depth, inArray = false) {
    if (item === null) { add(4); return true; }
    const type = typeof item;
    if (type === 'string' || type === 'number' || type === 'boolean') {
      add(utf8ByteLength(JSON.stringify(item)));
      return true;
    }
    if (type === 'undefined' || type === 'function' || type === 'symbol') {
      if (inArray) { add(4); return true; }
      throw Error('Unsupported work-file value');
    }
    if (type !== 'object' || active.has(item) || typeof item.toJSON === 'function') {
      throw Error('Unsupported work-file structure');
    }

    const cached=frozenSizes.get(item)?.get(depth);
    if(cached!==undefined){ add(cached); return true; }
    const before=bytes;
    // A frozen parent is not enough: visited descendants and properties must
    // also be immutable. Parsed/imported work is never cached by identity.
    let immutable=Object.isFrozen(item)&&Object.values(Object.getOwnPropertyDescriptors(item)).every(d=>Object.hasOwn(d,'value'));
    active.add(item);
    const array = Array.isArray(item);
    const keys = array ? null : Object.keys(item).filter(key =>
      !['undefined', 'function', 'symbol'].includes(typeof item[key]));
    const length = array ? item.length : keys.length;
    if (array && immutable && Object.keys(item).length!==length) immutable=false;
    add(1);
    for (let index = 0; index < length; index++) {
      add((index ? 2 : 1) + 2*(depth+1));
      if (!array) add(utf8ByteLength(JSON.stringify(keys[index])) + 2);
      if (!walk(array ? item[index] : item[keys[index]], depth + 1, array)) immutable=false;
    }
    if (length) add(1+2*depth);
    add(1);
    active.delete(item);
    if(immutable){
      let sizes=frozenSizes.get(item);
      if(!sizes){sizes=new Map();frozenSizes.set(item,sizes);}
      sizes.set(depth,bytes-before);
    }
    return immutable;
  }

  walk(value, 0);
  return bytes;
}
