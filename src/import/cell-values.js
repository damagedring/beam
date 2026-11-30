const text = value => String(value ?? '').trim();

export function parseDelimited(source, delimiter = '\t') {
  const rows = [];
  let row = [], field = '', quoted = false;
  function endField() {
    row.push(field);
    field = '';
  }
  function endRow() {
    endField();
    if (row.some(value => value !== '')) rows.push(row);
    row = [];
  }
  for (let i = 0; i < source.length; i++) {
    const character = source[i];
    if (character === '"') {
      if (quoted && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (!field || quoted) quoted = !quoted;
      else field += character;
    } else if (!quoted && character === delimiter) endField();
    else if (!quoted && (character === '\n' || character === '\r')) {
      if (character === '\r' && source[i + 1] === '\n') i++;
      endRow();
    } else field += character;
  }
  if (quoted) throw Error('따옴표로 묶인 셀이 닫히지 않았습니다.');
  endRow();
  return rows;
}

// The stored value establishes the numeric value. A display mask can preserve
// leading zeroes after the mapper has identified an identifier column.
function storedInteger(value, maxDigits) {
  const source = text(value);
  const match = source.length <= 160 && source.match(/^\+?(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) throw Error('0 이상의 정수 값이 필요합니다.');
  const exponent = Number(match[3] || 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 160) {
    throw Error('숫자 자릿수를 확인해 주세요.');
  }
  let digits = match[1] + (match[2] || '');
  const point = match[1].length + exponent;
  if (point < digits.length) {
    const end = Math.max(point, 0);
    if (/[1-9]/.test(digits.slice(end))) throw Error('소수 값은 사용할 수 없습니다.');
    digits = digits.slice(0, end);
  } else digits += '0'.repeat(point - digits.length);
  digits = digits.replace(/^0+/, '') || '0';
  if (digits.length > maxDigits) {
    throw Error(maxDigits === 15
      ? 'Excel 숫자 셀의 15자리 정밀도 한계를 넘습니다. 원래 전체 값을 텍스트로 연결해 주세요.'
      : '숫자가 너무 큽니다.');
  }
  return digits;
}

export function identifierValue(value, numeric = false, format = 'General') {
  const source = text(value);
  if (!source) return source;
  if (!numeric) {
    if (/^[+]?\d+(?:\.\d*)?[eE][+-]?\d*$/.test(source)) {
      throw Error('텍스트로 표시된 지수 값에서 원래 식별자를 확인할 수 없습니다. 원본 Excel 파일이나 전체 식별자 텍스트를 사용하세요.');
    }
    return source;
  }
  const digits = storedInteger(source, 15);
  const mask = (format || '').split(';', 1)[0].trim();
  const width = /^#*0{1,64}$/.test(mask) ? mask.match(/0+$/)[0].length : 0;
  return digits.padStart(width, '0');
}

export function quantityValue(value, numeric = false) {
  if (numeric) {
    const number = Number(storedInteger(value, 16));
    if (Number.isSafeInteger(number)) return number;
  } else {
    const source = text(value).normalize('NFKC');
    if (/^\+?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/.test(source)) {
      const number = Number(source.replace(/,/g, ''));
      if (Number.isSafeInteger(number)) return number;
    }
  }
  throw Error('예정 수량은 0 이상의 정수여야 합니다.');
}

export function orderDateText(value) {
  const source = text(value);
  if (!source) return '';
  const match = source.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:(?:T|\s)(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?))?$/)
    || source.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return source;
  const [, year, month, date, time] = match;
  const day = `${year}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`;
  const parsed = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
    throw Error('주문일의 연·월·일을 확인해 주세요.');
  }
  return time ? day + ' ' + time : day;
}

export function rawReturnDay(value) {
  try {
    const day = orderDateText(value);
    return /^\d{4}-\d{2}-\d{2}(?:$| )/.test(day) ? day.slice(0, 10) : '';
  } catch {
    return '';
  }
}

export function excelDateValue(value, date1904) {
  const source = text(value);
  if (/^\d{8}$/.test(source)) return orderDateText(source);
  if (source.length > 80 || !/^\+?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?$/.test(source)) {
    throw Error('주문일을 확인해 주세요.');
  }
  const number = Number(source), day = Math.floor(number);
  if (!Number.isFinite(number) || day < (date1904 ? 0 : 1) || day > 2958465 || (!date1904 && day === 60)) {
    throw Error('Excel 주문일 일련번호를 확인해 주세요.');
  }
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31) - (day >= 61 ? 86400000 : 0);
  const date = new Date(base + day * 86400000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('Excel 주문일이 지원 범위를 벗어났습니다.');
  return date;
}
