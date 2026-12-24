// recruiting.ki connector (spec SET-16, INB-8): applicants of the practice's existing recruiting software arrive as PROPOSALS, never as candidates.
// The simulator's field names are assumed (see backend/recruitingki.go); these tests prove the engine's behaviour, not the vendor's real schema.
import { test, expect } from '@playwright/test';
import { reset, call, API, MANAGER, simBase, simLog, tick, mailbox } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const SIM = () => simBase('recruitingki');
const KEY = 'rki-test-key', HOOK = 'rki-hook-secret';
const applicant = (n: number, o: any = {}) => ({ id: 'ap-' + n, name: 'Testbewerber ' + n, email: `bewerber${n}@mail.example`, phone: '', position: { title: 'MFA (m/w/d)' }, message: 'Guten Tag, ich bewerbe mich als MFA in Neuss. Lebenslauf und Zeugnisse sind angehängt.', files: [{ name: 'Lebenslauf.pdf' }, { name: 'Zeugnisse.pdf' }], ...o });
const feed = (request: any, list: any[]) => request.post(SIM() + '/__sim/recruitingki/applicants', { data: { applicants: list } });
const setKey = (request: any, v = KEY) => call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: v });
const setHook = (request: any) => call(request, 'PUT', '/api/secrets/RECRUITINGKI_WEBHOOK_SECRET', { value: HOOK });
const push = async (request: any, data: any, secret?: string, event?: string) => (await (await request.post(SIM() + '/__sim/recruitingki/push', { data: { data, secret, event } })).json()).delivered_to_app;
const inbox = async (request: any) => (await call(request, 'GET', '/api/applications?state=all')).json as any[];

test('E2E-RKI-1 the key is owner only, stored encrypted and never shown; sync needs a key; applicants arrive as proposals with the source, not as candidates @p1', async ({ request }) => {
  await feed(request, [applicant(1), applicant(2), applicant(3, { message: 'Unser Angebot für Sie: Personalvermittlung ohne Risiko. Newsletter abmelden.', position: null, email: 'sales@agentur.example' })]);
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
  expect(list.find((x: any) => x.ext_id === 'ap-1')).toMatchObject({ kind: 'application', prof: 'mfa', from_name: 'Testbewerber 1', missing: [] });
  expect(list.find((x: any) => x.ext_id === 'ap-3').kind).toBe('agency_or_spam');
  expect((await call(request, 'GET', '/api/candidates')).json).toHaveLength(before);                                           // nothing became a candidate
  expect(await mailbox(request, 'bewerber1@mail.example')).toHaveLength(0);                                                    // nothing was sent
  expect((await simLog(request, 'recruitingki')).every((x: any) => x.headers.authorization === 'Bearer ' + KEY)).toBe(true);   // the key went out as a Bearer token
  expect((await call(request, 'GET', '/api/audit')).json.some((x: any) => x.action === 'rki_sync')).toBe(true);
});

test('E2E-RKI-2 the same applicant is never stored twice: repeat sync, pages, and webhook after sync @p1', async ({ request }) => {
  await setKey(request); await setHook(request);
  await feed(request, Array.from({ length: 120 }, (_, i) => applicant(i + 1)));                                                 // three pages of 50
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json).toMatchObject({ ok: true, imported: 120, seen: 120 });
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json).toMatchObject({ ok: true, imported: 0, seen: 120 });
  expect(await push(request, applicant(7))).toBe(200);                                                                          // the webhook for one already read
  expect((await inbox(request))).toHaveLength(120);
  expect((await call(request, 'GET', '/api/recruitingki')).json.imported).toBe(120);
});

test('E2E-RKI-3 the webhook fails closed: no secret configured, a wrong secret, or an unsigned call is refused; the right one makes a proposal; other events are ignored @p1', async ({ request }) => {
  expect(await push(request, applicant(1))).toBe(503);                                                                          // no webhook secret configured
  await setHook(request);
  expect(await push(request, applicant(1), 'wrong')).toBe(401);
  const raw = await request.post(API + '/webhooks/recruitingki', { headers: { 'x-rki-secret': HOOK }, data: { event: 'applicant.created', data: applicant(1) } });
  expect(raw.status()).toBe(401);                                                                                              // not signed (APP_SECRET)
  expect(await inbox(request)).toHaveLength(0);
  expect(await push(request, applicant(1))).toBe(200);
  expect(await push(request, applicant(2), undefined, 'applicant.deleted')).toBe(200);                                          // ignored
  const list = await inbox(request); expect(list).toHaveLength(1); expect(list[0]).toMatchObject({ source: 'recruiting.ki', ext_id: 'ap-1', state: 'new' });
  expect(await push(request, { name: 'Ohne Id', message: 'Bewerbung als MFA' })).toBe(400);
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
