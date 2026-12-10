const selector = '[data-copy-product-code][data-copy-value]';

export function bindProductCodeCopy(doc, notify) {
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
    let copied = false;
    try {
      await doc.defaultView.navigator.clipboard.writeText(badge.dataset.copyValue);
      copied = true;
    } catch {
      // Clipboard access may be unavailable on this origin or denied by the browser.
    }
    notify(badge, badge.dataset.copyProductCode, copied);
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
