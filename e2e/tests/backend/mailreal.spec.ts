// Mail as it really arrives (spec INB-27..29; review fixes MSG-9, MSG-10): the shapes a simulator did not have, sent through the real
// test mail server. Made-up names only. No real service is called.
import { test, expect, APIRequestContext } from '@playwright/test';
import * as net from 'net';
import { reset, call, smtpDeliver, mailbox, mkCandidate, mkPosition, sendFirst, tick, advance, API, MON_10 } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const TO = 'recruiting@praxis.test';
const poll = (request: APIRequestContext) => call(request, 'POST', '/api/mail/poll', {});
const apps = async (request: APIRequestContext, q = 'new') => (await call(request, 'GET', '/api/applications?state=' + q)).json as any[];
const byFrom = async (request: APIRequestContext, from: string, q = 'all') => (await apps(request, q)).filter((x) => x.from_email === from);
const waitApp = async (request: APIRequestContext, from: string, q = 'all') => {
  await expect.poll(async () => { await poll(request); return (await byFrom(request, from, q)).length; }, { timeout: 15000 }).toBeGreaterThanOrEqual(1);
  return (await byFrom(request, from, q))[0];
};
const uniq = () => Math.random().toString(36).slice(2, 8);
const mail = (from: string, headers: string, body: string) => `From: ${from}\r\nTo: ${TO}\r\nMessage-Id: <${uniq()}${Date.now()}@mail.example>\r\nMIME-Version: 1.0\r\n${headers}\r\n${body}`;
const send = (addr: string, raw: string) => smtpDeliver(addr, TO, '', '', raw);

// a tiny IMAP client: mark every message in the practice's inbox as read, as if someone had opened it in Outlook first
async function imapSeenAll() {
  await new Promise<void>((resolve, reject) => {
    const s = net.connect({ host: 'greenmail', port: 3143 }); let buf = '', step = 0;
    const cmds = ['a1 LOGIN recruiting@praxis.test x', 'a2 SELECT INBOX', 'a3 STORE 1:* +FLAGS (\\Seen)', 'a4 LOGOUT'];
    s.on('data', (d) => { buf += d.toString(); const lines = buf.split('\r\n'); buf = lines.pop()!;
      for (const l of lines) { if (step === 0 && l.startsWith('* OK')) { s.write(cmds[0] + '\r\n'); step = 1; continue; }
        const m = /^a(\d) (OK|NO|BAD)/.exec(l); if (!m) continue; const n = +m[1]; if (n < cmds.length) s.write(cmds[n] + '\r\n'); else { s.end(); resolve(); } } });
    s.on('error', reject);
  });
}

test('E2E-MBX-4 real shapes: wrapped words, quoted replies, windows-1252 and ISO-8859-1, Outlook HTML only, nested parts, a PDF with an umlaut @p1', async ({ request }) => {
  await call(request, 'POST', '/api/positions', { title: 'MFA (m/w/d)', state: 'open' });
  // Gmail: the profession wrapped over two lines; under it the practice's old message, which names a doctor and asks for a CV
  const g = `gmail${uniq()}@mail.example`;
  await send(g, mail(`Lea Beispiel <${g}>`, 'Subject: Bewerbung\r\nContent-Type: text/plain; charset=UTF-8\r\n', 'Guten Tag, ich bin Medizinische\r\nFachangestellte und bewerbe mich.\r\n\r\nOn Mon, 14 Dec 2026 at 09:12, Praxis Team <recruiting@praxis.test>\r\nwrote:\r\n> Wir suchen eine Aerztin mit Approbation. Bitte mit Lebenslauf.\r\n'));
  const a = await waitApp(request, g);
  expect(a).toMatchObject({ prof: 'mfa', kind: 'application', state: 'new' });
  expect(a.own_text).not.toContain('Approbation'); expect(a.quoted).toContain('Approbation'); expect(a.text).toContain('Approbation');   // kept as it came, folded in the view
  expect(a.missing).toContain('Lebenslauf');                                                                                            // "Lebenslauf" only in the quote
  // windows-1252: From name and subject as encoded words, body quoted-printable with typographic quotes and a dash
  const w = `win${uniq()}@mail.example`;
  await send(w, mail(`=?windows-1252?Q?J=FCrgen_M=FCller?= <${w}>`, 'Subject: =?windows-1252?Q?Bewerbung_f=FCr_MFA_=96_D=FCsseldorf?=\r\nContent-Type: text/plain; charset=windows-1252\r\nContent-Transfer-Encoding: quoted-printable\r\n', 'Ich bewerbe mich f=FCr die Stelle =93MFA=94 =96 Gr=FC=DFe\r\n'));
  const b = await waitApp(request, w);
  expect(b).toMatchObject({ from_name: 'Jürgen Müller', subject: 'Bewerbung für MFA – Düsseldorf', prof: 'mfa' });
  expect(b.text).toContain('für die Stelle “MFA” – Grüße');
  // ISO-8859-1, and "Lebenslauf folgt" with nothing attached: the CV stays missing
  const i = `latin${uniq()}@mail.example`;
  await send(i, mail(`=?iso-8859-1?Q?B=E4rbel_K=F6hler?= <${i}>`, 'Subject: Bewerbung\r\nContent-Type: text/plain; charset=ISO-8859-1\r\nContent-Transfer-Encoding: quoted-printable\r\n', 'Ich bewerbe mich als MFA. Meinen Lebenslauf schicke ich nach. Gr=FC=DFe aus K=F6ln\r\n'));
  const c = await waitApp(request, i);
  expect(c.from_name).toBe('Bärbel Köhler'); expect(c.text).toContain('Grüße aus Köln'); expect(c.missing).toContain('Lebenslauf');
  // Outlook: HTML only inside multipart/related inside multipart/mixed, an Outlook header block of the old message, a PDF named with an umlaut
  const o = `outlook${uniq()}@mail.example`;
  const html = '<html><head><style>p{color:red}</style></head><body><p>Hallo, ich bewerbe mich als MFA &amp; habe Zeugnisse beigef=C3=BCgt.</p><div><b>Von:</b> Praxis &lt;recruiting@praxis.test&gt;<br><b>Gesendet:</b> Montag, 14. Dezember 2026<br><b>Betreff:</b> Stelle</div><p>Wir suchen eine =C3=84rztin.</p></body></html>';
  await send(o, mail(`Tom Muster <${o}>`, 'Subject: AW: Stelle\r\nContent-Type: multipart/mixed; boundary="OUT"\r\n',
    `--OUT\r\nContent-Type: multipart/related; boundary="REL"\r\n\r\n--REL\r\nContent-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${html}\r\n--REL\r\nContent-Type: image/png\r\nContent-ID: <logo>\r\nContent-Transfer-Encoding: base64\r\n\r\niVBORw0KGgo=\r\n--REL--\r\n` +
    `--OUT\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename*=UTF-8''Lebenslauf%20M%C3%BCller.pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from('%PDF-1.4\n(Tom Muster) Tj\n%%EOF\n').toString('base64')}\r\n--OUT--\r\n`));
  const d = await waitApp(request, o);
  expect(d.own_text).toContain('ich bewerbe mich als MFA & habe Zeugnisse beigefügt'); expect(d.own_text).not.toContain('Ärztin'); expect(d.text).not.toContain('color:red');
  expect(d.prof).toBe('mfa'); expect(d.missing).toEqual([]);
  expect(d.files.map((f: any) => [f.name, f.kind])).toEqual([['datei', 'image'], ['Lebenslauf Müller.pdf', 'pdf']]);
  expect(d.files[1].size).toBeGreaterThan(10);
  expect(JSON.stringify(d)).not.toContain('JVBERi0');                                                                              // the content is not kept
});

test('E2E-MBX-5 automatic mail is never dropped: an application from noreply stays open, other automatic mail is listed apart and can be moved @p1', async ({ request }) => {
  const portal = `noreply${uniq()}@portal.example`, applicant = `bewerber${uniq()}@mail.example`;
  await send(portal, mail(`Jobportal <noreply@portal.example>`, `Reply-To: Sara Muster <${applicant}>\r\nSubject: Neue Bewerbung: MFA\r\nContent-Type: text/plain; charset=UTF-8\r\n`, 'Sara Muster bewirbt sich als MFA. Bewerbung im Anhang.\r\n'));
  const news = `news${uniq()}@shop.example`;
  await send(news, mail(`Shop <${news}>`, 'Subject: Willkommen\r\nList-Unsubscribe: <mailto:u@shop.example>\r\nContent-Type: text/plain; charset=UTF-8\r\n', 'Willkommen bei unserem Newsletter.\r\n'));
  const open = await waitApp(request, applicant, 'new');
  expect(open).toMatchObject({ kind: 'application', auto: 1, source: 'mailbox' });                                                   // the applicant's address from Reply-To
  const auto = await waitApp(request, news, 'auto');
  expect(auto.state).toBe('auto');
  expect((await byFrom(request, news, 'new'))).toHaveLength(0);                                                                    // not counted as open
  expect((await call(request, 'POST', `/api/applications/${auto.id}/to-open`, {})).json.state).toBe('new');
  expect((await call(request, 'POST', `/api/applications/${auto.id}/to-open`, {})).status).toBe(409);
});

test('E2E-MBX-6 a mail opened elsewhere first is read; a crash between fetch and store loses nothing and stores nothing twice @p1', async ({ request }) => {
  expect((await poll(request)).status).toBe(200);                                                                                  // the first connection: from now on
  const a = `gelesen${uniq()}@mail.example`;
  await send(a, mail(`Ana Probe <${a}>`, 'Subject: Bewerbung\r\nContent-Type: text/plain; charset=UTF-8\r\n', 'Ich bewerbe mich als MFA.\r\n'));
  await new Promise((r) => setTimeout(r, 500)); await imapSeenAll();                                                                // opened in Outlook before the app looked
  await waitApp(request, a);
  const b = `absturz${uniq()}@mail.example`;
  await send(b, mail(`Ben Probe <${b}>`, 'Subject: Bewerbung\r\nContent-Type: text/plain; charset=UTF-8\r\n', 'Ich bewerbe mich als MFA.\r\n'));
  await new Promise((r) => setTimeout(r, 500));
  expect((await request.post(API + '/test/mail-crash')).ok()).toBeTruthy();
  const crash = await poll(request); expect(crash.status).toBe(502);
  expect(await byFrom(request, b)).toHaveLength(0);                                                                               // not stored ...
  await waitApp(request, b);                                                                                                        // ... and read next time
  await poll(request); await poll(request);
  expect(await byFrom(request, b)).toHaveLength(1); expect(await byFrom(request, a)).toHaveLength(1);                               // once each
});

test('E2E-MBX-7 a refused mailbox login: a clear state and one alert, never the password; the right password reads @p1', async ({ request }) => {
  const BAD = process.env.SMTPAUTH_BAD_URL || 'http://app-smtpauth-bad:8080', OK = process.env.SMTPAUTH_URL || 'http://app-smtpauth:8080';
  const at = async (base: string, m: string, p: string) => { const r = await request.fetch(base + p, { method: m, data: m === 'POST' ? {} : undefined, headers: { authorization: 'Bearer owner-token' } }); return { status: r.status(), json: await r.json().catch(() => null) }; };
  await request.post(BAD + '/test/reset'); await request.post(OK + '/test/reset');
  const r1 = await at(BAD, 'POST', '/api/mail/poll'); expect(r1.status).toBe(502); expect(r1.json.error).toBe('mail_login');
  await at(BAD, 'POST', '/api/mail/poll');
  const st = (await at(BAD, 'GET', '/api/mailbox')).json;
  expect(st).toMatchObject({ on: true, password: true, state: 'error', error: 'login', last_ok_at: '' });
  const alerts = ((await at(BAD, 'GET', '/api/alerts')).json as any[]).filter((x) => x.kind === 'mail_error');
  expect(alerts).toHaveLength(1);                                                                                                  // one alert, not one per try
  expect(JSON.stringify([st, alerts, (await at(BAD, 'GET', '/api/connections')).json])).not.toContain('imap-pw-wrong-61');        // the password, never
  expect((await at(OK, 'POST', '/api/mail/poll')).status).toBe(200);
  expect((await at(OK, 'GET', '/api/mailbox')).json).toMatchObject({ state: 'ok', error: '' });
});

test('E2E-MSG-9 nothing vanishes: a message held by quiet hours stays a draft and goes later; a double click on a task sends once; no reminder after a reply @p1', async ({ request }) => {
  const pos = await mkPosition(request), c = await mkCandidate(request);
  await request.post(API + '/test/clock', { data: { now: '2026-12-14T21:30:00Z' } });                                             // 22:30 in Berlin: quiet hours
  const p = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos });
  expect((await call(request, 'POST', `/api/messages/${p.json.message_id}/approve`, {})).json).toMatchObject({ sent: false, reason: 'quiet_hours' });
  const m = ((await call(request, 'GET', '/api/messages')).json as any[]).find((x) => x.id === p.json.message_id);
  expect(m).toMatchObject({ state: 'draft', block_reason: 'quiet_hours' });                                                       // kept, not 'blocked'
  await request.post(API + '/test/clock', { data: { now: MON_10 } });
  expect((await call(request, 'POST', `/api/messages/${m.id}/approve`, {})).json.sent).toBe(true);                                // sent later from the same draft
  // the follow-up task: two clicks at once send one message
  await advance(request, 3); await tick(request);
  const t = ((await call(request, 'GET', '/api/tasks')).json as any[]).find((x) => x.candidate_id === c.id && x.kind === 'follow_up');
  expect(t).toBeTruthy();
  const [x, y] = await Promise.all([call(request, 'POST', `/api/tasks/${t.id}/approve`, {}), call(request, 'POST', `/api/tasks/${t.id}/approve`, {})]);
  expect([x.status, y.status].sort()).toEqual([200, 409]);
  await expect.poll(async () => (await mailbox(request, c.email!)).length, { timeout: 10000 }).toBe(2);
  // another person answers by mail: three days later no follow-up task is made for them
  const d = await mkCandidate(request); await sendFirst(request, d.id, pos);
  await smtpDeliver(d.email!, TO, 'Re: Stellenangebot', 'Danke, ich melde mich.');
  await expect.poll(async () => (await poll(request)).json?.processed, { timeout: 15000 }).toBeGreaterThanOrEqual(1);
  await advance(request, 3); await tick(request);
  expect(((await call(request, 'GET', '/api/tasks')).json as any[]).filter((t2) => t2.candidate_id === d.id && t2.kind === 'follow_up')).toHaveLength(0);
});

test('E2E-MSG-10 the opt-out link shows a page; only its button or a one-click unsubscribe opts out @p1', async ({ request }) => {
  const pos = await mkPosition(request), c = await mkCandidate(request), d = await mkCandidate(request);
  await sendFirst(request, c.id, pos); await sendFirst(request, d.id, pos);
  const token = async (p: any) => /\/optout\/(\w+)/.exec(JSON.stringify((await mailbox(request, p.email))[0]))![1];
  const t1 = await token(c), t2 = await token(d);
  const page = await request.get(`${API}/optout/${t1}`);                                                                           // a link scanner opens it
  expect(page.status()).toBe(200); expect(page.headers()['content-type']).toContain('text/html'); expect(await page.text()).toContain('<form method="post"');
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).not.toBe('dnc');
  expect((await request.post(`${API}/optout/${t1}`, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, data: '' })).status()).toBe(200);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('dnc');
  expect((await request.post(`${API}/optout/${t2}`, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, data: 'List-Unsubscribe=One-Click' })).status()).toBe(200);
  expect((await call(request, 'GET', `/api/candidates/${d.id}`)).json.state).toBe('dnc');
  expect(JSON.stringify((await mailbox(request, c.email!))[0])).toContain('List-Unsubscribe=One-Click');
});
