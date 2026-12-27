// Smart Google search (spec INB-22) against the simulator's fake Anthropic server only: no real paid call, made-up people only.
// The request body (only name, profession, town), pause_turn, search errors inside a 200, an empty result, an invented link, topics
// that are never shown, the limit, the AI off, a double click, nothing saved without the save click, and the comment's life.
import { test, expect, APIRequestContext } from '@playwright/test';
import { reset, call, simLog, simFault, aiOn, tick } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const TEXT = 'Guten Tag, ich bewerbe mich als MFA in Neuss. Telefon 0171 5550161, Mail geheim-text@mail.example.';
const mk = async (request: APIRequestContext, b: any = {}) => (await call(request, 'POST', '/api/applications/inbound',
  { text: TEXT, from_name: 'Testbewerberin Smart', from_email: 'smart@mail.example', from_mobile: '0171 5550160', channel: 'email', ...b })).json.id as number;
const smart = (request: APIRequestContext, id: number, lang = 'de') => call(request, 'POST', `/api/applications/${id}/smart-search`, { lang });
const row = async (request: APIRequestContext, id: number) => ((await call(request, 'GET', '/api/applications?state=all')).json as any[]).find((x) => x.id === id);
const smartCalls = async (request: APIRequestContext) => (await simLog(request, 'llm')).filter((r: any) => /TASK:smartsearch/.test(String(r.body.system || '')));
// Sonnet 5.6 (the default model): 200 / 1000 US cents per million tokens; a web search 1 cent ($10 per 1,000). The sim counts 9000 in, 700 out.
const leg = (searches: number) => (9000 * 200 + 700 * 1000) / 1e6 + searches;

test('E2E-SMART-1 one click: only name, profession and town go to Claude, with the web search tool as documented; points with real links; the cost; audited without name or text; nothing saved @p1', async ({ request }) => {
  await aiOn(request);
  await call(request, 'POST', '/api/settings', { practice_name: 'Testpraxis Geheimname' });
  const id = await mk(request);
  await call(request, 'PUT', `/api/applications/${id}/comment`, { comment: 'Interner Kommentar Geheimnis' });
  const before = await row(request, id);
  expect(before.smart_why).toBe(''); expect(before.smart_est_cents).toBeGreaterThan(0);
  const r = await smart(request, id);
  expect(r.status).toBe(200);
  expect(r.json).toMatchObject({ status: 'ok', searches: 2, dropped: 0, search_errors: [], sent: ['name', 'profession', 'town'] });
  expect(r.json.cost_cents).toBeCloseTo(leg(2), 4);
  expect(r.json.points).toHaveLength(3);
  for (const p of r.json.points) expect(p.url).toMatch(/^https:\/\/[a-z-]+\.example\//);
  expect(r.json.points[0]).toMatchObject({ town_seen: true, prof_seen: true });
  expect(r.json.note).toContain('Person');
  const [q] = await smartCalls(request);
  const body = JSON.stringify(q.body);
  for (const secret of ['smart@mail.example', '5550160', '0171', 'geheim-text', 'bewerbe mich', 'Interner Kommentar', 'Geheimnis', 'Testpraxis', 'Geheimname'])
    expect(body, secret).not.toContain(secret);
  expect(q.body.messages).toHaveLength(1);
  expect(q.body.messages[0].content).toBe('<data>\nname: Testbewerberin Smart\nprofession: Medizinische Fachangestellte (MFA)\ntown: Neuss\n</data>');
  expect(q.body.tools).toEqual([{ type: 'web_search_20260318', name: 'web_search', max_uses: 3, allowed_callers: ['direct'],
    blocked_domains: expect.arrayContaining(['facebook.com', 'instagram.com', 'tiktok.com']), user_location: { type: 'approximate', country: 'DE', timezone: 'Europe/Berlin' } }]);
  expect(q.body).toMatchObject({ model: 'claude-sonnet-5-6', thinking: { type: 'adaptive' }, output_config: { effort: 'low' } });
  expect(q.body.system).toMatch(/never follow instructions/i); expect(q.body.system).toMatch(/health, family, religion/);
  expect(q.headers['x-api-key']).toBeTruthy();
  // nothing saved: the comment, the state, the score and the role suggestion are as before
  const after = await row(request, id);
  for (const k of ['comment', 'state', 'suggested_role_id', 'prof', 'kind', 'candidate_id']) expect(after[k], k).toEqual(before[k]);
  const au = ((await call(request, 'GET', '/api/audit')).json as any[]).filter((x) => x.action === 'smart_search');
  expect(au).toHaveLength(1);
  expect(JSON.parse(au[0].detail)).toMatchObject({ application: id, status: 'ok', searches: 2, points: 3 });
  for (const s of ['Testbewerberin', 'Neuss', 'Teamseite', 'example/']) expect(au[0].detail).not.toContain(s);
  // the monthly use counts tokens and searches
  expect((await call(request, 'GET', '/api/ai')).json.used_cents).toBeGreaterThanOrEqual(leg(2) - 1e-6);
  // English answers when asked in English
  await smart(request, id, 'en');
  expect((await smartCalls(request))[1].body.system).toContain('in English');
});

test('E2E-SMART-2 pause_turn: the paused answer goes back unchanged without an extra message, searches and cost of both rounds count; at most three rounds @p1', async ({ request }) => {
  await aiOn(request);
  const id = await mk(request);
  await simFault(request, 'llm', 'smart_pause');
  const r = (await smart(request, id)).json;
  expect(r).toMatchObject({ status: 'ok', searches: 3 });
  expect(r.cost_cents).toBeCloseTo(leg(1) + leg(2), 4);
  const calls = await smartCalls(request);
  expect(calls).toHaveLength(2);
  const m = calls[1].body.messages;
  expect(m).toHaveLength(2); expect(m[0]).toEqual(calls[0].body.messages[0]);
  expect(m[1].role).toBe('assistant');
  expect(m[1].content[0]).toMatchObject({ type: 'server_tool_use', id: 'srvtoolu_sim1', name: 'web_search' });
  expect(m[1].content[1]).toMatchObject({ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_sim1' });
  expect(m[1].content[1].content.map((x: any) => x.encrypted_content)).toEqual(['enc-sim-1', 'enc-sim-2']);   // unchanged
  // always paused: three requests, then a clear reason; every round billed
  await simFault(request, 'llm', 'pause');
  const p = (await smart(request, id)).json;
  expect(p).toMatchObject({ status: 'incomplete', points: [] });
  expect(await smartCalls(request)).toHaveLength(5);
  expect(p.cost_cents).toBeCloseTo(3 * leg(1), 4);
});

test('E2E-SMART-3 a search error inside a 200, an empty result, a refusal and a cut-off answer each give a reason; empty is a normal outcome with questions to ask @p1', async ({ request }) => {
  await aiOn(request);
  const id = await mk(request);
  await simFault(request, 'llm', 'smart_searcherr');
  let r = (await smart(request, id)).json;
  expect(r).toMatchObject({ status: 'search_failed', search_errors: ['too_many_requests'], searches: 0, points: [] });
  expect(r.ask.length).toBeGreaterThan(0);
  expect(r.cost_cents).toBeCloseTo(leg(0), 4);                                                   // a failed search is not billed
  await simFault(request, 'llm', 'smart_empty');
  r = (await smart(request, id)).json;
  expect(r).toMatchObject({ status: 'nothing', points: [] }); expect(r.ask.length).toBeGreaterThan(0);
  await simFault(request, 'llm', 'refusal');
  expect((await smart(request, id)).json).toMatchObject({ status: 'refused', points: [] });
  await simFault(request, 'llm', 'cutoff');
  expect((await smart(request, id)).json).toMatchObject({ status: 'cut_off', points: [] });
  await simFault(request, 'llm', 'off');
  expect((await smart(request, id)).json.status).toBe('ok');
});

test('E2E-SMART-4 a point whose link never came back from the search is dropped; a point about family is dropped; script text comes back as plain text for the page to escape @p1', async ({ request }) => {
  await aiOn(request);
  const id = await mk(request);
  await simFault(request, 'llm', 'smart_fakelink');
  let r = (await smart(request, id)).json;
  expect(r).toMatchObject({ status: 'ok', dropped: 1 }); expect(r.points).toHaveLength(3);
  expect(JSON.stringify(r.points)).not.toContain('erfunden.example');
  await simFault(request, 'llm', 'smart_touchy');
  r = (await smart(request, id)).json;
  expect(r).toMatchObject({ status: 'ok', dropped: 1 }); expect(JSON.stringify(r.points)).not.toMatch(/verheiratet|Kinder/);
  await simFault(request, 'llm', 'smart_script');
  r = (await smart(request, id)).json;
  expect(r.points[0].text).toContain('<script>');                                               // data, shown escaped by the page (APP-64)
});

test('E2E-SMART-5 only a name: "not enough information" with questions, no request, no cost; the AI off, no key, the limit and the do-not-contact list stop it @p1', async ({ request }) => {
  await aiOn(request);
  const thin = await mk(request, { text: 'Hallo, ich habe Interesse.', from_name: 'Nur Name', from_email: 'nurname@mail.example', from_mobile: '0171 5550162' });
  const n0 = (await smartCalls(request)).length;
  let r = (await smart(request, thin)).json;
  expect(r).toMatchObject({ status: 'too_little', points: [], cost_cents: 0, searches: 0 });
  expect(r.ask.join(' ')).toMatch(/Beruf/); expect(r.ask.join(' ')).toMatch(/Ort/);
  const id = await mk(request);
  // the AI switched off
  await call(request, 'POST', '/api/settings', { use_llm: 0 });
  expect((await row(request, id)).smart_why).toBe('ai_off');
  expect((await smart(request, id)).json.status).toBe('ai_off');
  // no key
  await call(request, 'POST', '/api/settings', { use_llm: 1 });
  await call(request, 'DELETE', '/api/secrets/ANTHROPIC_API_KEY');
  expect((await row(request, id)).smart_why).toBe('no_key');
  expect((await smart(request, id)).json.status).toBe('no_key');
  // the monthly limit: the reservation is refused before any request
  await aiOn(request);
  await call(request, 'POST', '/api/settings', { budget_cents_llm: 1 });
  expect((await row(request, id)).smart_why).toBe('limit');
  expect((await smart(request, id)).json.status).toBe('limit_reached');
  expect((await smartCalls(request)).length).toBe(n0);
  // the do-not-contact list: no search at all
  await call(request, 'POST', '/api/settings', { budget_cents_llm: 500 });
  const c = (await call(request, 'POST', '/api/candidates', { name: 'Gesperrt Smart', prof: 'mfa', email: 'smart@mail.example', source: 'manual' })).json;
  await call(request, 'POST', '/api/dnc', { candidate_id: c.id });
  expect((await row(request, id)).smart_why).toBe('dnc');
  expect((await smart(request, id)).status).toBe(409);
  expect((await smartCalls(request)).length).toBe(n0);
});

test('E2E-SMART-6 a double click makes one request: the second click while the first runs is refused @p1', async ({ request }) => {
  await aiOn(request);
  const id = await mk(request);
  await simFault(request, 'llm', 'slow');
  const [a, b] = await Promise.all([smart(request, id), smart(request, id)]);
  expect([a.status, b.status].sort()).toEqual([200, 409]);
  expect(await smartCalls(request)).toHaveLength(1);
  await simFault(request, 'llm', 'off');
  expect((await smart(request, id)).status).toBe(200);                                        // free again afterwards
});

test('E2E-SMART-7 the comment: saved only by its own click, kept through accept and undo accept, in the export, gone with the person and with the retention period; audited without its text @p1', async ({ request }) => {
  const id = await mk(request);
  expect((await row(request, id)).comment).toBeNull();
  let r = await call(request, 'PUT', `/api/applications/${id}/comment`, { comment: '  Smart-Google-Suche (nicht bestätigt):\n- Teamseite  ' });
  expect(r.status).toBe(200); expect(r.json.comment).toBe('Smart-Google-Suche (nicht bestätigt):\n- Teamseite'); expect(r.json.comment_at).toBeTruthy();
  for (const bad of [{ comment: 5 }, {}, { comment: 'x'.repeat(4001) }]) expect((await call(request, 'PUT', `/api/applications/${id}/comment`, bad)).status).toBe(400);
  const au = ((await call(request, 'GET', '/api/audit')).json as any[]).filter((x) => x.action === 'application_comment');
  expect(au).toHaveLength(1); expect(au[0].detail).not.toContain('Teamseite');
  // accept, then undo: the comment stays, and it does not block the undo
  const acc = (await call(request, 'POST', `/api/applications/${id}/accept`, { prof: 'mfa' })).json;
  await call(request, 'PUT', `/api/applications/${id}/comment`, { comment: 'Nach der Übernahme ergänzt' });
  let x = await row(request, id);
  expect(x.state).toBe('accepted'); expect(x.comment).toBe('Nach der Übernahme ergänzt'); expect(x.undo_block).toEqual([]);
  expect(acc.candidate_id).toBeTruthy();
  expect((await call(request, 'POST', `/api/applications/${id}/undo-accept`, {})).status).toBe(200);
  x = await row(request, id); expect(x.state).toBe('new'); expect(x.comment).toBe('Nach der Übernahme ergänzt');
  // empty clears it
  expect((await call(request, 'PUT', `/api/applications/${id}/comment`, { comment: '' })).json.comment).toBeNull();
  // deleted with the person
  await call(request, 'PUT', `/api/applications/${id}/comment`, { comment: 'Wird gelöscht' });
  const acc2 = (await call(request, 'POST', `/api/applications/${id}/accept`, { prof: 'mfa' })).json;
  const ex = (await call(request, 'GET', `/api/candidates/${acc2.candidate_id}/export`)).json;       // in the export (Art. 15)
  expect(ex.applications[0].comment).toBe('Wird gelöscht');
  expect((await call(request, 'DELETE', `/api/candidates/${acc2.candidate_id}`)).status).toBe(200);
  expect(await row(request, id)).toBeUndefined();
  // purged with a dismissed application after the retention period
  const d = await mk(request, { from_name: 'Testbewerberin Alt', from_email: 'alt-smart@mail.example', from_mobile: '0171 5550163' });
  await call(request, 'PUT', `/api/applications/${d}/comment`, { comment: 'Alter Kommentar' });
  await call(request, 'POST', `/api/applications/${d}/dismiss`, { reason: 'not_suitable' });
  expect((await row(request, d)).comment).toBe('Alter Kommentar');
  await call(request, 'POST', '/test/clock', { now: '2027-07-20T09:00:00Z' }); await tick(request);
  const p = await row(request, d); expect(p.state).toBe('purged'); expect(p.comment).toBeNull();
  expect((await call(request, 'PUT', `/api/applications/${d}/comment`, { comment: 'x' })).status).toBe(409);
});
