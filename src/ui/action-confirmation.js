const guardedDialog = 'dialog[data-beam-confirmation]';
const keyboardShortcut = 'Control+Enter';

export function confirmationOpen(document) {
  return !!document.querySelector(guardedDialog + '[open]');
}

export function bindConfirmationKeys(document) {
  document.querySelectorAll(guardedDialog + ' button').forEach(registerConfirmationAction);

  function protectAction(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const path = event.composedPath();
    const dialog = path.find(node => node.matches?.(guardedDialog + '[open]'));
    if (!dialog) return;
    // An explicitly marked multiline editor has native text-entry behavior,
    // while every sibling action in the same confirmation remains guarded.
    if (path.some(node => node.matches?.('textarea[data-confirmation-editor]'))) return;

    // A keyboard wedge can send a literal Space or finish with Enter.
    // Neither unmodified key may activate the focused action.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type !== 'keydown' || event.key !== 'Enter' || !event.ctrlKey ||
        event.altKey || event.metaKey || event.shiftKey || event.repeat || event.isComposing) return;
    const button = path.find(node => node.matches?.('button[aria-keyshortcuts]'));
    if (button && button === document.activeElement && !button.disabled && dialog.contains(button)) button.click();
  }
  document.addEventListener('keydown', protectAction, { capture: true });
  document.addEventListener('keyup', protectAction, { capture: true });
}

export function registerConfirmationAction(button) {
  button.setAttribute('aria-keyshortcuts', keyboardShortcut);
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
    for (const button of [cancel, confirm]) {
      registerConfirmationAction(button);
      button.title = label('키보드: Ctrl+Enter', 'Keyboard: Ctrl+Enter');
    }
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
