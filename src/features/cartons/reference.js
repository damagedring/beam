import { aliases, catalogCasePacks, cartonAdapter, cartonHeaderKey as clean, cartonQuantityAliases, codeKey, createCartonIndex, fields, outboundOnlyFields } from '../../domain/carton-verification.js';

export const cartonModes = ['outbound', 'inventory'];
const names = {
 outbound: ['shipmentcartons', 'outboundcarton', 'outboundcartons', '출고박스', '출고박스자료', '출고검수'],
 inventory: ['inventorycarton', 'inventorycartons', 'locationcarton', 'locationcartons', 'stockcarton', 'stockcartons', '재고박스', '재고박스자료', '재고실사'],
};
const pickingSheets=['pickingresults','pickingexport','outboundpicks','pickedcartons','피킹결과','피킹실적','피킹내역'];
const inventoryOnly = field => !outboundOnlyFields.includes(field);

export function validateCartonMappings(value = {}) {
 if (!value || typeof value !== 'object' || Array.isArray(value) ||
     Object.keys(value).some(k => !cartonModes.includes(k))) throw Error('Invalid inspection mappings.');
 return Object.fromEntries(Object.entries(value).map(([mode, entry]) => {
  const { sheet, headers, separator = '' } = entry ?? {};
  if (typeof sheet !== 'string' || !sheet || sheet.length > 1024 || !headers ||
      typeof headers !== 'object' || Array.isArray(headers) ||
      Object.entries(headers).some(([k, v]) => !fields.includes(k) || typeof v !== 'string' || !v || v.length > 1024) ||
      new Set(Object.values(headers)).size !== Object.keys(headers).length ||
      typeof separator !== 'string' || separator.length > 6 ||
      (separator && (mode !== 'inventory' || Object.hasOwn(headers, 'id')))) throw Error('Invalid inspection sheet mapping.');
  return [mode, { sheet, headers: { ...headers }, ...(separator ? { separator } : {}) }];
 }));
}

export function cartonSheetChoice(mode, sheets, saved, strict=false) {
 const explicit = saved && sheets.filter(x => x.name === saved.sheet);
 if (explicit?.length === 1) return { sheet: explicit[0], saved };
 if (explicit?.length > 1) return {status:'mapping'};
 if(saved&&!strict&&!explicit?.length){
  const cosmetic=sheets.filter(x=>codeKey(x.name).normalize('NFC').toLowerCase()===codeKey(saved.sheet).normalize('NFC').toLowerCase());
  if(cosmetic.length===1)return {sheet:cosmetic[0],saved};
  if(cosmetic.length>1)return {status:'mapping'};
 }
 if (strict) return {status: saved ? 'mapping' : 'missing'};
 const options = sheets.filter(x => names[mode].includes(clean(x.name)) ||
  (mode === 'outbound' && pickingSheets.includes(clean(x.name))));
 return options.length === 1 ? { sheet: options[0], ...(mode==='inventory'&&saved?{ fallbackSaved:saved }:{}) } : { status: options.length || saved ? 'mapping' : 'missing' };
}

export function matchCartonHeaders(mode, rows, saved, strict=false) {
 const hits = [];
 const adapter = cartonAdapter(mode);
 for (const [headerRow, head] of rows.entries()) {
  const columns = {}, quantityAliases=cartonQuantityAliases(mode,head);
  let ambiguous = false;
  for (const field of fields) {
   if ((mode === 'inventory' && !inventoryOnly(field)) || (saved && !Object.hasOwn(saved.headers, field))) continue;
   let indices = head.flatMap((value, i) => (saved ? codeKey(value) === saved.headers[field] :
    field==='receipt'&&mode==='inventory'?['location','로케이션'].includes(clean(value)):
    field==='receipt'?aliases.receipt.filter(x=>x!=='location'&&x!=='로케이션').includes(clean(value)):
    (field==='qty'?quantityAliases:aliases[field]).includes(clean(value))) ? [i] : []);
   if(saved&&!strict&&!indices.length){
    const spelling=codeKey(saved.headers[field]).normalize('NFC').toLowerCase();
    indices=head.flatMap((value,i)=>codeKey(value).normalize('NFC').toLowerCase()===spelling?[i]:[]);
   }
   if (indices.length === 1) columns[field] = indices[0];
   else if (saved || indices.length > 1) ambiguous = true;
  }
  if (!ambiguous) {
   try { adapter.validateColumns('cartonLines', head, columns); hits.push({ headerRow, columns }); } catch {}
  }
 }
 return hits.length === 1 ? hits[0] : null;
}

const barcodeHeader=value=>aliases.barcode.includes(clean(value));

export function populatedBarcodes(rows,headerRow,later) {
 return rows[headerRow].flatMap((value,i)=>barcodeHeader(value)&&
  (later?.has(i)||rows.some((row,n)=>n>headerRow&&codeKey(row[i])))?[i]:[]);
}

export async function inspectCartonColumns(mode,{rows,populatedAfterPreview},chosen,strict) {
 const resolved=chosen&&resolveCartonColumns(mode,rows,chosen,strict);
 if(resolved?.mapping.columns.barcode!==undefined)return {resolved};
 // A manual review can switch header rows within the same bounded preview.
 const head=resolved&&rows[resolved.mapping.headerRow];
 if(head&&!head.some(barcodeHeader))return {resolved};
 const candidates=new Set(rows.flatMap(head=>head.flatMap((value,i)=>barcodeHeader(value)?[i]:[])));
 if(!candidates.size)return {resolved};
 const later=await populatedAfterPreview?.(candidates);
 const conflict=head?.some((value,i)=>barcodeHeader(value)&&later?.has(i));
 return {resolved:conflict?null:resolved,later};
}

// Both live connectors require a unique interpretation before bypassing review.
export function resolveCartonColumns(mode, rows, chosen, strict=false) {
 const prior=chosen.saved??chosen.fallbackSaved;
 const matched=prior&&matchCartonHeaders(mode,rows,prior,strict);
 const mapping=matched??(!chosen.saved&&!strict?matchCartonHeaders(mode,rows):null);
 if(!mapping)return null;
 if(mapping.columns.barcode===undefined&&populatedBarcodes(rows,mapping.headerRow).length)return null;
 const separator=matched?prior.separator??'':'';
 if(mode==='inventory'&&!separator&&mapping.columns.id===undefined&&
    rows.slice(mapping.headerRow+1).some(row=>/\s\|\s/u.test(codeKey(row[mapping.columns.receipt]))))return null;
 return {mapping,separator};
}

export function liveCartonIndex(mode, lines, productCatalog) {
 return createCartonIndex(lines,{productCatalog,includeCatalogPacks:mode==='outbound'});
}

export function cartonMappingFor(sheet,rows,mapping,separator=''){
 const head=rows[mapping.headerRow];
 const headers=Object.fromEntries(Object.entries(mapping.columns).map(([field,index])=>[field,codeKey(head[index])]));
 return {sheet,headers,...(separator?{separator}:{})};
}

const demandSheets=['outboundorderlines','outboundorderdemand','outboundorders','출고주문상세','출고요청상세','출고주문'];
const demandFields={receipt:['orderid','outboundorderid','주문번호','오더번호'],sku:['sku','상품코드'],qty:['orderedunits','orderedqty','orderquantity','orderqty','requestedunits','requestedqty','주문수량','출고요청수량']};
function demandHeaders(rows){
 const mappings=[];
 for(const [headerRow,headers] of rows.entries()){
  const columns={};
  for(const [field,accepted] of Object.entries(demandFields)){
   const indices=headers.flatMap((value,i)=>accepted.includes(clean(value))?[i]:[]);
   if(indices.length===1)columns[field]=indices[0];
  }
  if(Object.keys(columns).length===3)mappings.push({headerRow,columns});
 }
 if(mappings.length!==1)throw Error('Cannot identify outbound order demand columns.');
 return mappings[0];
}

export async function readOutboundDemand(file, readWorkbook, env, standalone=false){
 try{
  const {cartonLines}=await readWorkbook(file,'cartonLines',null,{
   cartonAdapter:{
    validateColumns:(_kind,headers,columns)=>{
     const verified=demandHeaders([headers]).columns;
     if(Object.keys(verified).some(k=>verified[k]!==columns[k]))throw Error('Invalid demand mapping.');
     return verified;
    },
    table:(_kind,rows,{columns:{receipt,sku,qty}})=>rows.slice(1).map((row,i)=>{
     const group=codeKey(row[receipt]),item=codeKey(row[sku]),value=codeKey(row[qty]),units=Number(value);
     if(!group||group.length>200||!item||item.length>200||!value||!Number.isSafeInteger(units)||units<0)
      throw Error((i+2)+'행: Verify outbound order demand identifiers and quantity.');
     return {group,sku:item,units};
    }),
   },
   selectSheets:({sheets})=>{
    const matches=sheets.filter(sheet=>demandSheets.includes(clean(sheet.name)));
    const sheet=matches.length===1?matches[0]:standalone&&!matches.length&&sheets.length===1?sheets[0]:null;
    if(!sheet)throw Error('No single outbound order demand sheet.');
    env?.onDemandSheet?.(sheet.name);
    return [{kind:'cartonLines',sheetIndex:sheet.index}];
   },
   selectColumns:({rows})=>demandHeaders(rows),
  },env);
  return cartonLines;
 }catch{return [];}
}

export function applyOutboundDemand(index,lines){
 const requested=new Map(),invalid=new Set();
 for(const group of index.groups.values())delete group.pickingIncomplete;
 for(const {group,sku,units} of lines){
  if(!index.groups.has(group))continue;
  if(!requested.has(group))requested.set(group,new Map());
  const items=requested.get(group),total=(items.get(sku)||0)+units;
  if(Number.isSafeInteger(total))items.set(sku,total);
  else invalid.add(group);
 }
 for(const [id,items] of requested){
  if(invalid.has(id))continue;
  const group=index.groups.get(id),picked=new Map();
  // Missing SKU evidence must not be mistaken for an unpicked item.
  if([...group.totals.values()].some(item=>!item.sku))continue;
  for(const item of group.totals.values())picked.set(item.sku,(picked.get(item.sku)||0)+item.expected);
  group.pickingIncomplete=[...items].some(([sku,units])=>units>(picked.get(sku)||0));
 }
}

// Reuse the bounded XLSX reader and never guess between two possible sheets or headers.
export async function prepareCartonReferences(file, mappings, readWorkbook, env) {
 const results = {},productCatalog=env?.productCatalog,packs=catalogCasePacks(productCatalog);
 let demandSheet;
 const outboundDemand=env?.editModes&&!env.editDemand?null:await readOutboundDemand(file,readWorkbook,{...env,onDemandSheet:name=>{demandSheet=name;}});
 for (const mode of env?.editModes??cartonModes) {
  let chosen, savedMapping, reason = 'invalid';
  const cancel = status => { reason = status; throw Error('Carton link requires review.'); };
  try {
   const adapter = cartonAdapter(mode);
   const { cartonLines } = await readWorkbook(file, 'cartonLines', null, {
    cartonAdapter: { validateColumns: adapter.validateColumns, table: (...args) => cartonAdapter(mode, savedMapping?.separator,packs).table(...args) },
    selectSheets: ({ sheets }) => {
     chosen = cartonSheetChoice(mode, sheets, mappings?.[mode], env?.canonical);
     if (!chosen.sheet) cancel(chosen.status);
     if(!chosen.saved&&env?.assignedSheets?.has(chosen.sheet.name))cancel('mapping');
     return [{ kind: 'cartonLines', sheetIndex: chosen.sheet.index }];
    },
    selectColumns: async info => {
     const {rows}=info;
     const {resolved}=await inspectCartonColumns(mode,info,chosen,!!env?.canonical);
     if(!resolved)cancel('mapping');
     const {mapping,separator}=resolved;
     savedMapping=cartonMappingFor(chosen.sheet.name,rows,mapping,separator);
     return mapping;
    },
   }, env);
   const index = liveCartonIndex(mode,cartonLines,productCatalog);
   results[mode] = index.groups.size ? { status: 'ready', index, savedMapping } : { status: 'empty' };
  } catch { results[mode] = { status: reason }; }
 }
 return { file, results, packs, productCatalog, outboundDemand, demandSheet };
}


function hexSha256(bytes) {
  return crypto.subtle.digest('SHA-256', bytes).then(result =>
    Array.from(new Uint8Array(result), value => value.toString(16).padStart(2, '0')).join(''));
}

export function createCartonReferenceIdentity(hash = hexSha256) {
  const files = new WeakMap(), workbookHashes = new WeakMap(), revisions = new WeakMap(), recovered = new WeakMap();
  const encoder = new TextEncoder();
  const hashValue = value => hash(encoder.encode(JSON.stringify(value)));

  async function identify(source, { file, workflow }) {
    let workbookHash = workbookHashes.get(file);
    if (!workbookHash) {
      workbookHash = file.arrayBuffer().then(hash);
      workbookHashes.set(file, workbookHash);
      workbookHash.catch(() => workbookHashes.delete(file));
    }
    const workbook = await workbookHash;
    const admission=source.organizationAdmission;
    const workbookId=admission?.destination?await hashValue(['organization-carton-reference-v1',workbook,
      admission.destination,admission.identity.fileId,admission.identity.revision]):workbook;
    const legacyChunks = [], interpretedChunks = [];
    let legacyRows = [], interpretedRows = [];
    async function hashChunk() {
      if (!legacyRows.length) return;
      legacyChunks.push(await hashValue(legacyRows));
      if (workflow === 'outbound') interpretedChunks.push(await hashValue(interpretedRows));
      legacyRows = [];
      interpretedRows = [];
    }
    // Keep both manifests bounded. Display and order demand are outside the
    // scanner interpretation and never change a connected reference identity.
    for (const g of source.index.groups.values()) {
      const group = ['group', g.id, g.external, g.das, [...g.stores], [...g.countries]];
      legacyRows.push(group);
      interpretedRows.push(['group', g.id, g.external]);
      for (const [box, items] of g.boxes) {
        for (const [key, item] of items) {
          const row = [box, key, item.name, item.brand, item.expected, item.verification];
          const input = item.caseInput ? [item.caseInput.code, item.caseInput.hint] : null;
          const pack = item.catalogPack ?? null;
          legacyRows.push(row);
          interpretedRows.push([box, key, item.expected, item.verification, input, pack]);
          if (legacyRows.length >= 256) await hashChunk();
        }
      }
    }
    await hashChunk();
    const previousReferenceId = await hashValue(['carton-reference-v1', workbookId, legacyChunks]);
    if (workflow !== 'outbound') return { workbookId, referenceId: previousReferenceId };
    return {
      workbookId, previousReferenceId,
      referenceId: await hashValue(['carton-reference-v2', workbookId, interpretedChunks]),
    };
  }

  return {
    associate: (source, file, workflow = 'outbound') => files.set(source, { file, workflow }),
    associateRecovered(source, { workbookId, referenceId }) {
      recovered.set(source, { workbookId, referenceId });
    },
    reference(source) {
      if (recovered.has(source)) return Promise.resolve(recovered.get(source));
      if (!files.has(source)) return Promise.reject(Error('No completion fingerprint'));
      if (!revisions.has(source)) {
        const revision = identify(source, files.get(source));
        revisions.set(source, revision);
        revision.catch(() => revisions.delete(source));
      }
      return revisions.get(source);
    },
    async legacyScopes(scope, group, keys) {
      const candidates = [];
      for (const key of keys) {
        let parts;
        try { parts = JSON.parse(key); } catch { continue; }
        if (!Array.isArray(parts) || parts.length !== 6 || parts[0] !== 'v1' ||
            parts[1] !== scope.workflow || parts[2] !== scope.workbookId || parts[3] !== group.id) continue;
        const box = parts[4];
        const items = box === null ? (scope.workflow === 'inventory' ? group.totals : null) : group.boxes.get(box);
        if (!items || box === '') continue;
        const legacyManifest = [...items].map(([itemKey, row]) =>
          row.verification?.caseBarcode ?
            [itemKey, row.expected, row.verification.caseBarcode, row.verification.unitsPerCase] : [itemKey, row.expected]);
        if (await hashValue(legacyManifest) === parts[5]) {
          candidates.push({ key, box, referenceId: scope.referenceId, eventPrefix: 'legacy:' + await hashValue(key) });
        }
      }
      return candidates;
    },
  };
}


export function createCartonProfileNamespaces(getStorage = () => localStorage) {
  const keyFor = (workspaceId, profileId) => JSON.stringify(['beam-carton-mappings', workspaceId, profileId]);
  function mappings(workspaceId, profileId) {
    try {
      return validateCartonMappings(JSON.parse(getStorage().getItem(keyFor(workspaceId, profileId)) || '{}'));
    } catch {
      return {};
    }
  }
  return {
    mappings,
    save(workspaceId, profileId, workflow, mapping) {
      const next = validateCartonMappings({ ...mappings(workspaceId, profileId), [workflow]: mapping });
      getStorage().setItem(keyFor(workspaceId, profileId), JSON.stringify(next));
    },
  };
}
