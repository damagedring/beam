import {zip} from './scan-workload.mjs';
export function references(sheets) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const file = {};
  const specs = sheets.map(({ kind, name, columns, rows, extraHeaders=[] }, i) => {
    const headers = [...Object.values(columns), ...extraHeaders], id = i + 1;
    if (kind) file[kind] = {version: 1, kind, sheetName: name, headerNames: columns, signature: [...headers].sort(), ...(kind === 'raw' ? {returnChannelReviewed: true} : {})};
    const values = [headers, ...rows];
    return { id, name, xml: `<worksheet xmlns="${main}"><sheetData>${values.map((row, n) => `<row r="${n + 1}">${row.map((value, c) => value?.formula ? `<c r="${String.fromCharCode(65+c)}${n+1}"><f>1+1</f><v>2</v></c>` : typeof value==='number' ? `<c r="${String.fromCharCode(65 + c)}${n + 1}"><v>${value}</v></c>` : `<c r="${String.fromCharCode(65 + c)}${n + 1}" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>` };
  });
  const workbook = zip({
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${specs.map(s => `<sheet name="${s.name}" sheetId="${s.id}" r:id="rId${s.id}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${specs.map(s => `<Relationship Id="rId${s.id}" Type="${rel}/worksheet" Target="worksheets/sheet${s.id}.xml"/>`).join('')}</Relationships>`,
    ...Object.fromEntries(specs.map(s => [`xl/worksheets/sheet${s.id}.xml`, s.xml])),
  });
  return [
    {name: 'catalog-fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({version: 1, active: 'fixture', profiles: {fixture: {name: 'Original order fixture', file, paste: {}}}}))},
    {name: 'catalog-fixture.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: workbook},
  ];
}
