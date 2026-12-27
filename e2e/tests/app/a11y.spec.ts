// Accessibility checks of the live app (spec UI-12..UI-14): names for every field and control, keyboard, contrast and zoom.
// Made-up data only. axe-core plus our own stricter checks (a placeholder alone is not a name).
import { test, expect, Page, APIRequestContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { OWNER, reset, call, mkCandidate, mkPosition, sendFirst, aiOn } from '../backend/helpers';

export const VIEWS = ['overview', 'search', 'roles', 'contact', 'replies', 'pipeline', 'decisions', 'metrics', 'usage', 'contracts', 'ads', 'settings'];

export async function seed(request: APIRequestContext) {
  await reset(request); await aiOn(request);
  const p = await mkPosition(request); const c = await mkCandidate(request, { name: 'Testperson Zugang' }); await sendFirst(request, c, p);
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin Zugang', from_email: 'zugang@mail.example', from_mobile: '0171 5550190' });
}
export async function signIn(page: Page, lang = 'de') {
  await page.addInitScript((t) => { localStorage.setItem('praxis.token', t as string); }, OWNER);
  await page.goto('/app/'); await expect(page.locator('nav.nav')).toBeVisible();
  await page.locator(`[data-a="lang"][data-l="${lang}"]`).click(); await page.waitForLoadState('networkidle');
}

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

// opens what a person can open on the current page: sub tabs, collapsed sections, menus and popups, the forms on a row
export async function walk(page: Page, where: string, visit: (w: string) => Promise<void>) {
  await visit(where);
  const tabs = await page.locator('[data-a="vtab"]').count();
  for (let i = 0; i < tabs; i++) { const t = page.locator('[data-a="vtab"]').nth(i); if (await t.isVisible()) { await t.click(); await page.waitForLoadState('networkidle'); await visit(`${where}/tab${i}`); } }
  await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => ((d as HTMLDetailsElement).open = true))); await visit(`${where}/details`);
  const n = Math.min(await page.locator('main [aria-expanded="false"]:visible').count(), 12);
  for (let i = 0; i < n; i++) {
    const e = page.locator('main [aria-expanded="false"]:visible').nth(i); if (!(await e.count())) break;
    await e.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(150); await visit(`${where}/open${i}`); await page.keyboard.press('Escape');
  }
  for (const a of ['bAppEdit', 'bCmtEdit', 'bSmartGo', 'bAppWa']) {
    const b = page.locator(`main [data-a="${a}"]:visible`).first();
    if (await b.count()) { await b.click().catch(() => {}); await page.waitForTimeout(300); await visit(`${where}/${a}`); await page.keyboard.press('Escape'); }
  }
}

test('UIA-1 every text field, list, date field and control has a name on every page, with panels, menus and forms open, in German and English; a placeholder alone does not count (fix 19) @p1', async ({ page, request }) => {
  test.setTimeout(300000);
  await seed(request);
  const out = new Set<string>();
  // the sign-in page
  await page.goto('/app/'); await expect(page.locator('#btoken')).toBeVisible(); await scanNames(page, 'sign-in', out);
  for (const lang of ['de', 'en']) {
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
