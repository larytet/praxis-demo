// Backend features added to close gaps: model (classify, score), matching, register check, publications, calendar, vault, suppression list.
import { test, expect } from '@playwright/test';
import { API, simFault, MANAGER, reset, call, tick, advance, mkCandidate, mkPosition, sendFirst, simLog, trustReplies, aiOn, AI_KEY } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const fault = simFault;
const llmOn = aiOn;

// ---------------------------------------------------------------- model
test('E2E-LLM-1 a reply is classified by the model; only the reply text is sent @p1', async ({ request }) => {
  await trustReplies(request);
  await llmOn(request);
  const c = await mkCandidate(request, { name: 'Geheimer Name', email: 'geheim@example.test' }); await sendFirst(request, c.id, await mkPosition(request));
  const r = await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, das klingt gut. Rufen Sie mich an.' });
  expect(r.json.intent).toBe('interested');
  const log = await simLog(request, 'llm'); expect(log).toHaveLength(1);
  const sent = JSON.stringify(log[0].body); expect(sent).not.toContain('Geheimer'); expect(sent).not.toContain('geheim@example.test'); expect(sent).toContain('klingt gut');
  expect(log[0].headers['x-api-key']).toBe(AI_KEY); expect(log[0].headers.authorization).toBe('');   // the key only in its own header (AI-4)
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('interested');
});
test('E2E-LLM-2 model down: classification falls back to the rules and the reply is not lost @p1', async ({ request }) => {
  await llmOn(request); await fault(request, 'llm', '500');
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  const r = await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Kein Interesse, ich bin zufrieden.' });
  expect(r.status).toBe(200); expect(r.json.intent).toBe('not_looking');
  expect((await call(request, 'GET', '/api/usage')).json.rows.filter((u: any) => u.integration === 'llm').every((u: any) => u.last_state === 'failed')).toBe(true);
});
test('E2E-LLM-3 an unsure model answer waits for a person (RSP-5) @p1', async ({ request }) => {
  await llmOn(request);
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  const r = await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Hmm, schwer zu sagen.' });
  expect(r.json.confidence).toBeLessThan(0.6);
  expect((await call(request, 'GET', '/api/tasks?kind=review_reply')).json).toHaveLength(1);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('sent');
});
test('E2E-LLM-4 monthly budget for the model is a hard stop, nothing is sent @p1', async ({ request }) => {
  await llmOn(request); await call(request, 'POST', '/api/settings', { budget_cents_llm: 0 });
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne.' });
  expect((await simLog(request, 'llm')).length).toBe(0);
});

// ---------------------------------------------------------------- role details, matching, score
test('E2E-ROL-1 role details are stored and changed @p2', async ({ request }) => {
  const id = await mkPosition(request);
  await call(request, 'POST', `/api/positions/${id}/update`, { specialty: 'Allgemeinmedizin', hours: '30 h', salary: '4200', must_have: 'Innere Medizin', nice_have: 'Ultraschall' });
  const p = (await call(request, 'GET', '/api/positions')).json.find((x: any) => x.id === id);
  expect(p).toMatchObject({ specialty: 'Allgemeinmedizin', hours: '30 h', must_have: 'Innere Medizin' });
  expect((await call(request, 'POST', `/api/positions/${id}/update`, { title: '  ' })).status).toBe(400);
});
test('E2E-SRC-1 matching: search, duplicates skipped, model score decides the state @p1', async ({ request }) => {
  await llmOn(request);
  const pos = (await call(request, 'POST', '/api/positions', { title: 'Internist', state: 'open' })).json.id;
  await call(request, 'POST', `/api/positions/${pos}/update`, { specialty: 'Innere Medizin Kardiologie' });
  const r = await call(request, 'POST', `/api/positions/${pos}/match`, { q: 'Internist Düsseldorf' });
  expect(r.status).toBe(200); expect(r.json.results.length).toBe(2);
  for (const x of r.json.results) { expect(typeof x.score).toBe('number'); expect(['matched', 'found']).toContain(x.state); expect(x.reason).toBeTruthy(); }
  const again = await call(request, 'POST', `/api/positions/${pos}/match`, { q: 'Internist Düsseldorf' });
  expect(again.json.results.every((x: any) => x.skipped === 'duplicate')).toBe(true);
  const cands = (await call(request, 'GET', '/api/candidates')).json; expect(cands).toHaveLength(2);
  expect(cands.every((c: any) => c.source.startsWith('https://'))).toBe(true);       // every record has a source (NFR-5)
});
test('E2E-SRC-2 a missing must-have filters the person out @p1', async ({ request }) => {
  await llmOn(request);
  const pos = (await call(request, 'POST', '/api/positions', { title: 'Kardiologe', state: 'open' })).json.id;
  await call(request, 'POST', `/api/positions/${pos}/update`, { must_have: 'Pädiatrie' });
  const r = await call(request, 'POST', `/api/positions/${pos}/match`, {});
  expect(r.json.results.every((x: any) => x.state === 'filtered' && /must-have/.test(x.reason))).toBe(true);
});
test('E2E-SRC-3 search provider failing: clear error, usage shows the failed attempts @p1', async ({ request }) => {
  const pos = await mkPosition(request); await fault(request, 'google', '500');
  const r = await call(request, 'POST', `/api/positions/${pos}/match`, { q: 'x' });
  expect([r.status, r.json.error, r.json.provider]).toEqual([503, 'provider_down', 'google']);                 // a code the page can explain (SRC-34)
  expect((await call(request, 'GET', '/api/usage')).json.rows.filter((u: any) => u.integration === 'google').length).toBe(3);
});

// ---------------------------------------------------------------- register, publications
test('E2E-SRC-4 register check: found, not found, and an alert for the gap @p1', async ({ request }) => {
  const a = await mkCandidate(request, { name: 'Dr. med. Katharina Brandt', prof: 'doctor' });
  const ok = await call(request, 'POST', `/api/candidates/${a.id}/verify-register`, {});
  expect(ok.json).toMatchObject({ status: 'verified' }); expect(ok.json.hit.Address).toContain('Düsseldorf');
  const b = await mkCandidate(request, { name: 'Dr. Niemand Unbekannt', prof: 'doctor' });
  expect((await call(request, 'POST', `/api/candidates/${b.id}/verify-register`, {})).json.status).toBe('not_found');
  expect((await call(request, 'GET', '/api/alerts')).json.some((x: any) => x.kind === 'register_check')).toBe(true);
  expect((await call(request, 'GET', `/api/candidates/${a.id}`)).json.register_status).toBe('verified');
});
test('E2E-SRC-5 publications are found and stored; none for an unknown name @p2', async ({ request }) => {
  const a = await mkCandidate(request, { name: 'Dr. Aylin Demir', prof: 'doctor' });
  const r = await call(request, 'GET', `/api/candidates/${a.id}/publications`);
  expect(r.json.publications[0].title).toContain('Strain-Echokardiographie');
  const b = await mkCandidate(request, { name: 'Dr. Niemand Unbekannt', prof: 'doctor' });
  expect((await call(request, 'GET', `/api/candidates/${b.id}/publications`)).json.publications ?? []).toHaveLength(0);
});

// ---------------------------------------------------------------- calendar
test('E2E-SCH-1 book an appointment: event created, state moves to screening @p1', async ({ request }) => {
  await trustReplies(request);
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne.' });
  const r = await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-15T09:00:00Z', minutes: 30 });
  expect(r.status).toBe(200); expect(r.json.event_id).toBeTruthy();
  expect((await simLog(request, 'calendar')).some((x) => x.method === 'POST' && x.path.endsWith('/events'))).toBe(true);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('screen');
  expect((await call(request, 'GET', '/api/appointments')).json).toHaveLength(1);
});
test('E2E-SCH-2 conflicts and bad times are refused @p1', async ({ request }) => {
  const c = await mkCandidate(request);
  const ok = await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-15T09:00:00Z' }); expect(ok.status).toBe(200);
  const lunch = await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-15T11:00:00Z' }); expect(lunch.status).toBe(409);    // 12:00 Berlin
  expect((await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-13T09:00:00Z' })).status).toBe(422);                      // Sunday
  expect((await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-15T22:00:00Z' })).status).toBe(422);                      // night
  expect((await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-10T09:00:00Z' })).status).toBe(422);                      // past
  expect((await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: 'morgen' })).status).toBe(400);
});
test('E2E-SCH-3 reminders 24 h and 1 h before, no-show alert after, each once @p1', async ({ request }) => {
  const c = await mkCandidate(request, { name: 'Termin Test' });
  const booked = await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-15T09:00:00Z' }); expect(booked.status, JSON.stringify(booked.json)).toBe(200);
  const ap = booked.json.id;
  const kinds = async () => (await call(request, 'GET', '/api/alerts')).json.map((x: any) => x.kind);
  await request.post(API + '/test/clock', { data: { now: '2026-12-14T10:00:00Z' } }); await tick(request); await tick(request);
  expect((await kinds()).filter((k: string) => k === 'reminder_24h')).toHaveLength(1);
  await request.post(API + '/test/clock', { data: { now: '2026-12-15T08:10:00Z' } }); await tick(request);
  expect((await kinds()).filter((k: string) => k === 'reminder_1h')).toHaveLength(1);
  await request.post(API + '/test/clock', { data: { now: '2026-12-15T10:05:00Z' } }); await tick(request); await tick(request);
  expect((await kinds()).filter((k: string) => k === 'no_show')).toHaveLength(1);
  await call(request, 'POST', `/api/appointments/${ap}/outcome`, { state: 'no_show' });
  expect((await call(request, 'POST', `/api/appointments/${ap}/outcome`, { state: 'done' })).status).toBe(409);
});
test('E2E-SCH-4 cancel removes the event in the calendar @p2', async ({ request }) => {
  const c = await mkCandidate(request);
  const ap = (await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-15T09:00:00Z' })).json.id;
  expect((await call(request, 'POST', `/api/appointments/${ap}/cancel`, {})).status).toBe(200);
  expect((await simLog(request, 'calendar')).some((x) => x.method === 'DELETE')).toBe(true);
  expect((await call(request, 'POST', `/api/appointments/${ap}/cancel`, {})).status).toBe(409);
});
test('E2E-SCH-5 calendar down: no half-booked appointment is stored @p1', async ({ request }) => {
  const c = await mkCandidate(request); await fault(request, 'calendar', '500');
  const r = await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-15T09:00:00Z' });
  expect(r.status).toBe(500); expect((await call(request, 'GET', '/api/appointments')).json).toHaveLength(0);
});

// ---------------------------------------------------------------- vault
test('E2E-VLT-1 contract: create, sign with timestamp, watermarked export, all audited; owner only @p1', async ({ request }) => {
  const c = await mkCandidate(request);
  expect((await call(request, 'POST', '/api/contracts', { candidate_id: c.id, title: 'Arbeitsvertrag' }, MANAGER)).status).toBe(403);
  const ct = (await call(request, 'POST', '/api/contracts', { candidate_id: c.id, title: 'Arbeitsvertrag', kind: 'employment' })).json.id;
  const sg = await call(request, 'POST', `/api/contracts/${ct}/sign`, {}); expect(sg.json.timestamp).toMatch(/^QTS-/);
  expect((await call(request, 'POST', `/api/contracts/${ct}/sign`, {})).status).toBe(409);
  const ex = await call(request, 'POST', `/api/contracts/${ct}/export`, {}); expect(ex.json.watermark).toContain('EXPORT user:');
  expect((await call(request, 'POST', `/api/contracts/${ct}/export`, {}, MANAGER)).status).toBe(403);
  expect((await call(request, 'GET', '/api/contracts', null, MANAGER)).status).toBe(403);
  const actions = (await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action);
  for (const a of ['contract_created', 'contract_signed', 'contract_exported']) expect(actions).toContain(a);
  const vlog = JSON.stringify(await simLog(request, 'vault')); expect(vlog).not.toContain(c.email!);
});

// ---------------------------------------------------------------- do-not-contact survives deletion
test('E2E-ELG-1 a deleted do-not-contact person cannot be re-added and contacted @p1', async ({ request }) => {
  const c = await mkCandidate(request, { email: 'blocked@example.test', mobile: '4915112345678' });
  await call(request, 'POST', '/api/dnc', { candidate_id: c.id });
  expect((await call(request, 'DELETE', `/api/candidates/${c.id}`)).status).toBe(200);
  const again = await call(request, 'POST', '/api/candidates', { name: 'Same Person', prof: 'mfa', email: 'Blocked@Example.test', source: 'manual' });
  expect(again.status).toBe(409);
  expect((await call(request, 'POST', '/api/candidates', { name: 'Same Phone', prof: 'mfa', mobile: '+49 151 1234 5678', source: 'manual' })).status).toBe(409);
  expect((await call(request, 'POST', '/api/candidates', { name: 'Other', prof: 'mfa', email: 'other@example.test', source: 'manual' })).status).toBe(200);
});
test('E2E-ELG-2 deleting a person also removes their appointments @p2', async ({ request }) => {
  const c = await mkCandidate(request);
  await call(request, 'POST', `/api/candidates/${c.id}/appointments`, { start: '2026-12-15T09:00:00Z' });
  await call(request, 'DELETE', `/api/candidates/${c.id}`);
  expect((await call(request, 'GET', '/api/appointments')).json).toHaveLength(0);
});

// ---------------------------------------------------------------- role open too long
test('E2E-ALR-1 role open for more than 30 days raises one alert @p2', async ({ request }) => {
  await mkPosition(request);
  await request.post(API + '/test/clock', { data: { now: '2027-01-20T09:00:00Z' } }); await tick(request); await tick(request);
  expect((await call(request, 'GET', '/api/alerts')).json.filter((x: any) => x.kind === 'role_open_long')).toHaveLength(1);
});
