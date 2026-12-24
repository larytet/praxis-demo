// Search cost approval (SET-15), per-integration daily limit and overview (SET-8).
import { test, expect } from '@playwright/test';
import { MANAGER, reset, call, simFault } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const queries = (n: number) => Array.from({ length: n }, (_, i) => `Internist Düsseldorf ${i}`);

test('E2E-INT-1 a many-query search above the cost threshold needs approval first and costs nothing until then @p1', async ({ request }) => {
  const r = await call(request, 'POST', '/api/search', { queries: queries(30) });                       // 30 x 0.5 cent = 15 cents > 10
  expect(r.status).toBe(409); expect(r.json.error).toBe('approval_required'); expect(r.json.issues[0]).toContain('15.00 cents');
  expect((await call(request, 'GET', '/api/usage')).json.rows.filter((x: any) => x.integration === 'google')).toHaveLength(0);
  const ok = await call(request, 'POST', '/api/search', { queries: queries(30), approved: true });
  expect(ok.status).toBe(200); expect(ok.json.results).toHaveLength(30); expect(ok.json.estimated_cents).toBe(15);
  expect((await call(request, 'GET', '/api/usage')).json.rows.filter((x: any) => x.integration === 'google')).toHaveLength(30);
  const small = await call(request, 'POST', '/api/search', { queries: queries(5) }); expect(small.status).toBe(200);          // below the threshold: no approval
  expect((await call(request, 'POST', '/api/search', { queries: queries(101) })).status).toBe(400);
  expect((await call(request, 'POST', '/api/search', {})).status).toBe(400);
  await call(request, 'POST', '/api/settings', { search_approval_cents: 50 });                                                    // the owner raises the limit
  expect((await call(request, 'POST', '/api/search', { queries: queries(30) })).status).toBe(200);
});

test('E2E-INT-2 the same page found by two queries is listed once; a single q still works @p2', async ({ request }) => {
  const m = await call(request, 'POST', '/api/search', { queries: ['Internist Düsseldorf', 'Internist Düsseldorf'] });
  expect(m.status).toBe(200); const links = m.json.results.flatMap((x: any) => x.items.map((i: any) => i.link));
  expect(new Set(links).size).toBe(links.length); expect(m.json.results[1].items).toHaveLength(0);
  const s = await call(request, 'POST', '/api/search', { q: 'Internist' }); expect(s.status).toBe(200); expect(s.json.items.length).toBeGreaterThan(0); expect(s.json.estimated_cents).toBe(0.5);
});

test('E2E-INT-3 daily call limit per provider: the call is not made, 429, and the day after it works again @p1', async ({ request }) => {
  await call(request, 'POST', '/api/settings', { daily_calls_google: 3 });
  for (let i = 0; i < 3; i++) expect((await call(request, 'POST', '/api/search', { q: 'Internist' })).status).toBe(200);
  const blocked = await call(request, 'POST', '/api/search', { q: 'Internist' }); expect(blocked.status).toBe(429); expect(blocked.json.error).toBe('daily_limit_exceeded');
  expect((await call(request, 'GET', '/api/usage')).json.rows.filter((x: any) => x.integration === 'google')).toHaveLength(3);        // no usage row for the refused call
  await request.post((process.env.API_URL || 'http://app:8080') + '/test/clock', { data: { now: '2026-12-15T10:00:00Z' } });
  expect((await call(request, 'POST', '/api/search', { q: 'Internist' })).status).toBe(200);
});

test('E2E-INT-4 integrations overview: price, limits, usage, last error and a health state from the last call @p1', async ({ request }) => {
  await call(request, 'POST', '/api/settings', { daily_calls_google: 50, budget_cents_google: 500 });
  const before = (await call(request, 'GET', '/api/integrations')).json; const g0 = before.find((x: any) => x.integration === 'google');
  expect(g0).toMatchObject({ unit: 'query', price_cents: 0.5, daily_limit: 50, budget_cents: 500, calls_today: 0, health: 'unused' });
  await call(request, 'POST', '/api/search', { q: 'Internist' });
  expect((await call(request, 'GET', '/api/integrations')).json.find((x: any) => x.integration === 'google')).toMatchObject({ calls_today: 1, calls_month: 1, spent_cents: 0.5, health: 'ok', last_error: '' });
  await simFault(request, 'google', '500');
  await call(request, 'POST', '/api/search', { q: 'Internist' });
  const g = (await call(request, 'GET', '/api/integrations')).json.find((x: any) => x.integration === 'google');
  expect(g.health).toBe('failing'); expect(g.last_error.length).toBeGreaterThan(0);
  expect(before.map((x: any) => x.integration)).toEqual(expect.arrayContaining(['google', 'whatsapp', 'email', 'llm', 'vault']));
  expect((await call(request, 'GET', '/api/integrations', undefined, MANAGER)).status).toBe(200);
});
