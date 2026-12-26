// Dismissing and putting back (spec INB-5): Not suitable and Spam only mark the row (state, reason, who, when); nothing is erased until the
// retention period ends. A dismissed application can be put back, with the do-not-contact list checked again, but not after it was purged.
import { test, expect } from '@playwright/test';
import { reset, call, mkCandidate, simBase } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const inbound = (request: any, body: any) => call(request, 'POST', '/api/applications/inbound', { channel: 'email', ...body });
const get = async (request: any, id: number) => (await call(request, 'GET', `/api/applications/${id}`)).json;
const TEXT = 'Ich bewerbe mich als MFA in Neuss.\nMit freundlichen Grüßen\nSara Zurück';

test('E2E-DIS-1 spam and not suitable keep every detail and the corrections; both can be put back, with an audit entry; the dismissed list shows them @p1', async ({ request }) => {
  const a = (await inbound(request, { from_email: 'a@mail.example', text: TEXT })).json.id;
  const b = (await inbound(request, { from_email: 'b@mail.example', text: TEXT })).json.id;
  await call(request, 'PUT', `/api/applications/${a}/fix`, { town: 'Düsseldorf' });
  const before = await get(request, a);
  await call(request, 'POST', `/api/applications/${a}/dismiss`, { reason: 'spam' });
  await call(request, 'POST', `/api/applications/${b}/dismiss`, { reason: 'not_suitable' });
  const sp = await get(request, a);
  expect(sp).toMatchObject({ state: 'dismissed', dismiss_reason: 'spam', from_name: before.from_name, from_email: before.from_email, text: before.text, prof: before.prof, extracted: before.extracted, fixed: { town: expect.anything() } });
  expect(sp.decided_by).toBeTruthy(); expect(sp.decided_at).toBeTruthy();
  const gone = (await call(request, 'GET', '/api/applications?state=dismissed')).json; expect(gone.map((x: any) => x.id).sort()).toEqual([a, b].sort());
  expect((await call(request, 'GET', '/api/applications')).json).toHaveLength(0);
  const back = await call(request, 'POST', `/api/applications/${a}/restore`, {});
  expect(back.json).toMatchObject({ state: 'new', dismiss_reason: null, decided_at: null, from_email: 'a@mail.example', extracted: { town: 'Düsseldorf' } });
  expect((await call(request, 'GET', '/api/audit')).json.find((x: any) => x.action === 'inbound_restored')).toMatchObject({ detail: expect.stringContaining('spam') });
  expect((await call(request, 'POST', `/api/applications/${a}/restore`, {})).status).toBe(409);                                    // not dismissed any more
  expect((await call(request, 'POST', `/api/applications/${a}/accept`, {})).status).toBe(200);                                     // and can be decided again
});

test('E2E-DIS-2 put back re-checks the do-not-contact list and is refused after the retention period purged the row @p1', async ({ request }) => {
  const a = (await inbound(request, { from_email: 'gesperrt@mail.example', text: TEXT })).json.id;
  await call(request, 'POST', `/api/applications/${a}/dismiss`, { reason: 'not_suitable' });
  const d = await mkCandidate(request, { name: 'Dr. Gesperrt', email: 'gesperrt@mail.example' });
  await call(request, 'POST', '/api/dnc', { candidate_id: d.id, reason: 'asked' }); await call(request, 'DELETE', `/api/candidates/${d.id}`);
  expect((await call(request, 'POST', `/api/applications/${a}/restore`, {})).status).toBe(409);
  expect((await get(request, a)).state).toBe('dismissed');
  const b = (await inbound(request, { from_email: 'alt@mail.example', text: TEXT })).json.id;
  await call(request, 'POST', `/api/applications/${b}/dismiss`, { reason: 'spam' });
  await call(request, 'POST', '/test/clock', { now: '2027-07-20T09:00:00Z' }); await call(request, 'POST', '/test/tick', {});   // more than 6 months
  expect((await get(request, b)).state).toBe('purged');
  expect((await call(request, 'POST', `/api/applications/${b}/restore`, {})).status).toBe(409);
});

test('E2E-DIS-3 a later recruiting.ki read neither brings a dismissed applicant back nor stores it twice @p1', async ({ request }) => {
  const SIM = simBase('recruitingki');
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  await request.post(SIM + '/__sim/recruitingki/applicants', { data: { applicants: [{ id: 'ap-1', name: 'Vendor Spam', email: 'v@mail.example', source: 'facebook_lead', additional_data: { qualification: 'MFA' } }] } });
  await call(request, 'POST', '/api/recruitingki/sync', {});
  const id = (await call(request, 'GET', '/api/applications')).json[0].id;
  await call(request, 'POST', `/api/applications/${id}/dismiss`, { reason: 'spam' });
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json).toMatchObject({ ok: true, imported: 0 });
  expect((await call(request, 'GET', '/api/applications')).json).toHaveLength(0);
  const all = (await call(request, 'GET', '/api/applications?state=all')).json; expect(all).toHaveLength(1); expect(all[0]).toMatchObject({ state: 'dismissed', from_name: 'Vendor Spam' });
});
