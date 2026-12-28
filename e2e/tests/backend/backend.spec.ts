// Backend tests (phase B). Each test name starts with the ID from docs/TEST-PLAN.md.
import { test, expect } from '@playwright/test';
import { API, SIM, simBase, simFault, MANAGER, OWNER, reset, call, tick, advance, mkCandidate, mkPosition, sendFirst, smtpDeliver, mailbox, simLog, trustReplies } from './helpers';

test.beforeEach(async ({ request }) => reset(request));

// ---------------------------------------------------------------- operations
test('E2E-OPS-1 health and readiness @smoke @p1', async ({ request }) => {
  expect((await request.get(API + '/healthz')).ok()).toBeTruthy();
  expect(((await (await request.get(API + '/readyz')).json()) as any).ok).toBe(true);
});
test('E2E-OPS-3/4 production mode: no test endpoints, auth enforced @smoke @p1', async ({ request }) => {
  const P = process.env.PROD_URL || 'http://app-prod:8080';
  expect((await request.post(P + '/test/clock', { data: { now: '2030-01-01T00:00:00Z' } })).status()).toBe(404);
  expect((await request.post(P + '/test/reset')).status()).toBe(404);
  for (const [m, p] of [['GET', '/api/candidates'], ['POST', '/api/search'], ['GET', '/api/usage'], ['GET', '/api/audit'], ['POST', '/api/kill']]) expect((await request.fetch(P + p, { method: m })).status(), p).toBe(401);
  expect((await request.fetch(P + '/api/candidates', { headers: { authorization: 'Bearer wrong' } })).status()).toBe(401);
  expect((await request.fetch(P + '/api/candidates', { headers: { authorization: 'Bearer prod-owner-secret' } })).status()).toBe(200);
});

// ---------------------------------------------------------------- contact, guards, human in the loop
test('E2E-CON-4 an approved message reaches the mailbox with an opt-out link @smoke @p1', async ({ request }) => {
  const c = await mkCandidate(request); const pos = await mkPosition(request);
  const r = await sendFirst(request, c.id, pos); expect(r.json).toMatchObject({ sent: true, channel: 'email' });
  await expect.poll(async () => (await mailbox(request, c.email!)).length, { timeout: 10000 }).toBe(1);
  const msg = JSON.stringify((await mailbox(request, c.email!))[0]);
  expect(msg).toContain('/optout/'); expect(msg).toContain('Stellenangebot');
});
test('E2E-HIL-1 nothing is sent by itself, however long the clock runs @smoke @p1', async ({ request }) => {
  const c = await mkCandidate(request); const pos = await mkPosition(request);
  const draft = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos });
  await advance(request, 10); await tick(request);
  expect((await call(request, 'GET', '/api/messages?state=sent')).json).toHaveLength(0);
  expect((await call(request, 'GET', '/api/messages?state=draft')).json).toHaveLength(1);
  expect((await mailbox(request, c.email!)).length).toBe(0);
  expect(draft.status).toBe(200);
});
test('E2E-HIL-2 follow-up becomes a task with a draft after 2 business days, and is not sent @smoke @p1', async ({ request }) => {
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  await advance(request, 1); expect((await tick(request)).tasks).toBe(0);
  await advance(request, 1); expect((await tick(request)).tasks).toBe(1);
  const tasks = (await call(request, 'GET', '/api/tasks?kind=follow_up')).json;
  expect(tasks).toHaveLength(1); expect(tasks[0].draft).toBeTruthy();
  expect((await call(request, 'GET', '/api/messages?state=sent')).json).toHaveLength(1);       // still only the first message
  expect((await call(request, 'GET', '/api/alerts')).json.some((a: any) => a.kind === 'follow_up_due')).toBe(true);
});
test('E2E-HIL-3 holidays and weekends are skipped (Christmas 2026) @p1', async ({ request }) => {
  await request.post(API + '/test/clock', { data: { now: '2026-12-23T09:00:00Z' } });        // Wednesday
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  const due = (await call(request, 'GET', `/api/candidates/${c.id}`)).json.due_at as string;
  expect(due.slice(0, 10)).toBe('2026-12-28');                                              // 24th, then 25/26 holidays, 27 Sunday
});
test('E2E-CON-6 second attempt, then the verification inbox @p1', async ({ request }) => {
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  await advance(request, 2); await tick(request);
  const t = (await call(request, 'GET', '/api/tasks?kind=follow_up')).json[0];
  expect((await call(request, 'POST', `/api/tasks/${t.id}/approve`, {})).json.sent).toBe(true);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('second_sent');
  await advance(request, 2); await tick(request);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('verify');
  expect((await call(request, 'GET', '/api/tasks?kind=verify_contact')).json).toHaveLength(1);
});
test('E2E-HIL-12 do-not-contact, quiet hours, daily limit and closed role each block a send, with a reason @p1', async ({ request }) => {
  const pos = await mkPosition(request);
  const a = await mkCandidate(request); await call(request, 'POST', '/api/dnc', { candidate_id: a.id });
  expect((await sendFirst(request, a.id, pos)).json).toMatchObject({ sent: false, reason: 'do_not_contact' });
  const b = await mkCandidate(request); await request.post(API + '/test/clock', { data: { now: '2026-12-14T21:30:00Z' } });  // 22:30 Berlin
  expect((await sendFirst(request, b.id, pos)).json).toMatchObject({ sent: false, reason: 'quiet_hours' });
  await request.post(API + '/test/clock', { data: { now: '2026-12-26T09:00:00Z' } });                                        // public holiday
  expect((await sendFirst(request, (await mkCandidate(request)).id, pos)).json.reason).toBe('quiet_hours');
  await request.post(API + '/test/clock', { data: { now: '2026-12-14T09:00:00Z' } });
  await call(request, 'POST', '/api/settings', { daily_limit_email: 1 });
  expect((await sendFirst(request, (await mkCandidate(request)).id, pos)).json.sent).toBe(true);
  expect((await sendFirst(request, (await mkCandidate(request)).id, pos)).json.reason).toBe('daily_limit');
  await call(request, 'POST', '/api/settings', { daily_limit_email: 50 });
  const closed = await mkPosition(request, 'closed');
  expect((await sendFirst(request, (await mkCandidate(request)).id, closed)).json.reason).toBe('role_not_open');
  expect((await mailbox(request, a.email!)).length).toBe(0);
});
test('E2E-ROL-4 the same person never gets two first messages @p1', async ({ request }) => {
  const c = await mkCandidate(request); const p1 = await mkPosition(request), p2 = await mkPosition(request);
  expect((await sendFirst(request, c.id, p1)).json.sent).toBe(true);
  expect((await sendFirst(request, c.id, p2)).json).toMatchObject({ sent: false, reason: 'first_contact_done' });
});
test('E2E-ROL-3 closing a role cancels its drafts and stops outreach @p1', async ({ request }) => {
  const pos = await mkPosition(request); const c = await mkCandidate(request);
  const m = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos });
  expect((await call(request, 'POST', `/api/positions/${pos}/state`, { state: 'closed' })).json.cancelled).toBe(1);
  expect((await call(request, 'POST', `/api/messages/${m.json.message_id}/approve`, {})).status).toBe(409);
});
test('E2E-CON-5 the opt-out page\'s button puts the person on the do-not-contact list at once (MSG-10) @p1', async ({ request }) => {
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  const token = /\/optout\/(\w+)/.exec(JSON.stringify((await mailbox(request, c.email!))[0]))![1];
  expect((await request.get(`${API}/optout/${token}`)).ok()).toBeTruthy();                       // the page only
  expect((await request.post(`${API}/optout/${token}`, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, data: '' })).ok()).toBeTruthy();
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('dnc');
  await advance(request, 3); expect((await tick(request)).tasks).toBe(0);                    // no follow-up for an opted-out person
  const f = await mkCandidate(request); void f;
});
test('E2E-HIL-4/5/6 decisions are recorded, 8 of 8 gives a suggestion, only the owner accepts @p1', async ({ request }) => {
  const pos = await mkPosition(request);
  for (let i = 0; i < 8; i++) { const c = await mkCandidate(request, { prof: 'mfa' }); await sendFirst(request, c.id, pos); }
  await advance(request, 2); expect((await tick(request)).tasks).toBe(8);
  expect((await call(request, 'GET', '/api/suggestions')).json).toHaveLength(0);
  const tasks = (await call(request, 'GET', '/api/tasks?kind=follow_up')).json;
  for (const t of tasks) await call(request, 'POST', `/api/tasks/${t.id}/approve`, {});
  const decisions = (await call(request, 'GET', '/api/decisions')).json.filter((d: any) => d.kind === 'follow_up');
  expect(decisions).toHaveLength(8); expect(decisions.every((d: any) => d.outcome === 'accepted' && d.prof === 'mfa')).toBe(true);
  const sug = (await call(request, 'GET', '/api/suggestions')).json; expect(sug).toHaveLength(1); expect(sug[0]).toMatchObject({ kind: 'follow_up', prof: 'mfa', evidence: 8 });
  expect((await call(request, 'POST', `/api/suggestions/${sug[0].id}/accept`, { level: 2 }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', `/api/suggestions/${sug[0].id}/accept`, { level: 2 }, OWNER)).status).toBe(200);
  expect((await call(request, 'GET', '/api/rules')).json[0]).toMatchObject({ kind: 'follow_up', prof: 'mfa', level: 2 });
});
test('E2E-HIL-4b an edited draft is recorded as edited; a rejected task as rejected @p1', async ({ request }) => {
  const pos = await mkPosition(request); const a = await mkCandidate(request), b = await mkCandidate(request);
  await sendFirst(request, a.id, pos); await sendFirst(request, b.id, pos); await advance(request, 2); await tick(request);
  const [t1, t2] = (await call(request, 'GET', '/api/tasks?kind=follow_up')).json;
  await call(request, 'POST', `/api/tasks/${t1.id}/approve`, { body: 'Angepasster Text.' }); await call(request, 'POST', `/api/tasks/${t2.id}/reject`, {});
  const outcomes = (await call(request, 'GET', '/api/decisions')).json.filter((d: any) => d.kind === 'follow_up').map((d: any) => d.outcome).sort();
  expect(outcomes).toEqual(['edited', 'rejected']);
});
test('E2E-HIL-7 never-automatic steps cannot be automated; only the owner can loosen @p1', async ({ request }) => {
  for (const kind of ['first', 'offer', 'reject', 'delete']) expect((await call(request, 'POST', '/api/rules', { kind, prof: 'mfa', level: 4 })).status, kind).toBe(403);
  expect((await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 4 }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/settings/loosen', { kind: 'first', on: true }, MANAGER)).status).toBe(403);
});
test('E2E-HIL-8/11 automatic follow-up: undo window, audit trail with rule and evidence @p1', async ({ request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 4 }); const pos = await mkPosition(request);
  const a = await mkCandidate(request), b = await mkCandidate(request); await sendFirst(request, a.id, pos); await sendFirst(request, b.id, pos);
  await advance(request, 2); const r = await tick(request); expect(r.auto).toBe(2); expect(r.tasks).toBe(0);
  const sched = (await call(request, 'GET', '/api/messages?state=scheduled')).json; expect(sched).toHaveLength(2);
  expect((await mailbox(request, a.email!)).length).toBe(1);                                  // only the first message so far
  expect((await call(request, 'POST', `/api/messages/${sched[0].id}/undo`, {})).json.undone).toBe(true);
  const now = new Date((await (await request.post(API + '/test/advance-business-days', { data: { days: 0 } })).json()).now);
  await request.post(API + '/test/clock', { data: { now: new Date(now.getTime() + 11 * 60000).toISOString() } });
  expect((await tick(request)).sent_scheduled).toBe(1);                                      // only the one that was not undone
  expect((await call(request, 'GET', '/api/messages?state=cancelled')).json).toHaveLength(1);
  const audit = (await call(request, 'GET', '/api/audit')).json;
  const auto = audit.find((x: any) => x.action === 'auto_followup_scheduled'); expect(auto.actor).toMatch(/^rule:\d+/); expect(JSON.parse(auto.detail)).toHaveProperty('rule');
  expect(audit.some((x: any) => x.action === 'auto_undone')).toBe(true);
});
test('E2E-HIL-9 kill switch returns everything to manual, also for queued rules @p1', async ({ request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 4 }); await call(request, 'POST', '/api/kill', { on: true });
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  await advance(request, 2); const r = await tick(request); expect(r.auto).toBe(0); expect(r.tasks).toBe(1);
});
test('E2E-HIL-10 often undoing an automatic action suggests switching the rule off @p2', async ({ request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 4 }); const pos = await mkPosition(request);
  for (let i = 0; i < 3; i++) await sendFirst(request, (await mkCandidate(request)).id, pos);
  await advance(request, 2); await tick(request);
  for (const m of (await call(request, 'GET', '/api/messages?state=scheduled')).json) await call(request, 'POST', `/api/messages/${m.id}/undo`, {});
  expect((await call(request, 'GET', '/api/suggestions')).json.some((s: any) => s.kind === 'switch_off_follow_up')).toBe(true);
});
test('E2E-HIL-14 decisions can be exported and deleted, with no free text @p2', async ({ request }) => {
  const c = await mkCandidate(request, { name: 'Zora Einzigartig' }); await sendFirst(request, c.id, await mkPosition(request));
  const ex = (await call(request, 'GET', '/api/export/decisions')).json; expect(ex.decisions.length).toBe(1); expect(JSON.stringify(ex)).not.toContain('Zora');
  await call(request, 'DELETE', '/api/decisions'); expect((await call(request, 'GET', '/api/decisions')).json).toHaveLength(0);
});

// ---------------------------------------------------------------- replies
const PHRASES: [string, string, string][] = [
  ['Ja, das klingt gut. Rufen Sie mich gerne an.', 'interested', 'interested'], ['Ich bin gerade nicht auf der Suche.', 'not_looking', 'not_looking'],
  ['Die Stelle passt leider nicht zu mir.', 'not_relevant', 'not_relevant'], ['Bitte melden Sie sich im März noch einmal.', 'call_later', 'call_later'],
  ['Diese Person gibt es bei uns nicht.', 'no_such_person', 'invalid_contact'], ['Frau Test arbeitet nicht mehr hier.', 'left_practice', 'invalid_contact'],
  ['Diese E-Mail-Adresse existiert nicht.', 'email_invalid', 'invalid_contact'],
];
for (const [text, intent, state] of PHRASES) {
  test(`E2E-RSP-1 "${text.slice(0, 32)}" is ${intent} @p1`, async ({ request }) => {
  await trustReplies(request);
    const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
    const r = await call(request, 'POST', '/api/replies', { candidate_id: c.id, text, channel: 'email' });
    expect(r.json.intent).toBe(intent);
    const cand = (await call(request, 'GET', `/api/candidates/${c.id}`)).json; expect(cand.state).toBe(state); expect(cand.due_at).toBeNull();
    if (intent === 'call_later') expect(cand.remind_at.slice(0, 10)).toBe('2027-03-01');
    if (state === 'invalid_contact') expect((await call(request, 'GET', '/api/tasks?kind=verify_contact')).json).toHaveLength(1);
    if (intent === 'interested') { expect((await call(request, 'GET', '/api/alerts')).json.some((a: any) => a.kind === 'positive_reply')).toBe(true); expect((await call(request, 'GET', '/api/tasks?kind=propose_screening')).json).toHaveLength(1); }
  });
}
test('E2E-RSP-4 a "call later" reminder is created on the date @p1', async ({ request }) => {
  await trustReplies(request);
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Bitte im März wieder melden.' });
  await request.post(API + '/test/clock', { data: { now: '2027-03-02T09:00:00Z' } }); await tick(request);
  expect((await call(request, 'GET', '/api/tasks?kind=call_later_reminder')).json).toHaveLength(1);
});
test('E2E-RSP-7 by default every class is a proposal; the person confirms and the state changes then @p1', async ({ request }) => {
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  const r = await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, das klingt gut. Rufen Sie mich an.' });
  expect(r.json.intent).toBe('interested'); expect(r.json.confidence).toBeGreaterThan(0.6);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('sent');          // not changed by the engine
  const t = (await call(request, 'GET', '/api/tasks?kind=review_reply')).json; expect(t).toHaveLength(1);
  const rid = (await call(request, 'GET', '/api/replies')).json[0].id;
  expect((await call(request, 'POST', `/api/replies/${rid}/classify`, { intent: 'interested' })).status).toBe(200);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('interested');
  expect((await call(request, 'GET', '/api/decisions')).json.some((d: any) => d.kind === 'classify' && d.outcome === 'accepted')).toBe(true);
});
test('E2E-RSP-8 8 confirmed classes lead to a suggestion; the owner turns it into a rule that applies classes at once @p1', async ({ request }) => {
  const pos = await mkPosition(request);
  for (let i = 0; i < 8; i++) {
    const c = await mkCandidate(request, { prof: 'mfa' }); await sendFirst(request, c.id, pos);
    await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne.' });
    const rid = (await call(request, 'GET', '/api/replies')).json[0].id; await call(request, 'POST', `/api/replies/${rid}/classify`, { intent: 'interested' });
  }
  const sg = (await call(request, 'GET', '/api/suggestions')).json.find((x: any) => x.kind === 'classify'); expect(sg).toBeTruthy();
  expect((await call(request, 'POST', `/api/suggestions/${sg.id}/accept`, { level: 4 }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', `/api/suggestions/${sg.id}/accept`, { level: 4 })).status).toBe(200);
  const d = await mkCandidate(request, { prof: 'mfa' }); await sendFirst(request, d.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: d.id, text: 'Ja, gerne.' });
  expect((await call(request, 'GET', `/api/candidates/${d.id}`)).json.state).toBe('interested');
});
test('E2E-RSP-5 a low-confidence reply is never acted on automatically @p1', async ({ request }) => {
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  const r = await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Hmm, schwer zu sagen.' });
  expect(r.json.confidence).toBeLessThan(0.6);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('sent');
  expect((await call(request, 'GET', '/api/tasks?kind=review_reply')).json).toHaveLength(1);
});
test('E2E-RSP-6 out-of-office: a person reviews it by default, an approved rule postpones the follow-up @p2', async ({ request }) => {
  await trustReplies(request);
  const pos = await mkPosition(request); const a = await mkCandidate(request); await sendFirst(request, a.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: a.id, text: 'Automatische Antwort: Abwesenheit bis 4. Januar' });
  expect((await call(request, 'GET', '/api/tasks?kind=review_ooo')).json).toHaveLength(1);
  await call(request, 'POST', '/api/rules', { kind: 'ooo', prof: 'mfa', level: 4 });
  const b = await mkCandidate(request); await sendFirst(request, b.id, pos); const before = (await call(request, 'GET', `/api/candidates/${b.id}`)).json.due_at;
  await call(request, 'POST', '/api/replies', { candidate_id: b.id, text: 'Out of office: Abwesenheit bis 4. Januar' });
  expect((await call(request, 'GET', `/api/candidates/${b.id}`)).json.due_at > before).toBe(true);
});
test('E2E-RSP-1b a reply by email reaches the app through IMAP @smoke @p1', async ({ request }) => {
  await trustReplies(request);
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
  await smtpDeliver(c.email!, 'recruiting@praxis.test', 'Re: Stellenangebot', 'Ja, das klingt gut. Rufen Sie mich an.');
  await expect.poll(async () => (await call(request, 'POST', '/api/mail/poll', {})).json.processed, { timeout: 15000 }).toBeGreaterThanOrEqual(1);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('interested');
  expect((await call(request, 'POST', '/api/mail/poll', {})).json.processed).toBe(0);         // already read
});

// ---------------------------------------------------------------- WhatsApp
test('E2E-CON-1 WhatsApp: template first, free text only after the person answered @smoke @p1', async ({ request }) => {
  await trustReplies(request);
  const c = await mkCandidate(request, { email: null, mobile: '4915100000001' }); const pos = await mkPosition(request);
  expect((await sendFirst(request, c.id, pos)).json).toMatchObject({ sent: true, channel: 'whatsapp' });
  let log = await simLog(request, 'whatsapp'); expect(log[0].body.type).toBe('template');
  await advance(request, 2); await tick(request);
  await request.post(simBase('whatsapp') + '/__sim/whatsapp/inbound', { data: { from: '4915100000001', text: 'Ja, gerne. Rufen Sie mich an.' } });   // webhook to the app
  await expect.poll(async () => (await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('interested');
  const t = (await call(request, 'GET', '/api/tasks?kind=propose_screening')).json; expect(t).toHaveLength(1);
  const m = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, {}); void m;
  log = await simLog(request, 'whatsapp'); expect(log.filter((l: any) => l.path.endsWith('/messages')).length).toBe(1);
});
test('E2E-CON-9 no email and no mobile: blocked with a reason @p1', async ({ request }) => {
  const c = await mkCandidate(request, { email: null }); expect((await sendFirst(request, c.id, await mkPosition(request))).json).toMatchObject({ sent: false, reason: 'no_channel' });
});

// ---------------------------------------------------------------- search, metering, budgets
test('E2E-SRC-1 Google search through the adapter, metered @smoke @p1', async ({ request }) => {
  const r = await call(request, 'POST', '/api/search', { q: 'Internist Düsseldorf' }); expect(r.json.items.length).toBeGreaterThan(0);
  expect((await simLog(request, 'google'))).toHaveLength(1);
  const u = (await call(request, 'GET', '/api/usage')).json; expect(u.rows).toHaveLength(1); expect(u.rows[0]).toMatchObject({ integration: 'google', last_state: 'done' });
});
test('E2E-USE-1 usage rows carry identifiers only, never candidate text (NFR-15) @p1', async ({ request }) => {
  const c = await mkCandidate(request, { name: 'Unverwechselbar Name' }); await sendFirst(request, c.id, await mkPosition(request));
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne. Mein geheimer Satz.' });
  const dump = JSON.stringify((await call(request, 'GET', '/api/usage')).json); expect(dump).not.toContain('Unverwechselbar'); expect(dump).not.toContain('geheimer'); expect(dump).not.toContain(c.email!);
  expect((await call(request, 'GET', '/api/usage')).json.by_integration.map((x: any) => x.integration)).toEqual(expect.arrayContaining(['email', 'llm']));
});
test('E2E-USE-2 a metering failure blocks the provider call: the provider sees nothing @smoke @p1', async ({ request }) => {
  const r = await call(request, 'POST', '/api/search', { q: 'x' }, OWNER, { 'x-fail-metering': '1' });
  expect(r.status).toBe(503); expect(r.json.error).toBe('metering_failed'); expect(await simLog(request, 'google')).toHaveLength(0);
  const c = await mkCandidate(request); const m = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, {});
  const a = await call(request, 'POST', `/api/messages/${m.json.message_id}/approve`, {}, OWNER, { 'x-fail-metering': '1' });
  expect(a.json).toMatchObject({ sent: false, reason: 'metering_failed' }); expect((await mailbox(request, c.email!)).length).toBe(0);
});
test('E2E-USE-5 monthly budget: hard stop at 100 percent, the provider is not called @p1', async ({ request }) => {
  await call(request, 'POST', '/api/settings', { budget_cents_google: 1 });                   // 0.5 cent per query
  expect((await call(request, 'POST', '/api/search', { q: 'a' })).status).toBe(200); expect((await call(request, 'POST', '/api/search', { q: 'b' })).status).toBe(200);
  const r = await call(request, 'POST', '/api/search', { q: 'c' }); expect(r.status).toBe(402); expect(r.json.error).toBe('budget_exceeded');
  expect(await simLog(request, 'google')).toHaveLength(2);
});
test('E2E-SRC-16 a 429 from Google is retried, and every attempt is metered @p1', async ({ request }) => {
  await simFault(request, 'google', '429');
  const r = await call(request, 'POST', '/api/search', { q: 'x' }); expect(r.status).toBe(429);
  const log = await simLog(request, 'google'); expect(log).toHaveLength(3);
  const rows = (await call(request, 'GET', '/api/usage')).json.rows; expect(rows).toHaveLength(3); expect(rows.every((x: any) => x.last_state === 'failed')).toBe(true);
  await simFault(request, 'google', 'off');
  expect((await call(request, 'POST', '/api/search', { q: 'x' })).status).toBe(200);
});

// ---------------------------------------------------------------- ads, sources
test('E2E-ADS-2 campaign: a person approves, the text is checked, the job category is sent @p1', async ({ request }) => {
  const base = { name: 'MFA Düsseldorf', text: 'Wir suchen eine MFA (m/w/d) in Düsseldorf.' };
  expect((await call(request, 'POST', '/api/ads/campaigns', base)).json.error).toBe('approval_required');
  const bad1 = await call(request, 'POST', '/api/ads/campaigns', { ...base, text: 'Wir suchen eine MFA in Düsseldorf.', approved_by_person: true }); expect(bad1.status).toBe(422); expect(bad1.json.issues).toContain('missing (m/w/d)');
  const bad2 = await call(request, 'POST', '/api/ads/campaigns', { ...base, text: 'Junges Team sucht MFA (m/w/d).', approved_by_person: true }); expect(bad2.json.issues).toContain('age reference');
  expect(await simLog(request, 'meta')).toHaveLength(0);                                      // checks run before the provider is called
  const ok = await call(request, 'POST', '/api/ads/campaigns', { ...base, approved_by_person: true }); expect(ok.status).toBe(200);
  expect((await simLog(request, 'meta'))[0].body.special_ad_categories).toEqual(['EMPLOYMENT']);
});
test('E2E-ADS-3 a Meta lead arrives by webhook and enters the pool with source ad @p1', async ({ request }) => {
  await request.post(simBase('meta') + '/__sim/meta/lead', { data: { leadgen_id: 'lead-1', name: 'Mira Test', email: 'mira@example.test' } });
  await expect.poll(async () => (await call(request, 'GET', '/api/candidates')).json.length).toBe(1);
  expect((await call(request, 'GET', '/api/candidates')).json[0]).toMatchObject({ name: 'Mira Test', source: 'ad:meta' });
});
test('E2E-SET-2 LinkedIn search is shown as unavailable; free job board publish and import work @p2', async ({ request }) => {
  expect((await call(request, 'GET', '/api/linkedin/search?q=arzt')).json).toMatchObject({ available: false });
  const pos = await mkPosition(request);
  expect((await call(request, 'POST', '/api/jobboards/stellenmarkt-free/publish', { position_id: pos })).json.status).toBe('published');
  expect((await call(request, 'POST', '/api/jobboards/stellenmarkt-free/import', {})).json.imported).toBe(1);
  expect((await call(request, 'GET', '/api/candidates')).json[0].source).toBe('jobboard:stellenmarkt-free');
});

// ---------------------------------------------------------------- data rules
test('E2E-SRC-14 every candidate needs a source; union membership is refused @p1', async ({ request }) => {
  expect((await call(request, 'POST', '/api/candidates', { name: 'X', prof: 'mfa' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/candidates', { name: 'X', prof: 'mfa', source: 's', note: 'Mitglied der Gewerkschaft' })).status).toBe(422);
});
test('E2E-OPS-6 deletion on request: only the owner, and nothing remains @p1', async ({ request }) => {
  const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request)); await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne.' });
  expect((await call(request, 'DELETE', `/api/candidates/${c.id}`, undefined, MANAGER)).status).toBe(403);
  expect((await call(request, 'DELETE', `/api/candidates/${c.id}`)).status).toBe(200);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).status).toBe(404);
  expect((await call(request, 'GET', '/api/replies')).json).toHaveLength(0); expect((await call(request, 'GET', '/api/messages')).json).toHaveLength(0);
});
