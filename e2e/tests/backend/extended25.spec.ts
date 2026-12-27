// Publication sources (spec SRC-35): PubMed and OpenAlex each at its own address; a failed source says why, never "nothing found";
// titles are removed before a name search; a hit is the same name, not yet the same person; switches act on the server; the last
// state and a test for Settings; the optional OpenAlex key is never shown, logged or put in an error. The simulators only.
import { test, expect } from '@playwright/test';
import { MANAGER, reset, call, mkCandidate, simLog, simFault } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const ext = (request: any, q: string) => call(request, 'POST', '/api/search/external', { q, sources: ['publications'], prof: 'doctor' });
const src = async (request: any, id: string) => ((await call(request, 'GET', '/api/pubsources')).json as any[]).find((x) => x.id === id);

test('E2E-PUB-1 PubMed: titles are removed before the search; each hit is "same name" until a person confirms it; a new search keeps the confirmation; "not this person" removes it; the usage log holds no name @p1', async ({ request }) => {
  const c = await mkCandidate(request, { name: 'Prof. Dr. med. Robert Koch', prof: 'doctor' });
  const r = await call(request, 'GET', `/api/candidates/${c.id}/publications`);
  expect(r.status).toBe(200); expect(r.json.publications).toHaveLength(1);                                  // with the titles the simulator (like PubMed) finds nobody
  expect(r.json.publications[0]).toMatchObject({ pmid: '1003', match: 'name_only', confirmed: false });
  const sent = (await simLog(request, 'publications')).filter((x) => x.path === '/entrez/eutils/esearch.fcgi');
  expect(sent.at(-1).query.term).toBe('Robert Koch[Author]');
  expect(sent.at(-1).query.tool).toBe('recruiting-engine'); expect(sent.at(-1).query.email).toBeUndefined();   // a generic client name, no contact address
  expect(sent.at(-1).headers.authorization).toBe(''); expect(sent.at(-1).headers['user-agent']).toBe('recruiting-engine/1.0');
  // a person confirms; a new search keeps it
  expect((await call(request, 'POST', `/api/candidates/${c.id}/publications/1003/confirm`, {}, MANAGER)).json.publications[0].confirmed).toBe(true);
  expect((await call(request, 'GET', `/api/candidates/${c.id}/publications`)).json.publications[0].confirmed).toBe(true);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/publications/9999/confirm`, {})).status).toBe(404);
  // not this person
  expect((await call(request, 'DELETE', `/api/candidates/${c.id}/publications/1003`)).json.publications).toHaveLength(0);
  expect((await call(request, 'GET', `/api/candidates/${c.id}/publications`)).json.publications).toHaveLength(0);   // a new search does not bring it back
  const stored = JSON.parse((await call(request, 'GET', `/api/candidates/${c.id}`)).json.pubs_json);
  expect(stored[0]).toMatchObject({ pmid: '1003', rejected: true, confirmed: false });
  const audit = (await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action);
  expect(audit).toEqual(expect.arrayContaining(['publication_confirmed', 'publication_rejected']));
  expect(JSON.stringify((await call(request, 'GET', '/api/usage')).json)).not.toContain('Koch');            // the usage log has a fixed label, not the name
  // the last state for Settings
  const st = await src(request, 'pubmed'); expect(st).toMatchObject({ on: true, built: true }); expect(st.state).toMatchObject({ ok: true });
});

test('E2E-PUB-2 OpenAlex at its own address, today\'s fields; hits marked "same name only"; a limit is reported as such, never as nothing found @p1', async ({ request }) => {
  const r = await ext(request, 'Dr. med. Aylin Demir'); expect(r.status).toBe(200);
  expect(r.json.sources[0]).toMatchObject({ source: 'publications', status: 'ok', count: 2 });
  expect(r.json.results.map((x: any) => x.employer).sort()).toEqual(['Herzzentrum Rheinbogen', 'Universität Beispiel']);   // from last_known_institutions
  expect(r.json.results.every((x: any) => x.uncertain === true)).toBe(true);
  const sent = (await simLog(request, 'publications')).filter((x) => x.path === '/oa/authors');
  expect(sent).toHaveLength(1); expect(sent[0].query.search).toBe('Aylin Demir'); expect(sent[0].query.api_key).toBeUndefined();
  expect(sent[0].headers.authorization).toBe('');
  // the budget is used up: "limit reached", no results, and the state says so
  const lim = await ext(request, 'zzlimit');
  expect(lim.json.sources[0]).toMatchObject({ source: 'publications', status: 'limit_reached', count: 0 }); expect(lim.json.results).toHaveLength(0);
  expect((await src(request, 'openalex')).state).toMatchObject({ ok: false, code: 'limit_reached' });
  // PubMed too: a limit is an error, not an empty list
  const c = await mkCandidate(request, { name: 'Zzlimit Beispiel', prof: 'doctor' });
  const p = await call(request, 'GET', `/api/candidates/${c.id}/publications`);
  expect(p.status).toBe(502); expect(JSON.stringify(p.json)).toContain('limit reached');
});

test('E2E-PUB-3 switches act on the server (owner only); a switched-off source is not called and says so; sources not built cannot be switched; the test uses a public name @p1', async ({ request }) => {
  const all = (await call(request, 'GET', '/api/pubsources', undefined, MANAGER)).json as any[];
  expect(all.filter((x) => x.built).map((x) => x.id)).toEqual(['pubmed', 'openalex']);
  expect(all.filter((x) => !x.built).every((x) => x.on === false)).toBe(true);
  expect((await call(request, 'POST', '/api/settings', { pub_openalex: 0 }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/settings', { pub_openalex: 2 })).status).toBe(400);
  expect((await call(request, 'POST', '/api/settings', { pub_openalex: 0, pub_pubmed: 0 })).status).toBe(200);
  expect(await src(request, 'openalex')).toMatchObject({ on: false });
  const before = (await simLog(request, 'publications')).length;
  const r = await ext(request, 'Aylin Demir'); expect(r.json.sources[0]).toMatchObject({ status: 'off', count: 0 });
  const c = await mkCandidate(request, { name: 'Aylin Demir', prof: 'doctor' });
  expect((await call(request, 'GET', `/api/candidates/${c.id}/publications`)).status).toBe(409);
  expect((await simLog(request, 'publications')).length).toBe(before);                                     // nothing was called
  expect((await call(request, 'POST', '/api/pubsources/pubmed/test', {})).json).toMatchObject({ ok: false, code: 'off' });
  await call(request, 'POST', '/api/settings', { pub_openalex: 1, pub_pubmed: 1 });
  // the test: owner only, a well-known public name, the state is updated
  expect((await call(request, 'POST', '/api/pubsources/pubmed/test', {}, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/pubsources/pubmed/test', {})).json).toMatchObject({ ok: true, count: 1 });
  expect((await call(request, 'POST', '/api/pubsources/openalex/test', {})).json).toMatchObject({ ok: true, count: 1 });
  expect((await call(request, 'POST', '/api/pubsources/crossref/test', {})).status).toBe(404);
  expect((await simLog(request, 'publications')).filter((x) => x.path === '/oa/authors').at(-1).query.search).toBe('Robert Koch');
  expect((await src(request, 'openalex')).state).toMatchObject({ ok: true });
});

test('E2E-PUB-4 the optional OpenAlex key: stored encrypted, sent only to OpenAlex, never shown, logged or put in an error or a state @p1', async ({ request }) => {
  const KEY = 'oa-test-key-7f3e9a';
  expect((await call(request, 'PUT', '/api/secrets/OPENALEX_API_KEY', { value: KEY }, MANAGER)).status).toBe(403);
  expect((await call(request, 'PUT', '/api/secrets/OPENALEX_API_KEY', { value: KEY })).status).toBe(200);
  expect(await src(request, 'openalex')).toMatchObject({ key_set: true, key_in_env: false });
  await ext(request, 'Aylin Demir');
  const oa = (await simLog(request, 'publications')).filter((x) => x.path === '/oa/authors');
  expect(oa.at(-1).query.api_key).toBe(KEY);
  const c = await mkCandidate(request, { name: 'Aylin Demir', prof: 'doctor' }); await call(request, 'GET', `/api/candidates/${c.id}/publications`);
  expect((await simLog(request, 'publications')).filter((x) => x.path.startsWith('/entrez')).every((x) => x.query.api_key === undefined)).toBe(true);
  const lim = await ext(request, 'zzlimit');                                                               // an error with the key in the address
  await simFault(request, 'publications', '500');
  const down = await ext(request, 'Aylin Demir'); expect(down.json.sources[0]).toMatchObject({ status: 'http_error', error: 'HTTP 500' });
  await simFault(request, 'publications', 'off');
  const everything = JSON.stringify([lim.json, down.json, (await call(request, 'GET', '/api/pubsources')).json, (await call(request, 'GET', '/api/audit')).json, (await call(request, 'GET', '/api/usage')).json, (await call(request, 'GET', '/api/secrets')).json, (await call(request, 'GET', '/api/state')).json]);
  expect(everything).not.toContain(KEY);
});
