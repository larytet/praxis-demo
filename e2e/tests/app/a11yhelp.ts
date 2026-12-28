// Helpers of the accessibility tests (a11y.spec.ts): made-up data, sign-in, and a walk that opens what a person can open.
import { expect, Page, APIRequestContext } from '@playwright/test';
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

