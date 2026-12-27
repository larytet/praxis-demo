// Gmail from an application (spec INB-20): the owner's setting, and the note that a person opened a draft. Nothing is sent; made-up data.
import { test, expect } from '@playwright/test';
import { MANAGER, reset, call, mailbox } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const app = async (request: any, email: string, mobile = '0171 5550199') => (await call(request, 'POST', '/api/applications/inbound',
  { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin Post', from_email: email, from_mobile: mobile })).json.id as number;

test('E2E-MAIL-1 the mail setting: Gmail by default, the default mail program, a Gmail account checked strictly, owner only @p1', async ({ request }) => {
  let st = (await call(request, 'GET', '/api/state')).json;
  expect(st.mail_open).toBe('gmail'); expect(st.gmail_account).toBe('');
  expect((await call(request, 'POST', '/api/settings', { mail_open: 'mailto', gmail_account: 'praxis.test@gmail.example' })).status).toBe(200);
  st = (await call(request, 'GET', '/api/state')).json;
  expect(st.mail_open).toBe('mailto'); expect(st.gmail_account).toBe('praxis.test@gmail.example');
  for (const bad of ['outlook', '', 'GMAIL']) expect((await call(request, 'POST', '/api/settings', { mail_open: bad })).status).toBe(400);
  for (const bad of ['no-at', 'a@b', 'a b@c.de', 'a@b..de', '"x"@y.de', '<a@b.de>', 'a@b.de,c@d.de', 'a@b.de\nBcc: c@d.de', 'x'.repeat(65) + '@b.de', 7])
    expect((await call(request, 'POST', '/api/settings', { gmail_account: bad })).status).toBe(400);
  expect((await call(request, 'POST', '/api/settings', { gmail_account: '' })).status).toBe(200);           // empty clears it
  expect((await call(request, 'GET', '/api/state')).json.gmail_account).toBe('');
  expect((await call(request, 'POST', '/api/settings', { mail_open: 'gmail' }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/settings', { gmail_account: 'm@b.de' }, MANAGER)).status).toBe(403);
});

test('E2E-MAIL-2 "Gmail opened": noted on the application with the time, audited with ids and sender only, the state unchanged, nothing sent; not for the do-not-contact list @p1', async ({ request }) => {
  const id = await app(request, 'post@mail.example');
  const s = (await call(request, 'POST', '/api/senders', { name: 'Praxis Nord', signature: 'Praxis Nord' })).json.id;
  let a = ((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === id);
  expect(a.mail_ok).toBe(true); expect(a.mail_opened_at).toBeNull();
  const r = await call(request, 'POST', `/api/applications/${id}/mail-opened`, { sender_id: s, how: 'gmail' });
  expect(r.status).toBe(200); expect(r.json.mail_opened_at).toBeTruthy();
  a = ((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === id);
  expect(a.state).toBe('new'); expect(a.mail_opened_at).toBe(r.json.mail_opened_at); expect(a.mail_opened_how).toBe('gmail');
  const au = ((await call(request, 'GET', '/api/audit')).json as any[]).filter((x) => x.action === 'mail_opened');
  expect(au).toHaveLength(1); expect(au[0].detail).toContain('Praxis Nord'); expect(au[0].detail).not.toContain('post@'); expect(au[0].detail).not.toContain('Testbewerberin');
  expect((await call(request, 'POST', `/api/applications/${id}/mail-opened`, { how: 'outlook' })).status).toBe(400);
  expect(await mailbox(request, 'post@mail.example')).toHaveLength(0);
  // on the do-not-contact list: no link, and the note is refused
  const id2 = await app(request, 'gesperrt@mail.example', '0171 5550188');                             // blocked after it came in
  const c = (await call(request, 'POST', '/api/candidates', { name: 'Gesperrt', prof: 'mfa', email: 'gesperrt@mail.example', source: 'manual' })).json;
  await call(request, 'POST', '/api/dnc', { candidate_id: c.id });
  expect(((await call(request, 'GET', '/api/applications?state=all')).json as any[]).find((x) => x.id === id2).mail_ok).toBe(false);
  expect((await call(request, 'POST', `/api/applications/${id2}/mail-opened`, { how: 'gmail' })).status).toBe(409);
  const id3 = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA.', from_name: 'Ohne Mail', from_mobile: '0171 5550177' })).json.id;
  expect(((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === id3).mail_ok).toBe(false);
  expect((await call(request, 'POST', `/api/applications/${id3}/mail-opened`, { how: 'gmail' })).status).toBe(409);
});
