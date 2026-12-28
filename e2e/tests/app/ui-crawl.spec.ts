// The click crawl (spec UI-10): every live page and its tabs, every visible enabled control, on made-up data; each click must do
// something visible (or be on the QUIET list with a reason), with no page error, no console error and no unexpected failed request.
// Sending and deleting run only against the test stack's simulators. UIU-7 then checks that every action seen on a live page (records of all instances of the run) is
// clicked here, named in a spec file or listed in features.ts with a reason. Run UIU-6 and UIU-7 together.
import { test, expect, Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { reset } from '../backend/helpers';
import { seed } from './uihelp';
import { QUIET, EXPECTED_FAIL, NOT_COVERED } from './features';

test.describe.configure({ mode: 'default' });   // one worker: the tests run in order; a failing page does not skip the others
const INSIDE = new Set(['web', 'app', 'sim', 'greenmail', 'localhost', '127.0.0.1']);
const CLICKED = new Set<string>(), SEEN = new Set<string>(), PROBLEMS: string[] = [];
const VIEWS = ['overview', 'search', 'roles', 'contact', 'replies', 'pipeline', 'decisions', 'metrics', 'usage', 'contracts', 'ads', 'settings'];

// the controls on the page: one per action name and tab (the first visible, enabled one), with a selector to find it again
const controls = (page: Page) => page.evaluate(() => {
  const out: any[] = [], seen = new Set<string>(), all: string[] = [];
  const els = [...document.querySelectorAll('#app [data-a], #app [data-c], #app a[href]')] as HTMLElement[];
  for (const e of els) {
    const act = e.dataset.a ? 'a:' + e.dataset.a : e.dataset.c ? 'c:' + e.dataset.c : e.classList.contains('brandlink') ? 'a:brand' : 'href:' + (e.getAttribute('href') || '').replace(/[?#].*$/, '').replace(/\d+/g, 'N');
    all.push(act);
    const vis = e.offsetParent !== null || getComputedStyle(e).position === 'fixed';
    if (!vis || (e as any).disabled || seen.has(act) || e.closest('[aria-hidden="true"]')) continue;
    seen.add(act);
    let sel = e.tagName.toLowerCase();
    for (const k of Object.keys(e.dataset)) sel += `[data-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${CSS.escape(e.dataset[k]!)}"]`;
    if (!e.dataset.a && !e.dataset.c) sel += e.classList.contains('brandlink') ? '.brandlink' : `[href="${CSS.escape(e.getAttribute('href') || '')}"]`;
    out.push({ act, sel, tag: e.tagName, type: (e as HTMLInputElement).type || '', label: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40) });
  }
  return { out, all };
});
// CRAWL_PROFILE=1 prints how much of each page's crawl the page comparison takes (task 34, item 7)
const PROF = { snap: 0, n: 0 };
const snapshot = async (page: Page) => { const t = Date.now(); const s = await snap(page); PROF.snap += Date.now() - t; PROF.n++; return s; };
const snap = (page: Page) => page.evaluate(() => {
  const app = document.getElementById('app')!.cloneNode(true) as HTMLElement;
  app.querySelectorAll('header .nowrap, #tipbox').forEach((x) => x.remove());   // the clock ticks by itself
  const vals = [...document.querySelectorAll('#app input, #app select, #app textarea')].map((e: any) => e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value).join('|');   // a changed choice shows in its control
  return JSON.stringify([app.innerHTML.length, app.innerHTML.slice(0, 20000), vals, location.hash, document.getElementById('toasts')?.textContent, (document.activeElement as HTMLElement)?.outerHTML?.slice(0, 80)]);
});

async function crawl(page: Page, request: any, view: string) {
  test.setTimeout(900_000);
  await page.context().route((u: URL) => /^https?:$/.test(u.protocol) && !INSIDE.has(u.hostname), (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }));
  await reset(request); await seed(request);
  // every load starts from the same browser state: signed in, nothing kept from the click before
  await page.addInitScript(() => { const keep = new Set(['praxis.token']); Object.keys(localStorage).forEach((k) => { if (!keep.has(k)) localStorage.removeItem(k); }); localStorage.setItem('praxis.token', 'owner-token'); });
  const errs: string[] = [], failed: string[] = []; let popups = 0, dialogs = 0;
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) failed.push(r.status() + ' ' + r.request().method() + ' ' + r.url().replace(/^https?:\/\/[^/]+/, '').replace(/\d+/g, 'N')); });
  page.on('dialog', (d) => { dialogs++; d.dismiss(); });
  page.context().on('page', (p) => { popups++; p.close().catch(() => {}); });
  page.on('filechooser', () => { dialogs++; });
  const judge = async (where: string, c: any, before: string, p0: number, d0: number) => {
    let changed = false;
    for (let i = 0; i < 15 && !changed; i++) { await page.waitForTimeout(100); changed = popups > p0 || dialogs > d0 || (await snapshot(page)) !== before; }
    await page.waitForLoadState('networkidle').catch(() => {});
    (await controls(page)).all.forEach((a) => SEEN.add(a));
    const name = c.act.replace(/^[ac]:/, '');
    if (!changed && !QUIET[name]) PROBLEMS.push(`${where} ${c.act} (${c.label}): no visible effect`);
    if (errs.length) PROBLEMS.push(`${where} ${c.act} (${c.label}): ${errs.join(' | ')}`);
    const bad = failed.filter((f) => !EXPECTED_FAIL[name]);
    if (bad.length) PROBLEMS.push(`${where} ${c.act} (${c.label}): failed request ${bad.join(', ')}`);
  };
  const load = async (hash: string) => { await page.goto('about:blank'); await page.goto('/app/' + hash); await expect(page.locator('nav.nav')).toBeVisible(); await page.waitForLoadState('networkidle'); };
  await load('#/' + view);
  const tabs = await page.evaluate((v) => [...document.querySelectorAll(`[data-a="vtab"][data-view="${v}"]`)].map((e) => (e as HTMLElement).dataset.k), view);
  for (const t of (tabs.length ? tabs : [''])) {
    const hash = '#/' + view + (t ? '/' + t : '');
    await load(hash);
    const { out } = await controls(page);
    const initial = new Set(out.map((x: any) => x.act));
    for (const c of out) {
      await load(hash);
      const loc = page.locator(c.sel).first();
      if (!(await loc.count()) || !(await loc.isVisible()) || !(await loc.isEnabled())) continue;   // gone (data changed by an earlier click)
      errs.length = 0; failed.length = 0; const p0 = popups, d0 = dialogs;
      const before = await snapshot(page);
      try {
        if (c.tag === 'SELECT') { const opts = await loc.locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)); const cur = await loc.inputValue(); const nx = opts.find((v) => v !== cur); if (nx === undefined) continue; await loc.selectOption(nx); }
        else if (c.type === 'file') { await loc.setInputFiles({ name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }); }
        else await loc.click({ timeout: 3000 }).catch(async (e) => { if (!/intercepts/.test(e.message)) throw e; await loc.click({ timeout: 3000, position: { x: 4, y: 4 } }); });   // a backdrop: a person clicks its visible edge
      } catch (e: any) { PROBLEMS.push(`${hash} ${c.act} (${c.label}): could not be used: ${(e.message.split('\n').find((l: string) => /intercepts|outside|not stable|detached/.test(l)) || e.message.split('\n')[0]).trim().slice(0, 160)}`); continue; }
      CLICKED.add(c.act);
      await judge(hash, c, before, p0, d0);
      // one level deeper: controls this click revealed (a menu, a form, a question) that the crawl has not used yet, on the same page
      const now = (await controls(page)).out.filter((x) => !initial.has(x.act) && !CLICKED.has(x.act)).slice(0, 12);
      for (const n of now) {
        const l2 = page.locator(n.sel).first();
        if (!(await l2.count()) || !(await l2.isVisible()) || !(await l2.isEnabled())) continue;
        errs.length = 0; failed.length = 0; const q0 = popups, e0 = dialogs, b2 = await snapshot(page);
        try { if (n.tag === 'SELECT') { const o = await l2.locator('option').evaluateAll((x) => x.map((y) => (y as HTMLOptionElement).value)); const cur = await l2.inputValue(); const nx = o.find((v) => v !== cur); if (nx === undefined) continue; await l2.selectOption(nx); } else await l2.click({ timeout: 3000 }).catch(async (e) => { if (!/intercepts/.test(e.message)) throw e; await l2.click({ timeout: 3000, position: { x: 4, y: 4 } }); }); }
        catch (e: any) { PROBLEMS.push(`${hash} ${c.act} → ${n.act} (${n.label}): could not be used: ${e.message.split('\n')[0].slice(0, 160)}`); continue; }
        CLICKED.add(n.act);
        await judge(hash + ' after ' + c.act, n, b2, q0, e0);
      }
    }
    (await controls(page)).all.forEach((a) => SEEN.add(a));
  }
}

// Each page's crawl leaves a record (what it saw and clicked), marked with the run: UIU-7 combines the records of all instances of a
// parallel run (scripts/parallel.sh) and fails if a page's record is missing, from another run or cut short.
const CRAWL_DIR = path.resolve(__dirname, '../../crawl'), RUN = process.env.RUN_ID || '';
const record = (view: string) => { fs.mkdirSync(CRAWL_DIR, { recursive: true }); fs.writeFileSync(path.join(CRAWL_DIR, `crawl-${view}.json`), JSON.stringify({ run: RUN, view, complete: true, clicked: [...CLICKED], seen: [...SEEN] })); };

for (const v of VIEWS) test(`UIU-6 crawl ${v}: every visible enabled control does something visible, without errors @p2 @crawl`, async ({ page, request }) => {
  const n = PROBLEMS.length; PROF.snap = 0; PROF.n = 0;
  await crawl(page, request, v);
  record(v);   // only after the whole page was crawled
  if (process.env.CRAWL_PROFILE) console.log(`PROFILE ${v}: ${PROF.n} comparisons, ${PROF.snap} ms`);
  expect(PROBLEMS.slice(n), 'problems on ' + v).toEqual([]);
});

test('UIU-7 every action on a live page is clicked by the crawl, named in a spec file, or listed with a reason (features.ts) @p2 @crawl', async () => {
  expect(RUN, 'RUN_ID is set by run.sh and parallel.sh').not.toBe('');
  const clicked = new Set<string>(), seen = new Set<string>(), bad: string[] = [];
  for (const v of VIEWS) {
    const f = path.join(CRAWL_DIR, `crawl-${v}.json`);
    if (!fs.existsSync(f)) { bad.push(`${v}: no record (its crawl did not run or was cut short)`); continue; }
    const r = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (r.run !== RUN) { bad.push(`${v}: record of another run (${r.run})`); continue; }
    if (!r.complete) { bad.push(`${v}: crawl cut short`); continue; }
    r.clicked.forEach((a: string) => clicked.add(a)); r.seen.forEach((a: string) => seen.add(a));
  }
  expect(bad, 'the crawl records of every page of this run').toEqual([]);
  expect(clicked.size, 'run after the UIU-6 crawl').toBeGreaterThan(20);
  const dir = path.join(__dirname, '..');
  const specs = (function walk(d: string): string[] { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.spec.ts') ? [fs.readFileSync(path.join(d, e.name), 'utf8')] : []); })(dir).join('\n');
  const missing = [...seen].filter((a) => !a.startsWith('href:')).map((a) => a.replace(/^[ac]:/, '')).filter((a, i, all) => all.indexOf(a) === i)
    .filter((a) => !clicked.has('a:' + a) && !clicked.has('c:' + a) && !NOT_COVERED[a] && !new RegExp(`["'=]${a}["'\\]]`).test(specs));
  expect(missing, 'actions with no test and no reason').toEqual([]);
});
