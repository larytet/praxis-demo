// The applicant's status in recruiting.ki (spec INB-13), read on every read and by the stage_changed webhook, kept in its own columns
// next to our own state. Neither changes the other; nothing is written to recruiting.ki. Simulator only.
import { test, expect } from '@playwright/test';
import { reset, call, simBase, simLog, simFault, mkCandidate } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const SIM = () => simBase('recruitingki');
const ap = (n: number, status: string | undefined, o: any = {}) => ({ id: 'ap-' + n, name: 'Testbewerber ' + n, email: `bewerber${n}@mail.example`, phone: '+49 170 555' + String(n).padStart(4, '0'), location: 'Neuss', source: 'Facebook',
  ...(status === undefined ? {} : { pipeline_status: status }), additional_data: { position: 'MFA (m/w/d)' }, created_at: '2026-12-14T08:00:00Z', ...o });
const feed = (request: any, list: any[]) => request.post(SIM() + '/__sim/recruitingki/applicants', { data: { applicants: list } });
const sync = async (request: any) => (await call(request, 'POST', '/api/recruitingki/sync', {})).json;
const clock = (request: any, now: string) => call(request, 'POST', '/test/clock', { now });
const all = async (request: any) => (await call(request, 'GET', '/api/applications?state=all')).json as any[];
const byExt = async (request: any, ext: string) => (await all(request)).find((x) => x.ext_id === ext);
const ours = (x: any) => ({ state: x.state, dismiss_reason: x.dismiss_reason, decided_at: x.decided_at, decided_by: x.decided_by, candidate_id: x.candidate_id, fixed: x.fixed, kind: x.kind });
const setup = async (request: any) => { await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' }); };

test('E2E-RKS-1 every read updates the status of known applicants, undecided, dismissed and accepted; our state, decision and corrections stay as they are @p1', async ({ request }) => {
  await setup(request);
  await feed(request, [ap(1, 'neu'), ap(2, 'neu'), ap(3, 'neu')]);
  expect((await sync(request)).imported).toBe(3);
  const t1 = (await byExt(request, 'ap-1')).rki_status_at;
  expect(await byExt(request, 'ap-1')).toMatchObject({ rki_status: 'neu', state: 'new' });
  const a2 = (await byExt(request, 'ap-2')).id, a3 = (await byExt(request, 'ap-3')).id, a1 = (await byExt(request, 'ap-1')).id;
  await call(request, 'PUT', `/api/applications/${a1}/fix`, { name: 'Korrigierter Name' });
  await call(request, 'POST', `/api/applications/${a2}/dismiss`, { reason: 'not_suitable' });
  await call(request, 'POST', `/api/applications/${a3}/accept`, { prof: 'mfa' });
  const before = Object.fromEntries((await all(request)).map((x) => [x.ext_id, ours(x)]));
  await clock(request, '2026-12-15T10:00:00Z');
  await feed(request, [ap(1, 'Abgelehnt'), ap(2, 'interview'), ap(3, 'eingestellt')]);
  const s = await sync(request);
  expect(s).toMatchObject({ ok: true, imported: 0, seen: 3 });
  const after = await all(request);
  expect(Object.fromEntries(after.map((x) => [x.ext_id, x.rki_status]))).toEqual({ 'ap-1': 'Abgelehnt', 'ap-2': 'interview', 'ap-3': 'eingestellt' });
  for (const x of after) {
    expect(ours(x), x.ext_id).toEqual(before[x.ext_id]);                                                   // our side unchanged
    expect(x.rki_status_at).toBe('2026-12-15T10:00:00.000Z');
  }
  expect(t1).not.toBe(after[0].rki_status_at);
  expect((await byExt(request, 'ap-1')).from_name).toBe('Korrigierter Name');
  expect((await simLog(request, 'recruitingki')).every((x: any) => x.method === 'GET')).toBe(true);    // nothing written there
});

test('E2E-RKS-2 vendor down or an applicant missing from the answer: the last known status stays with its time; a value without a status keeps it too @p1', async ({ request }) => {
  await setup(request);
  await feed(request, [ap(1, 'neu'), ap(2, 'interview')]);
  await sync(request);
  const t = Object.fromEntries((await all(request)).map((x) => [x.ext_id, [x.rki_status, x.rki_status_at]]));
  await clock(request, '2026-12-15T10:00:00Z');
  await feed(request, [ap(1, 'Abgelehnt'), ap(2, 'Abgelehnt')]);
  await simFault(request, 'recruitingki', '500');
  expect((await sync(request)).ok).toBe(false);
  expect(Object.fromEntries((await all(request)).map((x) => [x.ext_id, [x.rki_status, x.rki_status_at]]))).toEqual(t);
  await simFault(request, 'recruitingki', 'off');
  await feed(request, [ap(1, undefined)]);                                                                  // ap-2 missing, ap-1 without a status
  expect((await sync(request)).ok).toBe(true);
  expect(Object.fromEntries((await all(request)).map((x) => [x.ext_id, [x.rki_status, x.rki_status_at]]))).toEqual(t);
});

test('E2E-RKS-3 an unknown value is stored as it is; a purged row gets nothing back; the export holds the status @p1', async ({ request }) => {
  await setup(request);
  await feed(request, [ap(1, 'Warteliste <b>2</b>'), ap(2, 'neu'), ap(3, 'neu')]);
  await sync(request);
  expect((await byExt(request, 'ap-1')).rki_status).toBe('Warteliste <b>2</b>');
  const a2 = (await byExt(request, 'ap-2')).id;
  await call(request, 'POST', `/api/applications/${a2}/dismiss`, { reason: 'spam' });
  await clock(request, '2027-07-20T09:00:00Z'); await call(request, 'POST', '/test/tick', {});           // past the retention period
  let p = await byExt(request, 'ap-2');
  expect([p.state, p.rki_status, p.rki_status_at]).toEqual(['purged', null, null]);
  await feed(request, [ap(1, 'neu'), ap(2, 'Abgelehnt'), ap(3, 'neu')]);
  await sync(request);
  p = await byExt(request, 'ap-2');
  expect([p.state, p.rki_status, p.from_name]).toEqual(['purged', null, '']);
  const a3 = (await byExt(request, 'ap-3')).id;
  const acc = (await call(request, 'POST', `/api/applications/${a3}/accept`, { prof: 'mfa' })).json;
  const exp = (await call(request, 'GET', `/api/candidates/${acc.candidate_id}/export`)).json;
  expect(exp.applications[0]).toMatchObject({ rki_status: 'neu' });
  expect(exp.applications[0].rki_status_at).toBeTruthy();
});

test('E2E-RKS-4 the stage_changed webhook updates the status only; it creates nothing and decides nothing; every page of a long list is read @p1', async ({ request }) => {
  await setup(request);
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_WEBHOOK_SECRET', { value: 'whsec_test-secret' });
  await feed(request, [ap(1, 'neu')]);
  await sync(request);
  const push = async (data: any, event: string) => (await (await request.post(SIM() + '/__sim/recruitingki/push', { data: { data, event } })).json()).delivered_to_app;
  expect(await push({ id: 'ap-1', pipeline_status: 'Abgelehnt' }, 'candidate.stage_changed')).toBe(200);
  expect(await byExt(request, 'ap-1')).toMatchObject({ rki_status: 'Abgelehnt', state: 'new' });
  expect(await push({ id: 'ap-99', pipeline_status: 'neu' }, 'candidate.stage_changed')).toBe(200);
  expect(await all(request)).toHaveLength(1);                                                               // unknown there: nothing created
  // 250 applicants: the oldest ones (page 3) get their status too
  const many = Array.from({ length: 250 }, (_, i) => ap(100 + i, i % 2 ? 'neu' : 'interview', { email: `viele${i}@mail.example`, phone: '' }));
  await feed(request, many); await sync(request);
  await feed(request, many.map((x) => ({ ...x, pipeline_status: 'Abgelehnt' })));
  const s = await sync(request);
  expect(s).toMatchObject({ ok: true, seen: 250 });
  const rows = (await all(request)).filter((x) => x.ext_id !== 'ap-1');
  expect(rows.length).toBeGreaterThan(200);
  expect(rows.every((x) => x.rki_status === 'Abgelehnt')).toBe(true);
  expect((await simLog(request, 'recruitingki')).filter((x: any) => x.path.endsWith('/candidates')).length).toBeLessThanOrEqual(1 + 3 + 3);   // within the vendor's rate limit
  void mkCandidate;
});
