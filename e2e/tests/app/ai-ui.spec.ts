// The AI card in Settings (spec AI-1..AI-6), against the simulator: key with the eye, test with its result, model, on/off, monthly
// limit, what goes to Claude; German and English, phone width, owner only. No real request is made.
import { test, expect, Page } from '@playwright/test';
import { reset, call, simFault, simLog, MANAGER, AI_KEY } from '../backend/helpers';
import { open } from './uihelp';

test.beforeEach(async ({ request }) => reset(request));
const card = (page: Page) => page.locator('#set-ai');
const toSettings = async (page: Page) => { await page.goto('/app/#/settings/set-ai'); await expect(card(page).locator('#ai-key')).toBeVisible(); };

test('AIU-1 owner: key with the eye, saved and never shown, the AI stays off; test, model, limit, switch on @p1', async ({ page, request }) => {
  await open(page, undefined, 'de'); await toSettings(page);
  await expect(card(page).locator('h2')).toHaveText('KI'); await expect(card(page).locator('.simtag')).toHaveCount(0);   // real, not simulated
  await expect(card(page)).toContainText('kein Schlüssel'); await expect(card(page).locator('#ai-on')).toBeDisabled();
  await expect(card(page).locator('[data-a="bAiTest"]')).toBeDisabled();
  await expect(card(page).locator('#ai-what')).toContainText('Antworten einordnen'); await expect(card(page).locator('#ai-what')).toContainText('Anthropic-Konsole');
  await expect(card(page).locator('#ai-model option')).toHaveCount(3);
  await expect(card(page).locator('#ai-model')).toHaveValue('claude-sonnet-5-6');
  await expect(card(page).locator('#ai-models')).toContainText('2 $ je Million Tokens Eingabe');
  const key = card(page).locator('#ai-key');
  await key.fill(AI_KEY);
  await card(page).locator('.eyewrap button.eye').click(); await expect(key).toHaveAttribute('type', 'text');   // the eye shows what was typed
  await card(page).locator('[data-a="bAiKey"]').click();
  await expect(page.locator('#toasts')).toContainText('Schlüssel gespeichert');
  await expect(card(page)).toContainText('Schlüssel gespeichert …' + AI_KEY.slice(-4));
  await expect(card(page).locator('#ai-key')).toHaveValue('');
  expect(await page.content()).not.toContain(AI_KEY);                                   // never in the page again
  await expect(card(page).locator('#ai-on')).not.toBeChecked();                         // a key alone switches nothing on
  await card(page).locator('[data-a="bAiTest"]').click();
  await expect(card(page).locator('#ai-test')).toContainText(/Test erfolgreich: claude-sonnet-5-6, \d+ \+ \d+ Tokens, 0,\d+ \$, \d+ ms/);
  await expect(card(page).locator('#ai-use')).toContainText('1 Anfragen');
  await card(page).locator('#ai-model').selectOption('claude-haiku-5-5'); await card(page).locator('[data-a="bAiModel"]').click();
  await expect(page.locator('#toasts')).toContainText('Modell gespeichert');
  await card(page).locator('#ai-limit').fill('2,50'); await card(page).locator('[data-a="bAiLimit"]').click();
  await expect(page.locator('#toasts')).toContainText('Monatslimit gespeichert');
  await card(page).locator('[data-c="bAiOn"]').check();
  await expect(page.locator('#toasts')).toContainText('KI eingeschaltet');
  expect(await (await call(request, 'GET', '/api/ai')).json).toMatchObject({ on: true, model: 'claude-haiku-5-5', limit_cents: 250, key_set: true });
  // a failing test names the reason
  await simFault(request, 'llm', 'nocredit');
  await card(page).locator('[data-a="bAiTest"]').click();
  await expect(card(page).locator('#ai-test')).toContainText('Kein Guthaben mehr im Anthropic-Konto');
  // a wrong amount is refused before it is sent
  await card(page).locator('#ai-limit').fill('viel'); await card(page).locator('[data-a="bAiLimit"]').click();
  await expect(page.locator('#toasts')).toContainText('Betrag in US-Dollar');
  // Inner works shows the real state
  if (!(await page.locator('#sidepanel').isVisible())) await page.locator('[data-a="toggleSide"]').click();
  await page.locator('#sidepanel [data-a="sideTab"][data-t="inner"]').click();
  await expect(page.locator('#sidepanel')).toContainText(/KI \(Claude\).*Schlüssel da, eingeschaltet.*claude-haiku-5-5/s);
  // remove the key
  await card(page).locator('[data-a="bAiDel"]').click();
  await expect(card(page)).toContainText('kein Schlüssel');
  expect((await simLog(request, 'llm')).every((r: any) => r.headers['x-api-key'] === AI_KEY)).toBe(true);
});

test('AIU-2 English, phone width, and a manager sees the state but cannot change it @p1', async ({ page, request }) => {
  await call(request, 'PUT', '/api/secrets/ANTHROPIC_API_KEY', { value: AI_KEY });
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, undefined, 'en'); await toSettings(page);
  await expect(card(page).locator('h2')).toHaveText('AI');
  await expect(card(page).locator('#ai-what')).toContainText('Sorting replies'); await expect(card(page).locator('#ai-models')).toContainText('per million input tokens');
  for (const sel of ['#ai-key', '[data-a="bAiKey"]', '[data-a="bAiTest"]', '#ai-model', '#ai-limit', '#ai-on']) {
    const b = await card(page).locator(sel).boundingBox(); expect(b, sel).not.toBeNull(); expect(b!.x + b!.width, sel).toBeLessThanOrEqual(390);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);   // no sideways scrolling
  await page.evaluate((t) => localStorage.setItem('praxis.token', t), MANAGER); await page.reload(); await toSettings(page);
  for (const sel of ['#ai-key', '[data-a="bAiKey"]', '[data-a="bAiTest"]', '#ai-model', '[data-a="bAiModel"]', '#ai-limit', '[data-a="bAiLimit"]', '#ai-on'])
    await expect(card(page).locator(sel), sel).toBeDisabled();
  await expect(card(page)).toContainText('Only the owner can change this.');
  await expect(card(page)).toContainText('Key stored');
});
