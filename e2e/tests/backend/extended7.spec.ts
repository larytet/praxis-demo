// Data rules: export (Art. 15), rejection, retention, deletion of decision memory.
import { test, expect } from '@playwright/test';
import { API, MANAGER, reset, call, tick, advance, mkCandidate, mkPosition, sendFirst } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const clock = (request: any, now: string) => request.post(API + '/test/clock', { data: { now } });

test('E2E-DAT-1 the owner exports everything about one person; it is audited and holds no opt-out token @p1', async ({ request }) => {
  const pos = await mkPosition(request); const c = await mkCandidate(request); await sendFirst(request, c.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne.' });
  await call(request, 'POST', `/api/candidates/${c.id}/scorecards`, { scores: { fach: 4 }, notes: 'gut' });
  expect((await call(request, 'GET', `/api/candidates/${c.id}/export`, undefined, MANAGER)).status).toBe(403);
  const e = (await call(request, 'GET', `/api/candidates/${c.id}/export`)).json;
  expect(e.candidate.id).toBe(c.id); expect(e.messages.length).toBeGreaterThan(0); expect(e.replies).toHaveLength(1); expect(e.scorecards).toHaveLength(1);
  expect(JSON.stringify(e)).not.toContain('optout_token');
  expect((await call(request, 'GET', '/api/audit')).json.map((a: any) => a.action)).toContain('candidate_exported');
  expect((await call(request, 'GET', '/api/candidates/99999/export')).status).toBe(404);
});

test('E2E-DAT-2 a rejection is the owner\'s decision: open work stops, the decision is remembered @p1', async ({ request }) => {
  const pos = await mkPosition(request); const c = await mkCandidate(request); await sendFirst(request, c.id, pos); await advance(request, 2); await tick(request);
  expect((await call(request, 'GET', '/api/tasks?kind=follow_up')).json).toHaveLength(1);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/reject`, {}, MANAGER)).status).toBe(403);
  const r = await call(request, 'POST', `/api/candidates/${c.id}/reject`, {}); expect(r.status).toBe(200); expect(r.json.deleted_after).toMatch(/^2027-06-/);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('rejected');
  expect((await call(request, 'GET', '/api/tasks?kind=follow_up')).json).toHaveLength(0);
  await advance(request, 3); await tick(request);                                                              // no follow-up for a rejected person
  expect((await call(request, 'GET', '/api/tasks?kind=follow_up')).json).toHaveLength(0);
  expect((await call(request, 'GET', '/api/decisions')).json.some((d: any) => d.kind === 'reject')).toBe(true);
});

test('E2E-DAT-3 retention: a rejected person is deleted after 6 months, not before; the audit keeps only the id @p1', async ({ request }) => {
  const a = await mkCandidate(request, { name: 'Abgelehnt Person' }); const b = await mkCandidate(request, { name: 'Bleibt Person' });
  await call(request, 'POST', `/api/candidates/${a.id}/reject`, {});
  await clock(request, '2027-06-03T09:00:00Z'); expect((await tick(request)).retention).toBe(0);
  expect((await call(request, 'GET', `/api/candidates/${a.id}`)).status).toBe(200);
  await clock(request, '2027-06-23T09:00:00Z'); expect((await tick(request)).retention).toBe(1);
  expect((await call(request, 'GET', `/api/candidates/${a.id}`)).status).toBe(404);
  expect((await call(request, 'GET', `/api/candidates/${b.id}`)).status).toBe(200);                              // others are untouched
  const aud = (await call(request, 'GET', '/api/audit')).json.find((x: any) => x.action === 'candidate_deleted' && x.actor === 'system:retention');
  expect(aud).toBeTruthy(); expect(JSON.stringify(aud)).not.toContain('Abgelehnt');
  await call(request, 'POST', '/api/settings', { retention_months: 1 }); expect((await tick(request)).retention).toBe(0);
});

test('E2E-DAT-4 decision memory: the owner deletes it; old decisions expire on their own @p2', async ({ request }) => {
  const pos = await mkPosition(request); const c = await mkCandidate(request); await sendFirst(request, c.id, pos);
  expect((await call(request, 'GET', '/api/decisions')).json.length).toBeGreaterThan(0);
  expect((await call(request, 'DELETE', '/api/decisions', undefined, MANAGER)).status).toBe(403);
  expect((await call(request, 'DELETE', '/api/decisions')).json.deleted).toBeGreaterThan(0);
  expect((await call(request, 'GET', '/api/decisions')).json).toHaveLength(0);
  const d = await mkCandidate(request); await sendFirst(request, d.id, pos); expect((await call(request, 'GET', '/api/decisions')).json.length).toBeGreaterThan(0);
  await clock(request, '2029-01-05T09:00:00Z'); await tick(request);                                                // more than 24 months later
  expect((await call(request, 'GET', '/api/decisions')).json).toHaveLength(0);
  expect((await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action)).toEqual(expect.arrayContaining(['decisions_deleted', 'decisions_expired']));
});

// ---------------------------------------------------------------- after the decision (5.9)
const accepted = async (request: any, name = 'Neue Kollegin') => {
  const c = (await call(request, 'POST', '/api/candidates', { name, prof: 'mfa', email: `${name.toLowerCase().replace(/\W/g, '.')}.${Date.now()}@example.test`, source: 'manual' })).json;
  for (const i of ['qualification', 'work_permit', 'references']) await call(request, 'POST', `/api/candidates/${c.id}/eligibility`, { item: i, done: true });
  const o = (await call(request, 'POST', `/api/candidates/${c.id}/offers`, { salary: '40000', valid_days: 7 })).json;
  await call(request, 'POST', `/api/offers/${o.id}/send`, {}); await call(request, 'POST', `/api/offers/${o.id}/respond`, { state: 'accepted' });
  return c;
};

test('E2E-AFT-1 status after the decision needs an accepted offer; notice period needs an end date @p1', async ({ request }) => {
  const open = await mkCandidate(request);
  expect((await call(request, 'POST', `/api/candidates/${open.id}/aftercare`, { stage: 'notice', notice_until: '2027-03-31' })).status).toBe(409);
  const c = await accepted(request);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/aftercare`, { stage: 'sleeping' })).status).toBe(400);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/aftercare`, { stage: 'notice' })).status).toBe(400);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/aftercare`, { stage: 'contract_signed', start_date: '2027-04-01' })).status).toBe(200);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/aftercare`, { stage: 'notice', notice_until: '2027-03-31', start_date: '2027-04-01' }, MANAGER)).status).toBe(200);
  const l = (await call(request, 'GET', '/api/aftercare')).json; expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ cand_name: 'Neue Kollegin', stage: 'notice', start_date: '2027-04-01', done_items: 0, total_items: 6 });
});

test('E2E-AFT-2 during the notice period a reminder task appears every 14 days; no message is sent @p1', async ({ request }) => {
  const c = await accepted(request); await call(request, 'POST', `/api/candidates/${c.id}/aftercare`, { stage: 'notice', notice_until: '2027-03-31' });
  const sentBefore = (await call(request, 'GET', '/api/messages?state=sent')).json.length;
  await clock(request, '2026-12-20T09:00:00Z'); await tick(request); expect((await call(request, 'GET', '/api/tasks?kind=notice_contact')).json).toHaveLength(0);
  await clock(request, '2027-01-05T09:00:00Z'); await tick(request); expect((await call(request, 'GET', '/api/tasks?kind=notice_contact')).json).toHaveLength(1);
  await tick(request); expect((await call(request, 'GET', '/api/tasks?kind=notice_contact')).json).toHaveLength(1);       // not twice for the same period
  await clock(request, '2027-01-20T09:00:00Z'); await tick(request); expect((await call(request, 'GET', '/api/tasks?kind=notice_contact')).json).toHaveLength(1);   // the first one is still open: no pile-up
  const first = (await call(request, 'GET', '/api/tasks?kind=notice_contact')).json[0]; await call(request, 'POST', `/api/tasks/${first.id}/approve`, {});          // a person got in touch
  await clock(request, '2027-02-05T09:00:00Z'); await tick(request); expect((await call(request, 'GET', '/api/tasks?kind=notice_contact')).json).toHaveLength(1);   // the next period: a new reminder
  expect((await call(request, 'GET', '/api/messages?state=sent')).json.length).toBe(sentBefore);
  await call(request, 'POST', `/api/candidates/${c.id}/aftercare`, { stage: 'started' });                          // started: no more reminders
  const second = (await call(request, 'GET', '/api/tasks?kind=notice_contact')).json[0]; expect((await call(request, 'POST', `/api/tasks/${second.id}/approve`, {})).status).toBe(200);   // the 2nd finished task of one kind for the same person (was a 500)
  await clock(request, '2027-03-01T09:00:00Z'); await tick(request); expect((await call(request, 'GET', '/api/tasks?kind=notice_contact')).json).toHaveLength(0);
});

test('E2E-AFT-3 onboarding checklist: items can be ticked and are counted @p2', async ({ request }) => {
  const c = await accepted(request); await call(request, 'POST', `/api/candidates/${c.id}/aftercare`, { stage: 'preboarding', start_date: '2027-04-01' });
  const items = (await call(request, 'GET', `/api/candidates/${c.id}/onboarding`)).json; expect(items).toHaveLength(6); expect(items.every((i: any) => !i.done)).toBe(true);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/onboarding`, { item: 'nonsense', done: true })).status).toBe(404);
  await call(request, 'POST', `/api/candidates/${c.id}/onboarding`, { item: 'equipment', done: true }); await call(request, 'POST', `/api/candidates/${c.id}/onboarding`, { item: 'system_access', done: true });
  expect((await call(request, 'GET', '/api/aftercare')).json[0].done_items).toBe(2);
});

test('E2E-AFT-4 talent pool: consent is required and recorded; a re-contact task every 6 months; it ends with the time limit @p1', async ({ request }) => {
  const c = await mkCandidate(request, { name: 'Zweite Wahl' });
  expect((await call(request, 'POST', `/api/candidates/${c.id}/talent-pool`, { months: 12 })).status).toBe(400);                  // no consent
  expect((await call(request, 'POST', `/api/candidates/${c.id}/talent-pool`, { consent: true }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/talent-pool`, { consent: true, months: 36 })).status).toBe(400);
  await call(request, 'POST', `/api/candidates/${c.id}/reject`, {});
  const added = await call(request, 'POST', `/api/candidates/${c.id}/talent-pool`, { consent: true, months: 12 }); expect(added.status).toBe(200);
  expect((await call(request, 'GET', '/api/talent-pool')).json).toHaveLength(1);
  await clock(request, '2027-07-01T09:00:00Z'); await tick(request);                                                              // past 6 months of retention: the pool protects the person
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).status).toBe(200);
  expect((await call(request, 'GET', '/api/tasks?kind=talent_recontact')).json).toHaveLength(1);
  await clock(request, '2027-12-20T09:00:00Z'); await tick(request);                                                              // the pool period (until 2027-12-16) is over
  expect((await call(request, 'GET', '/api/talent-pool')).json).toHaveLength(0);
  expect((await call(request, 'GET', '/api/audit')).json.map((a: any) => a.action)).toEqual(expect.arrayContaining(['talent_pool_added', 'talent_pool_expired']));
  await tick(request); expect((await call(request, 'GET', `/api/candidates/${c.id}`)).status).toBe(404);                         // out of the pool: normal retention applies
});

test('E2E-AFT-5 erasure removes after-decision data too; a do-not-contact person cannot join the pool @p1', async ({ request }) => {
  const c = await accepted(request, 'Loesch Mich'); await call(request, 'POST', `/api/candidates/${c.id}/aftercare`, { stage: 'preboarding' });
  await call(request, 'POST', `/api/candidates/${c.id}/talent-pool`, { consent: true });
  await call(request, 'DELETE', `/api/candidates/${c.id}`);
  expect((await call(request, 'GET', '/api/aftercare')).json).toHaveLength(0); expect((await call(request, 'GET', '/api/talent-pool')).json).toHaveLength(0);
  const d = await mkCandidate(request); await call(request, 'POST', '/api/dnc', { candidate_id: d.id });
  expect((await call(request, 'POST', `/api/candidates/${d.id}/talent-pool`, { consent: true })).status).toBe(409);
});
