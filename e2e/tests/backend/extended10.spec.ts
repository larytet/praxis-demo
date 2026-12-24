// Duplicate detection across sources (SRC-5): pairs, verdicts, review queue, merge per field, unmerge, safety.
import { test, expect } from '@playwright/test';
import { MANAGER, reset, call, mkPosition, sendFirst } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
let n = 0;
const add = async (request: any, o: any) => { n++; const r = await call(request, 'POST', '/api/candidates', { source: 'manual', prof: 'doctor', email: `dup${n}.${Date.now()}@example.test`, ...o }); expect(r.status).toBe(200); return r.json.id as number; };
const queue = async (request: any, state = 'open') => (await call(request, 'GET', `/api/duplicates?state=${state}`)).json as any[];
const pair = (q: any[], a: number, b: number) => q.find((p) => (p.a_id === a && p.b_id === b) || (p.a_id === b && p.b_id === a));

test('E2E-DUP-1 a shared email or phone number with the same profession is "likely"; the reason names what agrees @p1', async ({ request }) => {
  const a = await add(request, { name: 'Dr. med. Anna Müller', source: 'register:aek', email: 'anna@praxis.test' });
  const b = await add(request, { name: 'A. Mueller', source: 'jobboard:indeed', email: 'ANNA@praxis.test' });             // different spelling, same email (case ignored)
  const c = await add(request, { name: 'Anna M.', mobile: '+49 151 2345678', email: 'x1@example.test' });
  const d = await add(request, { name: 'Zu Anderer', mobile: '0151 2345678', email: 'x2@example.test' });                  // same mobile in another format
  const q = await queue(request);
  expect(pair(q, a, b)).toMatchObject({ verdict: 'likely', pairing: 'email' }); expect(pair(q, a, b).reason).toContain('Agree: email'); expect(pair(q, a, b).reason).toContain('profession');
  expect(pair(q, c, d)).toMatchObject({ verdict: 'likely', pairing: 'mobile' });
  expect(q[0].verdict).toBe('likely');                                                                                      // likely ones first
  expect(q[0].a.name).toBeTruthy(); expect(q[0].b.email).toBeTruthy();                                                      // both profiles side by side
});

test('E2E-DUP-2 a name alone is never more than "possible": order, umlauts, titles, sound and hyphenated names @p1', async ({ request }) => {
  const a = await add(request, { name: 'Dr. Anna Schmidt' });
  const b = await add(request, { name: 'Schmitt, Anna' });                                                                  // order and spelling: sounds alike
  const c = await add(request, { name: 'Anna Meier-Schmidt' });                                                             // hyphenated surname: 2 shared parts
  const e = await add(request, { name: 'Anna Schmidt' });                                                                   // the same normalised name
  const q = await queue(request);
  for (const [x, y] of [[a, e], [a, b], [a, c]] as const) { const p = pair(q, x, y); expect(p, `${x}-${y}`).toBeTruthy(); expect(p.verdict).toBe('possible'); }
  expect(pair(q, a, e).reason).toContain('never enough');
  expect(pair(q, a, e).pairing).toBe('name'); expect(pair(q, a, c).pairing).toBe('name_parts'); expect(pair(q, a, b).pairing).toBe('phonetic');
  expect(q.every((p: any) => p.verdict !== 'likely')).toBe(true);
});

test('E2E-DUP-3 different professions with the same name are different people; unrelated names make no pair @p1', async ({ request }) => {
  const doc = await add(request, { name: 'Maria Weber', prof: 'doctor' }); const mfa = await add(request, { name: 'Maria Weber', prof: 'mfa' });
  await add(request, { name: 'Boris Weiß' }); await add(request, { name: 'Clara Hoffmann' }); await add(request, { name: 'Testperson 1' }); await add(request, { name: 'Testperson 2' });
  const q = await queue(request); expect(pair(q, doc, mfa)).toBeUndefined(); expect(q).toHaveLength(0);
  const shared = await add(request, { name: 'Maria W.', prof: 'mfa', email: 'm@praxis.test' }); const other = await add(request, { name: 'M. Weber', prof: 'doctor', email: 'm@praxis.test' });
  expect(pair(await queue(request), shared, other)).toMatchObject({ verdict: 'possible' });                                  // same email but a conflict: a person must look
  expect(pair(await queue(request), shared, other).reason).toContain('Conflict: profession');
});

test('E2E-DUP-4 "different people" is remembered: the pair does not come back on the next scan @p1', async ({ request }) => {
  const a = await add(request, { name: 'Peter Wagner' }); const b = await add(request, { name: 'Wagner Peter' });
  const p = pair(await queue(request), a, b); expect(p.verdict).toBe('possible');
  expect((await call(request, 'POST', `/api/duplicates/${p.id}/decide`, { decision: 'different' }, MANAGER)).status).toBe(200);
  expect((await call(request, 'POST', '/api/duplicates/scan', {})).json.new_pairs).toBe(0);
  expect(await queue(request)).toHaveLength(0); expect(await queue(request, 'different')).toHaveLength(1);
  expect((await call(request, 'POST', `/api/duplicates/${p.id}/decide`, { decision: 'merge', keep: 'a' })).status).toBe(409);
  expect((await call(request, 'GET', `/api/candidates/${a}`)).status).toBe(200); expect((await call(request, 'GET', `/api/candidates/${b}`)).status).toBe(200);
});

test('E2E-DUP-5 merge per field keeps the history of both; nothing is merged without a person @p1', async ({ request }) => {
  const pos = await mkPosition(request);
  const a = await add(request, { name: 'Anna Berger', email: 'anna.berger@praxis.test', source: 'register:aek', score: 70 });
  const b = await add(request, { name: 'Anna Berger', mobile: '0170 1112223', email: 'anna.berger@praxis.test', source: 'jobboard:indeed', score: 90 });
  await sendFirst(request, a, pos); await call(request, 'POST', '/api/replies', { candidate_id: a, text: 'Ja, gerne.' });
  await call(request, 'POST', `/api/candidates/${b}/scorecards`, { scores: { fach: 5 }, notes: 'stark' });
  expect((await call(request, 'GET', `/api/candidates/${a}`)).json.name).toBe('Anna Berger');                                // not merged by itself
  const p = pair(await queue(request), a, b); expect(p.verdict).toBe('likely');
  expect((await call(request, 'POST', `/api/duplicates/${p.id}/decide`, { decision: 'merge' })).status).toBe(400);
  expect((await call(request, 'POST', `/api/duplicates/${p.id}/decide`, { decision: 'merge', keep: 'a', take: { age: 'other' } })).status).toBe(400);
  const m = await call(request, 'POST', `/api/duplicates/${p.id}/decide`, { decision: 'merge', keep: 'a', take: { mobile: 'other', score: 'other' } }, MANAGER);
  expect(m.status).toBe(200); expect(m.json.keep).toBe(a);
  expect((await call(request, 'GET', `/api/candidates/${b}`)).status).toBe(404);
  const kept = (await call(request, 'GET', `/api/candidates/${a}`)).json; expect(kept).toMatchObject({ mobile: '0170 1112223', score: 90, source: 'register:aek' });
  expect((await call(request, 'GET', `/api/candidates/${a}/export`)).json).toMatchObject({ replies: [expect.anything()], scorecards: [expect.anything()] });  // the history of both is on one record
  expect((await queue(request, 'merged'))).toHaveLength(1);
  expect((await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action)).toContain('duplicate_merged');
});

test('E2E-DUP-6 a duplicate of a do-not-contact person inherits that status; contacts stay blocked @p1', async ({ request }) => {
  const a = await add(request, { name: 'Sabine Klein', email: 'sabine@praxis.test' }); const b = await add(request, { name: 'Sabine Klein', email: 'sabine@praxis.test', mobile: '0171 5556667' });
  await call(request, 'POST', '/api/dnc', { candidate_id: b });
  const p = pair(await queue(request), a, b);
  await call(request, 'POST', `/api/duplicates/${p.id}/decide`, { decision: 'merge', keep: 'a' });
  expect((await call(request, 'GET', `/api/candidates/${a}`)).json.state).toBe('dnc');
  expect((await call(request, 'POST', '/api/candidates', { name: 'Sabine K.', prof: 'doctor', mobile: '0171 5556667', source: 'manual' })).status).toBe(409);       // the dropped contact is still on the suppression list
  const d = await call(request, 'POST', `/api/candidates/${a}/propose-first`, {}); expect((await call(request, 'POST', `/api/messages/${d.json.message_id}/approve`, {})).json.sent).toBe(false);   // the send guard still blocks
});

test('E2E-DUP-7 unmerge restores the dropped record with its id, its rows and the keeper\'s old values @p1', async ({ request }) => {
  const pos = await mkPosition(request);
  const a = await add(request, { name: 'Tim Bauer', email: 'tim@praxis.test', score: 60 }); const b = await add(request, { name: 'Tim Bauer', email: 'tim@praxis.test', mobile: '0172 9998887', score: 95 });
  await sendFirst(request, b, pos); await call(request, 'POST', '/api/replies', { candidate_id: b, text: 'Ja, gerne.' });
  const p = pair(await queue(request), a, b);
  await call(request, 'POST', `/api/duplicates/${p.id}/decide`, { decision: 'merge', keep: 'a', take: { score: 'other', mobile: 'other' } });
  expect((await call(request, 'GET', `/api/candidates/${a}`)).json.score).toBe(95);
  const u = await call(request, 'POST', `/api/duplicates/${p.id}/unmerge`, {}, MANAGER); expect(u.status).toBe(200); expect(u.json.restored).toBe(b);
  const ra = (await call(request, 'GET', `/api/candidates/${a}`)).json, rb = (await call(request, 'GET', `/api/candidates/${b}`)).json;
  expect(ra.score).toBe(60); expect(ra.mobile ?? null).toBeNull(); expect(rb).toMatchObject({ id: b, name: 'Tim Bauer', score: 95, mobile: '0172 9998887' });
  expect((await call(request, 'GET', '/api/replies')).json.filter((r: any) => r.candidate_id === b)).toHaveLength(1);        // the reply is back with b
  expect((await call(request, 'GET', '/api/messages?state=sent')).json.filter((m: any) => m.candidate_id === b)).toHaveLength(1);
  expect((await queue(request))).toHaveLength(1);                                                                            // the pair is open for review again
  expect((await call(request, 'POST', `/api/duplicates/${p.id}/unmerge`, {})).status).toBe(404);
});

test('E2E-DUP-8 duplicate rate per source in the metrics; erasure removes pairs and the merge log @p2', async ({ request }) => {
  const a = await add(request, { name: 'Eva Roth', source: 'register:aek', email: 'eva@praxis.test' }); const b = await add(request, { name: 'Eva Roth', source: 'jobboard:indeed', email: 'eva@praxis.test' });
  await add(request, { name: 'Uwe Fink', source: 'jobboard:indeed' });
  const m = (await call(request, 'GET', '/api/metrics')).json.duplicates_by_source;
  expect(m.find((x: any) => x.source === 'jobboard:indeed')).toMatchObject({ candidates: 2, duplicates: 1, rate: 0.5 }); expect(m.find((x: any) => x.source === 'register:aek').duplicates).toBe(0);   // the newer record counts
  const p = pair(await queue(request), a, b); await call(request, 'POST', `/api/duplicates/${p.id}/decide`, { decision: 'merge', keep: 'a' });
  await call(request, 'DELETE', `/api/candidates/${a}`);                                                                     // erasure of the keeper
  expect(await queue(request, 'merged')).toHaveLength(0);
  const x = await add(request, { name: 'Eva Roth', email: 'eva@praxis.test' }); expect(await queue(request)).toHaveLength(0); void x;                    // the dropped record's data is gone too: nothing to pair with
});
