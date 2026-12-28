/* Keyboard and screen-reader support for the live app (spec UI-13). Loaded last.
   - a skip link to the main content (index.html), the page title per page
   - tab lists: one tab stop, arrow keys, Home and End move and choose (roving tabindex)
   - focus goes into a menu, popup or panel when it opens and back to its button when Esc closes it
   - messages (toasts) stay longer (10 s, warnings and errors 15 s), pause while focused, have a close button and are announced */
(function () {
  var L = function (de, en) { return RM.L(de, en); };

  /* ---------- skip link and page title ---------- */
  var skipTo = function () { var m = document.getElementById('main'); if (!m) return; m.setAttribute('tabindex', '-1'); m.focus(); try { m.scrollIntoView({ block: 'start' }); } catch (e) {} };
  document.addEventListener('click', function (e) { var s = e.target.closest && e.target.closest('#skiplink'); if (s) { e.preventDefault(); skipTo(); } });
  var title = function () {
    var sk = document.getElementById('skiplink'); if (sk) sk.textContent = L('Zum Inhalt springen', 'Skip to main content');
    var h1 = document.querySelector('#main h1'), name = document.getElementById('btoken') ? L('Anmelden', 'Sign in') : h1 ? h1.textContent.trim() : '';
    var t = (name ? name + ' · ' : '') + 'Recruiting-Engine'; if (document.title !== t) document.title = t;
  };

  /* ---------- tab lists ---------- */
  var tabsOf = function (list) { return Array.prototype.filter.call(list.children, function (c) { return c.tagName === 'BUTTON' || c.getAttribute('role') === 'tab'; }); };
  var fixTabs = function () {
    document.querySelectorAll('[role="tablist"]').forEach(function (list) {
      var tabs = tabsOf(list), sel = null;
      tabs.forEach(function (t) {
        if (t.getAttribute('role') !== 'tab') t.setAttribute('role', 'tab');
        if (!t.hasAttribute('aria-selected')) t.setAttribute('aria-selected', String(t.classList.contains('on')));
        if (t.getAttribute('aria-selected') === 'true' && !sel) sel = t;
      });
      sel = sel || tabs[0];
      tabs.forEach(function (t) { t.setAttribute('tabindex', t === sel ? '0' : '-1'); });
    });
  };
  // the same control after a redraw, found by its data-* attributes
  var keyOf = function (el) { var s = el.tagName.toLowerCase(); for (var k in el.dataset) s += '[data-' + k.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); }) + '="' + String(el.dataset[k]).replace(/"/g, '\\"') + '"]'; return s; };
  document.addEventListener('keydown', function (e) {
    var t = e.target; if (!t || !t.getAttribute || t.getAttribute('role') !== 'tab' || e.altKey || e.ctrlKey || e.metaKey) return;
    var list = t.closest('[role="tablist"]'); if (!list) return;
    var tabs = tabsOf(list).filter(function (x) { return !x.disabled && x.getAttribute('aria-disabled') !== 'true'; }), i = tabs.indexOf(t), n = tabs.length, j = -1;
    if (i < 0 || !n) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + n) % n;
    else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = n - 1;
    if (j < 0) return;
    e.preventDefault();
    var key = keyOf(tabs[j]); tabs[j].click();
    var again = document.querySelector(key) || tabs[j]; if (again && again.focus) again.focus();
  });

  /* ---------- focus into what opens, back to its button on Esc ---------- */
  var OPENS = { bell: '.bellp', fpop: '.pop .menu', regMenu: '.pop .menu', srcMenu: '.pop .menu', savedMenu: '.pop .menu', critMenu: '.pop .menu', open: '.drawer' };
  var FOCUSABLE = 'input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])';
  var opener = null;   // what opened the menu, popup or drawer on screen now
  Object.keys(OPENS).forEach(function (k) {
    var f = RM.ACT[k]; if (!f) return;
    RM.ACT[k] = function (el, e) {
      var sel = OPENS[k], before = !!document.querySelector(sel), key = el && el.tagName ? keyOf(el) : null;
      var r = f.apply(this, arguments);
      var box = document.querySelector(sel);
      if (box && !before) {
        opener = key;
        var first = box.querySelector(FOCUSABLE);
        if (first) first.focus(); else { box.setAttribute('tabindex', '-1'); box.focus(); }
      }
      return r;
    };
  });
  var BE = RM.BE, esc0 = BE.escape;
  BE.escape = function (e) {
    var open = Object.keys(OPENS).map(function (k) { return document.querySelector(OPENS[k]); }).filter(Boolean)[0];
    var key = opener, a = document.activeElement, inside = open && a && open.contains(a);
    esc0(e);
    if (open && !document.body.contains(open) && !document.querySelector('.pop .menu,.bellp,.drawer') && key && (inside || a === document.body || !a)) {
      var b = document.querySelector(key); if (b && b.focus) b.focus(); opener = null;
    }
  };

  /* ---------- messages ---------- */
  var KEEP = { ok: 10000, info: 10000, warn: 15000, bad: 15000 };
  RM.toast = function (tone, msg, a) {
    var box = document.getElementById('toasts'); if (!box) return;
    var el = document.createElement('div'); el.className = 'toast ' + (tone || '') + (a && a.view ? ' go' : '');
    if (tone === 'bad' || tone === 'warn') el.setAttribute('role', 'alert');
    var txt = document.createElement('span'); txt.className = 'tmsg'; txt.textContent = msg; el.appendChild(txt);
    var x = document.createElement('button'); x.type = 'button'; x.className = 'tclose'; x.setAttribute('aria-label', L('Meldung schließen', 'Close message')); x.textContent = '×'; el.appendChild(x);
    var timer = null, left = KEEP[tone] || 10000, since = 0;
    var go = function () { since = Date.now(); timer = setTimeout(function () { el.remove(); }, left); };
    var hold = function () { if (timer) { clearTimeout(timer); timer = null; left = Math.max(2000, left - (Date.now() - since)); } };
    el.addEventListener('focusin', hold);   // pauses while it has the keyboard focus; a pointer passing over it does not keep it (it would cover controls)
    el.addEventListener('focusout', function (ev) { if (!el.contains(ev.relatedTarget)) go(); });
    el.addEventListener('click', function (ev) { if (ev.target === x) { el.remove(); return; } if (a && a.view) { RM.S.view = a.view; RM.render(); } el.remove(); });
    box.insertBefore(el, box.firstChild); while (box.children.length > 4) box.lastChild.remove();
    go();
  };

  /* wide tables scroll inside their own area, so the page never scrolls sideways at 400 % zoom (UI-14); keyboard-scrollable when needed */
  var wrapTables = function () {
    document.querySelectorAll('#main table').forEach(function (t) {
      var p = t.parentElement; if (!p || p.classList.contains('tscroll')) return;
      var w = document.createElement('div'); w.className = 'tscroll'; p.insertBefore(w, t); w.appendChild(t);
    });
    document.querySelectorAll('#main .tscroll').forEach(function (w) {
      var wide = w.scrollWidth > w.clientWidth + 1;
      if (wide) { w.setAttribute('tabindex', '0'); w.setAttribute('role', 'region'); var cap = w.closest('.card'), hd = cap && cap.querySelector('h2,h3'); w.setAttribute('aria-label', (hd ? hd.textContent.trim() + ' – ' : '') + L('Tabelle, seitlich scrollbar', 'table, scrolls sideways')); }
      else { w.removeAttribute('tabindex'); w.removeAttribute('role'); w.removeAttribute('aria-label'); }
    });
  };
  window.addEventListener('resize', function () { if (RM.S) wrapTables(); });
  var ar = RM.afterRender; RM.afterRender = function () { if (ar) ar(); wrapTables(); fixTabs(); title(); };
  var rr = RM.render; RM.render = function () { var r = rr.apply(this, arguments); title(); return r; };   // the sign-in page draws without afterRender
  if (RM.S) { fixTabs(); title(); }
})();
