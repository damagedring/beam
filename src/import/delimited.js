// Keep room for a 60,000-row reference table while bounding parser allocation.
export const delimitedLimits = Object.freeze({
  sourceUnits: 32 * 1024 * 1024,
  rows: 75_000,
  columns: 256,
  cells: 2_400_000,
  cellUnits: 32_768,
});

const limitErrors = {
  sourceUnits: 'Pasted reference text is limited to 32 million UTF-16 units.',
  rows: 'Pasted reference text is limited to 75,000 rows.',
  columns: 'Pasted reference text is limited to 256 columns per row.',
  cells: 'Pasted reference text is limited to 2,400,000 cells.',
  cellUnits: 'Each pasted cell is limited to 32,768 UTF-16 units.',
};

function checkLimit(key, count) {
  if (count > delimitedLimits[key]) {
    throw Object.assign(Error(limitErrors[key]), {code: 'reference-text-limit'});
  }
}

export function parseDelimited(source, delimiter = '\t', keepBlankRows = false) {
  checkLimit('sourceUnits', source.length);
  const rows = [];
  let row = [], field = '', quoted = false, nonempty = false;
  let rowCount = 0, cellCount = 0, rowStart = 0;

  function append(character) {
    checkLimit('cellUnits', field.length + 1);
    field += character;
  }

  function endField() {
    checkLimit('columns', row.length + 1);
    checkLimit('cells', ++cellCount);
    row.push(field);
    nonempty ||= field !== '';
    field = '';
  }

  function endRow() {
    checkLimit('rows', ++rowCount);
    endField();
    if (nonempty || keepBlankRows) rows.push(row);
    row = [];
    nonempty = false;
  }

  for (let i = 0; i < source.length; i++) {
    const character = source[i];
    if (character === '"') {
      if (quoted && source[i + 1] === '"') {
        append('"');
        i++;
      } else if (!field || quoted) quoted = !quoted;
      else append(character);
    } else if (!quoted && character === delimiter) endField();
    else if (!quoted && (character === '\n' || character === '\r')) {
      if (character === '\r' && source[i + 1] === '\n') i++;
      endRow();
      rowStart = i + 1;
    } else append(character);
  }
  if (quoted) throw Error('따옴표로 묶인 셀이 닫히지 않았습니다.');
  if (rowStart < source.length) endRow();
  return rows;
}
