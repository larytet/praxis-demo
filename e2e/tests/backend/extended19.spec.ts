// Settings: every value is checked; the retention periods are the owner's (spec SET-18). A preview shows what a shorter period would
// delete. Every change is audited with the key, the old and the new value.
import { test, expect } from '@playwright/test';
import { reset, call, MANAGER, mkCandidate, tick } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const set = (request: any, body: any, token?: string) => call(request, 'POST', '/api/settings', body, token);
const state = async (request: any) => (await call(request, 'GET', '/api/state')).json;

test('E2E-SET-R1 retention periods: owner only, whole numbers in range, one bad value saves nothing; every change is audited with old and new @p1', async ({ request }) => {
  expect((await state(request)).retention_months).toBe(6);
  expect((await set(request, { retention_months: 3 }, MANAGER)).status).toBe(403);
  expect((await set(request, { decision_retention_months: 12 }, MANAGER)).status).toBe(403);
  expect((await set(request, { follow_days: 3, retention_months: 3 }, MANAGER)).status).toBe(403);                                    // a mixed request is refused as a whole
  expect((await state(request)).follow_days).toBe(2);
  for (const v of [-1, 0, 25, 1.5, '6', null, true, [6]]) expect((await set(request, { retention_months: v })).status, `retention ${JSON.stringify(v)}`).toBe(400);
  for (const v of [-1, 0, 61, 2.5, 'x']) expect((await set(request, { decision_retention_months: v })).status).toBe(400);
  expect((await set(request, { follow_days: 5, retention_months: -1 })).status).toBe(400);
  expect((await state(request))).toMatchObject({ retention_months: 6, follow_days: 2 });                                              // nothing saved
  expect((await set(request, { retention_months: 12 })).status).toBe(200); expect((await set(request, { decision_retention_months: 60 })).status).toBe(200);
  expect((await state(request)).retention_months).toBe(12);
  const aud = (await call(request, 'GET', '/api/audit')).json.filter((x: any) => x.action === 'setting_changed');
  const r = aud.find((x: any) => String(x.detail).includes('"retention_months"'));
  expect(JSON.parse(r.detail)).toEqual({ key: 'retention_months', old: null, new: 12 });
  await set(request, { retention_months: 6 });
  const r2 = (await call(request, 'GET', '/api/audit')).json.filter((x: any) => x.action === 'setting_changed' && String(x.detail).includes('"retention_months"'));
  expect(r2.map((x: any) => JSON.parse(x.detail))).toContainEqual({ key: 'retention_months', old: 12, new: 6 });
});

test('E2E-SET-R2 the other settings are range-checked too; usual values (zero limits, off switches) still work; managers keep their keys @p1', async ({ request }) => {
  const bad: any[] = [{ daily_limit_email: -5 }, { daily_limit_email: 'many' }, { follow_days: 0 }, { quiet_from: 24 }, { quiet_to: -1 }, { use_llm: 2 }, { min_confidence: 1.5 },
    { min_score: 101 }, { budget_cents_google: -1 }, { 'budget_cents_../x': 5 }, { daily_calls_google: 2.5 }, { search_approval_cents: -1 }, { rki_sync_minutes: -1 },
    { inbound_sla_days: 0 }, { info_duty_days: 0 }, { llm_model: 5 }, { default_search: 'sometimes' }, { waterfall_stop: 'never' }, { unknown_key: 1 }, {}];
  for (const b of bad) expect((await set(request, b)).status, JSON.stringify(b)).toBe(400);
  for (const ok of [{ daily_limit_email: 0 }, { daily_calls_emailfinder: 0 }, { budget_cents_llm: 0 }, { rki_sync_minutes: 0 }, { mailbox_applications: 0 }, { use_llm: 1 },
    { min_confidence: 0.75 }, { quiet_from: 21 }, { default_search: 'none' }, { llm_model: 'claude-sonnet-5-6' }]) expect((await set(request, ok)).status, JSON.stringify(ok)).toBe(200);
  expect((await set(request, { follow_days: 3 }, MANAGER)).status).toBe(200);                                                          // who may edit is unchanged
});

test('E2E-SET-R3 the preview counts what a shorter period would delete (not the talent pool); the next clean-up does it @p1', async ({ request }) => {
  const app = (await call(request, 'POST', '/api/applications/inbound', { channel: 'email', from_email: 'alt@mail.example', text: 'Ich bewerbe mich als MFA in Neuss.\nGruß\nAlt Person' })).json.id;
  await call(request, 'POST', `/api/applications/${app}/dismiss`, { reason: 'spam' });
  const rej = await mkCandidate(request, { name: 'Abgelehnt Alt' }); await call(request, 'POST', `/api/candidates/${rej.id}/reject`, {});
  const pool = await mkCandidate(request, { name: 'Pool Person' }); await call(request, 'POST', `/api/candidates/${pool.id}/reject`, {});
  await call(request, 'POST', `/api/candidates/${pool.id}/talent-pool`, { consent: true, months: 12 });
  const now = (await state(request)).now as string;
  await call(request, 'POST', '/test/clock', { now: new Date(Date.parse(now) + 75 * 86400_000).toISOString().replace(/\.\d+Z$/, 'Z') });   // about 2.5 months later
  expect((await call(request, 'GET', '/api/retention/preview?months=6')).json).toMatchObject({ months: 6, applications: 0, candidates: 0, current: 6 });
  expect((await call(request, 'GET', '/api/retention/preview?months=2')).json).toMatchObject({ applications: 1, candidates: 1 });     // the pool person is not counted
  for (const m of ['0', '25', 'x', '']) expect((await call(request, 'GET', `/api/retention/preview?months=${m}`)).status).toBe(400);
  await tick(request); expect((await call(request, 'GET', `/api/candidates/${rej.id}`)).status).toBe(200);                           // still 6 months: nothing deleted
  await set(request, { retention_months: 2 }); await tick(request);
  expect((await call(request, 'GET', `/api/candidates/${rej.id}`)).status).toBe(404);
  expect((await call(request, 'GET', `/api/applications/${app}`)).json.state).toBe('purged');
  expect((await call(request, 'GET', `/api/candidates/${pool.id}`)).status).toBe(200);
});
