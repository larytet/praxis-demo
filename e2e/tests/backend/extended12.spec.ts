// Search outside the pool (SRC-13, 16, 22, 23, 24) and the information duty (spec 7).
import { test, expect } from '@playwright/test';
import { API, MANAGER, reset, call, tick, simFault, mkCandidate, mkPosition, sendFirst } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const clock = (request: any, now: string) => request.post(API + '/test/clock', { data: { now } });
const ext = (request: any, body: any, tok?: string) => call(request, 'POST', '/api/search/external', body, tok);
const pool = async (request: any) => (await call(request, 'GET', '/api/candidates')).json as any[];
const usage = async (request: any, integ: string) => (await call(request, 'GET', '/api/usage')).json.rows.filter((x: any) => x.integration === integ);

test('E2E-EXT-1 cost preview before the run costs nothing; above the limit a person must approve @p1', async ({ request }) => {
  const p = await ext(request, { q: 'Beispiel', sources: 'all', preview: true });
  expect(p.status).toBe(200); expect(p.json).toMatchObject({ estimated_cents: 0.5, approval_required: false }); expect(p.json.sources.map((s: any) => s.source)).toEqual(['google', 'publications', 'linkedin', 'jobboards', 'registers']);
  expect(await usage(request, 'google')).toHaveLength(0);
  await call(request, 'POST', '/api/prices', { integration: 'google', cents: 20 });
  expect((await ext(request, { q: 'Beispiel', sources: 'all', preview: true })).json).toMatchObject({ estimated_cents: 20, approval_required: true });
  const refused = await ext(request, { q: 'Beispiel', sources: ['google'] }); expect(refused.status).toBe(409); expect(refused.json.error).toBe('approval_required');
  expect(await usage(request, 'google')).toHaveLength(0);
  expect((await ext(request, { q: 'Beispiel', sources: ['google'], approved: true })).status).toBe(200);
  expect(await usage(request, 'google')).toHaveLength(1);                                                               // every source call is metered
});

test('E2E-EXT-2 all sources in parallel: per-source status, "not supported" is shown, results are merged with badges and NOT saved @p1', async ({ request }) => {
  const r = await ext(request, { q: 'Beispiel', sources: 'all' }); expect(r.status).toBe(200);
  const st = Object.fromEntries(r.json.sources.map((s: any) => [s.source, s]));
  expect(st.google).toMatchObject({ status: 'ok', count: 2 }); expect(st.publications).toMatchObject({ status: 'ok', count: 1 });
  for (const s of ['linkedin', 'jobboards', 'registers']) { expect(st[s].status).toBe('not_supported'); expect(st[s].error.length).toBeGreaterThan(10); }
  expect(st.linkedin.error).toContain('partner program');
  expect(r.json.results).toHaveLength(2);                                                                               // Anna Beispiel from two sources is one result
  const anna = r.json.results.find((x: any) => x.name.includes('Anna')); expect(anna.badges.sort()).toEqual(['google', 'publications']); expect(anna.employer).toBe('Praxis Beispiel');
  expect(r.json.saved).toBe(false); expect(await pool(request)).toHaveLength(0);                                       // nothing saved until a person adds it
  expect((await usage(request, 'google')).length).toBe(1); expect((await usage(request, 'publications')).length).toBeGreaterThan(0); expect((await usage(request, 'linkedin')).length).toBe(1);
  const aud = (await call(request, 'GET', '/api/audit')).json.find((x: any) => x.action === 'external_search'); expect(JSON.stringify(aud)).not.toContain('Beispiel');   // the query can hold a name: not logged
});

test('E2E-EXT-3 one failing source does not block the others; doctors only for publications; two people with a common name stay two @p1', async ({ request }) => {
  await simFault(request, 'google', '500');
  const r = await ext(request, { q: 'Beispiel', sources: ['google', 'publications'] }); expect(r.status).toBe(200);
  const st = Object.fromEntries(r.json.sources.map((s: any) => [s.source, s]));
  expect(st.google.status).toBe('provider_down');                                                         // a code the page explains (SRC-34)
  expect(st.google.error.length).toBeGreaterThan(0); expect(st.publications).toMatchObject({ status: 'ok', count: 1 });
  expect(r.json.results.map((x: any) => x.name)).toEqual(['Dr. Anna Beispiel']);
  await simFault(request, 'google', 'off');
  const mfa = await ext(request, { q: 'Beispiel', sources: ['publications'], prof: 'mfa' }); expect(mfa.json.sources[0]).toMatchObject({ status: 'not_supported' }); expect(mfa.json.sources[0].error).toContain('doctors only');
  const demir = await ext(request, { q: 'Demir', sources: ['publications'] });                                          // two different Aylin Demirs at different institutions
  expect(demir.json.results).toHaveLength(2); expect(demir.json.results.map((x: any) => x.employer).sort()).toEqual(['Herzzentrum Rheinbogen', 'Universität Beispiel']);
});

test('E2E-EXT-4 adding results: the person decides, the role chosen in the search is assigned, the information-duty clock starts @p1', async ({ request }) => {
  const pos = await mkPosition(request);
  const r = (await ext(request, { q: 'Beispiel', sources: ['google', 'publications'] })).json.results;
  const anna = r.find((x: any) => x.name.includes('Anna'));
  expect((await call(request, 'POST', '/api/search/external/add', { items: [] })).status).toBe(400);
  expect((await call(request, 'POST', '/api/search/external/add', { items: [anna], role_id: 9999 })).status).toBe(404);
  const a = await call(request, 'POST', '/api/search/external/add', { items: [anna], role_id: pos }, MANAGER); expect(a.status).toBe(200); expect(a.json.info_due_days).toBe(30);
  const c = (await call(request, 'GET', `/api/candidates/${a.json.added[0]}`)).json;
  expect(c).toMatchObject({ name: 'Dr. Anna Beispiel', state: 'found', source: 'external:google', employer: 'Praxis Beispiel', legal_basis: 'legitimate_interest' });
  expect(JSON.parse(c.badges).sort()).toEqual(['google', 'publications']);
  expect((await call(request, 'GET', `/api/candidates?role=${pos}`)).json.map((x: any) => x.name)).toEqual(['Dr. Anna Beispiel']);       // SRC-23: assigned to the selected role
  const other = (await call(request, 'POST', '/api/search/external/add', { items: [r.find((x: any) => x.name.includes('Jonas'))] })).json.added[0];
  expect((await call(request, 'GET', `/api/candidates?role=${pos}`)).json).toHaveLength(1);                                           // without a selection: no role
  expect(other).toBeGreaterThan(0);
  expect((await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action)).toContain('external_results_added');
});

test('E2E-EXT-5 information duty: the list, an alert a week before, an alert when overdue, cleared by the first message or by hand @p1', async ({ request }) => {
  const pos = await mkPosition(request);
  const items = [{ name: 'Dr. Eins Extern', badges: ['google'] }, { name: 'Dr. Zwei Extern', badges: ['google'], email: `zwei.${Date.now()}@example.test` }, { name: 'Dr. Drei Extern', badges: ['publications'] }];
  const ids = (await call(request, 'POST', '/api/search/external/add', { items })).json.added as number[];
  const m = await call(request, 'POST', `/api/candidates/${ids[1]}/propose-first`, { position_id: pos }); expect((await call(request, 'POST', `/api/messages/${m.json.message_id}/approve`, {})).json.sent).toBe(true);   // the first message counts as the information given
  const l = (await call(request, 'GET', '/api/information-duty')).json; expect(l).toHaveLength(2); expect(l[0]).toMatchObject({ days_left: 30, overdue: false });
  await clock(request, '2026-12-14T09:00:00Z'); await tick(request); expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind.startsWith('info_'))).toHaveLength(0);
  await clock(request, '2027-01-09T09:00:00Z'); await tick(request); await tick(request);                                              // 26 days: within 7 days of the due date
  expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'info_due')).toHaveLength(2);                // once per person, not for the one who was already written to
  await call(request, 'POST', `/api/candidates/${ids[0]}/information-given`, {});
  await clock(request, '2027-01-20T09:00:00Z'); await tick(request); await tick(request);                                            // past 30 days
  const over = (await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'info_overdue'); expect(over).toHaveLength(1); expect(over[0].candidate_id).toBe(ids[2]);   // only the one who was never informed
  const left = (await call(request, 'GET', '/api/information-duty')).json; expect(left.map((x: any) => x.id)).toEqual([ids[2]]); expect(left[0].overdue).toBe(true);
});

test('E2E-EXT-6 a result already in the pool is marked; adding it creates a duplicate pair for review @p1', async ({ request }) => {
  const have = await mkCandidate(request, { name: 'Dr. Anna Beispiel', prof: 'doctor' });
  const r = (await ext(request, { q: 'Beispiel', sources: ['google'] })).json.results; expect(r.find((x: any) => x.name.includes('Anna')).in_pool).toBe(have.id);
  await call(request, 'POST', '/api/search/external/add', { items: [r.find((x: any) => x.name.includes('Anna'))] });
  const q = (await call(request, 'GET', '/api/duplicates')).json; expect(q).toHaveLength(1); expect(q[0].verdict).toBe('possible');
});

test('E2E-EXT-7 search from a role pre-fills the filters; a search becomes a draft role @p1', async ({ request }) => {
  const id = (await call(request, 'POST', '/api/positions', { title: 'Internist (m/w/d)', specialty: 'Innere Medizin oder Allgemeinmedizin', radius_km: 20, centre: 'Mönchengladbach', own_practice: 'exclude' })).json.id;
  await call(request, 'POST', `/api/positions/${id}/update`, { specialty: 'Innere Medizin oder Allgemeinmedizin' });
  const p = (await call(request, 'GET', `/api/positions/${id}/search-prefill`)).json;
  expect(p).toMatchObject({ role_id: id, q: 'Internist (m/w/d)', radius_km: 20, near: 'Mönchengladbach', own_practice: 'exclude' }); expect(p.specialty.split(',').sort()).toEqual(['allgemein', 'innere']);
  const t = await call(request, 'POST', '/api/search/to-role', { q: 'Fachärzte für Innere Medizin im Umkreis von 25 km um Neuss ohne eigene Praxis' }, MANAGER);
  expect(t.status).toBe(200); const pos = (await call(request, 'GET', '/api/positions')).json.find((x: any) => x.id === t.json.id);
  expect(pos).toMatchObject({ state: 'draft', specialty: 'innere', radius_km: 25, centre: 'Neuss', own_practice: 'exclude' });
  expect((await call(request, 'POST', '/api/search/to-role', { q: '' })).status).toBe(400);
  expect((await call(request, 'GET', '/api/positions/9999/search-prefill')).status).toBe(404);
});

test('E2E-EXT-8 people saved by the role match also start the information-duty clock @p1', async ({ request }) => {
  const pos = (await call(request, 'POST', '/api/positions', { title: 'Internist', state: 'open' })).json.id;
  const r = await call(request, 'POST', `/api/positions/${pos}/match`, { q: 'Internist Düsseldorf' }); expect(r.status).toBe(200);
  const saved = r.json.results.filter((x: any) => x.id); expect(saved.length).toBe(2);
  const l = (await call(request, 'GET', '/api/information-duty')).json; expect(l.map((x: any) => x.id).sort()).toEqual(saved.map((x: any) => x.id).sort());
  expect((await call(request, 'GET', `/api/candidates/${saved[0].id}`)).json).toMatchObject({ legal_basis: 'legitimate_interest' });
});

test('E2E-EXT-9 a saved search can alert on new matches: once per batch, not for people present when it was switched on, not touching the history @p2', async ({ request }) => {
  await mkCandidate(request, { name: 'Dr. Alt Bestand', prof: 'doctor' });
  const sid = (await call(request, 'POST', '/api/saved-searches', { query: { prof: 'doctor' }, name: 'Ärzte' })).json.id;
  expect((await call(request, 'POST', '/api/saved-searches/9999/notify', { on: true })).status).toBe(404);
  expect((await call(request, 'POST', `/api/saved-searches/${sid}/notify`, { on: true })).status).toBe(200);
  const n = async () => (await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'saved_search_new');
  await tick(request); expect(await n()).toHaveLength(0);                                              // the person who was there already is not new
  await mkCandidate(request, { name: 'Dr. Neu Eins', prof: 'doctor' }); await mkCandidate(request, { name: 'Frau Mfa Neu', prof: 'mfa' });
  await tick(request); const a1 = await n(); expect(a1).toHaveLength(1); expect(a1[0].text).toContain('1 new'); expect(a1[0].text).toContain('Ärzte');   // the MFA does not match the search
  await tick(request); expect(await n()).toHaveLength(1);                                              // nothing new: no second alert
  await mkCandidate(request, { name: 'Dr. Neu Zwei', prof: 'doctor' }); await tick(request); expect(await n()).toHaveLength(2);
  await call(request, 'POST', `/api/saved-searches/${sid}/notify`, { on: false }); await mkCandidate(request, { name: 'Dr. Neu Drei', prof: 'doctor' }); await tick(request); expect(await n()).toHaveLength(2);
  expect((await call(request, 'GET', '/api/search/history')).json.filter((h: any) => h.q !== undefined && h.n > 1)).toHaveLength(0);     // the background runs left no history
});
