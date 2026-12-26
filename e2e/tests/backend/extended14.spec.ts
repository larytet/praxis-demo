// Unsolicited applications (inbound): a model reads them and proposes; a person decides. Nothing is created or sent before that.
import { test, expect } from '@playwright/test';
import { reset, call, mkCandidate, simLog, tick, advance, mailbox } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const role = async (request: any, title: string, requirements = '') => (await call(request, 'POST', '/api/positions', { title, state: 'open', requirements })).json.id as number;
const inbound = (request: any, body: any) => call(request, 'POST', '/api/applications/inbound', { channel: 'email', ...body });
const CARDIO = `Sehr geehrte Damen und Herren,\n\nich bewerbe mich als Fachärztin für Kardiologie. Ich habe die Approbation und arbeite in Düsseldorf. Sprachen: Deutsch C2, Englisch C1.\nLebenslauf im Anhang.\n\nMit freundlichen Grüßen\nDr. Lena Beispielfrau`;
const MFA = `Guten Tag, ich bewerbe mich als MFA in Neuss. Ich habe 4 Jahre Erfahrung. Mein Lebenslauf und meine Zeugnisse sind angehängt.\nMit freundlichen Grüßen\nSara Muster`;

test('E2E-INB-1 a doctor\'s unsolicited application is read by rules: what it is, who writes, specialty, town, languages, the fitting role; nothing is created or sent @p1', async ({ request }) => {
  const cardio = await role(request, 'Kardiologin/Kardiologe (m/w/d)', 'Kardiologie, Approbation'); await role(request, 'MFA (m/w/d)');
  const r = await inbound(request, { from_email: 'lena.beispielfrau@mail.example', subject: 'Bewerbung', text: CARDIO, attachments: ['Lebenslauf.pdf'] });
  expect(r.status).toBe(200);
  expect(r.json).toMatchObject({ state: 'new', kind: 'application', prof: 'doctor', ai: 0, from_name: 'Dr. Lena Beispielfrau', suggested_role_id: cardio });
  expect(r.json.extracted).toMatchObject({ specialty: 'kardiologie', town: 'Düsseldorf' }); expect(r.json.extracted.languages).toContain('Englisch C1');
  expect(r.json.role_reason).toContain('Fachgebiet'); expect(r.json.missing).toEqual([]);                                       // CV attached, Approbation named
  expect((await call(request, 'GET', '/api/candidates')).json.some((c: any) => c.name.includes('Beispielfrau'))).toBe(false);   // not a candidate yet
  expect(await mailbox(request, 'lena.beispielfrau@mail.example')).toHaveLength(0);                                             // nothing sent
  expect((await call(request, 'GET', '/api/applications')).json).toHaveLength(1);
});

test('E2E-INB-2 an MFA gets the MFA role; an agency pitch is told apart and gets no role; missing documents are listed @p1', async ({ request }) => {
  await role(request, 'Kardiologin/Kardiologe (m/w/d)', 'Kardiologie'); const mfa = await role(request, 'MFA (m/w/d)');
  const a = await inbound(request, { text: 'Guten Tag, ich möchte mich als MFA bewerben. Ich wohne in Neuss.\nViele Grüße\nSara Muster', from_email: 'sara@mail.example' });
  expect(a.json).toMatchObject({ kind: 'application', prof: 'mfa', suggested_role_id: mfa }); expect(a.json.missing).toEqual(expect.arrayContaining(['Lebenslauf', 'Zeugnisse']));
  const s = await inbound(request, { text: 'Unser Angebot für Sie: Personalvermittlung ohne Risiko. Newsletter abmelden unter ...', from_email: 'sales@agentur.example' });
  expect(s.json).toMatchObject({ kind: 'agency_or_spam' }); expect(s.json.suggested_role_id).toBeNull();
  const q = await inbound(request, { text: 'Gibt es offene Stellen für ein Praktikum?', from_email: 'q@mail.example' }); expect(q.json.kind).toBe('inquiry');
});

test('E2E-INB-3 with the model on, the model reads the text but never sees the name, address or number; a nonsense answer falls back to the rules @p1', async ({ request }) => {
  await call(request, 'POST', '/api/settings', { use_llm: 1 }); await role(request, 'Kardiologin/Kardiologe (m/w/d)', 'Kardiologie');
  const r = await inbound(request, { from_email: 'lena.beispielfrau@mail.example', text: CARDIO + '\nTel. 0171 9998887' });
  expect(r.json).toMatchObject({ ai: 1, kind: 'application', prof: 'doctor' });
  const sent = JSON.stringify((await simLog(request, 'llm')).filter((x: any) => JSON.stringify(x).includes('TASK:applications')));
  expect(sent).toContain('Kardiologie'); expect(sent).toContain('[name]'); expect(sent).not.toContain('Beispielfrau'); expect(sent).not.toContain('lena.'); expect(sent).not.toContain('9998887');
  const bad = await inbound(request, { from_email: 'x@mail.example', text: 'Ich bewerbe mich als MFA in Neuss. garbage-answer' });
  expect(bad.json).toMatchObject({ ai: 0, kind: 'application', prof: 'mfa' });                                                   // rules answered
});

test('E2E-INB-4 accept: the candidate is created on the basis of the application, the role is assigned, a thank-you is DRAFTED and only sent when a person approves @p1', async ({ request }) => {
  const cardio = await role(request, 'Kardiologin/Kardiologe (m/w/d)', 'Kardiologie');
  const email = 'lena.beispielfrau@mail.example', r = await inbound(request, { from_email: email, text: CARDIO });
  const acc = await call(request, 'POST', `/api/applications/${r.json.id}/accept`, {}); expect(acc.status).toBe(200); expect(acc.json.role_id).toBe(cardio);
  const c = (await call(request, 'GET', `/api/candidates/${acc.json.candidate_id}`)).json;
  expect(c).toMatchObject({ state: 'applied', legal_basis: 'application', specialty: 'kardiologie', town: 'Düsseldorf', source: 'inbound:email' }); expect(c.info_due_at).toBeTruthy();
  expect(await mailbox(request, email)).toHaveLength(0);                                                                         // a draft only
  const m = (await call(request, 'GET', '/api/messages?state=draft')).json.find((x: any) => x.kind === 'ack'); expect(m.body).toContain('Bewerbung'); expect(m.state).toBe('draft');
  expect((await call(request, 'POST', `/api/messages/${m.id}/approve`, {})).json.sent).toBe(true);
  await expect.poll(async () => JSON.stringify(await mailbox(request, email)), { timeout: 10000 }).toContain('Ihre Bewerbung');
  const after = (await call(request, 'GET', `/api/candidates/${c.id}`)).json;
  expect(after.state).toBe('applied'); expect(after.info_sent_at).toBeTruthy(); expect(after.due_at).toBeNull();                 // information given; no follow-up clock for a person who wrote first
  expect((await call(request, 'POST', `/api/applications/${r.json.id}/accept`, {})).status).toBe(409);                           // decided once
});

test('E2E-INB-5 a message from a known person joins that person; a person on the do-not-contact list leaves nothing @p1', async ({ request }) => {
  const k = await mkCandidate(request, { name: 'Dr. Bekannt Person', prof: 'doctor', email: 'bekannt@mail.example' });
  const r = await inbound(request, { from_email: 'bekannt@mail.example', text: 'Guten Tag, ich bewerbe mich gerne bei Ihnen.' });
  expect(r.json).toMatchObject({ state: 'linked', candidate_id: k.id });
  expect((await call(request, 'GET', '/api/candidates')).json.filter((c: any) => c.name === 'Dr. Bekannt Person')).toHaveLength(1);
  expect((await call(request, 'GET', '/api/alerts')).json.some((x: any) => x.kind === 'inbound_known')).toBe(true);
  const d = await mkCandidate(request, { name: 'Dr. Nein Danke', prof: 'doctor', email: 'nein@mail.example' });
  await call(request, 'POST', '/api/dnc', { candidate_id: d.id, reason: 'asked' }); await call(request, 'DELETE', `/api/candidates/${d.id}`);   // deleting a DNC person keeps the suppression
  const s = await inbound(request, { from_email: 'nein@mail.example', text: 'Ich bewerbe mich als MFA.' });
  expect(s.json.state).toBe('suppressed'); expect((await call(request, 'GET', '/api/applications?state=all')).json.some((x: any) => x.from_email === 'nein@mail.example')).toBe(false);
});

test('E2E-INB-6 dismiss: spam, like every reason, only marks the row and keeps the data; it is purged after the retention period; deleting a candidate removes the application text @p1', async ({ request }) => {
  const sp = await inbound(request, { from_email: 'sales@agentur.example', text: 'Personalvermittlung, Newsletter abmelden' });
  await call(request, 'POST', `/api/applications/${sp.json.id}/dismiss`, { reason: 'spam' });
  expect((await call(request, 'GET', `/api/applications/${sp.json.id}`)).json).toMatchObject({ state: 'dismissed', dismiss_reason: 'spam', from_email: 'sales@agentur.example', text: expect.stringContaining('Personalvermittlung') });   // nothing erased now
  const no = await inbound(request, { from_email: 'nicht@mail.example', text: 'Ich bewerbe mich als MFA in Neuss. Mit freundlichen Grüßen\nNicht Passend' });
  await call(request, 'POST', `/api/applications/${no.json.id}/dismiss`, { reason: 'not_suitable' });
  expect((await call(request, 'GET', `/api/applications/${no.json.id}`)).json.text).toContain('MFA');
  await call(request, 'POST', '/test/clock', { now: '2027-07-20T09:00:00Z' }); await tick(request);                                  // more than 6 months later
  expect((await call(request, 'GET', `/api/applications/${no.json.id}`)).json).toMatchObject({ state: 'purged', text: '', from_email: '', extracted: {} });
  expect((await call(request, 'GET', `/api/applications/${sp.json.id}`)).json).toMatchObject({ state: 'purged', text: '', from_email: '' });   // spam too, after the period
  const ok = await inbound(request, { from_email: 'ok@mail.example', text: 'Ich bewerbe mich als MFA in Neuss.\nGruß\nOk Person' });
  const acc = await call(request, 'POST', `/api/applications/${ok.json.id}/accept`, {}); await call(request, 'DELETE', `/api/candidates/${acc.json.candidate_id}`);
  expect((await call(request, 'GET', `/api/applications/${ok.json.id}`)).status).toBe(404);
});

test('E2E-INB-7 an application that waits longer than the allowed time raises one alert; input is checked @p1', async ({ request }) => {
  const r = await inbound(request, { from_email: 'wartet@mail.example', text: 'Ich bewerbe mich als MFA in Neuss.\nGruß\nWarte Person' });
  await tick(request); expect((await call(request, 'GET', '/api/alerts')).json.filter((x: any) => x.kind === 'inbound_waiting')).toHaveLength(0);   // not yet
  await advance(request, 2); await tick(request); await tick(request);
  expect((await call(request, 'GET', '/api/alerts')).json.filter((x: any) => x.kind === 'inbound_waiting')).toHaveLength(1);                         // once
  expect((await inbound(request, { text: '' })).status).toBe(400);
  expect((await inbound(request, { text: 'x', channel: 'fax' })).status).toBe(400);
  expect((await call(request, 'POST', `/api/applications/${r.json.id}/dismiss`, { reason: 'because' })).status).toBe(400);
  const noContact = await inbound(request, { text: 'Ich bewerbe mich als MFA.' });
  expect((await call(request, 'POST', `/api/applications/${noContact.json.id}/accept`, { name: 'Ohne Kontakt' })).status).toBe(400);               // no way to answer
  expect((await call(request, 'POST', `/api/applications/${noContact.json.id}/accept`, { name: 'Mit Kontakt', email: 'kontakt@mail.example' })).status).toBe(200);
});
