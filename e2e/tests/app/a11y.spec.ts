// Accessibility checks of the live app (spec UI-12..UI-14): names for every field and control, keyboard, contrast and zoom.
// Made-up data only. axe-core plus our own stricter checks (a placeholder alone is not a name).
import { test, expect, Page, APIRequestContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { OWNER, reset, call, aiOn } from '../backend/helpers';
import { VIEWS, seed, signIn, walk } from './a11yhelp';

// every visible field needs a name from a label, aria-label or aria-labelledby; a placeholder or a tooltip alone is not enough
const unnamedFields = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('input, select, textarea')).filter((el: any) => {
  if (['hidden', 'button', 'submit', 'reset', 'image'].includes(el.type) || !el.getClientRects().length) return false;
  if ((el.getAttribute('aria-label') || '').trim()) return false;
  const lb = el.getAttribute('aria-labelledby'); if (lb && lb.split(/\s+/).some((i: string) => (document.getElementById(i)?.textContent || '').trim())) return false;
  return !(el.labels && Array.from(el.labels).some((l: any) => (l.textContent || '').trim()));
}).map((el: any) => el.outerHTML.slice(0, 120)));

const NAME_RULES = ['label', 'select-name', 'aria-input-field-name', 'aria-toggle-field-name', 'button-name', 'link-name', 'input-button-name', 'image-alt', 'svg-img-alt', 'role-img-alt', 'frame-title', 'document-title'];

async function scanNames(page: Page, where: string, out: Set<string>) {
  for (const f of await unnamedFields(page)) out.add(`${where}: field without a name: ${f}`);
  const r = await new AxeBuilder({ page }).withRules(NAME_RULES).analyze();
  for (const v of r.violations) for (const n of v.nodes) out.add(`${where}: ${v.id} ${n.html.slice(0, 120)}`);
}

// one test per language, so a parallel run can share them out (scripts/parallel.sh); together they check German and English
for (const lang of ['de', 'en']) test(`UIA-1 every text field, list, date field and control has a name on every page, with panels, menus and forms open [${lang}]; a placeholder alone does not count (fix 19) @p1`, async ({ page, request }) => {
  test.setTimeout(300000);
  await seed(request);
  const out = new Set<string>();
  // the sign-in page (once, in the German part)
  if (lang === 'de') { await page.goto('/app/'); await expect(page.locator('#btoken')).toBeVisible(); await scanNames(page, 'sign-in', out); }
  {
    await signIn(page, lang);
    for (const v of VIEWS) {
      await page.locator(`nav [data-v="${v}"]`).click(); await page.waitForLoadState('networkidle');
      await walk(page, `${lang}/${v}`, (w) => scanNames(page, w, out));
    }
    await page.locator('[data-a="toggleSide"]').first().click(); await scanNames(page, `${lang}/side panel`, out); await page.keyboard.press('Escape');
    await page.locator('[data-a="bell"]').first().click(); await scanNames(page, `${lang}/alerts`, out); await page.keyboard.press('Escape');
  }
  expect([...out]).toEqual([]);
});

// a button or link that shows only a symbol or emoji (bell, undo, pencil, sort arrows, ×, ★, ✓, ‹ ›) needs a real name, not a title
const symbolOnly = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('button, a[href], [role="button"], [role="tab"]')).filter((el: any) => {
  if (!el.getClientRects().length) return false;
  const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (/\p{L}{2,}|\d{2}/u.test(txt)) return false;                             // has a word, or a date or number
  if ((el.getAttribute('aria-label') || '').trim()) return false;
  const lb = el.getAttribute('aria-labelledby'); if (lb && lb.split(/\s+/).some((i: string) => (document.getElementById(i)?.textContent || '').trim())) return false;
  if (Array.from(el.querySelectorAll('.sr, img[alt]')).some((s: any) => (s.textContent || s.alt || '').trim())) return false;
  return true;
}).map((el: any) => el.outerHTML.slice(0, 140)));

test('UIA-2 buttons and links that show only a symbol or emoji have a name of their own on every page, panels and menus open (fix 21) @p1', async ({ page, request }) => {
  test.setTimeout(300000);
  await seed(request);
  const out = new Set<string>();
  for (const lang of ['de', 'en']) {
    await signIn(page, lang);
    const scan = async (w: string) => { for (const b of await symbolOnly(page)) out.add(`${w}: ${b}`); };
    await scan(`${lang}/header`);
    for (const v of VIEWS) { await page.locator(`nav [data-v="${v}"]`).click(); await page.waitForLoadState('networkidle'); await walk(page, `${lang}/${v}`, scan); }
    await page.locator('[data-a="bell"]').first().click(); await scan(`${lang}/alerts`); await page.keyboard.press('Escape');
  }
  expect([...out]).toEqual([]);
});

const focused = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? a.outerHTML.slice(0, 100) : ''; });
// presses Tab until the control has the focus; fails if it cannot be reached by Tab
async function tabTo(page: Page, loc: ReturnType<Page['locator']>, max = 400) {
  for (let i = 0; i < max; i++) {
    if (await loc.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('not reached by Tab: ' + loc.toString() + ' (focus on ' + await focused(page) + ')');
}

// moves along the page's tabs with the arrow keys until the wanted control is on screen
async function arrowToTab(page: Page, want: (p: Page) => ReturnType<Page['locator']>) {
  if (await want(page).first().isVisible()) return;
  await tabTo(page, page.locator('#main .vtabs [role="tab"][tabindex="0"]').first());
  const n = await page.locator('#main .vtabs [role="tab"]').count();
  for (let i = 0; i < n; i++) { await page.keyboard.press('ArrowRight'); if (await want(page).first().isVisible()) return; }
  throw new Error('no tab shows ' + want(page).toString());
}

test('UIA-3 keyboard: skip link, a title per page, tabs with arrow keys, alerts, number tiles, people in Search and Pipeline, example chips; focus into menus and back on Esc; messages stay, can be closed and are announced; 24 px filter x (fix 21) @p1', async ({ page, request }) => {
  test.setTimeout(180000);
  await seed(request);
  await page.goto('/app/'); await expect(page.locator('#btoken')).toBeVisible();
  await expect(page).toHaveTitle(/^Anmelden · /);
  await signIn(page, 'de');
  // skip link: the first Tab stop, Enter moves the focus to the main content
  await page.reload(); await expect(page.locator('nav.nav')).toBeVisible();                                     // a fresh page: Tab starts at the top
  await page.keyboard.press('Tab'); await expect(page.locator('#skiplink')).toBeFocused(); await expect(page.locator('#skiplink')).toBeVisible();
  await expect(page.locator('#skiplink')).toHaveText('Zum Inhalt springen');
  await page.keyboard.press('Enter'); await expect(page.locator('#main')).toBeFocused();
  // a title per page
  for (const v of ['replies', 'settings', 'overview']) { await page.locator(`nav [data-v="${v}"]`).click(); await expect(page).toHaveTitle(new RegExp('^' + (await page.locator('#main h1').first().textContent())!.trim().replace(/[&()]/g, '.') + ' · Recruiting-Engine$')); }
  // number tiles on the overview are buttons
  const tile = page.locator('#main button.kpi[data-a="nav"]').first(); await expect(tile).toBeVisible();
  const to = await tile.getAttribute('data-v'); await tile.focus(); await page.keyboard.press('Enter'); await expect(page.locator(`nav [data-v="${to}"]`)).toHaveAttribute('aria-current', 'page');
  // tabs: one Tab stop, arrows move and choose, Home and End
  await page.locator('nav [data-v="settings"]').click();
  const vt = page.locator('.vtabs[role="tablist"] [role="tab"]');
  const n = await vt.count(); expect(n).toBeGreaterThan(2);
  await expect(page.locator('.vtabs [role="tab"][tabindex="0"]')).toHaveCount(1);
  await vt.first().click(); await vt.first().focus();
  await page.keyboard.press('ArrowRight'); await expect(vt.nth(1)).toBeFocused(); await expect(vt.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End'); await expect(vt.nth(n - 1)).toBeFocused(); await expect(vt.nth(n - 1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight'); await expect(vt.first()).toBeFocused();
  await page.keyboard.press('ArrowLeft'); await expect(vt.nth(n - 1)).toBeFocused();
  await page.keyboard.press('Home'); await expect(vt.first()).toHaveAttribute('aria-selected', 'true');
  // the side panel tabs too
  const st = page.locator('#sidepanel [role="tab"]');
  if (!(await st.count())) await page.locator('header [data-a="toggleSide"]').click();
  await st.first().click(); await st.first().focus(); await page.keyboard.press('ArrowRight'); await expect(st.nth(1)).toBeFocused(); await expect(st.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  // Search: tabs have role tab, example chips and people are buttons, the person opens by keyboard, Esc gives the focus back
  await page.locator('nav [data-v="search"]').click(); await page.waitForLoadState('networkidle');
  await expect(page.locator('.seg[role="tablist"] > *:not([role="tab"])')).toHaveCount(0);
  // the simulated Search and Pipeline pages show the browser's example people; start from an empty search so the pool, the filters and the examples show
  await page.evaluate(() => { const R = (window as any).RM; R.S.ui.q = ''; R.S.ui.sel = null; R.render(); });
  const person = page.locator('#candlist button.nm[data-a="open"]').first();
  await expect(person).toBeVisible();
  await person.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('.drawer')).toBeVisible(); expect(await page.evaluate(() => !!document.activeElement?.closest('.drawer'))).toBe(true);   // focus inside
  await page.keyboard.press('Escape'); await expect(page.locator('.drawer')).toHaveCount(0); await expect(page.locator('#candlist button.nm[data-a="open"]').first()).toBeFocused();
  // a filter menu: focus inside when it opens, back on its button with Esc; the x on a filter chip is at least 24 px
  const fp = page.locator('#main [data-a="fpop"][aria-expanded="false"]').first();
  await expect(fp).toBeVisible();
  const k = await fp.getAttribute('data-k'); await fp.focus(); await page.keyboard.press('Enter');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.pop .menu'))).toBe(true);
  await page.keyboard.press('Escape'); await expect(page.locator('.pop .menu')).toHaveCount(0); await expect(page.locator(`#main [data-a="fpop"][data-k="${k}"]`)).toBeFocused();
  // an example search by Enter (last: it fills the search box)
  const ex = page.locator('#main button.chip[data-a="ex"]').first();
  await expect(ex).toBeVisible(); const exq = await ex.getAttribute('data-q');
  await ex.focus(); await page.keyboard.press('Enter'); await expect(page.locator('#q')).toHaveValue(exq!);
  // the example sets filters: each filter chip's x is at least 24 px
  await expect(page.locator('[data-a="chipRm"]:visible').first()).toBeVisible();
  const xs = await page.locator('[data-a="chipRm"]:visible').all(); expect(xs.length).toBeGreaterThan(0);
  for (const x of xs) { const b = (await x.boundingBox())!; expect(b.width).toBeGreaterThanOrEqual(24); expect(b.height).toBeGreaterThanOrEqual(24); }
  // Pipeline: people are buttons
  await page.locator('nav [data-v="pipeline"]').click();
  const ps = page.locator('#main button[data-a="pipeSel"]');
  await expect(ps.first()).toBeVisible();
  const id = await ps.first().getAttribute('data-id'); await ps.first().focus(); await page.keyboard.press('Enter');
  await expect(page.locator(`#main button[data-a="pipeSel"][data-id="${id}"]`)).toHaveAttribute('aria-current', 'true');
  // alerts: open by keyboard, the focus goes into the list, an alert opens with Enter; Esc gives the focus back to the bell
  const bell = page.locator('header [data-a="bell"]');
  await bell.focus(); await page.keyboard.press('Enter'); await expect(page.locator('.bellp')).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement?.closest('.bellp'))).toBe(true);
  await page.keyboard.press('Escape'); await expect(page.locator('.bellp')).toHaveCount(0); await expect(bell).toBeFocused();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => { const R = (window as any).RM; R.S.alerts.unshift({ id: 'kb1', de: 'Testhinweis Tastatur', en: 'Keyboard test alert', t: new Date().toISOString(), view: 'replies', read: false }); R.render(); });
  await bell.focus(); await page.keyboard.press('Enter');
  const al = page.locator('.bellp button.it[data-id="kb1"]'); await expect(al).toBeVisible(); await expect(al).toContainText('Ungelesen');
  await al.focus(); await page.keyboard.press('Enter'); await expect(page.locator('nav [data-v="replies"]')).toHaveAttribute('aria-current', 'page');
  // messages: in a live region, errors as alerts, stay longer than 5 s, pause while focused, a close button of 24 px
  await expect(page.locator('#toasts')).toHaveAttribute('aria-live', 'polite');
  await page.evaluate(() => { (window as any).RM.toast('bad', 'Testfehler Tastatur'); (window as any).RM.toast('ok', 'Testmeldung Tastatur'); });
  const bad = page.locator('.toast', { hasText: 'Testfehler Tastatur' });
  await expect(bad).toHaveAttribute('role', 'alert');
  await page.waitForTimeout(6000); await expect(bad).toBeVisible(); await expect(page.locator('.toast', { hasText: 'Testmeldung Tastatur' })).toBeVisible();
  // while messages show, a click beside them, in their area, and on their text reaches the page below (only the x and a message with a link take clicks)
  const hit = await page.evaluate(() => { const r = document.getElementById('toasts')!.getBoundingClientRect(), t = document.querySelector('.toast .tmsg')!.getBoundingClientRect();
    return [[r.left + 4, r.bottom - 2], [t.left + 4, t.top + 4]].map(([x, y]) => !document.elementFromPoint(x, y)?.closest('#toasts')); });
  expect(hit).toEqual([true, true]);
  const close = bad.locator('button.tclose'); await expect(close).toHaveAttribute('aria-label', 'Meldung schließen');
  const cb = (await close.boundingBox())!; expect(cb.width).toBeGreaterThanOrEqual(24); expect(cb.height).toBeGreaterThanOrEqual(24);
  await close.focus(); await page.keyboard.press('Enter'); await expect(bad).toHaveCount(0);
});

test('UIA-4 the main steps by keyboard only: sign in, open Replies, filter, correct details, accept, undo the accept, discard a draft, change a setting (fix 21) @p1', async ({ page, request }) => {
  test.setTimeout(480000);
  await reset(request); await aiOn(request);
  const c = (await call(request, 'POST', '/api/candidates', { name: 'Testperson Tastatur', prof: 'mfa', email: 'tastatur@mail.example', source: 'manual' })).json;
  const mid = (await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, {})).json.message_id;
  const id = (await call(request, 'POST', '/api/applications/inbound', { channel: 'email', text: 'Ich bewerbe mich als MFA in Neuss. Lebenslauf und Zeugnisse anbei.', from_name: 'Testbewerberin Tippfehlr', from_email: 'tasten@mail.example', from_mobile: '0171 5550191' })).json.id;
  // sign in
  await page.goto('/app/'); await expect(page.locator('#btoken')).toBeVisible();
  await tabTo(page, page.locator('#btoken')); await page.keyboard.type(OWNER); await page.keyboard.press('Enter');
  await expect(page.locator('nav.nav')).toBeVisible(); await page.waitForLoadState('networkidle');
  // open Replies
  await tabTo(page, page.locator('nav [data-v="replies"]')); await page.keyboard.press('Enter');
  await expect(page.locator('nav [data-v="replies"]')).toHaveAttribute('aria-current', 'page'); await page.waitForLoadState('networkidle');
  const row = page.locator(`#applications tr[data-app="${id}"]`); await expect(row).toBeVisible();
  // filter: open the status box, switch one status off and on again with Space, close with Esc
  const sum = page.locator('#af-st-sum'); await tabTo(page, sum); await page.keyboard.press('Enter');
  const box = page.locator('#af-st input[type="checkbox"]').first(); await tabTo(page, box, 20);
  await page.keyboard.press('Space'); await expect(box).not.toBeChecked();
  await page.keyboard.press('Space'); await expect(box).toBeChecked();
  await page.keyboard.press('Escape'); await expect(sum).toBeFocused();
  // correct the name
  await tabTo(page, row.locator('[data-a="bAppEdit"]')); await page.keyboard.press('Enter');
  const nm = page.locator(`#bf-name-${id}`); await expect(nm).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('Testbewerberin Tippfehler');
  await tabTo(page, page.locator('[data-a="bAppFixSave"]'), 30); await page.keyboard.press('Enter');
  await expect(row).toContainText('Testbewerberin Tippfehler');
  // accept
  await tabTo(page, row.locator('[data-a="bAppAccept"]')); await page.keyboard.press('Enter');
  const sure = page.locator('[data-a="bAppAcceptSure"]');
  if (await sure.count()) { await expect(sure).toBeFocused(); await page.keyboard.press('Enter'); }
  await expect(page.locator(`#applications tr[data-app="${id}"]`)).toHaveCount(0);
  // undo the accept
  const acc = page.locator('#apps-acc'); await tabTo(page, acc.locator('summary')); await page.keyboard.press('Enter');
  await tabTo(page, acc.locator(`[data-a="bUndoAcc"][data-id="${id}"]`)); await page.keyboard.press('Enter');
  await expect(page.locator(`[data-undo-ask="${id}"] [data-a="bUndoAccSure"]`)).toBeFocused(); await page.keyboard.press('Enter');
  await expect(page.locator(`#applications tr[data-app="${id}"]`)).toBeVisible();
  // discard a draft
  await tabTo(page, page.locator('nav [data-v="contact"]')); await page.keyboard.press('Enter'); await page.waitForLoadState('networkidle');
  await arrowToTab(page, (p) => p.locator('#approval [data-a="bDiscard"]'));
  await tabTo(page, page.locator(`#approval [data-a="bDiscard"][data-id="${mid}"]`)); await page.keyboard.press('Enter');
  await expect(page.locator(`[data-disc-ask="${mid}"] [data-a="bDiscardSure"]`)).toBeFocused(); await page.keyboard.press('Enter');
  await expect.poll(async () => ((await call(request, 'GET', '/api/messages')).json as any[]).find((m) => m.id === mid).state).toBe('discarded');
  // change a setting: switch the AI off with Space
  await tabTo(page, page.locator('nav [data-v="settings"]')); await page.keyboard.press('Enter'); await page.waitForLoadState('networkidle');
  const ai = page.locator('#ai-on'); await arrowToTab(page, () => ai);
  await expect(ai).toBeChecked(); await tabTo(page, ai); await page.keyboard.press('Space');
  await expect.poll(async () => (await call(request, 'GET', '/api/ai')).json.on).toBe(false);
});

// every page and page tab, in one theme: what axe's colour-contrast rule finds
async function contrastProblems(page: Page, where: string, out: Set<string>) {
  for (const v of VIEWS) {
    await page.locator(`nav [data-v="${v}"]`).click(); await page.waitForLoadState('networkidle');
    const tabs = await page.locator('#main .vtabs [role="tab"]').count();
    for (let i = 0; i < Math.max(tabs, 1); i++) {
      if (tabs) { await page.locator('#main .vtabs [role="tab"]').nth(i).click(); await page.waitForLoadState('networkidle'); }
      const r = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      for (const vi of r.violations) for (const n of vi.nodes) { const d: any = (n.any[0] || {}).data || {}; out.add(`${where}: ${d.fgColor} on ${d.bgColor} = ${d.contrastRatio} (${v}${tabs ? '/' + i : ''} ${n.target.join(' ').slice(0, 60)})`); }
    }
  }
}

// one test per theme, so a parallel run can share them out (scripts/parallel.sh); together they check every page and tab in all
// 8 themes and in high contrast light and dark. Each part also checks that this list still matches the app's themes.
const THEMES = ['light', 'paper', 'mint', 'sky', 'dark', 'midnight', 'graphite', 'forest'];
for (const part of [...THEMES, 'hc-light', 'hc-dark']) test(`UIA-5 text contrast at least 4.5:1 (3:1 for large text) on every page and tab [${part}] (fix 20) @p1`, async ({ page, request }) => {
  test.setTimeout(300000);
  await seed(request); await signIn(page, 'de');
  expect(await page.evaluate(() => (window as any).RM.THEMES.map((t: any) => t[0]))).toEqual(THEMES);
  const hc = part.startsWith('hc-'), th = hc ? part.slice(3) : part;
  await page.evaluate(([x, c]) => { const R = (window as any).RM; R.S.contrast = c ? 'on' : 'off'; R.S.theme = x; R.render(); }, [th, hc] as [string, boolean]);
  if (hc) await expect(page.locator('html')).toHaveAttribute('data-hc', ''); else await expect(page.locator('html')).not.toHaveAttribute('data-hc', '');
  const out = new Set<string>(); await contrastProblems(page, part, out);
  expect([...out]).toEqual([]);
});

test('UIA-6 light/dark Automatic follows the browser live, the header button and a picked theme are own choices, an old stored "light" counts as not chosen, other stored themes stay; high contrast Automatic/On/Off; the sign-in page follows without a flash (fix 20) @p1', async ({ page, request }) => {
  test.setTimeout(180000);
  await seed(request);
  const KEY = 'rm.app.state.v1';
  // the theme at the moment the page's own scripts start drawing (before RM.init): no flash of the wrong theme
  await page.addInitScript(() => { document.addEventListener('readystatechange', () => { if (document.readyState === 'interactive') (window as any).__early = document.documentElement.dataset.theme; }); });
  const early = () => page.evaluate(() => (window as any).__early);
  const theme = () => page.locator('html').getAttribute('data-theme');
  // sign-in page, nothing stored: follows the browser
  await page.emulateMedia({ colorScheme: 'dark' }); await page.goto('/app/'); await expect(page.locator('#btoken')).toBeVisible();
  expect(await early()).toBe('dark'); expect(await theme()).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' }); await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');   // live, no reload
  // an old stored 'light' (the old default) counts as not chosen: Automatic
  await page.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k) || '{}'); s.theme = 'light'; delete s.themePref; delete s.contrast; localStorage.setItem(k, JSON.stringify(s)); }, KEY);
  await page.emulateMedia({ colorScheme: 'dark' }); await page.reload(); await expect(page.locator('#btoken')).toBeVisible();
  expect(await early()).toBe('dark'); expect(await theme()).toBe('dark');
  // another stored theme is kept
  await page.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k) || '{}'); s.theme = 'paper'; s.themeLight = 'light'; delete s.themePref; localStorage.setItem(k, JSON.stringify(s)); }, KEY);
  await page.reload(); await expect(page.locator('#btoken')).toBeVisible(); expect(await early()).toBe('paper'); expect(await theme()).toBe('paper');
  // signed in: the setting, in German; Automatic again; the chosen dark theme is used in dark
  await page.evaluate(() => localStorage.setItem('praxis.token', 'owner-token')); await page.reload(); await expect(page.locator('nav.nav')).toBeVisible();
  await page.locator('[data-a="lang"][data-l="de"]').click();
  await page.goto('/app/#/settings'); await page.reload(); await expect(page.locator('nav.nav')).toBeVisible();
  const pref = (v: string) => page.locator(`input[data-c="themePref"][value="${v}"]`);
  const ctr = (v: string) => page.locator(`input[data-c="contrast"][value="${v}"]`);
  if (!(await pref('auto').isVisible())) { for (const t of await page.locator('#main .vtabs [role="tab"]').all()) { await t.click(); if (await pref('auto').isVisible()) break; } }
  await expect(page.locator('fieldset.optset legend', { hasText: 'Hell oder dunkel' })).toBeVisible(); await expect(page.locator('fieldset.optset legend', { hasText: 'Hoher Kontrast' })).toBeVisible();
  await expect(pref('light')).toBeChecked();
  await pref('auto').check(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('[data-a="setTheme"][data-id="midnight"]').click(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight'); await expect(pref('auto')).toBeChecked();   // the dark one on screen: still Automatic
  await page.emulateMedia({ colorScheme: 'light' }); await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
  await page.emulateMedia({ colorScheme: 'dark' }); await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight');
  // the header button is an own choice: the browser no longer decides
  await page.locator('header [data-a="theme"]').click(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper'); await expect(pref('light')).toBeChecked();
  await page.emulateMedia({ colorScheme: 'light' }); await page.emulateMedia({ colorScheme: 'dark' }); await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
  await page.reload(); await expect(page.locator('nav.nav')).toBeVisible(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');   // kept in this browser
  // high contrast: Automatic follows forced colours, On and Off are own choices, kept
  await expect(ctr('auto')).toBeChecked(); await expect(page.locator('html')).not.toHaveAttribute('data-hc', '');
  await page.emulateMedia({ forcedColors: 'active' }); await expect(page.locator('html')).toHaveAttribute('data-hc', '');
  await page.emulateMedia({ forcedColors: 'none' }); await expect(page.locator('html')).not.toHaveAttribute('data-hc', '');
  await ctr('on').check(); await expect(page.locator('html')).toHaveAttribute('data-hc', '');
  const panel = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--line').trim()); expect(panel).toBe('#000');   // clear borders
  await page.reload(); await expect(page.locator('nav.nav')).toBeVisible(); await expect(page.locator('html')).toHaveAttribute('data-hc', '');
  expect(await early()).toBe('paper');
  await ctr('off').check(); await page.emulateMedia({ forcedColors: 'active' }); await expect(page.locator('html')).not.toHaveAttribute('data-hc', '');
  await page.emulateMedia({ forcedColors: 'none' });
  // in high contrast the logo, the G and the warning mark stay visible
  await ctr('on').check(); await page.locator('nav [data-v="replies"]').click(); await page.waitForLoadState('networkidle');
  for (const sel of ['#applications .missmark svg', '#applications .gsearch svg']) { const b = await page.locator(sel).first().boundingBox(); expect(b && b.width > 8 && b.height > 8, sel).toBe(true); }
  const mm = await page.locator('#applications .missmark').first().evaluate((el) => getComputedStyle(el).color); expect(mm).toBe('rgb(0, 0, 0)');
});

// a page is usable at 200 % and 400 % zoom of a 1280 px window (640 and 320 CSS px): no sideways page scroll, nothing outside the
// window, except wide tables inside their own scroll area
const overflow = (page: Page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth, bad: string[] = [];
  if (document.documentElement.scrollWidth > W + 1) bad.push(`page scrolls sideways: ${document.documentElement.scrollWidth} > ${W}`);
  const LAYOUT = (n: Element) => n.id === 'main' || n.id === 'app' || n.classList.contains('body') || n.classList.contains('app');   // the page's own frames do not count as a table's scroll area
  for (const n of Array.from(document.querySelectorAll('#main, #app, .body')) as HTMLElement[]) if (n.scrollWidth > n.clientWidth + 1) bad.push(`${n.id || n.className} scrolls sideways: ${n.scrollWidth} > ${n.clientWidth}`);
  const scrolls = (el: Element | null) => { for (let n = el; n && n !== document.body; n = n.parentElement) { if (LAYOUT(n)) return false; const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  for (const el of Array.from(document.querySelectorAll('#app *'))) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el); if (cs.position === 'fixed' || cs.visibility === 'hidden') continue;
    const box = (el.closest('#main') || document.documentElement).getBoundingClientRect(), R = Math.min(W, box.right);
    if ((r.right > R + 1 || r.left < -1) && !scrolls(el.parentElement) && !el.closest('.sr,.skip,[aria-hidden="true"]')) bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${(el.className || '').toString().split(' ')[0]} ${Math.round(r.left)}..${Math.round(r.right)} > ${Math.round(R)}`);
  }
  return bad.slice(0, 8);
});

test('UIA-7 zoom: every page and tab at 200 % and 400 % (640 and 320 CSS px wide) has no sideways page scroll and nothing outside the window, except wide tables in their own scroll area; the Replies row with all its buttons (fix 20) @p1', async ({ page, request }) => {
  test.setTimeout(900000);
  await seed(request);
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als Ärztin.', from_name: 'Testbewerberin Mitsehrlangemnachnamen-Doppelname', from_email: 'eine.sehr.lange.adresse.zum.testen@mail.example' });
  await signIn(page, 'de');
  const out = new Set<string>();
  for (const [w, h] of [[640, 400], [320, 256]]) {
    await page.setViewportSize({ width: w, height: h });
    if (await page.locator('#sidepanel').isVisible()) { await page.locator('header [data-a="toggleSide"]').click(); await expect(page.locator('#sidepanel')).toHaveCount(0); }   // on a narrow window the side panel lies over the page; a person closes it first
    for (const v of VIEWS) {
      await page.locator(`nav [data-v="${v}"]`).click(); await page.waitForLoadState('networkidle');
      const tabs = await page.locator('#main .vtabs [role="tab"]').count();
      for (let i = 0; i < Math.max(tabs, 1); i++) {
        if (tabs) { await page.locator('#main .vtabs [role="tab"]').nth(i).click(); await page.waitForLoadState('networkidle'); }
        for (const b of await overflow(page)) out.add(`${w}px ${v}${tabs ? '/' + i : ''}: ${b}`);
      }
    }
  }
  expect([...out]).toEqual([]);
});
