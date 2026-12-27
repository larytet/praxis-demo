// Message templates and mail security (TLS, certificate verification).
import { test, expect, APIRequestContext } from '@playwright/test';
import { MANAGER, OWNER, reset, call, mkCandidate, mkPosition, sendFirst, mailbox, smtpDeliver } from './helpers';

test.beforeEach(async ({ request }) => reset(request));

// ---------------------------------------------------------------- templates
test('E2E-TPL-1 default texts are listed in both languages; only the owner can change them @p1', async ({ request }) => {
  const l = (await call(request, 'GET', '/api/templates')).json; expect(l).toHaveLength(6);   // first, follow, ack (SET-20) × de, en
  expect(l.every((t: any) => t.overridden === false && t.body.includes('{{name}}'))).toBe(true);
  expect((await call(request, 'PUT', '/api/templates/first/de', { body: 'Hallo {{name}}, wir suchen Verstärkung für unser Team.' }, MANAGER)).status).toBe(403);
});

test('E2E-TPL-2 a custom text is used for new drafts, the opt-out link is still added, reset restores the default @p1', async ({ request }) => {
  const text = 'Liebe*r {{name}}, unsere Praxis sucht Verstärkung. Haben Sie Lust auf ein kurzes Gespräch?';
  expect((await call(request, 'PUT', '/api/templates/first/de', { body: text })).status).toBe(200);
  const c = await mkCandidate(request, { name: 'Vorlage Person' }); const pos = await mkPosition(request);
  const m = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos });
  const draft = (await call(request, 'GET', '/api/messages?state=draft')).json[0]; expect(draft.body).toBe(text.replace('{{name}}', 'Vorlage Person'));
  await call(request, 'POST', `/api/messages/${m.json.message_id}/approve`, {});
  await expect.poll(async () => JSON.stringify(await mailbox(request, c.email!)), { timeout: 10000 }).toContain('Haben Sie Lust');
  expect(JSON.stringify(await mailbox(request, c.email!))).toContain('/optout/');          // not part of the template, cannot be removed
  expect((await call(request, 'GET', '/api/templates')).json.find((t: any) => t.kind === 'first' && t.lang === 'de').overridden).toBe(true);
  expect((await call(request, 'GET', '/api/templates')).json.find((t: any) => t.kind === 'first' && t.lang === 'en').overridden).toBe(false);
  expect((await call(request, 'DELETE', '/api/templates/first/de')).status).toBe(200);
  expect((await call(request, 'DELETE', '/api/templates/first/de')).status).toBe(404);
  const d = await mkCandidate(request, { name: 'Nach Reset' }); await call(request, 'POST', `/api/candidates/${d.id}/propose-first`, { position_id: pos });
  expect((await call(request, 'GET', '/api/messages?state=draft')).json.pop().body).toContain('Dürfen wir Sie anrufen');
});

test('E2E-TPL-3 bad templates are refused: placeholder, link, length, unknown kind @p1', async ({ request }) => {
  const put = (kind: string, lang: string, body: string) => call(request, 'PUT', `/api/templates/${kind}/${lang}`, { body });
  expect((await put('first', 'de', 'Hallo {{vorname}}, wir haben eine offene Stelle für Sie.')).status).toBe(400);
  expect((await put('first', 'de', 'Hallo {{name}}, schauen Sie auf https://example.com/stelle bitte.')).status).toBe(400);
  expect((await put('first', 'de', 'zu kurz')).status).toBe(400);
  expect((await put('first', 'de', 'x'.repeat(2001))).status).toBe(400);
  expect((await put('offer', 'de', 'Hallo {{name}}, wir haben eine offene Stelle für Sie.')).status).toBe(404);
  expect((await put('first', 'fr', 'Hallo {{name}}, wir haben eine offene Stelle für Sie.')).status).toBe(404);
  expect((await call(request, 'GET', '/api/templates')).json.every((t: any) => !t.overridden)).toBe(true);
});

test('E2E-TPL-4 the English text is used for English-speaking people; a template change is audited @p2', async ({ request }) => {
  await call(request, 'PUT', '/api/templates/follow/en', { body: 'Hi {{name}}, just checking whether you saw my earlier note about the role.' });
  const c = await mkCandidate(request, { name: 'Eng Person', extra: { lang: 'en' } }); await sendFirst(request, c.id, await mkPosition(request));
  const { advance, tick } = await import('./helpers'); await advance(request, 2); await tick(request);
  expect((await call(request, 'GET', '/api/tasks?kind=follow_up')).json[0].draft).toBe('Hi Eng Person, just checking whether you saw my earlier note about the role.');
  expect((await call(request, 'GET', '/api/audit')).json.map((a: any) => a.action)).toContain('template_set');
});

// ---------------------------------------------------------------- mail over TLS
const TLS = process.env.TLS_URL || 'http://app-tls:8080', STRICT = process.env.TLS_STRICT_URL || 'http://app-tls-strict:8080';
const at = async (request: APIRequestContext, base: string, method: string, path: string, data?: any) => {
  const r = await request.fetch(base + path, { method, data, headers: { authorization: 'Bearer ' + OWNER } }); let json: any = null; try { json = await r.json(); } catch (_) {} return { status: r.status(), json };
};
async function firstMail(request: APIRequestContext, base: string, name: string) {
  await request.post(base + '/test/reset'); await request.post(base + '/test/clock', { data: { now: '2026-12-14T09:00:00Z' } });
  const email = `tls.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
  const pos = (await at(request, base, 'POST', '/api/positions', { title: 'MFA (m/w/d)', state: 'open' })).json.id;
  const c = (await at(request, base, 'POST', '/api/candidates', { name, prof: 'mfa', email, source: 'manual' })).json.id;
  const m = await at(request, base, 'POST', `/api/candidates/${c}/propose-first`, { position_id: pos });
  const r = await at(request, base, 'POST', `/api/messages/${m.json.message_id}/approve`, {});
  return { c, email, r };
}

test('E2E-SEC-3 mail goes out over implicit TLS (SMTPS) and replies are read over IMAPS @p1', async ({ request }) => {
  const { c, email, r } = await firstMail(request, TLS, 'Tls Person');
  expect(r.json).toMatchObject({ sent: true, channel: 'email' });
  await expect.poll(async () => (await mailbox(request, email)).length, { timeout: 10000 }).toBe(1);
  await smtpDeliver(email, 'recruiting@praxis.test', 'Re: Stellenangebot', 'Hmm, schwer zu sagen.');
  await expect.poll(async () => (await at(request, TLS, 'POST', '/api/mail/poll', {})).json.processed, { timeout: 15000 }).toBeGreaterThanOrEqual(1);
  expect((await at(request, TLS, 'GET', '/api/replies')).json.some((x: any) => x.candidate_id === c)).toBe(true);
});

test('E2E-SEC-4 certificates are verified: a self-signed server is refused, nothing is sent @p1', async ({ request }) => {
  const { email, r } = await firstMail(request, STRICT, 'Strict Person');
  expect(r.json.sent).toBe(false);
  expect((await mailbox(request, email)).length).toBe(0);
  const u = (await at(request, STRICT, 'GET', '/api/usage')).json.rows.filter((x: any) => x.integration === 'email'); expect(u.length).toBeGreaterThan(0); expect(u.every((x: any) => x.last_state === 'failed')).toBe(true);
  const poll = await at(request, STRICT, 'POST', '/api/mail/poll', {}); expect(poll.status).not.toBe(200);                 // IMAPS with a bad certificate fails too
});

// ---------------------------------------------------------------- upgrade from the first schema
const UPG = process.env.UPGRADE_URL || 'http://app-upgrade:8080';
test.describe.serial('upgrade', () => {
  test('E2E-UPG-1 the new code opens a schema-1 database and keeps every row @p1', async ({ request }) => {
    const cands = (await at(request, UPG, 'GET', '/api/candidates')).json;
    expect(cands.map((c: any) => c.name).sort()).toEqual(['Alt Drei', 'Alt Eins', 'Alt Zwei']);
    expect(cands.find((c: any) => c.name === 'Alt Drei').state).toBe('dnc');
    expect((await at(request, UPG, 'GET', '/api/messages?state=draft')).json).toHaveLength(1);
    expect((await at(request, UPG, 'GET', '/api/rules')).json[0]).toMatchObject({ kind: 'follow_up', prof: 'mfa', level: 2 });
    expect((await at(request, UPG, 'GET', '/api/audit')).json.length).toBeGreaterThanOrEqual(4);
    expect((await at(request, UPG, 'GET', '/api/state')).json.kill).toBe(false);
  });
  test('E2E-UPG-2 the features added since work on the old data @p1', async ({ request }) => {
    await at(request, UPG, 'POST', '/test/clock', { now: '2026-12-14T09:00:00Z' });
    expect((await at(request, UPG, 'GET', '/api/templates')).json).toHaveLength(6);
    expect((await at(request, UPG, 'GET', '/api/appointments')).json).toEqual([]);
    expect((await at(request, UPG, 'GET', '/api/offers')).json).toEqual([]);
    expect((await at(request, UPG, 'PUT', '/api/secrets/GOOGLE_KEY', { value: 'upgrade-key-1234' })).status).toBe(200);
    const eli = (await at(request, UPG, 'GET', '/api/candidates/1/eligibility')).json; expect(eli.length).toBe(3);          // checklist is created for an old person
    const ap = await at(request, UPG, 'POST', '/api/candidates/1/appointments', { start: '2026-12-15T09:00:00Z' }); expect(ap.status).toBe(200);
  });
  test('E2E-UPG-3 do-not-contact of an old record is kept as a suppression after deletion @p1', async ({ request }) => {
    expect((await at(request, UPG, 'DELETE', '/api/candidates/3')).status).toBe(200);
    const again = await at(request, UPG, 'POST', '/api/candidates', { name: 'Alt Drei Neu', prof: 'mfa', email: 'alt.drei@example.test', source: 'manual' });
    expect(again.status).toBe(409);
  });
});

// ---------------------------------------------------------------- SMTP login against a server that enforces it
const AUTHOK = process.env.SMTPAUTH_URL || 'http://app-smtpauth:8080', AUTHBAD = process.env.SMTPAUTH_BAD_URL || 'http://app-smtpauth-bad:8080';
const authBox = async (request: APIRequestContext, addr: string) => { const r = await request.get(`http://greenmail-auth:8080/api/user/${encodeURIComponent(addr)}/messages/`); return r.ok() ? ((await r.json()) as any[]) : []; };

test('E2E-SEC-6 SMTP login: the right password sends, the wrong one is refused and nothing goes out @p1', async ({ request }) => {
  const ok = await firstMail(request, AUTHOK, 'Auth Ok');
  expect(ok.r.json).toMatchObject({ sent: true, channel: 'email' });
  await expect.poll(async () => (await authBox(request, ok.email)).length, { timeout: 10000 }).toBe(1);
  const bad = await firstMail(request, AUTHBAD, 'Auth Bad');
  expect(bad.r.json.sent).toBe(false);
  expect((await authBox(request, bad.email)).length).toBe(0);
  const u = (await at(request, AUTHBAD, 'GET', '/api/usage')).json.rows.filter((x: any) => x.integration === 'email'); expect(u.length).toBeGreaterThan(0); expect(u.every((x: any) => x.last_state === 'failed')).toBe(true);
  expect(JSON.stringify(u)).not.toContain('wrong');                                                                 // the password is never written to the usage log
});
