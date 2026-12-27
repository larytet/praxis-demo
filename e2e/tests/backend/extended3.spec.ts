// Usage and billing: price table, 80 % warning, hard stop, CSV export, invoice validation.
import { test, expect } from '@playwright/test';
import { API, OWNER, MANAGER, reset, call } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const search = (request: any) => call(request, 'POST', '/api/search', { q: 'Internist' });
const googleRows = async (request: any) => (await call(request, 'GET', '/api/usage')).json.rows.filter((r: any) => r.integration === 'google');

test('E2E-USE-1 the owner can overrule a price; the manager cannot; bad input refused @p1', async ({ request }) => {
  expect((await call(request, 'POST', '/api/prices', { integration: 'google', cents: 5 }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/prices', { integration: 'nosuch', cents: 5 })).status).toBe(400);
  expect((await call(request, 'POST', '/api/prices', { integration: 'google', cents: -1 })).status).toBe(400);
  expect((await call(request, 'POST', '/api/prices', { integration: 'google', cents: 5 })).status).toBe(200);
  const g = (await call(request, 'GET', '/api/prices')).json.find((p: any) => p.integration === 'google'); expect(g).toMatchObject({ cents: 5, overridden: true });
  await search(request); expect((await googleRows(request))[0].est_cents).toBe(5);
  expect((await call(request, 'GET', '/api/prices')).json.find((p: any) => p.integration === 'whatsapp').overridden).toBe(false);
});

test('E2E-USE-2 warning once at 80 % of the budget, hard stop at 100 % @p1', async ({ request }) => {
  await call(request, 'POST', '/api/prices', { integration: 'google', cents: 4 });
  await call(request, 'POST', '/api/settings', { budget_cents_google: 10 });
  await search(request);                                                                                                  // 4 of 10
  expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'budget_80')).toHaveLength(0);
  await search(request);                                                                                                  // 8 of 10
  expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'budget_80')).toHaveLength(1);
  const stop = await search(request); expect(stop.status).toBe(402);                                                      // 12 > 10: not made
  expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'budget_80')).toHaveLength(1);
  expect((await googleRows(request)).length).toBe(2);
});

test('E2E-USE-3 CSV export holds every row with its result; month filter works @p1', async ({ request }) => {
  await search(request); await search(request);
  const get = (q = '') => request.get(API + '/api/usage.csv' + q, { headers: { authorization: 'Bearer ' + OWNER } });
  const r = await get(); expect(r.status()).toBe(200); expect(r.headers()['content-type']).toContain('text/csv');
  const lines = (await r.text()).trim().split('\n');
  expect(lines[0]).toBe('id,integration,unit,qty,est_cents,cents,ref,month,created_at,state'); expect(lines).toHaveLength(3);
  expect(lines[1]).toContain('google'); expect(lines[1]).toContain(',done');
  expect(((await (await get('?month=2020-01')).text()).trim().split('\n'))).toHaveLength(1);                              // other month: header only
  expect((await request.get(API + '/api/usage.csv')).status()).toBe(401);
});

test('E2E-USE-4 invoice check: within 10 % is ok, beyond is a dispute with an alert; owner only @p1', async ({ request }) => {
  await call(request, 'POST', '/api/prices', { integration: 'google', cents: 10 });
  await search(request);                                                                                                  // estimate 10 cents
  const month = '2026-12';
  expect((await call(request, 'POST', '/api/usage/invoice', { integration: 'google', month, cents: 10.5 }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/usage/invoice', { integration: 'google', month: 'dez', cents: 10 })).status).toBe(400);
  const ok = await call(request, 'POST', '/api/usage/invoice', { integration: 'google', month, cents: 10.5 }); expect(ok.json).toMatchObject({ state: 'ok', estimate_cents: 10 });
  expect((await call(request, 'GET', '/api/alerts')).json.some((a: any) => a.kind === 'invoice_mismatch')).toBe(false);
  const bad = await call(request, 'POST', '/api/usage/invoice', { integration: 'google', month, cents: 20 }); expect(bad.json.state).toBe('dispute'); expect(bad.json.diff_pct).toBeCloseTo(100, 0);
  expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'invoice_mismatch')).toHaveLength(1);
  const list = (await call(request, 'GET', '/api/usage/invoices')).json; expect(list).toHaveLength(1); expect(list[0].state).toBe('dispute');   // one row per provider and month
  expect((await call(request, 'POST', '/api/usage/invoice', { integration: 'whatsapp', month, cents: 3 })).json.state).toBe('dispute');            // invoice for usage we never made
});
