// Shared helpers for the tests of real UI use (UIU-*). Made-up data only; the test stack's simulators, never a live server.
import { expect, Page } from '@playwright/test';
import { OWNER } from '../backend/helpers';

export const URL = '/app/';
export const go = async (page: Page, v: string) => { await page.locator(`nav [data-v="${v}"]`).click(); await page.waitForLoadState('networkidle'); };
export const tab = (page: Page, view: string, k: string) => page.locator(`[data-a="vtab"][data-view="${view}"][data-k="${k}"]`).click();

export async function open(page: Page, token = OWNER, lang = 'en') {
  await page.addInitScript((t) => { if (!localStorage.getItem('praxis.token')) localStorage.setItem('praxis.token', t as string); }, token);
  const errs: string[] = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(URL);
  try { await expect(page.locator('nav.nav')).toBeVisible(); } catch (e) { throw new Error('the app did not open: ' + JSON.stringify({ errs, url: page.url(), text: (await page.locator('body').innerText()).slice(0, 300) })); }
  await page.locator(`[data-a="lang"][data-l="${lang}"]`).click();
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await page.waitForLoadState('networkidle');
}
// a background refresh, as the 15-second timer runs it (BE.sync(true)); waits until the page was redrawn
export async function refresh(page: Page) {
  await page.evaluate(() => { (window as any).__redrawn = 0; const R = (window as any).RM, f = R.render; R.render = function (this: any) { const x = f.apply(this, arguments as any); (window as any).__redrawn++; return x; }; return R.BE.sync(true).then(() => { R.render = f; }); });
  expect(await page.evaluate(() => (window as any).__redrawn)).toBeGreaterThan(0);
}
// a real mouse click at the middle of an element's box (not a synthetic click on it)
export async function clickAt(page: Page, sel: string, dx = 0.5, dy = 0.5) {
  const b = await page.locator(sel).first().boundingBox(); expect(b, sel).not.toBeNull();
  await page.mouse.click(b!.x + b!.width * dx, b!.y + b!.height * dy);
}
// the element that has the focus, as a short description
export const focused = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; if (!a || a === document.body) return 'body'; return a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') + (a.dataset.a ? '[data-a=' + a.dataset.a + ']' : '') + (a.dataset.c ? '[data-c=' + a.dataset.c + ']' : ''); });

// made-up data for the UI tests: a role, two people (one with a mobile number), a draft waiting for approval, four applications
// (three from the recruiting.ki simulator, one of them rejected there, and one pasted), a sender. Nothing is sent.
import { APIRequestContext } from '@playwright/test';
import { call as callApi, simBase, mkCandidate, mkPosition } from '../backend/helpers';
export async function seed(request: APIRequestContext) {
  const pos = await mkPosition(request);
  const a = await mkCandidate(request, { name: 'Testperson Ärztin Mühlberg' });
  await mkCandidate(request, { name: 'Testperson Mobil', email: null, mobile: '+49 170 5550101' });
  await callApi(request, 'POST', `/api/candidates/${a.id}/propose-first`, { position_id: pos });
  const ap = (n: number, st = 'neu') => ({ id: `0000000${n}-7b4d-4e8a-9c2f-2b2b3c4d5e71`, name: 'Testbewerberin UI ' + n, email: `uiu-${n}@mail.example`, phone: '+49 170 555300' + n, location: 'Neuss', source: 'Facebook', pipeline_status: st, additional_data: {} });
  // the third is rejected there: it is in the list "Decided in recruiting.ki" (INB-25), so the crawl opens that list and its buttons too
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [ap(1), ap(2), ap(3, 'Abgelehnt')] } });
  await callApi(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  await callApi(request, 'POST', '/api/recruitingki/sync', {});
  await callApi(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_email: 'uiu-e@mail.example', from_name: 'Testbewerber UI E', channel: 'email' });
  await callApi(request, 'POST', '/api/senders', { name: 'Testpraxis Absender', signature: 'Viele Grüße\nTestpraxis' });
  return { pos, cand: a.id };
}
