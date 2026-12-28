// The applicant's status in recruiting.ki (spec INB-13), read on every read and by the stage_changed webhook, kept in its own columns
// next to our own state. Neither changes the other; nothing is written to recruiting.ki. Simulator only.
import { test, expect } from '@playwright/test';
import { reset, call, simBase, simLog, simFault, mkCandidate, tick, advance } from './helpers';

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

test('E2E-RKS-5 a pipeline_status that is a stage id becomes the stage name and type, read once from the processes; without the permission the id stays as it is @p1', async ({ request }) => {
  await setup(request);
  const S_REJ = '764705ab-503c-45cd-b7d0-6078a51e89ea', S_HIRED = '26ddfa8f-9e2d-4c5d-9a72-aee4963bec33', S_OTHER = '0e921496-ed26-4077-9a08-1e051265d84b';
  const P = 'aaaaaaaa-1111-4222-8333-444444444444';
  await request.post(SIM() + '/__sim/recruitingki/processes', { data: { processes: [{ id: P, titel: 'MFA Neuss', stages: [
    { id: S_REJ, name: 'Absage', type: 'rejected', color: 'red', position: 7 }, { id: S_HIRED, name: 'Eingestellt', type: 'hired', color: 'green', position: 6 }] }] } });
  await request.post(SIM() + '/__sim/recruitingki/scopes', { data: { scopes: ['candidates:read', 'jobs:read'] } });   // no processes:read yet
  await feed(request, [ap(1, S_REJ), ap(2, 'neu')]);
  expect((await sync(request)).ok).toBe(true);                                                              // the read itself still works
  expect((await byExt(request, 'ap-1')).rki_status).toBe(S_REJ);                                           // shown as it is
  expect((await call(request, 'GET', '/api/recruitingki')).json.ok !== false).toBe(true);
  await request.post(SIM() + '/__sim/recruitingki/scopes', { data: { scopes: null } });
  await feed(request, [ap(1, S_REJ), ap(2, S_HIRED), ap(3, S_OTHER.toUpperCase())]);
  await sync(request);
  expect([(await byExt(request, 'ap-1')).rki_status, (await byExt(request, 'ap-1')).rki_status_type]).toEqual(['Absage', 'rejected']);
  expect([(await byExt(request, 'ap-2')).rki_status, (await byExt(request, 'ap-2')).rki_status_type]).toEqual(['Eingestellt', 'hired']);
  expect((await byExt(request, 'ap-3')).rki_status).toBe(S_OTHER.toUpperCase());                          // not in any pipeline: as it is
  expect((await byExt(request, 'ap-3')).state).toBe('new');
  const calls = (await simLog(request, 'recruitingki')).filter((x: any) => /\/processes/.test(x.path));
  expect(calls.filter((x: any) => x.path.endsWith('/pipeline'))).toHaveLength(1);
  expect(calls.every((x: any) => x.method === 'GET')).toBe(true);
  // the webhook uses the stages already read, without calling recruiting.ki
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_WEBHOOK_SECRET', { value: 'whsec_test-secret' });
  const n = (await simLog(request, 'recruitingki')).length;
  await request.post(SIM() + '/__sim/recruitingki/push', { data: { data: { id: 'ap-2', pipeline_status: S_REJ }, event: 'candidate.stage_changed' } });
  expect([(await byExt(request, 'ap-2')).rki_status, (await byExt(request, 'ap-2')).rki_status_type, (await byExt(request, 'ap-2')).state]).toEqual(['Absage', 'rejected', 'new']);
  expect((await simLog(request, 'recruitingki')).filter((x: any) => !x.path.startsWith('/__sim')).length).toBe(n);
});

// INB-25: "recruiting.ki collects, we decide here": a decision there is only a view here
test('E2E-RKS-6 rejected or hired there is flagged rki_decided; in review, new, none and an unknown stage are not; changes both ways follow each read; our state, decisions and messages stay; only GET to recruiting.ki @p1', async ({ request }) => {
  await setup(request);
  await request.post(SIM() + '/__sim/recruitingki/processes', { data: { processes: [{ id: 'aaaaaaaa-1111-4222-8333-444444444444', stages: [{ id: '11111111-2222-4333-8444-555555555555', name: 'Vertrag', type: 'hired', position: 8 }] }] } });
  const list = [ap(1, 'Abgelehnt'), ap(2, '11111111-2222-4333-8444-555555555555'), ap(3, 'In Prüfung'), ap(4, undefined), ap(5, 'Eigene Stufe'), ap(6, 'neu'), ap(7, 'Eingestellt')];
  await feed(request, list); await sync(request);
  const flags = async () => Object.fromEntries((await all(request)).map((x) => [x.ext_id, x.rki_decided]));
  expect(await flags()).toEqual({ 'ap-1': true, 'ap-2': true, 'ap-3': false, 'ap-4': false, 'ap-5': false, 'ap-6': false, 'ap-7': true });
  const open = async () => ((await call(request, 'GET', '/api/applications')).json as any[]).filter((x) => !x.rki_decided).map((x) => x.ext_id).sort();
  expect(await open()).toEqual(['ap-3', 'ap-4', 'ap-5', 'ap-6']);
  expect((await all(request)).every((x) => x.state === 'new' && !x.decided_at && !x.dismiss_reason)).toBe(true);
  // back to an open stage there: open again by itself; and the other way
  await feed(request, [ap(1, 'neu'), list[1], list[2], list[3], list[4], ap(6, 'Abgelehnt'), list[6]]); await sync(request);
  expect(await open()).toEqual(['ap-1', 'ap-3', 'ap-4', 'ap-5']);
  expect((await call(request, 'GET', '/api/messages')).json).toHaveLength(0);                                  // nothing sent or drafted
  expect((await call(request, 'GET', '/api/audit')).json.filter((x: any) => /dismiss|accept|decid/.test(x.action))).toHaveLength(0);
  const methods = (await simLog(request, 'recruitingki')).filter((x: any) => !x.path.startsWith('/__sim')).map((x: any) => x.method);
  expect(methods.length).toBeGreaterThan(0); expect([...new Set(methods)]).toEqual(['GET']);
});

test('E2E-RKS-7 "Back to the open list" stores who and when, is audited, survives later reads and can be undone; only for undecided applications from recruiting.ki; the waiting alert and the bell follow the open list @p1', async ({ request }) => {
  await setup(request);
  await feed(request, [ap(1, 'Abgelehnt'), ap(2, 'neu')]); await sync(request);
  const x1 = await byExt(request, 'ap-1'), x2 = await byExt(request, 'ap-2');
  // the waiting alert: only for the open one
  await advance(request, 2); await tick(request); await tick(request);
  const waiting = async () => ((await call(request, 'GET', '/api/alerts')).json as any[]).filter((a) => a.kind === 'inbound_waiting').map((a) => a.text);
  expect(await waiting()).toEqual(['Application waiting for a decision: Testbewerber 2']);
  // back by hand
  const b = await call(request, 'POST', `/api/applications/${x1.id}/rki-back`, {});
  expect(b.status).toBe(200); expect(b.json.rki_decided).toBe(false); expect(b.json.state).toBe('new');
  expect(b.json.rki_back_by).toMatch(/^user:/); expect(b.json.rki_back_at).toBeTruthy(); expect(b.json.rki_status).toBe('Abgelehnt');
  expect((await call(request, 'GET', '/api/audit')).json.filter((a: any) => a.action === 'inbound_back_to_open')).toHaveLength(1);
  await sync(request); await sync(request);                                                                    // later reads do not move the person out again
  expect((await byExt(request, 'ap-1')).rki_decided).toBe(false);
  await tick(request);                                                                                          // back in the open list: the alert follows now
  expect((await waiting()).sort()).toEqual(['Application waiting for a decision: Testbewerber 1', 'Application waiting for a decision: Testbewerber 2']);
  expect((await call(request, 'GET', '/api/alerts')).json.find((a: any) => a.text.endsWith('Testbewerber 1')).inbound_id).toBe(x1.id);
  // undo: the stage there decides again; its alert leaves the bell (not marked read: it would come back with the person)
  const u = await call(request, 'POST', `/api/applications/${x1.id}/rki-back/undo`, {});
  expect(u.json.rki_decided).toBe(true); expect(u.json.rki_back_at).toBeNull();
  expect(await waiting()).toEqual(['Application waiting for a decision: Testbewerber 2']);
  expect((await call(request, 'GET', '/api/audit')).json.filter((a: any) => a.action === 'inbound_back_to_open_undone')).toHaveLength(1);
  // only for undecided applications from recruiting.ki
  const pasted = await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testperson Eingefuegt', from_email: 'eingefuegt@mail.example' });
  expect((await call(request, 'POST', `/api/applications/${pasted.json.id}/rki-back`, {})).status).toBe(409);
  await call(request, 'POST', `/api/applications/${x2.id}/dismiss`, { reason: 'not_suitable' });
  expect((await call(request, 'POST', `/api/applications/${x2.id}/rki-back`, {})).status).toBe(409);
  const methods = (await simLog(request, 'recruitingki')).filter((x: any) => !x.path.startsWith('/__sim')).map((x: any) => x.method);
  expect([...new Set(methods)]).toEqual(['GET']);
});
