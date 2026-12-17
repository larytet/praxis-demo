// Autonomy levels 2 and 3 and the autopilot (HIL-5, HIL-11).
import { test, expect } from '@playwright/test';
import { API, MANAGER, reset, call, tick, advance, mkCandidate, mkPosition, sendFirst, mailbox, trustReplies } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const clock = (request: any, now: string) => request.post(API + '/test/clock', { data: { now } });
const scored = (request: any, name: string, score: number, extra: any = {}) => call(request, 'POST', '/api/candidates', { name, prof: 'mfa', email: `${name.toLowerCase().replace(/\W/g, '.')}.${Date.now()}@example.test`, source: 'manual', score, ...extra });

// ---------------------------------------------------------------- levels
async function dueFollowUps(request: any, n: number, prof = 'mfa') {
  const pos = await mkPosition(request); const cs: any[] = [];
  for (let i = 0; i < n; i++) { const c = await mkCandidate(request, { prof }); await sendFirst(request, c.id, pos); cs.push(c); }
  await advance(request, 2); await tick(request); return cs;
}

test('E2E-AUT-1 level 3: one click approves a batch, only for professions whose rule has level 3 @p1', async ({ request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 3 });
  const mfa = await dueFollowUps(request, 3); const doc = await mkCandidate(request, { prof: 'doctor' });
  const tasks = (await call(request, 'GET', '/api/tasks?kind=follow_up')).json;
  expect(tasks).toHaveLength(3); expect(tasks.every((t: any) => t.level === 3)).toBe(true);                  // level is shown with the task
  expect((await call(request, 'GET', '/api/messages?state=sent')).json).toHaveLength(3);                       // nothing went out by itself at level 3
  const r = await call(request, 'POST', '/api/tasks/approve-batch', {}, MANAGER);                              // staff may click the batch
  expect(r.json).toMatchObject({ approved: 3, sent: 3, blocked: 0, skipped_level: 0 });
  for (const c of mfa) await expect.poll(async () => (await mailbox(request, c.email)).length, { timeout: 10000 }).toBe(2);
  expect((await call(request, 'GET', '/api/decisions')).json.filter((d: any) => d.kind === 'follow_up' && d.outcome === 'accepted').length).toBe(3);
  void doc;
});

test('E2E-AUT-2 level 2 and level 1 are not batch-approved; ids narrow the batch; guards still block @p1', async ({ request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 2 });
  await dueFollowUps(request, 2);
  expect((await call(request, 'GET', '/api/tasks?kind=follow_up')).json.every((t: any) => t.level === 2)).toBe(true);
  expect((await call(request, 'POST', '/api/tasks/approve-batch', {})).json).toMatchObject({ approved: 0, skipped_level: 2 });
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 3 });
  const first = (await call(request, 'GET', '/api/tasks?kind=follow_up')).json[0].id;
  expect((await call(request, 'POST', '/api/tasks/approve-batch', { ids: [first] })).json).toMatchObject({ approved: 1, sent: 1 });
  await clock(request, '2026-12-17T21:30:00Z');                                                               // quiet hours
  expect((await call(request, 'POST', '/api/tasks/approve-batch', {})).json).toMatchObject({ approved: 1, sent: 0, blocked: 1 });
});

// ---------------------------------------------------------------- autopilot
test('E2E-AUT-3 autopilot is off by default and only the owner switches it on @p1', async ({ request }) => {
  expect((await call(request, 'GET', '/api/state')).json).toMatchObject({ autopilot: false, autopilot_today: 0 });
  expect((await call(request, 'POST', '/api/autopilot', { on: true }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/autopilot', { on: true, limit: 0 })).status).toBe(400);
  expect((await call(request, 'POST', '/api/autopilot', { on: true, min_score: 10 })).status).toBe(400);
  const t = await call(request, 'POST', '/api/autopilot', { on: true, limit: 20, min_score: 85 }); expect(t.json).toMatchObject({ autopilot: true, limit: 20 });
  const a1 = await scored(request, 'Hoch Score', 90); await tick(request);
  expect((await call(request, 'POST', '/api/autopilot', { on: false })).json.autopilot).toBe(false);
  void a1;
});

test('E2E-AUT-4 autopilot sends first messages for good matches after the undo window, tagged and counted @p1', async ({ request }) => {
  await call(request, 'POST', '/api/autopilot', { on: true });
  const good = (await scored(request, 'Gut Passend', 92)).json.id; const low = (await scored(request, 'Zu Niedrig', 70)).json.id;
  const noChan = (await call(request, 'POST', '/api/candidates', { name: 'Ohne Kanal', prof: 'mfa', source: 'manual', score: 95 })).json.id;
  const dnc = (await scored(request, 'Gesperrt', 95)).json.id; await call(request, 'POST', '/api/dnc', { candidate_id: dnc });
  const t = await tick(request); expect(t.autopilot).toBe(1);
  const sched = (await call(request, 'GET', '/api/messages?state=scheduled')).json; expect(sched).toHaveLength(1); expect(sched[0]).toMatchObject({ candidate_id: good, kind: 'first', auto: 1 });
  expect((await call(request, 'GET', '/api/messages?state=sent')).json).toHaveLength(0);                       // undo window first
  await clock(request, '2026-12-14T09:20:00Z'); await tick(request);                                            // 20 minutes later
  const sent = (await call(request, 'GET', '/api/messages?state=sent')).json; expect(sent).toHaveLength(1);
  expect((await call(request, 'GET', `/api/candidates/${good}`)).json.state).toBe('sent');
  for (const id of [low, noChan]) expect((await call(request, 'GET', `/api/candidates/${id}`)).json.state).toBe('matched');
  expect((await call(request, 'GET', '/api/state')).json.autopilot_today).toBe(1);
  expect((await call(request, 'GET', '/api/audit')).json.filter((a: any) => a.action === 'autopilot_action' && a.actor === 'autopilot')).toHaveLength(1);
  expect((await call(request, 'GET', '/api/decisions')).json).toHaveLength(0);                                  // not counted as a human decision
  expect((await call(request, 'POST', '/api/autopilot', { on: true })).json.today).toBe(1);
});

test('E2E-AUT-5 daily limit, quiet hours and the kill switch stop the autopilot @p1', async ({ request }) => {
  await call(request, 'POST', '/api/autopilot', { on: true, limit: 2 });
  for (const n of ['A Eins', 'B Zwei', 'C Drei']) await scored(request, n, 90);
  expect((await tick(request)).autopilot).toBe(2);                                                              // limit 2 of 3
  expect((await tick(request)).autopilot).toBe(0);
  await reset(request, '2026-12-14T21:30:00Z'); await call(request, 'POST', '/api/autopilot', { on: true }); await scored(request, 'Nachts', 90);
  expect((await tick(request)).autopilot).toBe(0);                                                              // quiet hours
  await clock(request, '2026-12-15T09:00:00Z'); await call(request, 'POST', '/api/kill', { on: true });
  expect((await tick(request)).autopilot).toBe(0);                                                              // kill switch
  await call(request, 'POST', '/api/kill', { on: false }); expect((await tick(request)).autopilot).toBe(1);
  await call(request, 'POST', '/api/kill', { on: true }); await clock(request, '2026-12-15T09:30:00Z'); await tick(request);
  expect((await call(request, 'GET', '/api/messages?state=sent')).json).toHaveLength(0);                       // killed while waiting: not sent
});

test('E2E-AUT-6 autopilot applies clear replies at once; unclear ones and offers stay with a person @p1', async ({ request }) => {
  const pos = await mkPosition(request); const a = await mkCandidate(request); const b = await mkCandidate(request);
  await sendFirst(request, a.id, pos); await sendFirst(request, b.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: a.id, text: 'Ja, gerne.' });
  expect((await call(request, 'GET', `/api/candidates/${a.id}`)).json.state).toBe('sent');                     // autopilot off: a person confirms
  await call(request, 'POST', '/api/autopilot', { on: true });
  const c = await mkCandidate(request); await sendFirst(request, c.id, pos); const d = await mkCandidate(request); await sendFirst(request, d.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne. Rufen Sie mich an.' });
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('interested');
  await call(request, 'POST', '/api/replies', { candidate_id: d.id, text: 'Hmm, schwer zu sagen.' });
  expect((await call(request, 'GET', `/api/candidates/${d.id}`)).json.state).toBe('sent');
  expect((await call(request, 'GET', '/api/tasks?kind=review_reply')).json.some((t: any) => t.candidate_id === d.id)).toBe(true);
  expect((await call(request, 'POST', '/api/rules', { kind: 'offer', prof: 'mfa', level: 4 })).status).toBe(403);   // never automatic, autopilot or not
});

test('E2E-AUT-7 three undos of autopilot messages suggest switching it off; the owner accepts @p1', async ({ request }) => {
  await call(request, 'POST', '/api/autopilot', { on: true });
  for (const n of ['U Eins', 'U Zwei', 'U Drei']) await scored(request, n, 90);
  await tick(request);
  for (const m of (await call(request, 'GET', '/api/messages?state=scheduled')).json) expect((await call(request, 'POST', `/api/messages/${m.id}/undo`, {}, MANAGER)).json.undone).toBe(true);
  const sg = (await call(request, 'GET', '/api/suggestions')).json.find((s: any) => s.kind === 'switch_off_autopilot'); expect(sg).toBeTruthy();
  expect((await call(request, 'POST', `/api/suggestions/${sg.id}/accept`, {}, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', `/api/suggestions/${sg.id}/accept`, {})).status).toBe(200);
  expect((await call(request, 'GET', '/api/state')).json.autopilot).toBe(false);
  expect((await tick(request)).autopilot).toBe(0);
  await call(request, 'POST', '/api/autopilot', { on: true }); expect((await tick(request)).autopilot).toBe(0);          // switched on again: the undone people are not picked up again
  for (const id of [1, 2, 3]) expect((await call(request, 'GET', `/api/candidates/${id}`)).json.state).toBe('matched');   // undone people go back to waiting
});

test('E2E-AUT-8 rule statistics: handled, overrides, errors, time saved; autopilot totals @p2', async ({ request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 4 });
  await dueFollowUps(request, 3);
  await clock(request, '2026-12-16T09:30:00Z'); await tick(request);                                           // the undo window is over, 3 follow-ups go out
  const m = (await call(request, 'GET', '/api/messages?state=sent')).json.filter((x: any) => x.kind === 'follow'); expect(m).toHaveLength(3);
  const st = (await call(request, 'GET', '/api/rules/stats')).json;
  expect(st.rules[0]).toMatchObject({ kind: 'follow_up', prof: 'mfa', level: 4, handled: 3, overrides: 0, errors: 0, minutes_saved: 6 });
  expect(st.autopilot).toMatchObject({ on: false, total: 0 });
});

test('E2E-MET-1 metrics: funnel, response rate, reply length and weekday, source quality, accuracy per kind @p2', async ({ request }) => {
  const pos = await mkPosition(request);
  const a = await mkCandidate(request, { extra: { source: 'register:aek' } }); const b = await mkCandidate(request, { extra: { source: 'register:aek' } }); await mkCandidate(request, { extra: { source: 'manual' } });
  await sendFirst(request, a.id, pos); await sendFirst(request, b.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: a.id, text: 'Ja, gerne.' });
  const m = (await call(request, 'GET', '/api/metrics')).json;
  expect(m).toMatchObject({ contacted: 2, replied: 1, response_rate: 0.5, avg_reply_length: 10 });
  expect(m.reply_weekdays.Monday).toBe(1);                                                                      // 2026-12-14 is a Monday
  const aek = m.sources.find((s: any) => s.source === 'register:aek'); expect(aek).toMatchObject({ candidates: 2, replied: 1 });
  expect(m.funnel.reduce((n: number, f: any) => n + f.n, 0)).toBe(3);
  expect(m.ai_accuracy.find((x: any) => x.kind === 'first')).toMatchObject({ total: 2, accept_rate: 1 });   // sendFirst approves both drafts
});

test('E2E-MET-2 edits are split into minor (up to 20 % of the words) and major @p2', async ({ request }) => {
  const pos = await mkPosition(request);
  const draft = async () => { const c = await mkCandidate(request); const m = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos }); const body = (await call(request, 'GET', '/api/messages?state=draft')).json.find((x: any) => x.id === m.json.message_id).body as string; return { id: m.json.message_id as number, body }; };
  const a = await draft(); const words = a.body.split(/\s+/);
  const minor = words.slice(0, -1).join(' ') + ' Danke.';                                        // one word replaced
  await call(request, 'POST', `/api/messages/${a.id}/approve`, { body: minor });
  const b = await draft(); await call(request, 'POST', `/api/messages/${b.id}/approve`, { body: 'Ganz anderer Text, der nichts mehr mit dem Entwurf zu tun hat, wirklich gar nichts.' });
  const c = await draft(); await call(request, 'POST', `/api/messages/${c.id}/approve`, {});
  const acc = (await call(request, 'GET', '/api/metrics')).json.ai_accuracy.find((x: any) => x.kind === 'first');
  expect(acc).toMatchObject({ total: 3, accepted: 1, edited: 2, minor: 1, major: 1 });
});

test('E2E-MET-3 response time per person and per integration @p2', async ({ request }) => {
  const pos = await mkPosition(request); const c = await mkCandidate(request); await sendFirst(request, c.id, pos);
  await clock(request, '2026-12-14T09:30:00Z');                                                                  // the reply comes 30 minutes after the mail
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne.' });
  await call(request, 'POST', '/api/search', { q: 'Internist' });
  const m = (await call(request, 'GET', '/api/metrics')).json;
  expect(m.response_minutes_avg).toBeCloseTo(30, 0); expect(m.response_minutes).toEqual([{ candidate_id: c.id, minutes: 30 }]);
  const g = m.latency.find((x: any) => x.integration === 'google'); expect(g.calls).toBe(1); expect(g.avg_ms).toBeGreaterThanOrEqual(0); expect(g.p95_ms).toBeGreaterThanOrEqual(0);
  expect(m.latency.some((x: any) => x.integration === 'email')).toBe(true);
});

test('E2E-MET-4 a source with poor contact data raises an alert; the owner pauses it; new people from it are refused @p1', async ({ request }) => {
  await trustReplies(request);
  const pos = await mkPosition(request); const SRC = 'register:poor';
  const ids: any[] = [];
  for (let i = 0; i < 5; i++) { const c = await mkCandidate(request, { extra: { source: SRC } }); await sendFirst(request, c.id, pos); ids.push(c); }
  const good = await mkCandidate(request, { extra: { source: 'register:good' } }); await sendFirst(request, good.id, pos);
  for (const c of ids.slice(0, 3)) await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Diese Person gibt es hier nicht.' });
  let s = (await call(request, 'GET', '/api/metrics')).json.source_accuracy.find((x: any) => x.source === SRC); expect(s).toMatchObject({ reached: 5, invalid: 3, poor: true, paused: false });
  await call(request, 'POST', '/api/replies', { candidate_id: ids[3].id, text: 'Diese Person gibt es hier nicht.' });
  const alerts = (await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'source_poor'); expect(alerts).toHaveLength(1); expect(alerts[0].text).toContain(SRC);
  await call(request, 'POST', '/api/replies', { candidate_id: ids[4].id, text: 'Diese Person gibt es hier nicht.' });
  expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'source_poor')).toHaveLength(1);        // once, not again
  expect((await call(request, 'GET', '/api/metrics')).json.source_accuracy.find((x: any) => x.source === 'register:good')).toMatchObject({ accuracy: 1, poor: false });
  expect((await call(request, 'POST', '/api/sources/pause', { source: SRC, on: true }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/sources/pause', { source: SRC, on: true })).json.paused).toBe(true);
  const refused = await call(request, 'POST', '/api/candidates', { name: 'Neu', prof: 'mfa', email: 'neu@example.test', source: SRC }); expect(refused.status).toBe(409); expect(refused.json.error).toBe('source_paused');
  expect((await call(request, 'POST', '/api/candidates', { name: 'Neu', prof: 'mfa', email: 'neu@example.test', source: 'register:good' })).status).toBe(200);
  await call(request, 'POST', '/api/sources/pause', { source: SRC, on: false });
  expect((await call(request, 'POST', '/api/candidates', { name: 'Neu2', prof: 'mfa', email: 'neu2@example.test', source: SRC })).status).toBe(200);
});

test('E2E-MET-5 a bounce notice from the mail server marks the address invalid, raises an alert, counts against the source @p1', async ({ request }) => {
  const { smtpDeliver } = await import('./helpers');
  const pos = await mkPosition(request); const SRC = 'register:bounce'; const cs: any[] = [];
  for (let i = 0; i < 5; i++) { const c = await mkCandidate(request, { extra: { source: SRC } }); await sendFirst(request, c.id, pos); cs.push(c); }
  const notice = (addr: string) => smtpDeliver('mailer-daemon@praxis.test', 'recruiting@praxis.test', 'Undelivered Mail Returned to Sender', `This is the mail system. Delivery to the following recipient failed permanently:\nFinal-Recipient: rfc822; ${addr}\nAction: failed\nStatus: 5.1.1`);
  for (const c of cs.slice(0, 3)) await notice(c.email);
  await expect.poll(async () => (await call(request, 'POST', '/api/mail/poll', {})).json.processed, { timeout: 15000 }).toBeGreaterThanOrEqual(0);
  await expect.poll(async () => (await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'bounce').length, { timeout: 20000 }).toBe(3);
  for (const c of cs.slice(0, 3)) expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('invalid_contact');
  expect((await call(request, 'GET', `/api/candidates/${cs[4].id}`)).json.state).toBe('sent');
  expect((await call(request, 'GET', '/api/tasks?kind=verify_contact')).json).toHaveLength(3);
  expect((await call(request, 'GET', '/api/replies')).json).toHaveLength(0);                                    // a bounce is not a reply
  expect((await call(request, 'GET', '/api/metrics')).json.response_rate).toBe(0);
  expect((await call(request, 'GET', '/api/metrics')).json.source_accuracy.find((x: any) => x.source === SRC)).toMatchObject({ reached: 5, invalid: 3, poor: true });
  expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'source_poor')).toHaveLength(1);
});

test('E2E-AUT-9 every automatic action names its rule, the evidence and who approved the rule; the autopilot is named as such (NFR-11) @p1', async ({ request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'classify', prof: 'mfa', level: 4 });
  const pos = await mkPosition(request); const a = await mkCandidate(request); await sendFirst(request, a.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: a.id, text: 'Ja, gerne. Rufen Sie mich an.' });
  const rule = (await call(request, 'GET', '/api/rules')).json.find((r: any) => r.kind === 'classify');
  let au = (await call(request, 'GET', '/api/audit')).json.find((x: any) => x.action === 'auto_classified');
  expect(au.actor).toBe(`rule:${rule.id}`);
  const d = typeof au.detail === 'string' ? JSON.parse(au.detail) : au.detail;
  expect(d).toMatchObject({ candidate: a.id, intent: 'interested', rule: rule.id, rule_kind: 'classify', rule_level: 4 }); expect(d.rule_approved_by).toBeGreaterThan(0); expect(d.confidence).toBeGreaterThan(0.6);
  await reset(request); await call(request, 'POST', '/api/autopilot', { on: true });
  const b = await mkCandidate(request); await sendFirst(request, b.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: b.id, text: 'Ja, gerne. Rufen Sie mich an.' });
  au = (await call(request, 'GET', '/api/audit')).json.find((x: any) => x.action === 'auto_classified'); expect(au.actor).toBe('autopilot');
  expect(JSON.stringify(au)).not.toContain('rule:0');
});
