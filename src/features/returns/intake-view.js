import { bindResultsDisclosure } from '../../components/inspection-console/scope-info.js';
import { paintInspectionCount } from '../../components/inspection-console/status-summary.js';
import { productIdentityMarkup } from '../../components/product-identity/view.js';

export function createIntakeView(document, l) {
  const $ = id => document.getElementById(id);
  const node = (tag, text) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  };
  let shown = null, factsLanguage = '';
  const results=bindResultsDisclosure({button:$('intakeResultsTrigger'),pane:$('intakeResultsPopover'),
    closeButton:$('intakeResultsClose'),scanner:$('returnIntakeScan'),beforeOpen:()=>!!shown});
  let rowCells = new Map(), remainingProducts = null;
  $('returnIntakeMore').onclick = () => appendRows(shown);

  function render(active, facts) {
    $('returnIntakeCurrent').hidden = !active;
    $('returnIntake').toggleAttribute('data-intake-active', !!active);
    const details = $('returnIntakeCustomer');
    if (shown !== active) {
      results.close();
      details.open = false;
      $('returnIntakeCustomerFacts').replaceChildren();
      rowCells = new Map();
      if (active) {
        remainingProducts = active.products.entries();
        $('returnIntakeRows').replaceChildren();
        appendRows(active);
      }
      shown = active;
      factsLanguage = '';
    }
    if (!active) {
      for (const id of ['returnIntakeCustomerName', 'returnIntakeAsn', 'returnIntakePercent', 'returnIntakeWaybill']) {
        $(id).textContent = '';
      }
      $('returnIntakeAsn').removeAttribute('title');
      $('returnIntakeScope').style.removeProperty('--scope-fill');
      $('returnIntakeProduct').replaceChildren();
      $('returnIntakeRows').replaceChildren();
      return;
    }
    $('returnIntakeCustomerName').textContent = active.customer;
    const id = $('returnIntakeAsn');
    id.textContent = id.title = active.receipt;
    $('returnIntakeWaybill').textContent = active.label;
    const percent = Math.floor(active.recorded / active.expected * 100) + '%';
    $('returnIntakePercent').textContent = percent;
    $('returnIntakeScope').style.setProperty('--scope-fill', percent);
    const language = l('ko', 'en');
    if (factsLanguage !== language) {
      const values = facts(active.receipt, active.products);
      const fields = [
        [l('전화번호', 'Phone'), values.phone], [l('주소', 'Address'), values.address],
        [l('원주문번호', 'Original order'), values.orderId], [l('원송장', 'Original tracking'), values.originalTracking],
      ];
      $('returnIntakeCustomerFacts').replaceChildren(...fields.flatMap(([label, value]) =>
        [node('dt', label), node('dd', value || '—')]));
      factsLanguage = language;
    }
    const product = active.products.get(active.lastCode);
    const readout = $('returnIntakeProduct');
    if (readout.dataset.code !== (product?.code || '') || readout.dataset.language !== language || !readout.hasChildNodes()) {
      if (product) readout.innerHTML = identity(product);
      else readout.textContent = l('상품을 스캔하세요.', 'Scan a product.');
      readout.dataset.code = product?.code || '';
      readout.dataset.language = language;
    }
    const units = active.recorded + ' / ' + active.expected + ' EA';
    paintInspectionCount($('intakeInspectionCount'),active.recorded,active.expected,language==='en');
    for (const id of ['returnIntakeProgress', 'returnIntakeTotal']) {
      if ($(id).textContent !== units) $(id).textContent = units;
    }
    for (const [code, [count, remaining]] of rowCells) {
      const recorded = active.counts.get(code) || 0;
      const left = active.scannable.get(code) - recorded;
      count.textContent = String(recorded);
      remaining.textContent = String(left);
      remaining.toggleAttribute('data-intake-remaining', left > 0);
    }
  }

  function identity(product) {
    return productIdentityMarkup(product.name, product.brand, {
      fallback: product.sku || product.code,
      identifiers: { sku: product.sku, barcode: product.code, barcodeLabel: l('상품 바코드', 'Product barcode') },
    });
  }

  function appendRows(active) {
    if (!active || !remainingProducts) return;
    const rows = document.createDocumentFragment();
    for (let index = 0; index < 100; index++) {
      const next = remainingProducts.next();
      if (next.done) break;
      const [code, product] = next.value;
      const row = node('tr'), item = node('td');
      item.innerHTML = identity(product);
      const planned = node('td', String(active.scannable.get(code))), count = node('td'), remaining = node('td');
      for (const cell of [planned, count, remaining]) cell.className = 'num';
      row.append(item, planned, count, remaining);
      rowCells.set(code, [count, remaining]);
      const units = active.counts.get(code) || 0, left = active.scannable.get(code) - units;
      count.textContent = String(units);
      remaining.textContent = String(left);
      remaining.toggleAttribute('data-intake-remaining', left > 0);
      rows.append(row);
    }
    $('returnIntakeRows').append(rows);
    $('returnIntakeMore').hidden = rowCells.size >= active.products.size;
  }

  return { render };
}
