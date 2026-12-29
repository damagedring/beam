const selector = '[data-copy-product-code][data-copy-value]';

export function bindProductCodeCopy(doc, isEnglish) {
  const win = doc.defaultView;
  const status = doc.createElement('span');
  status.id = 'beamProductCopyStatus';
  status.className = 'beam-sr';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  doc.body.append(status);
  let activeBadge, timer, operation = 0;
  function acknowledge(badge, value, copied) {
    if (activeBadge) delete activeBadge.dataset.copyFeedback;
    win.clearTimeout(timer);
    const english = isEnglish();
    status.replaceChildren(english
      ? copied ? 'Copied.' : 'Could not copy. Check clipboard permission.'
      : copied ? '복사됨' : '복사하지 못했어요. 클립보드 권한을 확인해 주세요.');
    activeBadge = null;
    if (badge.isConnected && badge.dataset.copyValue === value) {
      activeBadge = badge;
      badge.dataset.copyFeedback = english ? copied ? 'Copied' : 'Not copied' : copied ? '복사됨' : '복사 실패';
    }
    timer = win.setTimeout(() => {
      if (activeBadge) delete activeBadge.dataset.copyFeedback;
      activeBadge = null;
      status.replaceChildren();
    }, 1400);
  }
  new win.MutationObserver(()=>{
    operation++;win.clearTimeout(timer);
    if(activeBadge)delete activeBadge.dataset.copyFeedback;
    activeBadge=null;status.replaceChildren();
  }).observe(doc.documentElement,{attributes:true,attributeFilter:['lang']});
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
    const current = ++operation;
    const value = badge.dataset.copyValue;
    let copied = false;
    try {
      await win.navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      // Clipboard access may be unavailable on this origin or denied by the browser.
    }
    if (current === operation) acknowledge(badge, value, copied);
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
