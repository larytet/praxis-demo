// Corrections to an unsolicited application (spec INB-10): a person fixes the name, contact, profession and other details. The original
// stays as it arrived; the correction is stored apart with who and when, and is what every later step uses.
import { test, expect } from '@playwright/test';
import { reset, call, mkCandidate, simBase, tick } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const inbound = (request: any, body: any) => call(request, 'POST', '/api/applications/inbound', { channel: 'email', ...body });
const fix = (request: any, id: number, body: any) => call(request, 'PUT', `/api/applications/${id}/fix`, body);
const get = async (request: any, id: number) => (await call(request, 'GET', `/api/applications/${id}`)).json;
const TEXT = 'Ich bewerbe mich als MFA in Neuss. Mein Lebenslauf ist angehängt.\nMit freundlichen Grüßen\nSara Tippfehler';

test('E2E-FIX-1 a correction is kept apart from the original; the view shows the corrected value, the original and who changed it; reset goes back; input is checked @p1', async ({ request }) => {
  const r = await inbound(request, { from_email: 'sara@mail.example', text: TEXT }); const id = r.json.id;
  expect(await get(request, id)).toMatchObject({ from_name: 'Sara Tippfehler', prof: 'mfa' });
  const out = await fix(request, id, { name: 'Sara Richtig', email: 'Sara.Neu@Mail.example', mobile: '+49 170 5550123', prof: 'doctor', town: 'Düsseldorf', languages: 'Deutsch, Arabisch' });
  expect(out.status).toBe(200);
  const x = await get(request, id);
  expect(x).toMatchObject({ from_name: 'Sara Richtig', from_email: 'sara.neu@mail.example', from_mobile: '+49 170 5550123', prof: 'doctor', extracted: { town: 'Düsseldorf', languages: 'Deutsch, Arabisch', prof: 'doctor' } });
  expect(x.original).toMatchObject({ name: 'Sara Tippfehler', email: 'sara@mail.example', mobile: '', prof: 'mfa' });
  expect(x.fixed.name.by).toBeTruthy(); expect(x.fixed.name.at).toBeTruthy();
  expect(x.missing).toContain('Approbation'); expect(x.missing).not.toContain('Zeugnisse');                                       // missing items follow the corrected profession
  const audit = (await call(request, 'GET', '/api/audit')).json.find((a: any) => a.action === 'inbound_corrected');
  expect(audit).toBeTruthy(); expect(JSON.stringify(audit)).toContain('languages'); expect(JSON.stringify(audit)).not.toContain('Sara Richtig');   // fields, never values
  expect(JSON.stringify(audit)).not.toContain('sara.neu');
  await fix(request, id, { reset: ['name'] });                                                                                     // back to the original
  expect((await get(request, id)).from_name).toBe('Sara Tippfehler'); expect((await get(request, id)).fixed.name).toBeUndefined();
  await fix(request, id, { prof: 'mfa' });                                                                                         // same as the original: no correction
  expect((await get(request, id)).fixed.prof).toBeUndefined();
  for (const bad of [{ email: 'kein-at-zeichen' }, { mobile: '12' }, { prof: 'nurse' }, { birthday: '1990' }, {}]) expect((await fix(request, id, bad)).status).toBe(400);
  expect((await get(request, id)).from_email).toBe('sara.neu@mail.example');                                                       // a refused edit changes nothing
});

test('E2E-FIX-2 an edit cannot get around the do-not-contact list; a corrected contact of a known person links the message to that person @p1', async ({ request }) => {
  const d = await mkCandidate(request, { name: 'Dr. Gesperrt', email: 'gesperrt@mail.example', mobile: '+49 171 5550999' });
  await call(request, 'POST', '/api/dnc', { candidate_id: d.id, reason: 'asked' }); await call(request, 'DELETE', `/api/candidates/${d.id}`);   // only the hash stays
  const r = await inbound(request, { from_email: 'anders@mail.example', text: TEXT }); const id = r.json.id;
  expect((await fix(request, id, { email: 'Gesperrt@mail.example' })).status).toBe(409);
  expect((await fix(request, id, { mobile: '0171 5550999' })).status).toBe(409);
  expect((await get(request, id)).from_email).toBe('anders@mail.example');
  const k = await mkCandidate(request, { name: 'Dr. Bekannt', email: 'bekannt@mail.example' });
  expect((await fix(request, id, { email: 'bekannt@mail.example' })).json).toMatchObject({ state: 'linked', candidate_id: k.id });
  expect((await call(request, 'GET', '/api/alerts')).json.some((a: any) => a.kind === 'inbound_known')).toBe(true);
  expect((await fix(request, id, { name: 'X' })).status).toBe(409);                                                                // decided: no more edits
});

test('E2E-FIX-3 Accept uses the corrected values (candidate, thank-you, role); the original stays on the application; export and deletion cover both @p1', async ({ request }) => {
  const doc = (await call(request, 'POST', '/api/positions', { title: 'Ärztin/Arzt Allgemeinmedizin Düsseldorf', state: 'open', requirements: 'Allgemeinmedizin' })).json.id;
  const r = await inbound(request, { from_email: 'sara@mail.example', text: TEXT }); const id = r.json.id;
  await fix(request, id, { name: 'Dr. Sara Richtig', email: 'richtig@mail.example', prof: 'doctor', specialty: 'Allgemeinmedizin', town: 'Düsseldorf' });
  const v = await get(request, id); expect(v.suggested_role_id).toBe(doc);                                                         // the role follows the correction
  const acc = await call(request, 'POST', `/api/applications/${id}/accept`, {}); expect(acc.status).toBe(200);
  const c = (await call(request, 'GET', `/api/candidates/${acc.json.candidate_id}`)).json;
  expect(c).toMatchObject({ name: 'Dr. Sara Richtig', email: 'richtig@mail.example', prof: 'doctor', town: 'Düsseldorf' });
  const msg = (await call(request, 'GET', '/api/messages')).json.find((m: any) => m.id === acc.json.ack_message_id);
  expect(msg.body).toContain('Approbation'); expect(acc.json.role_id).toBe(doc);
  const after = await get(request, id); expect(after.state).toBe('accepted'); expect(after.original).toMatchObject({ name: 'Sara Tippfehler', email: 'sara@mail.example' });
  const ex = (await call(request, 'GET', `/api/candidates/${c.id}/export`)).json;
  expect(ex.applications[0]).toMatchObject({ from_name: 'Sara Tippfehler', from_email: 'sara@mail.example' });                       // the original, as it arrived
  expect(ex.application_corrections.map((f: any) => f.field).sort()).toEqual(['email', 'name', 'prof', 'specialty', 'town']);
  await call(request, 'DELETE', `/api/candidates/${c.id}`);
  expect((await call(request, 'GET', `/api/applications/${id}`)).status).toBe(404);
});

test('E2E-FIX-4 spam keeps the corrections like the original; the retention period erases both @p1', async ({ request }) => {
  const s = (await inbound(request, { from_email: 'spam@mail.example', text: TEXT })).json.id;
  await fix(request, s, { name: 'Korrigiert Spam', email: 'k@mail.example' });
  await call(request, 'POST', `/api/applications/${s}/dismiss`, { reason: 'spam' });
  const sp = await get(request, s); expect(sp).toMatchObject({ state: 'dismissed', from_name: 'Korrigiert Spam', from_email: 'k@mail.example', original: { email: 'spam@mail.example' } });
  const n = (await inbound(request, { from_email: 'nein@mail.example', text: TEXT })).json.id;
  await fix(request, n, { name: 'Korrigiert Nein' });
  await call(request, 'POST', `/api/applications/${n}/dismiss`, { reason: 'not_suitable' });
  expect((await get(request, n)).from_name).toBe('Korrigiert Nein');
  await call(request, 'POST', '/test/clock', { now: '2027-07-20T09:00:00Z' }); await tick(request);
  for (const id of [s, n]) { const p = await get(request, id); expect(p).toMatchObject({ state: 'purged', from_name: '', from_email: '' }); expect(p.fixed).toBeUndefined(); }
});

test('E2E-FIX-5 a later read from recruiting.ki may update the original but never changes or drops a correction @p1', async ({ request }) => {
  const SIM = simBase('recruitingki');
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  const lead = (title: string) => ({ id: 'ap-1', name: 'Vendor Name', email: 'vendor@mail.example', source: 'facebook_lead', list_id: 'L-1', additional_data: {} });
  await request.post(SIM + '/__sim/recruitingki/jobs', { data: { jobs: [{ id: 'J-1', title: 'Medizinische Fachangestellte (m/w/d)', status: 'published', apply: { list_id: 'L-1' } }] } });
  await request.post(SIM + '/__sim/recruitingki/applicants', { data: { applicants: [lead('mfa')] } });
  await call(request, 'POST', '/api/recruitingki/sync', {});
  const id = (await call(request, 'GET', '/api/applications')).json[0].id;
  await fix(request, id, { name: 'Korrekter Name', prof: 'doctor' });
  await request.post(SIM + '/__sim/recruitingki/jobs', { data: { jobs: [{ id: 'J-1', title: 'Medizinische Fachangestellte Neuss (m/w/d)', status: 'published', apply: { list_id: 'L-1' } }] } });
  await call(request, 'POST', '/api/recruitingki/sync', {});
  const x = await get(request, id);
  expect(x.text).toContain('Neuss');                                                                                                // the original side was updated
  expect(x).toMatchObject({ from_name: 'Korrekter Name', prof: 'doctor', original: { name: 'Vendor Name', prof: 'mfa' } });           // the corrections stay
});
