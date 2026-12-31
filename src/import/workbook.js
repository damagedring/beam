import { linkedHeader, linkedRecords, joinOrderLinks, validateOrderLinks } from './linked-orders.js';
import { overlayRows } from './workbook-edits.js';
import { orderIdentifierValue } from './cell-values.js';
import { captureSourceRow,sourceCapture } from '../domain/source-projection.js';
import { inferredReturnContacts, inferOriginalOrderMapping, looksLikeOriginalOrdersSheet } from "./original-order-inference.js";
import { optionalBrandColumn } from "../domain/product-identity.js";
import { optionalReturnReceiptStatusColumn } from "../domain/return-receipt-status.js";
import { createWorkbookSource } from "./workbook-source.js";
import {
  workbookNodes as nodes,
  relationshipNamespaces as relNamespaces,
  packageRelationshipNamespace as packageRelNs,
} from "./workbook-xml.js";

export { createWorkbookSource } from "./workbook-source.js";

export async function readWorkbook(
  file,
  wantedKind = null,
  onProgress = null,
  hooks = null,
  {
    Engine,
    MappingCore,
    PhoneOrderCore,
    returnChannelExact,
    language = "ko",
    MetadataParser = globalThis.DOMParser,
    workbookSource = null,
  } = {},
) {
  if (
    !hooks ||
    typeof hooks.selectSheets !== "function" ||
    typeof hooks.selectColumns !== "function"
  )
    throw Error("시트와 열 연결 설정이 필요합니다.");
  const lookupAdapter = hooks.referenceAdapter;
  if (
    lookupAdapter &&
    (!Array.isArray(lookupAdapter.kinds) ||
      lookupAdapter.kinds.length !== 2 ||
      lookupAdapter.kinds[0] !== "phoneReturns" ||
      lookupAdapter.kinds[1] !== "phoneOrders" ||
      lookupAdapter.phoneField !== "phone" ||
      JSON.stringify(lookupAdapter.identifierFields) !==
        JSON.stringify(["id", "sku", "barcode"]) ||
      typeof lookupAdapter.validateColumns !== "function" ||
      typeof lookupAdapter.table !== "function")
  )
    throw Error("조회 전용 변환 설정이 올바르지 않습니다.");
  const carton = hooks.cartonAdapter;
  if (
    carton &&
    (lookupAdapter ||
      wantedKind !== "cartonLines" ||
      typeof carton.validateColumns !== "function" ||
      typeof carton.table !== "function")
  )
    throw Error("Invalid carton workbook adapter.");
  const workbookKinds = carton
    ? ["cartonLines"]
    : lookupAdapter
      ? lookupAdapter.kinds
      : ["raw", "sku", "loc", "phoneOrders"];
  const workbookValidate = carton
    ? carton.validateColumns
    : lookupAdapter
      ? lookupAdapter.validateColumns
      : MappingCore.validateColumns;
  const workbookTable = carton
    ? carton.table
    : lookupAdapter
      ? lookupAdapter.table
      : Engine.table;

  const source = workbookSource || createWorkbookSource(file);
  if (!source.isFor(file)) throw Error("Workbook source does not match file.");
  try {
    const reader = await source.openRead({
      language,
      MetadataParser,
      onProgress,
    });
    const xml = reader.xml;
    const wb = await xml("xl/workbook.xml"),
      rels = await xml("xl/_rels/workbook.xml.rels");
    if (!wb || !rels) throw Error("Excel 통합문서를 찾지 못했습니다.");
    const relationship = new Map(
      nodes(rels, "Relationship", new Set([packageRelNs]))
        .filter((r) => r.getAttribute("TargetMode") !== "External")
        .map((r) => [r.getAttribute("Id"), r.getAttribute("Target")]),
    );
    let strings = [];
    const result = {}, orderRisks = new Map();
    const canReviewLongOrderIds = typeof hooks.confirmLongNumericOrderIdentifiers === "function";
    const styleDoc = await xml("xl/styles.xml"),
      formats = new Map([
        [0, "General"],
        [1, "0"],
        [2, "0.00"],
        [3, "#,##0"],
        [4, "#,##0.00"],
        [11, "0.00E+00"],
        [48, "##0.0E+0"],
        [49, "@"],
      ]);
    if (styleDoc)
      for (const f of nodes(styleDoc, "numFmt"))
        formats.set(+f.getAttribute("numFmtId"), f.getAttribute("formatCode"));
    const cellStyles = nodes(styleDoc, "cellXfs")[0];
    const numberFormats = cellStyles
      ? nodes(cellStyles, "xf").map(
          (x) => formats.get(+x.getAttribute("numFmtId")) || "unsupported",
        )
      : ["General"];
    const date1904 = /^(1|true)$/i.test(
      nodes(wb, "workbookPr")[0]?.getAttribute("date1904") || "",
    );
    const sheets = nodes(wb, "sheet"),
      headerOnlyKinds = [];
    // Profile selection can inspect the same bounded header preview before the
    // full import. Its separately bounded read leaves the main import budget intact.
    let previewReader;
    const previewsBySheet=new Map();
    async function previewSheet(sheetIndex){
      if(!Number.isInteger(sheetIndex)||sheetIndex<0||sheetIndex>=sheets.length)throw Error("Invalid worksheet preview");
      if(!previewsBySheet.has(sheetIndex)){
        if(!previewReader){previewReader=await source.openRead({language,MetadataParser,onProgress:null});strings=await previewReader.strings();}
        previewsBySheet.set(sheetIndex,await readChoice({kind:"raw",sheetIndex,previewOnly:true},previewReader));
      }
      return previewsBySheet.get(sheetIndex);
    }
    if(hooks.gridRow||reader.edits?.size){
      const names=new Set(),parts=new Set();
      for(const sheet of sheets){
        const name=sheet.getAttribute("name")?.normalize("NFC").toLowerCase();
        const id=[...relNamespaces].map(ns=>sheet.getAttributeNS(ns,"id")).find(Boolean);
        const part=relationship.get(id)?.replace(/^\/xl\/|^\.\//,"");
        if(!name||!part||names.has(name)||parts.has(part))throw Error("Ambiguous workbook sheets");
        names.add(name);parts.add(part);
      }
    }
    const selection = await hooks.selectSheets({
      sheets: sheets.map((s, index) => ({
        index,
        name: s.getAttribute("name") || "",
      })),
      wantedKind,previewSheet,
    });
    previewsBySheet.clear();
    reader.ensureOpen();
    if (!Array.isArray(selection) || !selection.length)
      throw Error("가져올 시트를 선택하세요.");
    const kinds = new Set(),
      sheetIds = new Set();
    for (const item of selection) {
      if (
        !item ||
        !workbookKinds.includes(item.kind) ||
        (wantedKind && item.kind !== wantedKind) ||
        !Number.isInteger(item.sheetIndex) ||
        item.sheetIndex < 0 ||
        item.sheetIndex >= sheets.length ||
        kinds.has(item.kind) ||
        sheetIds.has(item.sheetIndex)
      )
        throw Error("시트 역할이 중복되거나 올바르지 않습니다.");
      kinds.add(item.kind);
      sheetIds.add(item.sheetIndex);
    }
    const infer = !wantedKind && !carton && !lookupAdapter && hooks.inferOriginalOrders && kinds.has("raw");
    const links=infer?validateOrderLinks(hooks.orderLinks?.()??[]):[];
    const possibleOrders = infer && !kinds.has("phoneOrders") && !links.some(entry=>entry.headerNames.id)
      ? sheets.flatMap((s, i) => !sheetIds.has(i) && !links.some(entry=>entry.sheetName===s.getAttribute("name")) && looksLikeOriginalOrdersSheet(s.getAttribute("name")) ? [i] : [])
      : [];
    strings = await reader.strings();
    for (const choice of selection) await readChoice(choice);
    if(links.length){
      const parts=[];
      let total=0;
      try{
        for(const entry of links){
          const matches=sheets.flatMap((s,i)=>s.getAttribute("name")===entry.sheetName?[i]:[]);
          if(matches.length!==1||sheetIds.has(matches[0]))throw Error("Ambiguous linked worksheet");
          const sheetIndex=matches[0];
          const rows=await readChoice({kind:"phoneOrders",sheetIndex,link:entry});
          if((total+=rows.length)>200000)throw RangeError();
          parts.push({entry,rows,sheetIndex});
        }
        if(joinOrderLinks(result,parts))result.linkWarning="incomplete";
        for(const {sheetIndex} of parts)sheetIds.add(sheetIndex);
      }catch{
        reader.ensureOpen();
        result.linkWarning="unavailable";
      }
    }
    // An optional sheet must not make the primary reference import fail.
    // Keep the result only when exactly one sheet has a recognized layout.
    if (possibleOrders.length <= 6) {
      let detected;
      for (const sheetIndex of possibleOrders) {
        let records;
        try { records = await readChoice({ kind: "phoneOrders", sheetIndex, inferred: true }); }
        catch { reader.ensureOpen(); continue; }
        if (!records?.length) continue;
        if (detected) { detected = null; break; }
        detected = { sheetIndex, records };
      }
      if (detected) {
        result.reverseOrders = detected.records;
        hooks.onInferredSheet?.(sheets[detected.sheetIndex].getAttribute("name"));
        sheetIds.add(detected.sheetIndex);
      }
    }
    async function readChoice(choice,reading=reader) {
      const grid = hooks.gridRow;
      const visitXml = overlayRows(reading.visit, reading.edits);
      const kind = choice.kind,
        sheet = sheets[choice.sheetIndex],
        name = sheet.getAttribute("name") || "";
      const id = [...relNamespaces]
          .map((ns) => sheet.getAttributeNS(ns, "id"))
          .find(Boolean),
        target = relationship.get(id);
      if (!target)
        throw Error("선택한 시트 연결 정보가 없거나 손상되었습니다.");
      const path = target.startsWith("/")
        ? target.slice(1)
        : "xl/" + target.replace(/^\.\//, "");
      if (path.includes("..")) throw Error("지원하지 않는 파일 경로입니다.");
      if (!reader.has(path))
        throw Error("선택한 시트 데이터가 파일에 없습니다.");
      const inspection = typeof hooks.inspectColumn === "function",
        inspectionCodes = new Set(),
        inspectionDone = {};
      let inspectSummary = null;
      const rows = [],
        rowIds = [],
        records = [],
        preview = [],
        summary = { missingIdentifier: 0, missingLocation: 0, skuOnly: 0 };
      let mapping = null,
        headerRow = null,
        processed = 0,
        totalQty = 0,
        dataRows = 0;
      const rawTotals = new Map(),
        customerNames = new Map(),
        phoneRecords = [], reverseContacts = [];
      let contactCols, originalSource, orderRisk;
      const reviewedOrderField = field => canReviewLongOrderIds &&
        (kind === "raw" && ["receipt", "external"].includes(field) ||
          (kind === "phoneOrders" || kind === "phoneReturns") && (field === "id" || choice.link && ["receipt","orderId"].includes(field)));
      function flushRows() {
        if (!rows.length) return;
        let converted;
        try {
          const local = { ...mapping, headerRow: 0 };
          converted = choice.link ? linkedRecords(rows,local.columns,PhoneOrderCore) : choice.inferred
            ? PhoneOrderCore.table("orders", [headerRow, ...rows], local, { reverseOnly: true })
            : workbookTable(kind, [headerRow, ...rows], local);
        } catch (error) {
          error.message = error.message.replace(
            /^(\d+)행:/,
            (_, n) => (rowIds[Number(n) - 2] ?? rowIds[0]) + "행:",
          );
          throw error;
        }
        if (kind === "raw")
          phoneRecords.push(...(converted.phoneRecords || []));
        if (kind === "raw")
          for (const [receipt, names] of Object.entries(
            converted.customerNames || {},
          )) {
            let seen = customerNames.get(receipt);
            if (!seen) customerNames.set(receipt, (seen = new Set()));
            for (const name of names) seen.add(name);
          }
        if (kind === "loc")
          for (const [key, value] of Object.entries(
            converted.importSummary || {},
          ))
            summary[key] = (summary[key] || 0) + value;
        for (const r of converted) {
          if (r.unresolvedId?.startsWith("row-"))
            r.unresolvedId =
              "row-" + rowIds[Number(r.unresolvedId.slice(4)) - 2];
          if (kind === "raw") {
            totalQty += r.qty;
            const key = JSON.stringify([r.receipt, Engine.key(r)]),
              n = (rawTotals.get(key) || 0) + r.qty;
            if (!Number.isSafeInteger(totalQty))
              throw Error("총 예정 수량이 너무 큽니다.");
            if (!Number.isSafeInteger(n))
              throw Error("합산 예정 수량이 너무 큽니다.");
            rawTotals.set(key, n);
          }
          records.push(r);
        }
        rows.length = 0;
        rowIds.length = 0;
      }
      function unpack(cells, only) {
        const values = [];
        let nextCol = 0;
        for (const c of cells) {
          const letters = c.r.match(/^[A-Z]+/)?.[0];
          let col = nextCol;
          if (letters) {
            col = 0;
            for (const l of letters) col = col * 26 + l.charCodeAt(0) - 64;
            col--;
          }
          if (col > 16383) throw Error("Excel 열 범위를 벗어났습니다.");
          nextCol = col + 1;
          if (only && !only.has(col)) continue;
          c.col = col;
          if (mapping && !columnRoles.has(col) && !optionalContacts.has(col) && !originalSource?.valid) continue;
          const v = c.v?.value || "";
          if (
            c.type === "s" &&
            (!/^\d+$/.test(v) ||
              !Number.isSafeInteger(+v) ||
              +v >= strings.length)
          ) {
            if(mapping&&originalSource?.valid&&!columnRoles.has(col)&&!optionalContacts.has(col)){
              originalSource.valid=false;
              continue;
            }
            throw Error("공유 문자열 참조가 올바르지 않습니다.");
          }
          values[col] = c.value =
            c.type === "s"
              ? strings[+v] || ""
              : c.type === "inlineStr"
                ? (c.ts || []).map((t) => t.value).join("")
                : v;
        }
        return values;
      }
      function consume(item) {
        if (item.index <= mapping.headerRow) return;
        if (inspection) {
          const c = item.cells.find((cell) => columnRoles.has(cell.col));
          if (!c || c.type === "e" || c.formula) return;
          const code = returnChannelExact(
            c.type === "b" ? (c.value === "1" ? "TRUE" : "FALSE") : c.value,
          );
          if (code) inspectionCodes.add(code);
          return;
        }
        const values = [];
        let hasMapped = false;
        for (const c of item.cells) {
          const field = columnRoles.get(c.col);
          if (!field) continue;
          // Receipt status is optional evidence. Never trust a formula cache or an Excel error.
          if (field === "returnReceiptStatus" && (c.formula || c.type === "e")) continue;
          try {
            if (c.formula)
              throw Error(
                "수식이 있습니다. 계산 결과를 값으로 저장한 뒤 연결해 주세요.",
              );
            if (c.type === "e")
              throw Error("Excel 오류 값입니다. 해당 셀을 확인해 주세요.");
            const v = c.value;
            if (!String(v ?? "").trim()) continue;
            const numeric = !c.type || c.type === "n",
              fmt = numberFormats[+(c.s || 0)] || "General";
            if (
              c.type === "b" &&
              (field === "qty" ||
                field === "date" ||
                phoneFields.has(field) ||
                codeFields.has(field))
            )
              throw Error("참/거짓 값은 이 열에서 사용할 수 없습니다.");
            if (
              c.type === "d" &&
              field !== "date" &&
              (field === "qty" ||
                phoneFields.has(field) ||
                codeFields.has(field))
            )
              throw Error(
                "원본이 날짜 값으로 저장되어 숫자나 식별자를 복원할 수 없습니다. 원래 값을 텍스트로 연결해 주세요.",
              );
            if (field === "qty")
              values[c.col] = String(Engine.quantityValue(v, numeric));
            else if (field === "date") {
              try {
                values[c.col] = numeric
                  ? Engine.excelDateValue(v, date1904)
                  : Engine.orderDateText(v);
              } catch (error) {
                if (kind !== "raw") throw error;
                values[c.col] = "";
              }
            } else if (phoneFields.has(field))
              values[c.col] = numeric ? PhoneOrderCore.excelPhone(v, fmt) : v;
            else if (reviewedOrderField(field)) {
              const parsed = orderIdentifierValue(v, numeric, fmt);
              values[c.col] = parsed.value;
              if (parsed.precisionRisk) {
                orderRisk ??= { count: 0, first: { sheet: name, row: item.number, column: columnLetter(c.col) } };
                orderRisk.count++;
              }
            } else if (codeFields.has(field))
              values[c.col] = Engine.identifierValue(v, numeric, fmt);
            else
              values[c.col] =
                c.type === "b" ? (v === "1" ? "TRUE" : "FALSE") : v;
            hasMapped = true;
          } catch (error) {
            if (choice.inferred && ["phone","originalTracking","qty"].includes(field)) continue;
            throw Error(
              item.number +
                "행 " +
                columnLetter(c.col) +
                "열: " +
                error.message,
            );
          }
        }
        if (!hasMapped) return;
        if (contactCols && values[mapping.columns.receipt]) {
          const optional = (col, field) => {
            if (col == null) return "";
            if (!optionalContacts.has(col)) return values[col] ?? "";
            const c = item.cells.find(cell => cell.col === col);
            if (!c?.value || c.formula || ["e", "b", "d"].includes(c.type)) return "";
            try {
              const numeric = !c.type || c.type === "n", fmt = numberFormats[+(c.s || 0)] || "General";
              if (field === "phone" && numeric) return PhoneOrderCore.excelPhone(c.value, fmt);
              if (field === "tracking") return Engine.identifierValue(c.value, numeric, fmt);
              return c.value;
            } catch { return ""; }
          };
          const phone = optional(contactCols.customerPhone, "phone");
          const record = PhoneOrderCore.contactRecord(values[mapping.columns.receipt], {
            customerName: optional(contactCols.customerName).slice(0, 4096),
            phone: PhoneOrderCore.normalizePhone(phone).status === "ok" ? phone : "",
            originalTracking: optional(contactCols.originalTracking, "tracking").slice(0, 160),
          });
          if (record && reverseContacts.length < 200000) reverseContacts.push(record);
        }
        dataRows++;
        if ((kind === "cartonLines" || choice.inferred || choice.link) && dataRows > 200000)
          throw Error("Maximum 200,000 inspection lines.");
        if(originalSource){
          const literal=item.values.slice();
          for(const c of item.cells){
            if(c.formula||c.type==='e'){literal[c.col]=null;originalSource.omitted=true;}
            else if(c.type==='b')literal[c.col]=c.value==='1'?'TRUE':'FALSE';
            else if((!c.type||c.type==='n')&&codeFields.has(columnRoles.get(c.col))&&values[c.col]!==undefined)literal[c.col]=values[c.col];
          }
          captureSourceRow(values,originalSource,literal,item.number);
        }
        rows.push(values);
        rowIds.push(item.number);
        if (rows.length >= 256) flushRows();
      }
      const columnRoles = new Map(), optionalContacts = new Set(),
        phoneFields = new Set(["customerPhone", "phone"]),
        codeFields = new Set([
          "receipt", "orderId",
          "external",
          "returnTracking",
          "originalTracking",
          "sku",
          "barcode",
          "id",
          "das",
          "loc",
          "zone",
          "putawayZone",
          "warehouse",
        ]);
      function columnLetter(n) {
        let label = "";
        for (n++; n; n = Math.floor((n - 1) / 26))
          label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
        return label;
      }
      async function resolvePreview(final) {
        if (grid || mapping || (!final && preview.length < 100)) return;
        const shown = preview.slice(0, 100);
        const previews = shown.map((x) => x.values.slice());
        if(choice.previewOnly){inspectSummary=previews;throw inspectionDone;}
        if (!shown.length) throw Error("시트에 제목 행이 없습니다.");
        // A blank preview cannot prove that an omitted column is empty. Keep
        // only column positions from a separately bounded read of the same sheet.
        async function populatedAfterPreview(columns) {
          const populated = new Set();
          if (final && preview.length <= shown.length) return populated;
          const extra = await source.openRead({ language, MetadataParser, onProgress: null });
          let index = 0;
          await overlayRows(extra.visit, extra.edits)(path, "row", cells => {
            if (index++ < shown.length) return;
            unpack(cells, columns);
            for (const cell of cells)
              if (cell.value?.trim()) populated.add(cell.col);
          }, name, () => {});
          return populated;
        }
        const selected = choice.link ? linkedHeader(choice.link,previews) : choice.inferred ? inferOriginalOrderMapping(previews) : await hooks.selectColumns({
          kind, sheetName: name, rows: previews, rowNumbers: shown.map((x) => x.number),
          ...(kind === "cartonLines" ? { populatedAfterPreview } : {}),
        });
        reader.ensureOpen();
        if (
          !selected ||
          !Number.isInteger(selected.headerRow) ||
          selected.headerRow < 0 ||
          selected.headerRow >= shown.length
        )
          throw Error("제목 행을 선택하세요.");
        headerRow = shown[selected.headerRow].values.slice();
        if(!inspection&&!choice.inferred&&(kind==="raw"||kind==="cartonLines")){
          originalSource=sourceCapture(headerRow);
          if(shown[selected.headerRow].cells.some(c=>c.formula||c.type==="e"))originalSource.valid=false;
        }
        if (inspection) {
          inspectSummary = { header: headerRow, codes: inspectionCodes };
          const col = hooks.inspectColumn({
            header: headerRow,
            headerRow: selected.headerRow,
          });
          if (col === null) throw inspectionDone;
          if (!Number.isInteger(col) || col < 0 || col >= headerRow.length)
            throw Error("구분 열을 다시 선택하세요.");
          mapping = { headerRow: selected.headerRow };
          columnRoles.set(col, "returnChannel");
          for (const item of preview) consume(item);
          preview.length = 0;
          return;
        }
        mapping = {
          headerRow: selected.headerRow,
          columns: choice.link ? selected.columns : choice.inferred
            ? PhoneOrderCore.validate("orders", headerRow, selected.columns, { reverseOnly:true })
            : workbookValidate(kind, headerRow, selected.columns),
          returnChannelValues: selected.returnChannelValues,
        };
        if (kind === "raw" || kind === "sku") {
          const brand = optionalBrandColumn(headerRow, mapping.columns);
          if (brand !== undefined) mapping.columns.brand = brand;
        }
        if (kind === "raw") {
          const receiptStatus = optionalReturnReceiptStatusColumn(headerRow, mapping.columns);
          if (receiptStatus !== undefined) mapping.columns.returnReceiptStatus = receiptStatus;
        }
        if (!choice.inferred && !choice.link) workbookTable(kind, [headerRow], { ...mapping, headerRow: 0 });
        if (infer && kind === "raw") {
          contactCols = inferredReturnContacts(headerRow, mapping.columns);
          for (const [field, col] of Object.entries(contactCols))
            if (col !== undefined && mapping.columns[field] !== col) optionalContacts.add(col);
          if (!optionalContacts.size) contactCols = null;
        }
        if(originalSource)originalSource.roles={...mapping.columns};
        for (const [field, col] of Object.entries(mapping.columns))
          columnRoles.set(col, field);
        for (const item of preview) consume(item);
        preview.length = 0;
      }
      try {
        await visitXml(
          path,
          "row",
          (cells) => {
            const index = processed++,
              number =
                Number.isSafeInteger(cells.rowNumber) && cells.rowNumber > 0
                  ? cells.rowNumber
                  : index + 1,
              item = { index, number, cells, values: unpack(cells) };
            if (grid) {
              if(cells.rowNumber!==0&&cells.rowNumber!==number)throw RangeError();
              grid(item);
            }
            else if (mapping) consume(item);
            else preview.push(item);
          },
          name,
          resolvePreview,
        );
      } catch (error) {
        if (error !== inspectionDone) throw error;
      }
      if(grid)return;
      if(choice.previewOnly)return inspectSummary??[];
      if (inspection)
        return { header: inspectSummary.header, codes: [...inspectionCodes] };
      flushRows();
      if (!dataRows && !choice.inferred && !choice.link) headerOnlyKinds.push(kind);
      if (kind === "raw") {
        if (reverseContacts.length) result.reverseContacts = reverseContacts;
        Object.defineProperty(records, "returnOrderLayout", {
          value: { header: Array.from(headerRow, value => value == null ? "" : String(value)), columns: { ...mapping.columns } },
        });
        Object.defineProperty(records, "phoneRecords", {
          value: phoneRecords,
          enumerable: false,
          configurable: true,
        });
        const names = Object.create(null);
        for (const [receipt, set] of customerNames) names[receipt] = [...set];
        Object.defineProperty(records, "customerNames", {
          value: names,
          enumerable: false,
          configurable: true,
        });
      }
      if (kind === "loc")
        Object.defineProperty(records, "importSummary", {
          value: summary,
          enumerable: false,
        });
      if (orderRisk) orderRisks.set(choice.sheetIndex, orderRisk);
      if (!choice.inferred && !choice.link) result[kind] = records;
      if (typeof onProgress === "function")
        onProgress({
          phase: "sheet-complete",
          sheet: name,
          rowsProcessed: processed,
          records: records.length,
        });
      return records;
    }
    // No result, profile or active work is applied until the operator has
    // explicitly verified the affected stored IDs against the source.
    const risks = [...orderRisks].filter(([index]) => sheetIds.has(index)).map(([, risk]) => risk);
    if (risks.length) {
      const summary = Object.freeze({ count: risks.reduce((sum, risk) => sum + risk.count, 0),
        first: Object.freeze({ ...risks[0].first }) });
      if (await hooks.confirmLongNumericOrderIdentifiers(summary) !== true) {
        const error = Error("긴 주문번호 확인을 취소했습니다. 기존 데이터와 프로필을 유지합니다.");
        error.name = "AbortError";
        throw error;
      }
      reader.ensureOpen();
      Object.defineProperty(result, "orderIdentifierRisk", { value: summary, enumerable: false });
    }
    Object.defineProperty(result, "headerOnlyKinds", {
      value: headerOnlyKinds,
      enumerable: false,
    });
    Object.defineProperty(result, "workbookSummary", {
      value: {
        ignored: sheets
          .filter((_, i) => !sheetIds.has(i))
          .map((x) => x.getAttribute("name")),
      },
      enumerable: false,
    });
    return result;
  } finally {
    if (!workbookSource) source.dispose();
  }
}
