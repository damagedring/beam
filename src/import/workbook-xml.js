import { XlsxSaxesParser } from "../vendor/xml-parser.js";

export const sheetNamespaces = new Set([
  "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
  "http://purl.oclc.org/ooxml/spreadsheetml/main",
]);
export const relationshipNamespaces = new Set([
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  "http://purl.oclc.org/ooxml/officeDocument/relationships",
]);
export const packageRelationshipNamespace =
  "http://schemas.openxmlformats.org/package/2006/relationships";

export function workbookNodes(document, name, namespaces = sheetNamespaces) {
  if (!document) return [];
  return [...document.getElementsByTagNameNS("*", name)].filter((node) =>
    namespaces.has(node.namespaceURI),
  );
}

export function xmlError(kind, part, location = "", language = "ko") {
  const label =
    language === "en"
      ? "Could not read workbook XML"
      : "시트 XML을 읽지 못했습니다";
  return Error(`${label} (${part}). ${kind}${location ? ` ${location}` : ""}`);
}

export async function parseWorkbookMetadata(
  chunks,
  path,
  MetadataParser,
  language,
) {
  let text = "";
  for await (const part of chunks(path)) text += part;
  const document = new MetadataParser().parseFromString(
    text,
    "application/xml",
  );
  if (
    document.getElementsByTagNameNS("*", "parsererror").length ||
    document.doctype
  ) {
    throw xmlError(
      language === "en"
        ? "Invalid metadata XML."
        : "통합문서 정보 XML 형식이 올바르지 않습니다.",
      path,
      "",
      language,
    );
  }
  return document;
}

// SAXES validates XML; retain only flat cell values, never a generic XML node tree.
export async function visitWorkbookXml({
  chunks,
  path,
  recordTag,
  visit,
  sheetName,
  afterChunk = null,
  language,
  onProgress,
  ensureOpen,
}) {
  let depth = 0,
    captureDepth = 0,
    record = null,
    seen = 0,
    rootSeen = false,
    sinceRecord = 0;
  const cells = [],
    texts = [];
  const parser = new XlsxSaxesParser({
    xmlns: true,
    position: true,
    defaultXMLVersion: "1.0",
    forceXMLVersion: true,
  });
  const part = sheetName ? sheetName + " · " + path : path;
  const badXml = () =>
    xmlError(
      language === "en"
        ? "Invalid worksheet XML."
        : "시트 데이터 XML 형식이 올바르지 않습니다.",
      part,
      "XML " + parser.line + ":" + parser.column,
      language,
    );
  parser.on("error", () => {
    throw badXml();
  });
  parser.on("doctype", () => {
    throw Error("지원하지 않는 XML 선언입니다.");
  });
  parser.on("xmldecl", (d) => {
    if (d.version !== "1.0" || (d.encoding && !/^utf-8$/i.test(d.encoding)))
      throw Error("지원하지 않는 XML 선언입니다.");
  });
  parser.on("opentag", (tag) => {
    const own = sheetNamespaces.has(tag.uri),
      name = tag.local;
    if (!depth) {
      if (
        rootSeen ||
        !own ||
        name !== (recordTag === "row" ? "worksheet" : "sst")
      )
        throw badXml();
      rootSeen = true;
    }
    if (depth >= 128) throw Error("XML 구조가 너무 깊습니다.");
    depth++;
    if (!own) return;
    if (!record && name === recordTag) {
      record = [];
      record.rowNumber = +(tag.attributes.r?.value || 0);
      captureDepth = depth;
      return;
    }
    if (!record) return;
    if (recordTag === "row" && name === "c") {
      const a = tag.attributes,
        c = {
          r: a.r?.value || "",
          type: a.t?.value || null,
          s: a.s?.value || "",
          v: null,
          ts: null,
          formula: false,
          depth,
        };
      record.push(c);
      cells.push(c);
    } else if (recordTag === "row" && name === "f") {
      for (let i = 0; i < cells.length; i++) cells[i].formula = true;
    } else if (name === "t" || name === "v") {
      let buffer = null;
      if (recordTag === "si" && name === "t") {
        buffer = { value: "", depth };
        record.push(buffer);
      } else if (recordTag === "row")
        for (let i = 0; i < cells.length; i++) {
          const c = cells[i];
          if (name === "v" && c.v === null) {
            if (!buffer) buffer = { value: "", depth };
            c.v = buffer;
          } else if (name === "t" && c.type === "inlineStr") {
            if (!buffer) buffer = { value: "", depth };
            (c.ts || (c.ts = [])).push(buffer);
          }
        }
      if (buffer) texts.push(buffer);
    }
  });
  const text = (value) => {
    for (let i = 0; i < texts.length; i++) texts[i].value += value;
  };
  parser.on("text", text);
  parser.on("cdata", text);
  parser.on("closetag", () => {
    while (texts.length && texts[texts.length - 1].depth === depth) texts.pop();
    if (cells.length && cells[cells.length - 1].depth === depth) cells.pop();
    if (record && depth === captureDepth) {
      visit(record);
      record = null;
      seen++;
      sinceRecord = 0;
    }
    depth--;
  });
  let lastYield = 0;
  for await (const part of chunks(path)) {
    sinceRecord += part.length;
    if (sinceRecord > 8e6) throw Error("XML 레코드가 너무 큽니다.");
    for (let offset = 0; offset < part.length; offset += 16384) {
      parser.write(part.slice(offset, offset + 16384));
      if (afterChunk) await afterChunk(false);
      ensureOpen();
    }
    if (seen - lastYield >= 256) {
      lastYield = seen;
      if (typeof onProgress === "function")
        onProgress({
          phase: recordTag === "row" ? "sheet" : "sharedStrings",
          sheet: sheetName || "",
          rowsProcessed: seen,
        });
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  parser.close();
  if (afterChunk) await afterChunk(true);
  ensureOpen();
  if (!rootSeen || depth) throw badXml();
  if (typeof onProgress === "function")
    onProgress({
      phase: recordTag === "row" ? "sheet" : "sharedStrings",
      sheet: sheetName || "",
      rowsProcessed: seen,
    });
}
