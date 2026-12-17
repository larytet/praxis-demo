// Candidate pool: filters, sort, tolerant free-text search, saved searches, history, bulk actions (SRC-6, 7, 9, 12, 15, 28, 31).
import { test, expect } from '@playwright/test';
import { MANAGER, reset, call, tick, mkCandidate, mkPosition, sendFirst } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const add = (request: any, o: any) => call(request, 'POST', '/api/candidates', { source: 'manual', email: `${(o.name || 'x').toLowerCase().replace(/\W/g, '.')}.${Date.now()}.${Math.floor(Math.random() * 1e5)}@example.test`, ...o });
const ids = (r: any) => r.json.map((x: any) => x.name);

async function seed(request: any) {
  await add(request, { name: 'Dr. med. Müller', prof: 'doctor', source: 'register:aek', score: 90 });
  await add(request, { name: 'Anna Schneider', prof: 'mfa', source: 'register:kv', score: 70 });
  await add(request, { name: 'Boris Weiß', prof: 'mfa', source: 'jobboard:indeed', score: 85, email_verified: true });
  await add(request, { name: 'Clara Hoffmann', prof: 'doctor', source: 'register:aek', score: 60 });
}

test('E2E-POOL-1 filters and sort: profession, state, source prefix, verified, minimum score, role @p1', async ({ request }) => {
  await seed(request);
  expect(ids(await call(request, 'GET', '/api/candidates?prof=mfa&sort=name'))).toEqual(['Anna Schneider', 'Boris Weiß']);
  expect(ids(await call(request, 'GET', '/api/candidates?source=register&sort=-score'))).toEqual(['Clara Hoffmann', 'Anna Schneider', 'Dr. med. Müller']);
  expect(ids(await call(request, 'GET', '/api/candidates?min_score=80&sort=score'))).toEqual(['Dr. med. Müller', 'Boris Weiß']);
  expect(ids(await call(request, 'GET', '/api/candidates?verified=1'))).toEqual(['Boris Weiß']);
  expect(ids(await call(request, 'GET', '/api/candidates?state=interested'))).toEqual([]);
  expect((await call(request, 'GET', '/api/candidates?sort=nonsense')).status).toBe(400);
  const pos = await mkPosition(request); const c = (await add(request, { name: 'Rolle Person', prof: 'mfa', position_ids: [pos] })).json.id;
  expect((await call(request, 'GET', `/api/candidates?role=${pos}`)).json.map((x: any) => x.id)).toEqual([c]);
  expect((await call(request, 'GET', '/api/candidates')).json.length).toBe(5);                              // no filter: everyone, as before
});

test('E2E-POOL-2 free-text search tolerates umlauts, ß, titles, typos and synonyms; all words must match @p1', async ({ request }) => {
  await seed(request);
  const q = async (t: string) => ids(await call(request, 'GET', `/api/candidates?q=${encodeURIComponent(t)}&sort=name`));
  expect(await q('Mueller')).toEqual(['Dr. med. Müller']);                                                 // ue for ü, title ignored
  expect(await q('Muller')).toEqual(['Dr. med. Müller']);                                                  // ü typed as u: one typo
  expect(await q('Meier')).toEqual([]);                                                                     // a different name is not guessed
  expect(await q('Weiss')).toEqual(['Boris Weiß']);                                                         // ss for ß
  expect(await q('Schnieder')).toEqual(['Anna Schneider']);                                                 // one typo
  expect(await q('ZFA')).toEqual(['Anna Schneider', 'Boris Weiß']);                                         // synonym of MFA
  expect(await q('Doktor')).toEqual(['Clara Hoffmann', 'Dr. med. Müller']);                                // doctor: Doktor, Arzt, Mediziner are one group
  expect(await q('Hausarzt')).toEqual([]);                                                                  // no specialty is stored for them, so it is not guessed
  expect(await q('mfa register')).toEqual(['Anna Schneider']);                                              // both words: profession and source
  expect(await q('mfa aek')).toEqual([]);                                                                   // no MFA from that register
  expect((await call(request, 'GET', '/api/candidates?q=Mueller')).json[0].matched).toContain('name');
});

test('E2E-POOL-3 free text also searches messages, replies and notes; do-not-contact people are shown but cannot be selected @p1', async ({ request }) => {
  const pos = await mkPosition(request); const a = await mkCandidate(request, { name: 'Kardio Person' }); await sendFirst(request, a.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: a.id, text: 'Ich arbeite aktuell in der Kardiologie in Neuss.' });
  await call(request, 'POST', `/api/candidates/${a.id}/scorecards`, { scores: { fach: 4 }, notes: 'sehr gute Echokardiographie' });
  const b = await mkCandidate(request, { name: 'Sperr Person' }); await sendFirst(request, b.id, pos); await call(request, 'POST', '/api/replies', { candidate_id: b.id, text: 'Kardiologie, bitte nicht mehr schreiben.' });
  await call(request, 'POST', '/api/dnc', { candidate_id: b.id });
  const r = (await call(request, 'GET', '/api/candidates?q=Kardiologie&sort=name')).json;
  expect(r.map((x: any) => x.name)).toEqual(['Kardio Person', 'Sperr Person']); expect(r[0].matched).toContain('replies');
  expect(r[0].selectable).toBe(true); expect(r[1]).toMatchObject({ dnc: 1, selectable: false });
  expect((await call(request, 'GET', '/api/candidates?q=Echokardiographie')).json.map((x: any) => x.name)).toEqual(['Kardio Person']);   // from the note
});

test('E2E-POOL-4 saved searches: default name, use counter, order, default search on opening, delete, audit @p1', async ({ request }) => {
  const a = (await call(request, 'POST', '/api/saved-searches', { query: { q: 'MFA Kardiologie' } })).json; expect(a.name).toBe('MFA Kardiologie');
  const b = (await call(request, 'POST', '/api/saved-searches', { query: { prof: 'doctor', source: 'register' } })).json; expect(b.name).toBe('prof:doctor source:register');
  const c = (await call(request, 'POST', '/api/saved-searches', { name: 'Meine', query: { q: 'x', sort: 'name' } }, MANAGER)).json;
  expect((await call(request, 'POST', '/api/saved-searches', { query: {} })).status).toBe(400);
  expect((await call(request, 'GET', '/api/saved-searches/default')).json).toMatchObject({ mode: 'most_used', saved_search: null });          // nothing used yet
  for (let i = 0; i < 2; i++) await call(request, 'POST', `/api/saved-searches/${b.id}/use`, {});
  await request.post(process.env.API_URL ? process.env.API_URL + '/test/clock' : 'http://app:8080/test/clock', { data: { now: '2026-12-14T11:00:00Z' } });   // later: the last use is a's
  const u = (await call(request, 'POST', `/api/saved-searches/${a.id}/use`, {})).json; expect(u.query).toEqual({ q: 'MFA Kardiologie' });
  const l = (await call(request, 'GET', '/api/saved-searches')).json; expect(l.map((x: any) => x.id)).toEqual([b.id, a.id, c.id]); expect(l[0].uses).toBe(2);
  expect((await call(request, 'GET', '/api/saved-searches/default')).json.saved_search.id).toBe(b.id);                                           // most used
  await call(request, 'POST', '/api/settings', { default_search: 'recent' }); expect((await call(request, 'GET', '/api/saved-searches/default')).json.saved_search.id).toBe(a.id);
  await call(request, 'POST', '/api/settings', { default_search: 'none' }); expect((await call(request, 'GET', '/api/saved-searches/default')).json.saved_search).toBeNull();
  expect((await call(request, 'POST', '/api/settings', { default_search: 'sometimes' })).status).toBe(400);
  expect((await call(request, 'DELETE', `/api/saved-searches/${c.id}`)).status).toBe(200); expect((await call(request, 'DELETE', `/api/saved-searches/${c.id}`)).status).toBe(404);
  expect((await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action)).toEqual(expect.arrayContaining(['saved_search_added', 'saved_search_deleted']));
});

test('E2E-POOL-5 search history per user; a query repeated 3 times is suggested as a saved search @p2', async ({ request }) => {
  await seed(request);
  for (let i = 0; i < 3; i++) await call(request, 'GET', '/api/candidates?q=Mueller');
  await call(request, 'GET', '/api/candidates?q=Weiss'); await call(request, 'GET', '/api/candidates?q=Weiss', undefined, MANAGER);
  const h = (await call(request, 'GET', '/api/search/history')).json;
  expect(h.find((x: any) => x.q === 'Mueller')).toMatchObject({ n: 3, hits: 1, suggest_save: true }); expect(h.find((x: any) => x.q === 'Weiss')).toMatchObject({ n: 1, suggest_save: false });
  expect((await call(request, 'GET', '/api/search/history', undefined, MANAGER)).json).toHaveLength(1);                                          // the manager sees only their own
  await call(request, 'POST', '/api/saved-searches', { query: { q: 'Mueller' } });
  expect((await call(request, 'GET', '/api/search/history')).json.find((x: any) => x.q === 'Mueller').suggest_save).toBe(false);
});

test('E2E-POOL-6 bulk actions: approve for contact (drafts only), park, reject (owner); do-not-contact is skipped @p1', async ({ request }) => {
  const pos = await mkPosition(request); void pos;
  const a = (await add(request, { name: 'Bulk Eins', prof: 'mfa' })).json.id, b = (await add(request, { name: 'Bulk Zwei', prof: 'mfa' })).json.id, c = (await add(request, { name: 'Bulk Drei', prof: 'mfa' })).json.id, d = (await add(request, { name: 'Bulk Vier', prof: 'mfa' })).json.id;
  await call(request, 'POST', '/api/dnc', { candidate_id: d });
  const r = (await call(request, 'POST', '/api/candidates/bulk', { action: 'approve', ids: [a, b, d, 9999] })).json;
  expect(r.done).toBe(2); expect(r.skipped).toEqual([{ id: d, reason: 'do_not_contact' }, { id: 9999, reason: 'not_found' }]);
  expect((await call(request, 'GET', '/api/messages?state=draft')).json.map((m: any) => m.candidate_id).sort()).toEqual([a, b].sort());          // drafts: nothing is sent
  expect((await call(request, 'GET', '/api/messages?state=sent')).json).toHaveLength(0);
  expect((await call(request, 'POST', '/api/candidates/bulk', { action: 'approve', ids: [a] })).json.skipped[0].reason).toBe('already_has_first_message');
  expect((await call(request, 'POST', '/api/candidates/bulk', { action: 'park', ids: [c] })).json.done).toBe(1);
  expect((await call(request, 'GET', `/api/candidates/${c}`)).json.state).toBe('parked');
  expect((await call(request, 'POST', '/api/candidates/bulk', { action: 'reject', ids: [c] }, MANAGER)).status).toBe(403);                    // rejections are the owner's
  expect((await call(request, 'POST', '/api/candidates/bulk', { action: 'reject', ids: [c] })).json.done).toBe(1);
  expect((await call(request, 'GET', `/api/candidates/${c}`)).json.state).toBe('rejected');
  expect((await call(request, 'POST', '/api/candidates/bulk', { action: 'delete', ids: [c] })).status).toBe(400);
  expect((await call(request, 'POST', '/api/candidates/bulk', { action: 'park', ids: [] })).status).toBe(400);
  expect((await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action)).toEqual(expect.arrayContaining(['bulk_approve', 'bulk_park', 'bulk_reject']));
  void tick;
});
