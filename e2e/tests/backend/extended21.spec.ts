// WhatsApp button for an application (spec INB-11): the server says which number may get a button. A mobile number in
// international digits from the corrected contact; none for a landline, an unclear number or anyone on the do-not-contact list.
// Opening WhatsApp is audited with the application id only and changes nothing else. The app itself sends nothing.
import { test, expect } from '@playwright/test';
import { reset, call, MANAGER, mkCandidate } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const inbound = async (request: any, mobile: string, text = 'Ich bewerbe mich als MFA in Neuss. Lebenslauf anbei.', name = 'Testbewerberin Wa') =>
  (await call(request, 'POST', '/api/applications/inbound', { text, from_name: name, from_email: `wa${Math.random().toString(36).slice(2)}@mail.example`, from_mobile: mobile })).json.id as number;
const app = async (request: any, id: number) => (await call(request, 'GET', '/api/applications/' + id)).json;

test('E2E-WA-1 mobile numbers in every usual form get the same international digits; landlines, short and unclear numbers get none @p1', async ({ request }) => {
  const cases: [string, string][] = [
    ['0171 1234567', '491711234567'], ['+49 171 1234567', '491711234567'], ['0049 (171) 123-4567', '491711234567'], ['+49 (0)171/123 45 67', '491711234567'],
    ['+43 664 1234567', '436641234567'], ['0211 1234567', ''], ['+49 211 1234567', ''], ['0171 12', ''], ['1711234567', ''], ['664 1234567', ''], ['0171 1234567 oder 0172 7654321', ''], ['', '']];
  for (const [m, want] of cases) expect((await app(request, await inbound(request, m))).wa_number, m).toBe(want);
});

test('E2E-WA-2 the corrected number counts; a correction onto the do-not-contact list removes the button @p1', async ({ request }) => {
  const id = await inbound(request, '0211 1234567');                                                     // a landline: no button
  expect((await app(request, id)).wa_number).toBe('');
  expect((await call(request, 'PUT', `/api/applications/${id}/fix`, { mobile: '0151 23456789' })).status).toBe(200);
  expect((await app(request, id)).wa_number).toBe('4915123456789');
  const c = await mkCandidate(request, { mobile: '+49 151 23456789' });                                  // the corrected number, in another notation,
  expect((await call(request, 'POST', '/api/dnc', { candidate_id: c.id })).status).toBe(200);           // goes on the do-not-contact list later
  expect((await app(request, id)).wa_number).toBe('');
  const id2 = await inbound(request, '0172 7654321');                                                    // the original number is fine, the corrected email is not
  const c2 = await mkCandidate(request, { email: 'gesperrt@mail.example' });
  await call(request, 'PUT', `/api/applications/${id2}/fix`, { email: 'gesperrt@mail.example' });
  await call(request, 'POST', '/api/dnc', { candidate_id: c2.id });
  expect((await app(request, id2)).wa_number).toBe('');
  const list = (await call(request, 'GET', '/api/applications')).json.find((x: any) => x.id === id);
  expect(list.wa_number).toBe('');
});

test('E2E-WA-3 language of the message: English text gives lang en, German or unclear gives de @p2', async ({ request }) => {
  expect((await app(request, await inbound(request, '0171 1234567', 'Dear team, I would like to apply for the MFA position. Please find my CV attached.'))).lang).toBe('en');
  expect((await app(request, await inbound(request, '0171 1234567'))).lang).toBe('de');
});

test('E2E-WA-4 "WhatsApp opened" is audited with the application id and the sender entry only; state, clocks and messages stay as they are @p1', async ({ request }) => {
  const id = await inbound(request, '+49 171 1234567');
  const before = await app(request, id);
  const msgs0 = (await call(request, 'GET', '/api/messages')).json.length;
  expect((await call(request, 'POST', `/api/applications/${id}/whatsapp-opened`, {}, MANAGER)).status).toBe(200);
  const after = await app(request, id);
  expect(after).toEqual(before);
  expect((await call(request, 'GET', '/api/messages')).json.length).toBe(msgs0);
  const aud = (await call(request, 'GET', '/api/audit')).json.filter((x: any) => x.action === 'whatsapp_opened');
  expect(aud).toHaveLength(1);
  expect(JSON.parse(aud[0].detail)).toEqual({ application: id, sender_id: expect.any(Number), sender_name: '' });   // SET-20: the sender entry (no practice name in tests)
  expect(JSON.stringify(aud)).not.toMatch(/1711234567|171 1234567|Hallo|Bewerbung/);
  expect((await call(request, 'POST', '/api/applications/99999/whatsapp-opened', {})).status).toBe(404);
});
