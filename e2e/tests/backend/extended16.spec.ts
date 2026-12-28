// Mailbox as a source of applications (spec INB-8): mail from someone we do not know becomes a PROPOSAL, with the subject, the sender and the
// attachment names (content is not read). Replies of known candidates still go to their history; automatic mail and bounces of unknown
// addresses are not open proposals: they are listed apart under "Automatic emails" (INB-28).
import { test, expect } from '@playwright/test';
import { reset, call, smtpDeliver, mailbox, mkCandidate } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const TO = 'recruiting@praxis.test';
const poll = (request: any) => call(request, 'POST', '/api/mail/poll', {});
const list = async (request: any, q = 'all') => (await call(request, 'GET', '/api/applications?state=' + q)).json as any[];
const waitFor = async (request: any, n: number) => { await expect.poll(async () => { await poll(request); return (await list(request)).length; }, { timeout: 15000 }).toBeGreaterThanOrEqual(n); return list(request); };
const mime = (from: string, subject: string, body: string, file?: string, extra = '') => {
  const h = `From: Sara Muster <${from}>\r\nTo: ${TO}\r\nSubject: ${subject}\r\nMessage-Id: <${Math.random().toString(36).slice(2)}@mail.example>\r\n${extra}MIME-Version: 1.0\r\n`;
  if (!file) return h + `Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${body}`;
  return h + `Content-Type: multipart/mixed; boundary="B1"\r\n\r\n--B1\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n--B1\r\nContent-Type: application/pdf; name="${file}"\r\nContent-Disposition: attachment; filename="${file}"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0xLjQK\r\n--B1--`;
};

test('E2E-MBX-1 mail from an unknown sender becomes a proposal with subject, sender and attachment names; nothing is created or sent @p1', async ({ request }) => {
  await call(request, 'POST', '/api/positions', { title: 'MFA (m/w/d)', state: 'open' });
  const before = (await call(request, 'GET', '/api/candidates')).json.length;
  await smtpDeliver('sara.muster@mail.example', TO, '', '', mime('sara.muster@mail.example', 'Bewerbung als MFA', 'Guten Tag, ich bewerbe mich als MFA in Neuss. Zeugnisse sind angehaengt.\r\nViele Gruesse\r\nSara Muster', 'Lebenslauf Muster.pdf'));
  const l = await waitFor(request, 1);
  expect(l).toHaveLength(1);
  expect(l[0]).toMatchObject({ source: 'mailbox', channel: 'email', subject: 'Bewerbung als MFA', from_email: 'sara.muster@mail.example', from_name: 'Sara Muster', kind: 'application', prof: 'mfa', state: 'new' });
  expect(l[0].text).toContain('bewerbe mich als MFA'); expect(l[0].text).not.toContain('JVBERi0');                    // the attachment content is not read
  expect(l[0].missing).toEqual([]);                                                                                   // the CV is counted from the attachment name, the certificates are named in the text
  expect((await call(request, 'GET', '/api/candidates')).json).toHaveLength(before);
  expect(await mailbox(request, 'sara.muster@mail.example')).toHaveLength(0);
  await poll(request); expect(await list(request)).toHaveLength(1);                                                // read once (marked seen, and by Message-Id)
});

test('E2E-MBX-2 a known candidate\'s mail is still a reply; bounce notices and automatic mail are not applications @p1', async ({ request }) => {
  const c = await mkCandidate(request, { prof: 'mfa' });
  await smtpDeliver(c.email!, TO, 'Re: Stelle', 'Ja, ich habe Interesse, bitte rufen Sie mich an.');
  await smtpDeliver('mailer-daemon@praxis.test', TO, 'Undelivered Mail Returned to Sender', 'Delivery to the following recipient failed permanently:\nFinal-Recipient: rfc822; niemand@example.test\nStatus: 5.1.1');
  await smtpDeliver('news@shop.example', TO, '', '', mime('news@shop.example', 'Newsletter', 'Rabatt auf alles. Abmelden unter ...', undefined, 'List-Unsubscribe: <mailto:u@shop.example>\r\n'));
  await smtpDeliver('abwesend@mail.example', TO, '', '', mime('abwesend@mail.example', 'Automatische Antwort', 'Ich bin im Urlaub.', undefined, 'Auto-Submitted: auto-replied\r\n'));
  await expect.poll(async () => (await poll(request)).json.processed, { timeout: 15000 }).toBeGreaterThanOrEqual(1);
  await poll(request);
  expect(await list(request, 'new')).toHaveLength(0);                                                                // none in the open list ...
  await expect.poll(async () => { await poll(request); return (await list(request, 'auto')).length; }, { timeout: 15000 }).toBe(3);   // ... listed apart, never dropped (INB-28)
  const replies = (await call(request, 'GET', '/api/replies')).json as any[];
  expect(replies.filter((x) => x.candidate_id === c.id)).toHaveLength(1);                                           // exactly the one reply
});

test('E2E-MBX-3 an agency pitch is told apart; the do-not-contact list is respected; it can be turned off @p1', async ({ request }) => {
  const dnc = await mkCandidate(request, { prof: 'mfa' }); await call(request, 'POST', '/api/dnc', { candidate_id: dnc.id });
  await smtpDeliver('vertrieb@agentur.example', TO, 'Personalvermittlung', 'Unser Angebot für Sie: Personalvermittlung ohne Risiko. Newsletter abmelden unter ...');
  await smtpDeliver(dnc.email!, TO, 'Bewerbung', 'Ich bewerbe mich doch als MFA in Neuss.');
  const l = await waitFor(request, 1);
  expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ kind: 'agency_or_spam', from_email: 'vertrieb@agentur.example' });
  await call(request, 'POST', '/api/settings', { mailbox_applications: 0 });
  await smtpDeliver('neu@mail.example', TO, 'Bewerbung', 'Ich bewerbe mich als MFA in Neuss.');
  await poll(request); await new Promise((r) => setTimeout(r, 1500)); await poll(request);
  expect(await list(request)).toHaveLength(1);                                                                     // off: ignored as before
});
