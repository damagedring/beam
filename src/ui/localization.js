import { translations } from './translations.js';

const orderedTranslations = Object.keys(translations).sort((first, second) => second.length - first.length);
const korean = /[가-힣]/;
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const patterns = [
  [/^입력 ([\d,]+)개 기록됨$/, '$1 units recorded'],
  [/^입력 ([\d,]+)개$/, '$1 units entered'],
  [/^실물 ([\d,]+) \/ 전산 수량 ([\d,]+)$/, 'Counted $1 / Expected quantity $2'],
  [/^ · ([\d,]+)개 바코드 \/ 일치 ([\d,]+)개$/, ' · $1 codes / $2 matched'],
  [/^차이 ([+-]?[\d,]+)$/, 'Difference $1'],
  [/^(\d+)행: /, 'Row $1: '],
  [/(\d+)행/g, '$1 rows'],
  [/(\d+)개 등록 · /, '$1 units registered · '],
  [/ 입력 (\d+)개를 취소했습니다\.$/, ' · Reversed $1 units.'],
];

function collectDataText(data) {
  const exact = new Set(), groups = new Map();
  for (const rows of Object.values(data)) {
    for (const row of rows) {
      for (const value of Object.values(row)) {
        if (typeof value !== 'string' || !korean.test(value)) continue;
        exact.add(value);
        exact.add(value.replace(/[&<>"']/g, character => entities[character]));
      }
    }
  }
  for (const value of exact) {
    if (!groups.has(value[0])) groups.set(value[0], []);
    groups.get(value[0]).push(value);
  }
  for (const values of groups.values()) values.sort((first, second) => second.length - first.length);
  return { exact, groups };
}

export function createLocalization({ document, getLanguage, getState, getIndex }) {
  let protectedText;
  const canonical = new Map(), staticText = [], staticAttrs = [];
  const isEnglish = () => getLanguage() === 'en';
  if (document.createTreeWalker) {
    const tree = document.createTreeWalker(document.body, 4);
    for (let node; node = tree.nextNode();) {
      if (node.parentElement?.closest('script,style,#rows,#history,#meta,#lastsku,#lastname,#lastbarcode,#location,#receipt,#sources,#message,#feedback,#saved,#assignment,#candidates,#heading,#subtitle,#laststatus,#remaininglabel,#lastcount,#itemdelta,#empty')) continue;
      if (korean.test(node.nodeValue)) staticText.push([node, node.nodeValue]);
    }
    for (const element of document.querySelectorAll('[placeholder],[aria-label],[title],[alt]')) {
      for (const attr of ['placeholder', 'aria-label', 'title', 'alt']) {
        if (element.hasAttribute(attr)) staticAttrs.push([element, attr, element.getAttribute(attr)]);
      }
    }
  }
  function tr(value) {
    let text = String(value ?? '');
    if (!isEnglish()) return text;
    if (translations[text]) return translations[text];
    for (const [pattern, replacement] of patterns) text = text.replace(pattern, replacement);
    for (const key of orderedTranslations) {
      if (key.length > 1) text = text.split(key).join(translations[key]);
    }
    return text;
  }
  function uiData(value, additional = []) {
    const original = String(value ?? '');
    if (!isEnglish()) return original;
    const { data, scans, pending } = getState();
    const index = getIndex(data);
    if (protectedText?.index !== index) protectedText = { index, ...collectDataText(data) };
    if (protectedText.exact.has(original)||additional.includes(original)) return original;
    const candidates = additional.filter(v=>typeof v==='string'&&korean.test(v)&&v&&original.includes(v));
    for (const character of new Set(original)) {
      for (const match of protectedText.groups.get(character) || []) {
        if (match.length <= original.length && original.includes(match)) candidates.push(match);
      }
    }
    for (const event of [...scans, ...(pending || [])]) {
      for (const field of ['barcode', 'sku', 'receipt']) {
        if (event[field] && korean.test(event[field]) && original.includes(event[field])) candidates.push(event[field]);
      }
    }
    candidates.sort((first, second) => second.length - first.length);
    let text = original;
    const protectedValues = [...new Set(candidates)];
    for (const [position, candidate] of protectedValues.entries()) {
      text = text.split(candidate).join(String.fromCharCode(0xE100 + position));
    }
    return tr(text).replace(/[\uE100-\uF8FF]/g, character => protectedValues[character.charCodeAt(0) - 0xE100] ?? character);
  }
  function localizeStatic() {
    for (const element of document.querySelectorAll('[data-ko][data-en]')) {
      element.textContent = isEnglish() ? element.dataset.en : element.dataset.ko;
    }
    for (const [node, text] of staticText) node.nodeValue = tr(text);
    for (const [element, key, value] of staticAttrs) element.setAttribute(key, tr(value));
    // Explicit pairs cover dynamic accessible labels, tooltips and fields too.
    for(const [suffix,attr] of [['label','aria-label'],['placeholder','placeholder'],['title','title'],['alt','alt']]){
      for(const element of document.querySelectorAll(`[data-ko-${suffix}][data-en-${suffix}]`))
        element.setAttribute(attr,element.getAttribute(`data-${getLanguage()}-${suffix}`));
    }
    document.documentElement?.setAttribute('lang', getLanguage());
    const select = document.getElementById('language');
    if (select) select.value = getLanguage();
  }
  function write(id, { value, html, protect }) {
    document.getElementById(id)[html ? 'innerHTML' : 'textContent'] = protect ? uiData(value) : tr(value);
  }
  function setUI(id, value, html = false, protect = false) {
    const entry = { value, html, protect };
    canonical.set(id, entry);
    write(id, entry);
  }
  function refreshUI() {
    for (const [id, entry] of canonical) write(id, entry);
  }
  return { tr, uiData, localizeStatic, setUI, refreshUI, invalidateProtectedText: () => { protectedText = null; } };
}
