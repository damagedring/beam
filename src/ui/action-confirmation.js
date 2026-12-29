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

  return function ask(message, options = null) {
    if (pending) return Promise.resolve(false);
    const dialog = make('dialog');
    if (typeof dialog.showModal !== 'function') return Promise.resolve(false);
    const focused = document.activeElement;
    // Native modal layering is independent of browser fullscreen. Keep the
    // overlay inside the fullscreen subtree when the page uses that API.
    const host = document.fullscreenElement ?? document.body;
    const heading = make('h2', options?.title || label('작업 확인', 'Confirm action'));
    const description = make('p', message);
    const actions = make('div');
    const cancel = make('button', label('취소', 'Cancel'));
    const confirm = make('button', options?.accept || label('확인', 'Confirm'));
    const alternate = options?.alternate ? make('button',options.alternate) : null;
    const share = options?.print ? make('button') : null;
    const print = share ? make('button',label('PDF 저장 / 출력','Save PDF / Print')) : null;
    const printMenu = share ? make('div') : null;

    dialog.id = 'beamActionConfirmation';
    dialog.dataset.beamConfirmation = '';
    heading.id = 'beamActionConfirmationTitle';
    description.id = 'beamActionConfirmationDescription';
    dialog.setAttribute('aria-labelledby', heading.id);
    dialog.setAttribute('aria-describedby', description.id);
    actions.className = 'beam-recovery-dialog-actions';
    cancel.type = confirm.type = 'button';
    for (const button of [cancel, confirm,alternate,share,print].filter(Boolean)) {
      button.type='button';
      registerConfirmationAction(button);
      button.title = label('키보드: Ctrl+Enter', 'Keyboard: Ctrl+Enter');
    }
    cancel.autofocus = true;
    if(share){
      printMenu.id='beamActionPrintMenu';printMenu.hidden=true;
      printMenu.className='inspection-confirm-print-menu';
      share.className='inspection-confirm-share';
      share.setAttribute('aria-label',label('공유','Share'));
      share.setAttribute('aria-controls',printMenu.id);
      share.setAttribute('aria-expanded','false');
      share.innerHTML='<svg class="beam-ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#beam-glyph-share"/></svg>';
      actions.append(share);printMenu.append(print);
      share.onclick=()=>{
        printMenu.hidden=!printMenu.hidden;
        share.setAttribute('aria-expanded',String(!printMenu.hidden));
        if(!printMenu.hidden)print.focus({preventScroll:true});
      };
      const current=()=>dialog.open&&!printMenu.hidden;
      print.onclick=()=>{if(current())void options.print(current);};
    }
    actions.append(cancel, confirm);
    if(alternate)actions.append(alternate);
    dialog.append(heading, description, actions);
    if(printMenu)dialog.append(printMenu);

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
      if(alternate)alternate.onclick=()=>finish('alternate');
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

// For a marked action on a mixed form, leave the neighbouring editors and
// filters alone. Only the deliberate modified shortcut activates this button.
export function guardFocusedAction(button) {
  registerConfirmationAction(button);
  const guard=event=>{
    if(event.key!=='Enter'&&event.key!==' ')return;
    event.preventDefault();
    event.stopPropagation();
    if(event.type==='keydown'&&event.key==='Enter'&&event.ctrlKey&&!event.altKey&&
       !event.metaKey&&!event.shiftKey&&!event.repeat&&!event.isComposing&&!button.disabled)button.click();
  };
  button.addEventListener('keydown',guard);
  button.addEventListener('keyup',guard);
}
