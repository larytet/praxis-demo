// Web search with a selectable provider (spec SRC-34): Brave, Staan, Google or off, against the simulators only. The provider, its key
// and its budget are the owner's. Every failure has its own code; a failing web search never fails "Search outside too".
import { test, expect } from '@playwright/test';
import { reset, call, MANAGER, simLog, simFault, mkPosition } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const set = (request: any, body: any, token?: string) => call(request, 'POST', '/api/settings', body, token);
const search = (request: any, q = 'Hausarzt Düsseldorf') => call(request, 'POST', '/api/search', { q });
const useProv = async (request: any, p: string, key = 'sim-' + p + '-key') => {
  if (key) expect((await call(request, 'PUT', '/api/secrets/' + p.toUpperCase() + '_API_KEY', { value: key })).status).toBe(200);
  expect((await set(request, { search_provider: p })).status).toBe(200);
};

test('E2E-WS-1 Brave: its documented address, header and parameters; results mapped; metered as brave; the key goes only in its own header @p1', async ({ request }) => {
  await useProv(request, 'brave');
  const r = await search(request);
  expect(r.status).toBe(200);
  expect(r.json.provider).toBe('brave');
  expect(r.json.items).toEqual([
    { title: 'Dr. Anna Beispiel - Fachärztin für Allgemeinmedizin, Düsseldorf', link: 'https://praxis-beispiel.example/team', snippet: 'Fachärztin für Allgemeinmedizin in Düsseldorf-Bilk' },
    expect.objectContaining({ link: 'https://mvz-beispiel.example/mfa' })]);
  const [x] = await simLog(request, 'brave');
  expect(x).toMatchObject({ method: 'GET', path: '/res/v1/web/search', query: { q: 'Hausarzt Düsseldorf', country: 'DE', search_lang: 'de', text_decorations: 'false' } });
  expect(x.headers['x-subscription-token']).toBe('sim-brave-key');
  expect(x.headers.authorization).toBe('');
  const i = (await call(request, 'GET', '/api/integrations')).json.find((y: any) => y.integration === 'brave');
  expect(i).toMatchObject({ calls_month: 1, health: 'ok', price_cents: 0.5 });
  expect(await simLog(request, 'google')).toHaveLength(0);
});

test('E2E-WS-2 Staan: Bearer key, market de-de, snippet mapped; Google as before when its key is set up and nothing was chosen @p1', async ({ request }) => {
  const g = await search(request);                                                                     // the test installation has a Google key: unchanged
  expect(g.status).toBe(200);
  expect(g.json.provider).toBe('google');
  expect(g.json.items[0].link).toBe('https://praxis-beispiel.example/team');
  await useProv(request, 'staan');
  const r = await search(request);
  expect(r.json.provider).toBe('staan');
  expect(r.json.items[1]).toEqual({ title: 'Jonas Muster - Medizinischer Fachangestellter, Neuss', link: 'https://mvz-beispiel.example/mfa', snippet: 'MFA mit Erfahrung in der Hausarztpraxis' });
  const [x] = await simLog(request, 'staan');
  expect(x).toMatchObject({ path: '/v2/search/web', query: { q: 'Hausarzt Düsseldorf', market: 'de-de' } });
  expect(x.headers.authorization).toBe('Bearer sim-staan-key');
});

test('E2E-WS-3 empty, wrong key, used-up quota, rate limit, provider down: each its own code and message; nothing found is not an error @p1', async ({ request }) => {
  for (const p of ['brave', 'staan']) {
    await reset(request);
    await useProv(request, p);
    expect((await search(request, 'keine Treffer')).json.items).toEqual([]);
    await simFault(request, p, 'empty');
    const e = await search(request);
    expect([e.status, e.json.items]).toEqual([200, []]);
    await simFault(request, p, 'badkey');
    let r = await search(request);
    expect([r.status, r.json.error, r.json.provider], p).toEqual([502, 'bad_key', p]);
    expect(r.json.message).toMatch(/refused the key/);
    await simFault(request, p, 'quota');
    r = await search(request);
    expect([r.status, r.json.error], p).toEqual([402, 'provider_quota']);
    await simFault(request, p, '429');
    r = await search(request);
    expect([r.status, r.json.error], p).toEqual([429, 'rate_limited']);
    await simFault(request, p, '500');
    r = await search(request);
    expect([r.status, r.json.error], p).toEqual([503, 'provider_down']);
    for (const x of [r.json, (await call(request, 'GET', '/api/integrations')).json]) expect(JSON.stringify(x)).not.toContain('Hausarzt'); // no query in errors
  }
});

test('E2E-WS-4 a provider that does not answer: timeout code after the time limit; the request does not hang @p2', async ({ request }) => {
  test.setTimeout(60_000);
  await useProv(request, 'brave');
  await simFault(request, 'brave', 'timeout');
  const t0 = Date.now();
  const r = await search(request);
  expect([r.status, r.json.error]).toEqual([504, 'timeout']);
  expect(Date.now() - t0).toBeLessThan(15_000);
});

test('E2E-WS-5 off, or no key: no call at all and nothing metered; the daily limit and the monthly budget stop the search before the call @p1', async ({ request }) => {
  await set(request, { search_provider: 'off' });
  let r = await search(request);
  expect([r.status, r.json.error]).toEqual([409, 'search_off']);
  expect((await call(request, 'POST', '/api/positions/' + (await mkPosition(request)) + '/match', {})).json.error).toBe('search_off');
  await set(request, { search_provider: 'brave' });                                                  // chosen, but no key stored
  r = await search(request);
  expect([r.status, r.json.error]).toEqual([409, 'no_key']);
  expect(await simLog(request, 'brave')).toHaveLength(0);
  await useProv(request, 'brave');
  await set(request, { daily_calls_brave: 1 });
  expect((await search(request)).status).toBe(200);
  r = await search(request);
  expect([r.status, r.json.error]).toEqual([429, 'daily_limit_exceeded']);
  await set(request, { daily_calls_brave: 100, budget_cents_brave: 0 });
  r = await search(request);
  expect([r.status, r.json.error]).toEqual([402, 'budget_exceeded']);
  expect(await simLog(request, 'brave')).toHaveLength(1);
});

test('E2E-WS-6 provider, key and budget are the owner\'s; a manager can read the state (no key) and search, and set a daily limit @p1', async ({ request }) => {
  expect((await set(request, { search_provider: 'brave' }, MANAGER)).status).toBe(403);
  expect((await set(request, { budget_cents_brave: 100 }, MANAGER)).status).toBe(403);
  expect((await set(request, { budget_cents_staan: 100 }, MANAGER)).status).toBe(403);
  expect((await call(request, 'PUT', '/api/secrets/BRAVE_API_KEY', { value: 'x' }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/websearch/test', { provider: 'brave' }, MANAGER)).status).toBe(403);
  expect((await set(request, { daily_calls_brave: 20 }, MANAGER)).status).toBe(200);
  expect((await set(request, { search_provider: 'bing' })).status).toBe(400);
  await useProv(request, 'brave', 'brv-secret-1234');
  const w = (await call(request, 'GET', '/api/websearch', undefined, MANAGER)).json;
  expect(w.provider).toBe('brave');
  expect(w.providers.find((p: any) => p.id === 'brave')).toMatchObject({ key_set: true, key_hint: '…1234', stores_results: false, daily_limit: 20 });
  expect(JSON.stringify(w)).not.toContain('brv-secret');
  expect((await call(request, 'GET', '/api/state', undefined, MANAGER)).json.search_provider).toBe('brave');
  expect((await search(request)).status).toBe(200);
  const aud = (await call(request, 'GET', '/api/audit')).json;
  expect(JSON.stringify(aud)).not.toContain('brv-secret');
});

test('E2E-WS-7 the settings test: one fixed query without a name; a wrong key is reported, not thrown @p1', async ({ request }) => {
  await useProv(request, 'staan');
  let t = (await call(request, 'POST', '/api/websearch/test', { provider: 'staan' })).json;
  expect(t).toMatchObject({ ok: true, provider: 'staan', count: 2 });
  expect((await simLog(request, 'staan'))[0].query.q).toBe('Hausarztpraxis Düsseldorf');
  await simFault(request, 'staan', 'badkey');
  t = (await call(request, 'POST', '/api/websearch/test', { provider: 'staan' })).json;
  expect(t).toMatchObject({ ok: false, error: 'bad_key' });
  t = (await call(request, 'POST', '/api/websearch/test', { provider: 'brave' })).json;              // no Brave key stored
  expect(t).toMatchObject({ ok: false, error: 'no_key' });
});

test('E2E-WS-8 "Search outside too": a failing web search is one source\'s status, the other sources still answer; badges name the provider @p1', async ({ request }) => {
  await useProv(request, 'brave');
  let r = await call(request, 'POST', '/api/search/external', { q: 'Anna Beispiel', sources: ['google', 'publications'], approved: true });
  expect(r.status).toBe(200);
  expect(r.json.sources.find((s: any) => s.source === 'google')).toMatchObject({ status: 'ok', provider: 'brave', count: 2 });
  expect(r.json.results.find((x: any) => x.name === 'Dr. Anna Beispiel').badges).toContain('brave');
  await simFault(request, 'brave', 'badkey');
  r = await call(request, 'POST', '/api/search/external', { q: 'Anna Beispiel', sources: ['google', 'publications'], approved: true });
  expect(r.status).toBe(200);
  expect(r.json.sources.find((s: any) => s.source === 'google')).toMatchObject({ status: 'bad_key', provider: 'brave', count: 0 });
  expect(r.json.sources.find((s: any) => s.source === 'publications').status).toBe('ok');
  expect(r.json.results.length).toBeGreaterThan(0);
});

test('E2E-WS-9 role matching with a provider whose terms forbid storing results: shown, nothing saved; with Google saved as before @p1', async ({ request }) => {
  const pos = await mkPosition(request);
  const n0 = (await call(request, 'GET', '/api/candidates')).json.length;
  await useProv(request, 'brave');
  let r = await call(request, 'POST', '/api/positions/' + pos + '/match', { q: 'Allgemeinmedizin Düsseldorf' });
  expect(r.status).toBe(200);
  expect(r.json).toMatchObject({ provider: 'brave', saved: false });
  expect(r.json.results[0]).toMatchObject({ name: 'Dr. Anna Beispiel', link: 'https://praxis-beispiel.example/team', saved: false });
  expect((await call(request, 'GET', '/api/candidates')).json.length).toBe(n0);
  const add = await call(request, 'POST', '/api/search/external/add', { items: [{ name: r.json.results[0].name, link: r.json.results[0].link, badges: ['brave'] }], role_id: pos });
  expect(add.status).toBe(200);                                                                      // a person adds the one they chose
  await set(request, { search_provider: 'google' });
  r = await call(request, 'POST', '/api/positions/' + pos + '/match', { q: 'Kardiologe' });
  expect(r.json.saved).toBe(true);
  expect((await call(request, 'GET', '/api/candidates')).json.length).toBeGreaterThan(n0 + 1);
});
