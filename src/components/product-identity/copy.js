const selector = '[data-copy-product-code][data-copy-value]';

export function bindProductCodeCopy(doc, notify, barcodeMessage) {
  const status = doc.createElement('span');
  status.id = 'beamBarcodeCopyStatus';
  status.className = 'beam-sr';
  status.setAttribute('role', 'status');
  doc.body.append(status);
  const win = doc.defaultView;
  const timers = new WeakMap();
  let announcement;

  function clearFeedback(badge) {
    win.clearTimeout(timers.get(badge));
    timers.delete(badge);
    delete badge.dataset.copyConfirmed;
  }

  function confirmBarcode(badge, value) {
    if (badge.isConnected && badge.dataset.copyValue === value) {
      clearFeedback(badge);
      badge.dataset.copyConfirmed = '';
      timers.set(badge, win.setTimeout(() => clearFeedback(badge), 700));
    }
    // Reset the independent live region so copying the same value can be announced again.
    status.textContent = '';
    win.clearTimeout(announcement);
    announcement = win.setTimeout(() => { status.textContent = barcodeMessage(); }, 60);
  }

  // A pointer copy should not steal focus from the current scan field.
  doc.addEventListener('mousedown', event => {
    if (event.button === 0 && event.target.closest?.(selector) && doc.activeElement?.matches('input,textarea')) {
      event.preventDefault();
    }
  });

  doc.addEventListener('click', async event => {
    const badge = event.target.closest?.(selector);
    if (!badge) return;
    event.stopPropagation();
    const { copyValue, copyProductCode } = badge.dataset;
    let copied = false;
    try {
      await doc.defaultView.navigator.clipboard.writeText(copyValue);
      copied = true;
    } catch {
      // Clipboard access may be unavailable on this origin or denied by the browser.
    }
    if (copied && copyProductCode === 'barcode') {
      confirmBarcode(badge, copyValue);
    } else {
      if (!copied) clearFeedback(badge);
      notify(badge, copyProductCode, copied);
    }
  });

  // At Window, give the scan routers on Document first refusal on scanner Enter.
  doc.defaultView.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
        (event.key !== 'Enter' && event.key !== ' ')) return;
    const badge = event.target.closest?.(selector);
    if (!badge) return;
    event.preventDefault();
    badge.click();
  });
}
