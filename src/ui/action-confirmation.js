// Keyboard-wedge scanners end their burst with Enter. While an action is
// being confirmed, Enter never activates a control, even after focus moves.
export function confirmationOpen(document) {
  return !!document.querySelector('dialog[data-beam-confirmation][open]');
}

export function bindConfirmationKeys(document) {
  document.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    if (!event.composedPath().some(node => node.matches?.('dialog[data-beam-confirmation][open]'))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });
}

export function createActionConfirmation(document, label) {
  const make = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  let pending = false;

  return function ask(message) {
    if (pending) return Promise.resolve(false);
    const dialog = make('dialog');
    if (typeof dialog.showModal !== 'function') return Promise.resolve(false);
    const focused = document.activeElement;
    // Native modal layering is independent of browser fullscreen. Keep the
    // overlay inside the fullscreen subtree when the page uses that API.
    const host = document.fullscreenElement ?? document.body;
    const heading = make('h2', label('작업 확인', 'Confirm action'));
    const description = make('p', message);
    const actions = make('div');
    const cancel = make('button', label('취소', 'Cancel'));
    const confirm = make('button', label('확인', 'Confirm'));

    dialog.id = 'beamActionConfirmation';
    dialog.dataset.beamConfirmation = '';
    heading.id = 'beamActionConfirmationTitle';
    description.id = 'beamActionConfirmationDescription';
    dialog.setAttribute('aria-labelledby', heading.id);
    dialog.setAttribute('aria-describedby', description.id);
    actions.className = 'beam-recovery-dialog-actions';
    cancel.type = confirm.type = 'button';
    cancel.autofocus = true;
    actions.append(cancel, confirm);
    dialog.append(heading, description, actions);

    pending = true;
    return new Promise(resolve => {
      const finish = accepted => {
        if (!pending) return;
        if (dialog.open) dialog.close();
        dialog.remove();
        pending = false;
        if (focused?.isConnected) focused.focus({ preventScroll: true });
        resolve(accepted);
      };
      cancel.onclick = () => finish(false);
      confirm.onclick = () => finish(true);
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        finish(false);
      });
      // A close event queued by this dialog must not settle a later request.
      dialog.addEventListener('close', () => {
        if (dialog.isConnected) finish(false);
      }, { once: true });
      host.append(dialog);
      try {
        dialog.showModal();
        cancel.focus({ preventScroll: true });
      } catch {
        finish(false);
      }
    });
  };
}
