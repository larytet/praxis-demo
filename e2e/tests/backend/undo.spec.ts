// Discard a draft (spec MSG-8) and undo an accept (spec INB-17). Made-up applicants; the test mail server only.
import { test, expect } from '@playwright/test';
import { reset, call, mkCandidate, mailbox, tick } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const msg = async (request: any, id: number) => ((await call(request, 'GET', '/api/messages')).json as any[]).find((x) => x.id === id);
const audit = async (request: any, action: string) => ((await call(request, 'GET', '/api/audit')).json as any[]).filter((x) => x.action === action);
let nr = 0;
const inbound = async (request: any, email: string) => (await call(request, 'POST', '/api/applications/inbound',
  { text: 'Ich bewerbe mich als MFA in Neuss. Lebenslauf anbei.', from_name: 'Testbewerberin Undo', from_email: email, from_mobile: '0171 76' + String(++nr).padStart(5, '0') })).json.id as number;
const accept = async (request: any, id: number) => (await call(request, 'POST', `/api/applications/${id}/accept`, { prof: 'mfa' })).json;

test('E2E-UND-1 a discarded draft leaves the list and the count, keeps who and when, and is never sent nor drafted again @p1', async ({ request }) => {
  const c = await mkCandidate(request, { email: 'verworfen@mail.example' });
  const id = (await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, {})).json.message_id;
  const r = await call(request, 'POST', `/api/messages/${id}/discard`, {});
  expect(r.status).toBe(200);
  const m = await msg(request, id);
  expect(m.state).toBe('discarded'); expect(m.discarded_by).toBeTruthy(); expect(m.discarded_at).toBeTruthy();
  expect(((await call(request, 'GET', '/api/messages?state=draft')).json as any[]).map((x) => x.id)).not.toContain(id);
  expect((await call(request, 'POST', `/api/messages/${id}/discard`, {})).status).toBe(409);           // a second click
  expect((await call(request, 'POST', `/api/messages/${id}/approve`, {})).status).toBe(409);           // never sent afterwards
  await tick(request); await tick(request);
  expect(((await call(request, 'GET', '/api/messages')).json as any[]).filter((x) => x.candidate_id === c.id).map((x) => x.state)).toEqual(['discarded']);
  expect(await mailbox(request, 'verworfen@mail.example')).toHaveLength(0);
  const au = await audit(request, 'message_discarded');
  expect(au).toHaveLength(1); expect(JSON.stringify(au[0])).not.toContain('verworfen');                 // ids only
  // a sent message cannot be discarded
  const c2 = await mkCandidate(request, { email: 'gesendet@mail.example' });
  const id2 = (await call(request, 'POST', `/api/candidates/${c2.id}/propose-first`, {})).json.message_id;
  expect((await call(request, 'POST', `/api/messages/${id2}/approve`, {})).json.sent).toBe(true);
  const r2 = await call(request, 'POST', `/api/messages/${id2}/discard`, {});
  expect(r2.status).toBe(409); expect((await msg(request, id2)).state).toBe('sent');
  expect((await call(request, 'POST', '/api/messages/999999/discard', {})).status).toBe(404);
});

test('E2E-UND-2 approve and discard at the same moment: exactly one wins, and the mailbox agrees @p1', async ({ request }) => {
  for (let i = 0; i < 4; i++) {
    const addr = `gleichzeitig${i}@mail.example`;
    const c = await mkCandidate(request, { email: addr });
    const id = (await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, {})).json.message_id;
    const [ap, di] = await Promise.all([call(request, 'POST', `/api/messages/${id}/approve`, {}), call(request, 'POST', `/api/messages/${id}/discard`, {})]);
    const m = await msg(request, id), mails = await mailbox(request, addr);
    if (m.state === 'sent') { expect(ap.status).toBe(200); expect(di.status).toBe(409); expect(mails).toHaveLength(1); }
    else { expect(m.state).toBe('discarded'); expect(di.status).toBe(200); expect(ap.status).toBe(409); expect(mails).toHaveLength(0); }
  }
});

test('E2E-UND-3 undo an accept: the application is new again with its corrections, the candidate and what the accept made are gone, accepting again works @p1', async ({ request }) => {
  const id = await inbound(request, 'undo@mail.example');
  await call(request, 'PUT', `/api/applications/${id}/fix`, { town: 'Düsseldorf' });
  const acc = await accept(request, id);
  expect(acc.candidate_id).toBeTruthy(); expect(acc.ack_message_id).toBeTruthy();
  const list = (await call(request, 'GET', '/api/applications?state=accepted')).json as any[];
  expect(list.find((x) => x.id === id).undo_block).toEqual([]);
  const r = await call(request, 'POST', `/api/applications/${id}/undo-accept`, {});
  expect(r.status).toBe(200);
  expect(r.json.state).toBe('new'); expect(r.json.candidate_id).toBeNull(); expect(r.json.decided_at).toBeNull();
  expect(r.json.extracted.town || r.json.town).toBeTruthy();
  expect(JSON.stringify(r.json)).toContain('Düsseldorf');                                               // the correction stays
  expect((await call(request, 'GET', `/api/candidates/${acc.candidate_id}`)).status).toBe(404);
  const ack = await msg(request, acc.ack_message_id);
  expect(ack.state).toBe('discarded'); expect(ack.candidate_id).toBe(0); expect(ack.body).toBe('');
  expect((await call(request, 'POST', `/api/messages/${acc.ack_message_id}/approve`, {})).status).toBe(409);
  expect(((await call(request, 'GET', '/api/messages?state=draft')).json as any[])).toHaveLength(0);
  const au = await audit(request, 'inbound_accept_undone');
  expect(au).toHaveLength(1); expect(au[0].detail).toContain(`"candidate":${acc.candidate_id}`); expect(au[0].detail).not.toContain('undo@');
  expect((await call(request, 'POST', `/api/applications/${id}/undo-accept`, {})).status).toBe(409);   // a second click
  const again = await accept(request, id);                                                              // accepting again works
  expect(again.candidate_id).toBeTruthy();
  expect((await call(request, 'GET', `/api/candidates/${again.candidate_id}`)).json.town).toBe('Düsseldorf');
  expect(((await call(request, 'GET', '/api/messages?state=draft')).json as any[]).map((x) => x.id)).toEqual([again.ack_message_id]);
  expect(await mailbox(request, 'undo@mail.example')).toHaveLength(0);
});

test('E2E-UND-4 an accept cannot be undone once something happened: a sent thank-you, an edit, an appointment; the list says what stands in the way @p1', async ({ request }) => {
  const blockers = async (id: number) => ((await call(request, 'GET', '/api/applications?state=accepted')).json as any[]).find((x) => x.id === id).undo_block;
  const refused = async (id: number, code: string) => {
    const r = await call(request, 'POST', `/api/applications/${id}/undo-accept`, {});
    expect(r.status).toBe(409); expect(JSON.stringify(r.json)).toContain(code);
    expect(((await call(request, 'GET', '/api/applications?state=accepted')).json as any[]).map((x) => x.id)).toContain(id);   // nothing changed
  };
  const a1 = await inbound(request, 'gesendet1@mail.example'); const c1 = await accept(request, a1);
  expect((await call(request, 'POST', `/api/messages/${c1.ack_message_id}/approve`, {})).json.sent).toBe(true);
  expect(await blockers(a1)).toEqual(['message_sent']); await refused(a1, 'message_sent');
  const a2 = await inbound(request, 'bearbeitet@mail.example'); const c2 = await accept(request, a2);
  await call(request, 'POST', `/api/candidates/${c2.candidate_id}/update`, { town: 'Neuss' });
  expect(await blockers(a2)).toEqual(['edit']); await refused(a2, 'edit');
  const a3 = await inbound(request, 'termin@mail.example'); const c3 = await accept(request, a3);
  expect((await call(request, 'POST', `/api/candidates/${c3.candidate_id}/appointments`, { start: '2026-12-15T09:00:00Z' })).status).toBe(200);
  expect(await blockers(a3)).toContain('appointment'); await refused(a3, 'appointment');
  expect((await call(request, 'GET', `/api/candidates/${c3.candidate_id}`)).status).toBe(200);
  const a4 = await inbound(request, 'neu@mail.example');
  expect((await call(request, 'POST', `/api/applications/${a4}/undo-accept`, {})).status).toBe(409);    // not accepted
  // the thank-you discarded by hand first: the undo still works
  const a5 = await inbound(request, 'erst-verworfen@mail.example'); const c5 = await accept(request, a5);
  await call(request, 'POST', `/api/messages/${c5.ack_message_id}/discard`, {});
  expect(await blockers(a5)).toEqual([]);
  expect((await call(request, 'POST', `/api/applications/${a5}/undo-accept`, {})).status).toBe(200);
});
