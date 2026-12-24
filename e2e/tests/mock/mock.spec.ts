import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const URL = '/recruiting-engine/';
const VIEWS = ['overview', 'roles', 'search', 'ads', 'contact', 'replies', 'pipeline', 'decisions', 'contracts', 'usage', 'metrics', 'settings'];

test.beforeEach(async ({ page }) => {
  // PubMed and OpenAlex are real public APIs in the mock; the suite never calls them.
  await page.route(/eutils\.ncbi\.nlm\.nih\.gov|api\.openalex\.org|europepmc|crossref|orcid/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
});

test('E2E-NAV-1 loads in German without console errors @smoke @p1', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('nav.nav')).toBeVisible();
  expect(errors).toEqual([]);
});

test('E2E-NAV-2 every menu item opens its view and sets the URL @smoke @p1', async ({ page }) => {
  await page.goto(URL);
  for (const v of VIEWS) {
    await page.locator(`nav [data-v="${v}"]`).click();
    await expect(page).toHaveURL(new RegExp(`#/${v}`));
    await expect(page.locator('#main')).not.toBeEmpty();
  }
});

test('E2E-NAV-3 deep link opens the tab @p1', async ({ page }) => {
  await page.goto(URL + '#/settings/set-theme');
  await expect(page.locator('#main')).toContainText(/Farbschema|Colour theme/);
});

test('E2E-NAV-4 language switch and persistence @smoke @p1', async ({ page }) => {
  await page.goto(URL);
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('nav.nav')).toContainText('Search & match');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('E2E-NAV-6 theme toggle persists @p1', async ({ page }) => {
  await page.goto(URL);
  const before = await page.locator('html').getAttribute('data-theme');
  await page.locator('[data-a="theme"]').click();
  const after = await page.locator('html').getAttribute('data-theme');
  expect(after).not.toBe(before);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', after!);
});

test('E2E-NAV-7 no serious accessibility violations on the overview (light and dark) @p1', async ({ page }) => {
  test.fail(true, 'KNOWN DEFECT SET-14: accent text contrast 4.03:1 (#1f6feb on #e6f0ff), AA needs 4.5');
  await page.goto(URL);
  for (let i = 0; i < 2; i++) {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'), JSON.stringify(r.violations.map((v) => v.id))).toEqual([]);
    await page.locator('[data-a="theme"]').click();
  }
});

test('E2E-NAV-9 phone viewport has no horizontal page scroll @mobile @p1', async ({ page }) => {
  test.fail(true, 'KNOWN DEFECT NFR-10: page is 77 px wider than an iPhone 13 screen');
  await page.goto(URL);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
});

test('E2E-DEMO-2 state survives reload and reset restores the seed @p1', async ({ page }) => {
  await page.goto(URL + '#/settings');
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem(Object.keys(localStorage)[0])!); s.marker = 1; localStorage.setItem(Object.keys(localStorage)[0], JSON.stringify(s)); });
  await page.reload();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage)[0])!).marker)).toBe(1);
  await page.evaluate(() => (window as any).RM.ACT.reset());
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage)[0])!).marker)).toBeUndefined();
});

test('E2E-DEMO-1 scripted demo starts from ?demo=day @p2', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL + '?demo=day');
  await page.waitForTimeout(3000);
  expect(errors).toEqual([]);
});

test('E2E-HIL-1 advancing the clock sends nothing and moves no candidate @smoke @p1', async ({ page }) => {
  await page.goto(URL);
  const snap = () => page.evaluate(() => { const S = (window as any).RM.S; return JSON.stringify({ sent: S.cands.filter((c: any) => /sent|delivered/i.test(JSON.stringify(c.state || c.stage || ''))).length, stages: S.cands.map((c: any) => c.state || c.stage) }); });
  const before = await snap();
  await page.evaluate(() => (window as any).RM.advance(10));
  expect(await snap()).toBe(before);
});

test('E2E-REP-1 no secrets in the served files @p1', async ({ request }) => {
  for (const f of ['index.html', 'data.js', 'engine.js', 'ui1.js', 'ui2.js', 'ui3.js', 'ui4.js', 'ads.js', 'tips.js', 'demo.js']) {
    const t = await (await request.get(URL + f)).text();
    expect(t, f).not.toMatch(/AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{30,}/);
  }
});
