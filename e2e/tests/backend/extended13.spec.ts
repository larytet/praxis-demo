// Source waterfall for contact data (SET-9, CON-10): email finder, phone directory, places.
import { test, expect } from '@playwright/test';
import { API, reset, call, mkCandidate, mkPosition, sendFirst, simFault, simLog, trustReplies } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const find = (request: any, id: number) => call(request, 'POST', `/api/candidates/${id}/find-contact`, {});
const usage = async (request: any, integ: string) => (await call(request, 'GET', '/api/usage')).json.rows.filter((x: any) => x.integration === integ);
const invalid = async (request: any, name: string, extra: any = {}) => {   // a person whose address bounced: in the verification inbox
  await trustReplies(request);
  const c = await mkCandidate(request, { name, prof: 'doctor', ...extra }); await sendFirst(request, c.id, await mkPosition(request));
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Diese E-Mail-Adresse existiert nicht.', channel: 'email' });
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('invalid_contact'); return c;
};

test('E2E-WF-1 a hit from the email finder replaces the bounced address, sets the verified flag, closes the task and returns the person to matched @p1', async ({ request }) => {
  const c = await invalid(request, 'Dr. Anna Beispiel');
  expect((await call(request, 'GET', '/api/tasks?kind=verify_contact')).json).toHaveLength(1);
  const r = await find(request, c.id); expect(r.status).toBe(200);
  expect(r.json).toMatchObject({ hit: true, state: 'matched', email_verified: true, order: 'emailfinder,phonedir,places' });
  expect(r.json.steps).toHaveLength(1);                                                                  // stops at the first accepted hit
  expect(r.json.steps[0]).toMatchObject({ step: 'emailfinder', status: 'hit', quality: 92, email: 'anna.beispiel@praxis-beispiel.example' });
  expect(await call(request, 'GET', `/api/candidates/${c.id}`)).toMatchObject({ json: { email: 'anna.beispiel@praxis-beispiel.example', email_verified: 1, state: 'matched' } });
  expect((await call(request, 'GET', '/api/tasks?kind=verify_contact')).json).toHaveLength(0);
  expect(await usage(request, 'emailfinder')).toHaveLength(1); expect(await usage(request, 'phonedir')).toHaveLength(0);     // each step is metered, later steps were not run
});

test('E2E-WF-2 below the minimum quality a step does not count and the next one runs; a miss everywhere leaves the person in the inbox @p1', async ({ request }) => {
  const c = await invalid(request, 'Dr. Jonas Muster');
  const r = await find(request, c.id);
  expect(r.json.steps.map((s: any) => [s.step, s.status])).toEqual([['emailfinder', 'below_minimum'], ['phonedir', 'hit']]);        // the finder is only 40 % sure
  expect(r.json.steps[0].quality).toBe(40); expect(r.json.steps[1].phone).toBe('+49 172 5550101');
  const cand = (await call(request, 'GET', `/api/candidates/${c.id}`)).json; expect(cand.mobile).toBe('+49 172 5550101'); expect(cand.state).toBe('matched'); expect(cand.email_verified).toBe(0);
  const nobody = await invalid(request, 'Dr. Niemand Unbekannt');
  const m = await find(request, nobody.id); expect(m.json).toMatchObject({ hit: false, state: 'invalid_contact' }); expect(m.json.steps.filter((s: any) => s.status === 'miss').length).toBeGreaterThanOrEqual(2);
  expect((await call(request, 'GET', '/api/tasks?kind=verify_contact')).json.length).toBe(1);        // still open for the person without a hit
});

test('E2E-WF-3 order, minimum quality and stop rule are settings; invalid values are refused @p1', async ({ request }) => {
  const c = await invalid(request, 'Dr. Jonas Muster');
  expect((await call(request, 'POST', '/api/settings', { waterfall_order: 'phonedir,nonsense' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/settings', { waterfall_order: 'phonedir,phonedir' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/settings', { waterfall_stop: 'never' })).status).toBe(400);
  await call(request, 'POST', '/api/settings', { waterfall_order: 'phonedir,emailfinder', waterfall_min_quality: 30, waterfall_stop: 'all' });
  const r = await find(request, c.id);
  expect(r.json.order).toBe('phonedir,emailfinder'); expect(r.json.steps.map((s: any) => [s.step, s.status])).toEqual([['phonedir', 'hit'], ['emailfinder', 'hit']]);   // "all": runs on after a hit; 40 now passes
  const cand = (await call(request, 'GET', `/api/candidates/${c.id}`)).json; expect(cand.email).toBe('j.muster@klinik-beispiel.example'); expect(cand.email_verified).toBe(0);   // accept_all is not "valid"
  expect(cand.mobile).toBe('+49 172 5550101');
});

test('E2E-WF-4 a landline is no channel: it is kept as a note and the person stays in the inbox; places is the last step @p2', async ({ request }) => {
  const c = await invalid(request, 'Dr. Fritz Festnetz');
  const r = await find(request, c.id);
  expect(r.json.steps.map((s: any) => [s.step, s.status])).toEqual([['emailfinder', 'miss'], ['phonedir', 'hit']]);
  expect(r.json.state).toBe('invalid_contact');
  const cand = (await call(request, 'GET', `/api/candidates/${c.id}`)).json; expect(cand.mobile).toBeNull(); expect(cand.notes).toContain('+49 211 5550102');
  await call(request, 'POST', '/api/settings', { waterfall_order: 'places' });
  const p = await find(request, (await invalid(request, 'Dr. Ort Gesucht', { extra: { employer: 'Praxis Beispiel' } })).id);
  expect(p.json.steps[0]).toMatchObject({ step: 'places', status: 'hit', quality: 65, address: expect.stringContaining('Düsseldorf') });
  expect((await usage(request, 'google')).length).toBeGreaterThan(0);
});

test('E2E-WF-5 a failing or blocked step is reported and the next one still runs; do-not-contact is refused @p1', async ({ request }) => {
  const c = await invalid(request, 'Dr. Jonas Muster');
  await simFault(request, 'emailfinder', '500');
  const r = await find(request, c.id);
  expect(r.json.steps[0]).toMatchObject({ step: 'emailfinder', status: 'error' }); expect(r.json.steps[1]).toMatchObject({ step: 'phonedir', status: 'hit' }); expect(r.json.state).toBe('matched');
  await simFault(request, 'emailfinder', 'off');
  const d = await invalid(request, 'Dr. Anna Beispiel');
  await call(request, 'POST', '/api/settings', { daily_calls_emailfinder: 0 });
  const b = await find(request, d.id); expect(b.json.steps[0]).toMatchObject({ step: 'emailfinder', status: 'error' }); expect(b.json.steps[0].error).toContain('daily_limit');
  const e = await mkCandidate(request, { name: 'Dr. Gesperrt' }); await call(request, 'POST', '/api/dnc', { candidate_id: e.id, reason: 'test' });
  expect((await find(request, e.id)).status).toBe(409);
  expect((await call(request, 'POST', '/api/candidates/9999/find-contact', {})).status).toBe(404);
});

// ---- A model's second opinion on duplicate pairs (SRC-5): shown next to the rule verdict, never merges.
const person = async (request: any, o: any) => (await call(request, 'POST', '/api/candidates', { prof: 'doctor', source: 'register:test', lang: 'de', ...o })).json.id as number;
const open = async (request: any) => (await call(request, 'GET', '/api/duplicates')).json as any[];

test('E2E-DUP-AI-1 off by default; with the model on it reviews the open "possible" pairs, fills ai_verdict and decides nothing @p1', async ({ request }) => {
  const a = await person(request, { name: 'Dr. Eva Weiss', employer: 'Klinik Nord', town: 'Neuss' }); const b = await person(request, { name: 'Dr. Eva Weiss', employer: 'Klinik Nord', town: 'Neuss', email: 'eva@klinik.test' });
  const c = await person(request, { name: 'Dr. Max Braun', employer: 'Praxis Ost', town: 'Neuss' }); const d = await person(request, { name: 'Dr. Max Braun', employer: 'Praxis West', town: 'Krefeld' });
  const e = await person(request, { name: 'Dr. Lea Gross', employer: 'Klinik Süd' }); const f = await person(request, { name: 'Dr. Lea Gross' });
  expect(await open(request)).toHaveLength(3);
  expect((await call(request, 'POST', '/api/duplicates/ai-review', {})).status).toBe(409);                   // model off
  await call(request, 'POST', '/api/settings', { use_llm: 1 });
  const r = await call(request, 'POST', '/api/duplicates/ai-review', {}); expect(r.status).toBe(200); expect(r.json.reviewed).toHaveLength(3); expect(r.json.failed).toBe(0);
  const by = Object.fromEntries((await open(request)).map((p: any) => [p.a_id, p]));
  expect(by[a]).toMatchObject({ ai_verdict: 'same', verdict: 'possible' }); expect(by[c]).toMatchObject({ ai_verdict: 'different' }); expect(by[e]).toMatchObject({ ai_verdict: 'unsure' });
  expect(by[a].ai_reason.length).toBeGreaterThan(3); expect(by[a].state).toBe('open');                       // still open: a person decides
  for (const id of [a, b, c, d, e, f]) expect((await call(request, 'GET', `/api/candidates/${id}`)).status).toBe(200);   // nobody merged
  expect((await call(request, 'POST', '/api/duplicates/ai-review', {})).json.reviewed).toHaveLength(0);       // already reviewed pairs are not asked again
  expect((await usage(request, 'llm')).length).toBe(3);                                                       // metered
  expect((await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action)).toContain('duplicate_ai_review');
});

test('E2E-DUP-AI-2 a nonsense answer is dropped, not stored; a single pair can be asked again; unknown pair is 404 @p2', async ({ request }) => {
  await call(request, 'POST', '/api/settings', { use_llm: 1 });
  await person(request, { name: 'Dr. Garbage Test', employer: 'X' }); await person(request, { name: 'Dr. Garbage Test', employer: 'Y' });
  const p = (await open(request))[0];
  const r = await call(request, 'POST', '/api/duplicates/ai-review', { id: p.id }); expect(r.json).toMatchObject({ reviewed: [], failed: 1 });
  expect((await open(request))[0].ai_verdict).toBeNull();
  expect((await call(request, 'POST', '/api/duplicates/ai-review', { id: 9999 })).status).toBe(404);
});

test('E2E-DUP-AI-3 only profile fields reach the model: no email, phone number or id @p1', async ({ request }) => {
  await call(request, 'POST', '/api/settings', { use_llm: 1 });
  await person(request, { name: 'Dr. Privat Person', employer: 'Klinik A', email: 'geheim.adresse@klinik.test', mobile: '0171 9998887' }); await person(request, { name: 'Dr. Privat Person', employer: 'Klinik A' });
  await call(request, 'POST', '/api/duplicates/ai-review', {});
  const log = await simLog(request, 'llm');
  const sent = JSON.stringify(log); expect(sent).toContain('Privat Person'); expect(sent).not.toContain('geheim.adresse'); expect(sent).not.toContain('9998887');
});
