import { openWorkbookArchive } from "./workbook-archive.js";
import { parseWorkbookMetadata, visitWorkbookXml } from "./workbook-xml.js";

// A source belongs to one selected file and is disposed when that import ends.
export function createWorkbookSource(file, edits = new Map()) {
  let disposed = false;
  let archive;
  let opening;
  let metadata = new Map();
  let sharedStrings;

  function ensureOpen() {
    if (disposed)
      throw new DOMException("Workbook import cancelled.", "AbortError");
  }

  async function getArchive() {
    ensureOpen();
    if (!opening) {
      const pending = openWorkbookArchive(file, ensureOpen);
      opening = pending;
      pending.catch(() => {
        if (opening === pending) opening = undefined;
      });
    }
    archive = await opening;
    ensureOpen();
    return archive;
  }

  async function openRead({ language, MetadataParser, onProgress }) {
    const currentArchive = await getArchive();
    const budget = { total: 0 };

    async function xml(path) {
      ensureOpen();
      if (!currentArchive.has(path)) return null;
      if (currentArchive.size(path) > 8e6)
        throw Error("XML 메타데이터가 너무 큽니다.");
      currentArchive.charge(path, budget);
      let parserCache = metadata.get(MetadataParser);
      if (!parserCache) {
        parserCache = new Map();
        metadata.set(MetadataParser, parserCache);
      }
      let result = parserCache.get(path);
      if (!result) {
        result = parseWorkbookMetadata(
          currentArchive.chunks,
          path,
          MetadataParser,
          language,
        );
        parserCache.set(path, result);
      }
      try {
        const document = await result;
        ensureOpen();
        return document;
      } catch (error) {
        if (parserCache.get(path) === result) parserCache.delete(path);
        throw error;
      }
    }

    async function visit(path, recordTag, callback, sheetName, afterChunk) {
      ensureOpen();
      currentArchive.charge(path, budget);
      await visitWorkbookXml({
        chunks: currentArchive.chunks,
        path,
        recordTag,
        visit: callback,
        sheetName,
        afterChunk,
        language,
        onProgress,
        ensureOpen,
      });
    }

    async function strings() {
      const path = "xl/sharedStrings.xml";
      ensureOpen();
      if (!currentArchive.has(path)) return [];
      currentArchive.charge(path, budget);
      if (!sharedStrings) {
        const values = [];
        sharedStrings = visitWorkbookXml({
          chunks: currentArchive.chunks,
          path,
          recordTag: "si",
          visit: (record) =>
            values.push(record.map((part) => part.value).join("")),
          language,
          onProgress,
          ensureOpen,
        }).then(() => values);
      }
      const result = sharedStrings;
      try {
        const values = await result;
        ensureOpen();
        return values;
      } catch (error) {
        if (sharedStrings === result) sharedStrings = undefined;
        throw error;
      }
    }

    return { edits, has: currentArchive.has, xml, strings, visit, ensureOpen };
  }

  return {
    isFor(candidate) {
      ensureOpen();
      return candidate === file;
    },
    openRead,
    // A validation pass shares the same archive and metadata as the grid.
    // Its sparse overlay and read budget do not mutate the active view.
    withEdits(patch) {
      ensureOpen();
      return {
        isFor: this.isFor,
        async openRead(options) {
          return { ...await openRead(options), edits: patch };
        },
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      archive?.dispose();
      archive = undefined;
      opening = undefined;
      metadata.clear();
      metadata = new Map();
      sharedStrings = undefined;
      file = null;
    },
  };
}
