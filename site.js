/*
 * Rocket Projects — shared by every page. Load it right after config.js.
 *
 *  - Records page opens and home-page game clicks in Supabase (table site_events).
 *    No visitor ID, cookie or IP address is stored.
 *  - Adds the ✉ button that sends the developer a message of up to 100 characters
 *    (table site_comments).
 *  - Rocket.insert(table, row) saves a row to an add-only table (Janggi 5 uses it
 *    for its game records).
 *
 * On localhost nothing is sent, so testing doesn't count as real visits; each row is
 * printed to the browser console instead. Add ?live=1 to the address to send for real.
 * Tables: supabase/site-setup.sql. Queries to read them: supabase/queries.sql.
 */
(function () {
  'use strict';
  const cfg = window.CIPHER_CONFIG || {};
  const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const CONFIGURED = !!(cfg.supabaseUrl && cfg.supabaseKey);
  const LIVE = CONFIGURED && (!LOCAL || new URLSearchParams(location.search).get('live') === '1');
  const MAX_MESSAGE = 100;

  // The site's root is the folder this file is in, so page names don't depend on where it's hosted.
  const here = document.currentScript ? document.currentScript.src : location.href;
  const rootPath = new URL('.', here).pathname;
  const page = location.pathname.startsWith(rootPath)
    ? location.pathname.slice(rootPath.length).replace(/index\.html$/, '') || 'home'
    : location.pathname;

  const device = window.innerWidth < 600 ? 'phone' : window.innerWidth < 1024 ? 'tablet' : 'desktop';
  let referrer = null;
  try {
    const r = document.referrer && new URL(document.referrer);
    if (r && r.host !== location.host) referrer = r.host.slice(0, 100);
  } catch (e) { /* no or odd referrer */ }

  /* ---------- saving to Supabase ---------- */

  function insert(table, row, opts) {
    if (!LIVE) {
      const why = CONFIGURED ? 'localhost: add ?live=1 to the address to send' : 'no Supabase settings in config.js';
      console.info('[Rocket] not sent (' + why + ') →', table, row);
      return Promise.resolve(false);
    }
    const headers = { apikey: cfg.supabaseKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
    // Older "anon" keys are JWTs and also go in the Authorization header.
    if (cfg.supabaseKey.startsWith('eyJ')) headers.Authorization = 'Bearer ' + cfg.supabaseKey;
    return fetch(cfg.supabaseUrl.replace(/\/+$/, '') + '/rest/v1/' + table, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(row),
      keepalive: !!(opts && opts.keepalive), // lets the request finish while the page is closing
    }).then((res) => {
      if (!res.ok) throw new Error(table + ' save failed (' + res.status + ')');
      return true;
    });
  }

  window.Rocket = { live: LIVE, page: page, insert: insert };

  /* ---------- events ---------- */

  insert('site_events', { kind: 'open', page: page, referrer: referrer, device: device }).catch((e) => console.warn(e));

  // Game cards on the home page carry data-game="…".
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-game]');
    if (!a) return;
    const sent = insert('site_events', { kind: 'click', page: page, target: a.dataset.game, device: device }, { keepalive: true })
      .catch((err) => console.warn(err));
    // A plain click: wait (at most 0.4s) for the event to be saved, then follow the link.
    // Ctrl/⌘-clicks open a new tab, so this page stays open and doesn't need to wait.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return;
    e.preventDefault();
    let gone = false;
    const go = () => { if (!gone) { gone = true; location.href = a.href; } };
    sent.then(go);
    setTimeout(go, 400);
  });

  /* ---------- message the developer ---------- */

  const css = `
.rp-msg-btn { flex: none; align-self: center; display: inline-grid; place-items: center; width: 38px; height: 38px; padding: 0;
  border-radius: 50%; border: 1px solid var(--line, #262b47); background: var(--panel, #161a2e);
  color: var(--muted, #8a90b2); cursor: pointer; transition: color .15s, border-color .15s; }
.rp-msg-btn:hover, .rp-msg-btn:focus-visible { color: var(--accent, #ffd23f); border-color: var(--accent, #ffd23f); outline: none; }
.rp-msg-btn svg { width: 18px; height: 18px; }
.rp-msg-btn.rp-fixed { position: fixed; top: 16px; right: 16px; z-index: 20; }
.rp-dialog { width: min(420px, calc(100vw - 32px)); padding: 22px; border-radius: 16px;
  border: 1px solid var(--line, #262b47); background: var(--panel, #161a2e); color: var(--text, #e8eaf6);
  font-family: var(--sans, 'Inter', system-ui, sans-serif); box-shadow: 0 20px 60px rgba(0,0,0,.5); }
.rp-dialog::backdrop { background: rgba(5, 6, 14, .7); }
.rp-dialog h2 { font-family: var(--pixel, 'Press Start 2P', monospace); font-size: 13px; line-height: 1.5; margin: 0 0 10px; color: var(--accent, #ffd23f); }
.rp-dialog p { margin: 0 0 12px; color: var(--muted, #8a90b2); font-size: 14px; line-height: 1.5; }
.rp-dialog textarea { width: 100%; box-sizing: border-box; resize: none; padding: 10px 12px; border-radius: 10px;
  border: 1px solid var(--line, #262b47); background: var(--bg2, #10132a); color: inherit; font: inherit; font-size: 16px; line-height: 1.4; }
.rp-dialog textarea:focus { outline: none; border-color: var(--accent2, #3ee0cf); }
.rp-row { display: flex; justify-content: space-between; gap: 10px; margin: 6px 0 14px; font-size: 13px; color: var(--muted, #8a90b2); min-height: 1.4em; }
.rp-row .rp-good { color: var(--accent2, #3ee0cf); }
.rp-row .rp-bad { color: #ff5d73; }
.rp-actions { display: flex; justify-content: flex-end; gap: 10px; }
.rp-actions button { font: 600 14px var(--sans, 'Inter', system-ui, sans-serif); padding: 9px 16px; border-radius: 10px; cursor: pointer;
  border: 1px solid var(--line, #262b47); background: transparent; color: var(--text, #e8eaf6); }
.rp-actions .rp-send { background: var(--accent, #ffd23f); border-color: var(--accent, #ffd23f); color: #1a1a1a; }
.rp-actions button:disabled { opacity: .45; cursor: not-allowed; }
`;

  function setUpMessages() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rp-msg-btn';
    btn.title = 'Message the developer';
    btn.setAttribute('aria-label', 'Message the developer');
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>';
    const hud = document.querySelector('.topbar .hud');
    if (hud) hud.append(btn);
    else { btn.classList.add('rp-fixed'); document.body.append(btn); }

    const dlg = document.createElement('dialog');
    dlg.className = 'rp-dialog';
    dlg.setAttribute('aria-labelledby', 'rp-title');
    dlg.innerHTML =
      '<h2 id="rp-title">Message the developer</h2>' +
      '<p>Found a bug or have an idea? Messages are anonymous and up to ' + MAX_MESSAGE + ' characters.</p>' +
      '<textarea rows="3" maxlength="' + MAX_MESSAGE + '" aria-label="Your message"></textarea>' +
      '<div class="rp-row"><span class="rp-status" role="status"></span><span class="rp-count">0 / ' + MAX_MESSAGE + '</span></div>' +
      '<div class="rp-actions"><button type="button" class="rp-close">Close</button><button type="button" class="rp-send" disabled>Send</button></div>';
    document.body.append(dlg);

    const text = dlg.querySelector('textarea');
    const count = dlg.querySelector('.rp-count');
    const status = dlg.querySelector('.rp-status');
    const send = dlg.querySelector('.rp-send');
    let busy = false;
    let coolUntil = 0;

    const setStatus = (msg, cls) => { status.textContent = msg; status.className = 'rp-status' + (cls ? ' ' + cls : ''); };
    const update = () => {
      const n = text.value.length;
      count.textContent = n + ' / ' + MAX_MESSAGE;
      send.disabled = busy || !text.value.trim() || n > MAX_MESSAGE || Date.now() < coolUntil || !CONFIGURED;
    };

    btn.addEventListener('click', () => {
      setStatus(CONFIGURED ? '' : 'Messages aren\'t set up on this copy of the site.');
      update();
      if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
      text.focus();
    });
    const close = () => { if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open'); };
    dlg.querySelector('.rp-close').addEventListener('click', close);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); }); // click outside the box
    text.addEventListener('input', () => { setStatus(''); update(); });
    text.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!send.disabled) send.click(); }
    });

    send.addEventListener('click', async () => {
      const message = text.value.trim();
      if (!message || message.length > MAX_MESSAGE || busy) return;
      busy = true;
      update();
      setStatus('Sending…');
      try {
        const sent = await insert('site_comments', { page: page, message: message });
        text.value = '';
        coolUntil = Date.now() + 15000; // one message every 15 seconds
        setTimeout(update, 15100);
        setStatus(sent ? 'Thanks! Your message was sent.' : 'Test mode: not sent (see the console).', 'rp-good');
      } catch (err) {
        console.warn(err);
        setStatus('Couldn\'t send it. Try again in a moment.', 'rp-bad');
      } finally {
        busy = false;
        update();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setUpMessages);
  else setUpMessages();
})();
