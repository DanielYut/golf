// In-game dialogs, in place of the browser's confirm()/alert() boxes (which drop down from the address bar,
// look like a website warning and stop the game loop while open). Shared by the big screen and the phones.
(() => {
  const css = `
  #dlg { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 20px;
         background: rgba(0,0,0,.45); opacity: 0; pointer-events: none; transition: opacity .15s; }
  #dlg.on { opacity: 1; pointer-events: auto; }
  #dlg .box { width: min(420px, 100%); padding: 24px 22px 18px; border-radius: 20px; color: #fff; text-align: center;
              background: rgba(16, 44, 28, .92); border: 1px solid rgba(255,255,255,.16); box-shadow: 0 16px 48px rgba(0,0,0,.45);
              backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
              transform: scale(.94); transition: transform .15s; font-family: inherit; }
  #dlg.on .box { transform: scale(1); }
  #dlg p { margin: 0 0 20px; font-size: 19px; line-height: 1.5; font-weight: 600; white-space: pre-line; }
  #dlg .btns { display: flex; gap: 10px; }
  #dlg button { flex: 1; min-height: 50px; border: 0; border-radius: 14px; font: inherit; font-size: 18px; font-weight: 800;
                cursor: pointer; touch-action: manipulation; }
  #dlg button:active { transform: scale(.97); }
  #dlgCancel { background: rgba(255,255,255,.16); color: #fff; }
  #dlgOk { background: #9ff0b4; color: #12391f; }
  #dlg.danger #dlgOk { background: #e5484d; color: #fff; }`;
  let el = null, done = null;
  function build() {
    const st = document.createElement('style'); st.textContent = css; document.head.append(st);
    el = document.createElement('div'); el.id = 'dlg';
    el.innerHTML = '<div class="box" role="dialog" aria-modal="true"><p></p><div class="btns">'
      + '<button id="dlgCancel" type="button"></button><button id="dlgOk" type="button"></button></div></div>';
    document.body.append(el);
    el.querySelector('#dlgOk').onclick = () => close(true);
    el.querySelector('#dlgCancel').onclick = () => close(false);
    el.addEventListener('pointerdown', (e) => { if (e.target === el) close(false); });   // a tap outside = cancel
    addEventListener('keydown', (e) => {
      if (!el.classList.contains('on')) return;
      if (e.key === 'Escape') close(false);
      else if (e.key === 'Enter') { e.preventDefault(); close(true); }
    });
  }
  function close(v) {
    if (!el?.classList.contains('on')) return;
    el.classList.remove('on');
    const f = done; done = null; f?.(v);
  }
  /** ask(text, { ok, cancel, danger }) -> Promise<boolean>; cancel: null shows only the OK button. */
  function ask(text, { ok = 'OK', cancel = 'Cancel', danger = false } = {}) {
    if (!el) build();
    close(false);
    const t = window.I18N?.t || ((s) => s);
    el.querySelector('p').textContent = text;
    el.querySelector('#dlgOk').textContent = t(ok);
    const c = el.querySelector('#dlgCancel');
    c.textContent = cancel ? t(cancel) : ''; c.hidden = !cancel;
    el.classList.toggle('danger', danger);
    el.classList.add('on');
    el.querySelector(cancel ? '#dlgCancel' : '#dlgOk').focus({ preventScroll: true });   // Enter still confirms
    return new Promise((r) => { done = r; });
  }
  window.Dialog = { ask, tell: (text) => ask(text, { cancel: null }) };
})();
