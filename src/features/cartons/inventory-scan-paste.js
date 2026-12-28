import { inspectScanShape, isInnerBoxCommand } from '../../domain/scanner-input.js';

export const inventoryPasteRowLimit = 2500;
const codeLimit = 200;

// Plain-text Excel clipboard: accept line endings from Windows/Mac and one
// optional final tab, which may also represent an indistinguishable blank cell.
export function parseInventoryScanPaste(text) {
  if (text.length > inventoryPasteRowLimit * (codeLimit + 4)) return { issue: 'limit' };
  const rows = [];
  for (const [index, raw] of text.split(/\r\n|\r|\n/u).entries()) {
    const line = index + 1;
    const cell = raw.endsWith('\t') ? raw.slice(0, -1) : raw;
    if (cell.includes('\t')) return { issue: 'columns', line };
    const code = cell.trim();
    if (!code) continue;
    // A text import has no formula or box-command semantics. Reject Excel's
    // quoted cells rather than misreading an embedded line break as a scan.
    if (code.startsWith('=') || /^"|"$/.test(code) || isInnerBoxCommand(code) ||
        inspectScanShape(code, codeLimit) === 'invalid') return { issue: 'code', line };
    if (rows.length === inventoryPasteRowLimit) return { issue: 'limit' };
    rows.push({ code, line });
  }
  return rows.length ? { rows } : { issue: 'empty' };
}

export function appendInventoryScanRows(rows, scan) {
  const result = { added: 0, unexpected: 0, excess: 0, declined: 0, lines: [], stoppedAt: null };
  for (const { code, line } of rows) {
    let status;
    try { status = scan(code,line); }
    catch { result.stoppedAt = line; break; }
    if (!status) { result.stoppedAt = line; break; }
    if (['conflict', 'wrong-unit', 'case-size', 'pack-locked'].includes(status)) {
      result.declined++;
      if (result.lines.length < 3) result.lines.push(line);
      continue;
    }
    result.added++;
    if (status === 'unexpected') result.unexpected++;
    if (status === 'excess') result.excess++;
  }
  return result;
}

function explainIssue(l, { issue, line }) {
  if (issue === 'columns') return l(`${line}행: 열이 여러 개예요. 바코드나 SKU 한 열만 복사해 주세요.`,
    `Row ${line}: More than one column. Copy only the barcode or SKU column.`);
  if (issue === 'code') return l(`${line}행: 한 줄에 바코드나 SKU 하나만 넣어 주세요.`,
    `Row ${line}: Use a single barcode or SKU, not a formula or special command.`);
  if (issue === 'limit') {
    const limit = inventoryPasteRowLimit.toLocaleString('en-US');
    return l(`한 번에 ${limit}줄까지 추가할 수 있어요. 나눠 붙여넣어 주세요.`,
      `Paste up to ${limit} scans at a time. Split this list into smaller batches.`);
  }
  return '';
}

export function inventoryPasteFeedback(l, { added, unexpected, excess, declined, lines, stoppedAt }) {
  const number = value => value.toLocaleString();
  const summary = [
    l(`${number(added)}개 추가`, `${number(added)} added`),
    unexpected && l(`${number(unexpected)}개 미예정`, `${number(unexpected)} not expected`),
    excess && l(`${number(excess)}개 초과`, `${number(excess)} extra`),
    declined && l(`${number(declined)}개 미반영 (행 ${lines.join(', ')}${declined > lines.length ? ' 외' : ''})`,
      `${number(declined)} not added (rows ${lines.join(', ')}${declined > lines.length ? ', …' : ''})`),
  ].filter(Boolean).join(' · ');
  if (stoppedAt === null) return summary;
  return summary + l(`. ${stoppedAt}행부터 중단됐어요. 추가된 기록은 그대로예요.`,
    `. Stopped at row ${stoppedAt}. Scans already added were kept.`);
}

export function attachInventoryScanPaste({ $, l, capture, apply, clearScanner, showResult }) {
  const trigger = $('cartonPasteScans'), dialog = $('inventoryScanPasteDialog');
  const input = $('inventoryScanPasteInput'), status = $('inventoryScanPasteStatus');
  const confirm = $('inventoryScanPasteApply'), cancel = $('inventoryScanPasteCancel');
  const originalParent = dialog.parentElement;
  let scope = null;

  const message = text => { status.textContent = text; };
  function validate() {
    const parsed = parseInventoryScanPaste(input.value);
    confirm.disabled = !parsed.rows;
    input.setAttribute('aria-invalid', String(!!parsed.issue && parsed.issue !== 'empty'));
    message(parsed.rows ? l(`${parsed.rows.length.toLocaleString()}줄 추가 가능`,
      `${parsed.rows.length.toLocaleString()} ready to add`) : explainIssue(l, parsed));
    return parsed.rows;
  }
  function close(restoreFocus = true) {
    if (!scope) return;
    scope = null;
    if (dialog.open) dialog.close();
    if (dialog.parentElement !== originalParent) originalParent.append(dialog);
    input.value = '';
    clearScanner();
    if (restoreFocus && !trigger.hidden && !trigger.disabled) trigger.focus({ preventScroll: true });
  }
  trigger.onclick = () => {
    const current = capture();
    if (!current || document.querySelector('dialog[open]')) return;
    scope = current;
    $('inventoryScanPasteScope').textContent = current.target;
    input.value = '';
    validate();
    clearScanner();
    const host = document.fullscreenElement;
    if (host && !host.contains(dialog)) host.append(dialog);
    try {
      dialog.showModal();
      input.focus({ preventScroll: true });
    } catch { close(); }
  };
  input.addEventListener('input', validate);
  cancel.onclick = () => close();
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => { if (!dialog.open) close(); });
  confirm.onclick = () => {
    if (!dialog.open || !scope) return;
    const rows = validate();
    if (!rows) return;
    const result = apply(scope, rows);
    if (result.issue) {
      message(result.issue === 'capacity' ?
        l('이 검수에 더 추가할 수 없어요. 저장할 수 있는 스캔 수를 넘어요.',
          'This inspection would exceed the number of scans it can save.') :
        l('지금은 이 범위에 입력할 수 없어요. 추가된 기록은 없어요.',
          'This scope is no longer editable. No scans were added.'));
      return;
    }
    if (!result.added) {
      message(inventoryPasteFeedback(l, result));
      return;
    }
    close();
    showResult(inventoryPasteFeedback(l, result), !!(result.stoppedAt || result.declined || result.excess || result.unexpected));
  };
  return {
    close,
    update(visible, enabled) {
      trigger.hidden = !visible;
      trigger.disabled = !enabled;
    },
  };
}
