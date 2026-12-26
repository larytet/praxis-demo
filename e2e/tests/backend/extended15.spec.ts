// recruiting.ki connector (spec SET-16, INB-8): applicants of the practice's existing recruiting software arrive as PROPOSALS, never as candidates.
// The simulator follows the vendor's API reference (docs/vendor/recruitingki): GET /v1/candidates with pagination.has_next, scopes, webhook
// registration with a challenge, events signed with HMAC-SHA256 over "timestamp.body". The timestamp header and the event body are assumed.
import { test, expect } from '@playwright/test';
import { reset, call, API, MANAGER, simBase, simLog, simFault, tick, mailbox } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const SIM = () => simBase('recruitingki');
const KEY = 'rki-test-key', HOOK = 'whsec_test-secret';
// A candidate as GET /v1/candidates returns it. The list has no free text; additional_data.nachricht is an optional custom field.
const applicant = (n: number, o: any = {}) => ({ id: 'ap-' + n, name: 'Testbewerber ' + n, email: `bewerber${n}@mail.example`, phone: '+49 170 555' + String(n).padStart(4, '0'), location: 'Neuss', source: 'Facebook', pipeline_status: 'neu', additional_data: { position: 'MFA (m/w/d)' }, created_at: '2026-12-20T09:00:00Z', ...o });
const feed = (request: any, list: any[]) => request.post(SIM() + '/__sim/recruitingki/applicants', { data: { applicants: list } });
const setKey = (request: any, v = KEY) => call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: v });
const setHook = (request: any) => call(request, 'PUT', '/api/secrets/RECRUITINGKI_WEBHOOK_SECRET', { value: HOOK });
const push = async (request: any, data: any, secret?: string, event?: string, unsigned?: boolean) => (await (await request.post(SIM() + '/__sim/recruitingki/push', { data: { data, secret, event, unsigned } })).json()).delivered_to_app;
const scopes = (request: any, list: string[] | null) => request.post(SIM() + '/__sim/recruitingki/scopes', { data: { scopes: list } });
const inbox = async (request: any) => (await call(request, 'GET', '/api/applications?state=all')).json as any[];

test('E2E-RKI-1 the key is owner only, stored encrypted and never shown; sync needs a key; applicants arrive as proposals with the source, not as candidates @p1', async ({ request }) => {
  await feed(request, [applicant(1), applicant(2), applicant(3, { additional_data: { nachricht: 'Unser Angebot für Sie: Personalvermittlung ohne Risiko. Newsletter abmelden.' }, email: 'sales@agentur.example' })]);
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).status).toBe(409);                                         // no key yet
  expect((await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: KEY }, MANAGER)).status).toBe(403);            // owner only
  expect((await setKey(request)).status).toBe(200);
  const st = (await call(request, 'GET', '/api/recruitingki')).json;
  expect(st).toMatchObject({ connected: true, key_hint: '…-key', imported: 0 }); expect(JSON.stringify(st)).not.toContain(KEY);
  const before = (await call(request, 'GET', '/api/candidates')).json.length;
  const s = await call(request, 'POST', '/api/recruitingki/sync', {});
  expect(s.json).toMatchObject({ ok: true, imported: 3, seen: 3 });
  const list = await inbox(request); expect(list).toHaveLength(3);
  expect(list.every((x: any) => x.source === 'recruiting.ki' && x.state === 'new')).toBe(true);
  expect(list.find((x: any) => x.ext_id === 'ap-1')).toMatchObject({ kind: 'application', prof: 'mfa', from_name: 'Testbewerber 1', from_email: 'bewerber1@mail.example', from_mobile: '+49 170 5550001' });
  expect(list.find((x: any) => x.ext_id === 'ap-1').text).toContain('Neuss');
  expect(list.find((x: any) => x.ext_id === 'ap-3').kind).toBe('agency_or_spam');
  expect((await call(request, 'GET', '/api/candidates')).json).toHaveLength(before);                                           // nothing became a candidate
  expect(await mailbox(request, 'bewerber1@mail.example')).toHaveLength(0);                                                    // nothing was sent
  const calls = await simLog(request, 'recruitingki');
  expect(calls.every((x: any) => x.headers.authorization === 'Bearer ' + KEY)).toBe(true);                                     // the key went out as a Bearer token
  expect(calls.filter((x: any) => x.path === '/recruitingki/v1/candidates').every((x: any) => x.query.per_page === '100')).toBe(true);
  expect(calls.every((x: any) => ['/recruitingki/v1/candidates', '/recruitingki/v1/jobs/feed'].includes(x.path))).toBe(true);           // the real endpoint, 100 a page
  expect((await call(request, 'GET', '/api/audit')).json.some((x: any) => x.action === 'rki_sync')).toBe(true);
});

test('E2E-RKI-2 the same applicant is never stored twice: repeat sync, pages, and webhook after sync @p1', async ({ request }) => {
  await setKey(request); await setHook(request);
  await feed(request, Array.from({ length: 250 }, (_, i) => applicant(i + 1)));                                                 // three pages of 100, until has_next is false
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json).toMatchObject({ ok: true, imported: 250, seen: 250 });
  expect((await simLog(request, 'recruitingki')).filter((x: any) => x.path === '/recruitingki/v1/candidates').length).toBe(3);
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json).toMatchObject({ ok: true, imported: 0, seen: 250 });
  expect(await push(request, applicant(7))).toBe(200);                                                                          // the webhook for one already read
  expect((await inbox(request))).toHaveLength(250);
  expect((await call(request, 'GET', '/api/recruitingki')).json.imported).toBe(250);
});

test('E2E-RKI-3 the webhook answers the challenge, checks the vendor signature and fails closed; only candidate.created makes a proposal @p1', async ({ request }) => {
  expect((await (await request.post(SIM() + '/__sim/recruitingki/challenge')).json()).verified).toBe(true);                      // answered even before a secret exists
  expect(await push(request, applicant(1))).toBe(503);                                                                          // no webhook secret configured
  await setHook(request);
  expect(await push(request, applicant(1), 'whsec_wrong')).toBe(401);                                                           // signed with another secret
  expect(await push(request, applicant(1), undefined, undefined, true)).toBe(401);                                              // not signed
  const forged = await request.post(API + '/webhooks/recruitingki', { headers: { 'x-webhook-event': 'candidate.created', 'x-webhook-timestamp': '1', 'x-webhook-signature': 'sha256=00' }, data: { event: 'candidate.created', data: applicant(1) } });
  expect(forged.status()).toBe(401);
  expect(await inbox(request)).toHaveLength(0);
  expect(await push(request, applicant(1))).toBe(200);
  expect(await push(request, applicant(2), undefined, 'candidate.stage_changed')).toBe(200);                                     // a status change of an unknown applicant creates nothing (INB-13)
  const list = await inbox(request); expect(list).toHaveLength(1); expect(list[0]).toMatchObject({ source: 'recruiting.ki', ext_id: 'ap-1', state: 'new' });
  expect(await push(request, { name: 'Ohne Id' })).toBe(400);
});

test('E2E-RKI-7 the owner registers the webhook through the API: the one-time secret is stored encrypted, the address is verified, a read-only key is told what it lacks @p1', async ({ request }) => {
  expect((await call(request, 'POST', '/api/recruitingki/webhook', {})).status).toBe(409);                                       // no key
  await setKey(request);
  expect((await call(request, 'POST', '/api/recruitingki/webhook', {}, MANAGER)).status).toBe(403);                              // owner only
  await scopes(request, ['candidates:read']);
  const ro = await call(request, 'POST', '/api/recruitingki/webhook', {});
  expect(ro.status).toBe(502); expect(JSON.stringify(ro.json)).toContain('webhooks:manage');
  await scopes(request, null);
  const reg = await call(request, 'POST', '/api/recruitingki/webhook', {});
  expect(reg.status).toBe(200); expect(reg.json).toMatchObject({ verification_status: 'verified' }); expect(reg.json.webhook_id).toBeTruthy();
  const st = (await call(request, 'GET', '/api/recruitingki')).json;
  expect(st).toMatchObject({ webhook_secret_set: true, webhook_id: reg.json.webhook_id, webhook_status: 'verified' });
  expect(JSON.stringify(st)).not.toContain('whsec_');                                                                            // the secret is never shown
  const created = (await simLog(request, 'recruitingki')).find((x: any) => x.method === 'POST');
  expect(created.body).toMatchObject({ events: ['candidate.created', 'candidate.stage_changed'] }); expect(created.body.url).toMatch(/\/webhooks\/recruitingki$/);
  expect(await push(request, applicant(5))).toBe(200);                                                                          // signed with the stored secret
  expect((await inbox(request)).map((x: any) => x.ext_id)).toEqual(['ap-5']);
  expect((await call(request, 'GET', '/api/audit')).json.some((x: any) => x.action === 'rki_webhook_registered')).toBe(true);
});

test('E2E-RKI-8 a key without candidates:read is refused with a message that names the missing permission @p1', async ({ request }) => {
  await setKey(request); await feed(request, [applicant(1)]);
  await scopes(request, ['webhooks:manage']);
  const s = await call(request, 'POST', '/api/recruitingki/sync', {});
  expect(s.json).toMatchObject({ ok: false, imported: 0 }); expect(s.json.error).toContain('candidates:read');
});

test('E2E-RKI-4 a person decides: accept makes the candidate with the application as lawful basis; the do-not-contact list and known people are respected @p1', async ({ request }) => {
  await setKey(request);
  const known = await call(request, 'POST', '/api/candidates', { name: 'Bekannte Person', prof: 'mfa', email: 'bekannt@mail.example', source: 'register:test', lang: 'de' });
  const dnc = await call(request, 'POST', '/api/candidates', { name: 'Gesperrte Person', prof: 'mfa', email: 'gesperrt@mail.example', source: 'register:test', lang: 'de' });
  await call(request, 'POST', '/api/dnc', { candidate_id: dnc.json.id });
  await feed(request, [applicant(1), applicant(2, { email: 'bekannt@mail.example' }), applicant(3, { email: 'gesperrt@mail.example' })]);
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json.ok).toBe(true);
  const list = await inbox(request);
  expect(list.find((x: any) => x.ext_id === 'ap-2')).toMatchObject({ state: 'linked', candidate_id: known.json.id });
  expect(list.find((x: any) => x.ext_id === 'ap-3')).toBeUndefined();                                                           // suppressed: nothing kept
  const one = list.find((x: any) => x.ext_id === 'ap-1');
  const acc = await call(request, 'POST', `/api/applications/${one.id}/accept`, {});
  expect(acc.status).toBe(200);
  const c = (await call(request, 'GET', `/api/candidates/${acc.json.candidate_id}`)).json;
  expect(c).toMatchObject({ state: 'applied', legal_basis: 'application' });
  expect((await call(request, 'POST', `/api/applications/${one.id}/accept`, {})).status).toBe(409);                              // decided once
});

test('E2E-RKI-5 a failing or refusing vendor API does not block the inbox: error shown once, nothing lost, the next sync recovers @p1', async ({ request }) => {
  await setKey(request, 'wrong-key');
  await feed(request, [applicant(1)]);
  const bad = await call(request, 'POST', '/api/recruitingki/sync', {});
  expect(bad.status).toBe(200); expect(bad.json).toMatchObject({ ok: false, imported: 0 }); expect(bad.json.error).toContain('refused');
  await call(request, 'POST', '/api/recruitingki/sync', {});
  expect((await call(request, 'GET', '/api/alerts')).json.filter((x: any) => x.kind === 'rki_failed')).toHaveLength(1);            // once
  expect((await call(request, 'GET', '/api/recruitingki')).json.last_error).toContain('refused');
  expect((await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss', from_email: 'a@mail.example' })).status).toBe(200);   // pasted messages still work
  await setKey(request);
  await request.post(SIM() + '/__sim/fault', { data: { mode: '500' } });
  const down = await call(request, 'POST', '/api/recruitingki/sync', {}); expect(down.json.ok).toBe(false);
  await request.post(SIM() + '/__sim/fault', { data: { mode: 'off' } });
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json).toMatchObject({ ok: true, imported: 1 });
  expect((await call(request, 'GET', '/api/recruitingki')).json.last_error).toBe('');
});

test('E2E-RKI-6 with a key stored the worker reads the vendor on schedule (default 15 minutes), not on every tick @p1', async ({ request }) => {
  await setKey(request); await feed(request, [applicant(1)]);
  await tick(request); expect(await inbox(request)).toHaveLength(1);
  await feed(request, [applicant(1), applicant(2)]);
  await tick(request); expect(await inbox(request)).toHaveLength(1);                                                            // too early
  await call(request, 'POST', '/api/settings', { rki_sync_minutes: 0 });
  await request.post(API + '/test/clock', { data: { now: '2026-12-14T09:20:00Z' } });
  await tick(request); expect(await inbox(request)).toHaveLength(1);                                                            // schedule is off
  await call(request, 'POST', '/api/settings', { rki_sync_minutes: 15 });
  await tick(request); expect(await inbox(request)).toHaveLength(2);
});

test('E2E-RKI-9 a recruiting.ki lead without a position is still an application; accept asks for the profession; older "other" proposals are put right on the next read @p1', async ({ request }) => {
  await setKey(request);
  await feed(request, [applicant(1, { additional_data: {}, location: '', source: 'facebook_lead' })]);
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json.imported).toBe(1);
  const one = (await inbox(request))[0];
  expect(one).toMatchObject({ kind: 'application', source: 'recruiting.ki' }); expect(one.prof || '').toBe('');
  expect((await call(request, 'POST', `/api/applications/${one.id}/accept`, {})).status).toBe(400);                           // profession unknown
  const acc = await call(request, 'POST', `/api/applications/${one.id}/accept`, { prof: 'doctor' });
  expect(acc.status).toBe(200);
  expect((await call(request, 'GET', `/api/candidates/${acc.json.candidate_id}`)).json).toMatchObject({ prof: 'doctor', state: 'applied' });
  const shape = await call(request, 'GET', '/api/recruitingki/shape');                                                         // owner: field names and counts, never values
  expect(shape.status).toBe(200); expect(shape.json.list_count).toBe(1);
  expect(JSON.stringify(shape.json)).not.toContain('Testbewerber'); expect(JSON.stringify(shape.json)).not.toContain('bewerber1@mail.example');
  expect(shape.json.list['email']).toMatch(/^string, filled in 1 of 1$/);
  expect((await call(request, 'GET', '/api/recruitingki/shape', undefined, MANAGER)).status).toBe(403);
});

test('E2E-RKI-10 the profession is suggested from the job applied for, else the qualification, the ad or the Approbation answer; undecided rows catch up; without jobs:read the read still works @p1', async ({ request }) => {
  await setKey(request);
  const lead = (n: number, o: any) => applicant(n, { additional_data: {}, source: 'facebook_lead', ...o });
  await feed(request, [
    lead(1, { list_id: 'L-doc' }),                                                                                                 // job title via the applicant list
    lead(2, { list_id: 'L-x', additional_data: { ki_bewertung: { job_id: 'J-mfa' } } }),                                         // job title via the AI rating's job id
    lead(3, { list_id: 'L-none', additional_data: { meta: { campaign_name: 'MFA Neuss Frühjahr' } } }),                           // from the ad
    lead(4, { list_id: 'L-none', additional_data: { answer_labels: { custom_haben_sie_eine_abgeschlossene_approbatio: 'Ja, in Deutschland' } } }),   // from the answer
    lead(5, { list_id: 'L-none' }),                                                                                                // nothing to go on
  ]);
  await call(request, 'POST', '/api/recruitingki/sync', {});                                                                       // no jobs yet in the feed
  let rows = await inbox(request); const by = (id: string) => rows.find((x: any) => x.ext_id === id);
  expect(by('ap-1').prof || '').toBe(''); expect(by('ap-3')).toMatchObject({ prof: 'mfa', extracted: { prof_from: 'ad' } });
  await request.post(SIM() + '/__sim/recruitingki/jobs', { data: { jobs: [
    { id: 'J-doc', title: 'Assistenzarzt Innere Medizin (m/w/d)', status: 'published', apply: { list_id: 'L-doc' } },
    { id: 'J-mfa', title: 'Medizinische Fachangestellte (m/w/d)', status: 'paused', apply: { list_id: 'L-mfa' } }] } });
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json).toMatchObject({ ok: true, imported: 0 });
  rows = await inbox(request);
  expect(by('ap-1')).toMatchObject({ prof: 'doctor', extracted: { prof_from: 'job', prof_why: 'Assistenzarzt Innere Medizin (m/w/d)' } });
  expect(by('ap-1').text).toContain('Bewerbung als Assistenzarzt Innere Medizin');
  expect(by('ap-2')).toMatchObject({ prof: 'mfa', extracted: { prof_from: 'job' } });                                            // a paused job counts too
  expect(by('ap-4')).toMatchObject({ prof: 'doctor', extracted: { prof_from: 'answer' } });
  expect(by('ap-5').prof || '').toBe('');
  const feedCall = (await simLog(request, 'recruitingki')).find((x: any) => x.path === '/recruitingki/v1/jobs/feed');
  expect(feedCall.query.status).toContain('closed');
  await call(request, 'POST', `/api/applications/${by('ap-1').id}/accept`, { prof: 'mfa' });                                     // a person may overrule the suggestion
  await request.post(SIM() + '/__sim/recruitingki/jobs', { data: { jobs: [] } });
  await call(request, 'POST', '/api/recruitingki/sync', {});
  expect(((await inbox(request)).find((x: any) => x.ext_id === 'ap-1'))).toMatchObject({ state: 'accepted' });                    // decided rows are left alone
  await scopes(request, ['candidates:read']);
  const ro = await call(request, 'POST', '/api/recruitingki/sync', {}); expect(ro.json.ok).toBe(true);
  expect((await call(request, 'GET', '/api/recruitingki')).json.jobs_error).toContain('jobs:read');
});

test('E2E-RKI-11 applicants stay in our database when recruiting.ki is down (error, no answer) or returns nothing; they can still be decided; last_sync is the last read that WORKED @p1', async ({ request }) => {
  test.setTimeout(120_000);
  const at = (h: number) => request.post(API + '/test/clock', { data: { now: `2026-03-02T${String(h).padStart(2, '0')}:00:00Z` } });
  await at(9); await setKey(request);
  await request.post(SIM() + '/__sim/recruitingki/jobs', { data: { jobs: [{ id: 'J-1', title: 'Medizinische Fachangestellte (m/w/d)', status: 'published', apply: { list_id: 'L-1' } }] } });
  await feed(request, [1, 2, 3].map((n) => applicant(n, { list_id: 'L-1' })));
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json).toMatchObject({ ok: true, imported: 3 });
  const okAt = (await call(request, 'GET', '/api/recruitingki')).json.last_sync; expect(okAt).toBeTruthy();
  const snap = (rows: any[]) => rows.filter((x) => x.source === 'recruiting.ki').map((x) => ({ ext: x.ext_id, name: x.from_name, email: x.from_email, mobile: x.from_mobile, prof: x.prof, text: x.text })).sort((a, b) => a.ext.localeCompare(b.ext));
  const before = snap(await inbox(request));
  expect(before).toHaveLength(3); expect(before[0]).toMatchObject({ name: 'Testbewerber 1', email: 'bewerber1@mail.example', prof: 'mfa' }); expect(before[0].mobile).toBeTruthy(); expect(before[0].text).toContain('Medizinische Fachangestellte');
  for (const mode of ['500', 'timeout']) {                                                                                          // server error, then no answer at all (like unreachable)
    await at(mode === '500' ? 10 : 11); await simFault(request, 'recruitingki', mode);
    const r = await call(request, 'POST', '/api/recruitingki/sync', {});
    expect(r.json.ok).toBe(false);
    const st = (await call(request, 'GET', '/api/recruitingki')).json;
    expect(st.last_error).toBeTruthy(); expect(st.last_sync).toBe(okAt); expect(st.last_attempt > okAt).toBe(true);                 // the failed attempt does not count as a read
    expect(snap(await inbox(request))).toEqual(before);                                                                            // nothing deleted or blanked
  }
  const rows = await inbox(request); const id = (e: string) => rows.find((x: any) => x.ext_id === e).id;                          // still down: a person can decide
  expect((await call(request, 'POST', `/api/applications/${id('ap-1')}/accept`, {})).status).toBeLessThan(300);
  expect((await call(request, 'POST', `/api/applications/${id('ap-2')}/dismiss`, { reason: 'not_suitable' })).status).toBeLessThan(300);
  await simFault(request, 'recruitingki', 'off');
  await request.post(SIM() + '/__sim/recruitingki/jobs', { data: { jobs: [] } });                                               // jobs gone from the feed: stored text stays
  await scopes(request, ['candidates:read']);                                                                                      // and the job list cannot be read: stored text stays too
  await feed(request, []);                                                                                                         // an empty read deletes nothing
  await at(12);
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json).toMatchObject({ ok: true, imported: 0 });
  const after = snap(await inbox(request)); expect(after.map((x) => x.ext)).toEqual(['ap-1', 'ap-2', 'ap-3']);
  expect(after[2]).toEqual(before[2]);
  const st = (await call(request, 'GET', '/api/recruitingki')).json; expect(st.last_error || '').toBe(''); expect(st.last_sync > okAt).toBe(true);
});

