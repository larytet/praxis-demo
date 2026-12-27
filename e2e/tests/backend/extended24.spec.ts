// Clinic names and signatures to send as (spec SET-20): a list, owner only; picked per draft and stored with the message as a copy;
// {{clinic}} and {{signature}} filled on sending, an open placeholder holds a message back. Made-up names; the test mail server only.
import { test, expect } from '@playwright/test';
import { MANAGER, reset, call, mkCandidate, mailbox } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const senders = async (request: any) => (await call(request, 'GET', '/api/senders')).json as any[];
const tpl = (request: any, kind: string, body: string) => call(request, 'PUT', `/api/templates/${kind}/de`, { body });
const draft = async (request: any) => {
  const c = await mkCandidate(request);
  const m = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, {});
  return { c, id: m.json.message_id as number };
};
const msg = async (request: any, id: number) => ((await call(request, 'GET', '/api/messages')).json as any[]).find((x) => x.id === id);

test('E2E-SND-1 the first entry follows the practice name until a name is saved; owner only; one line for the name, at most 8 lines for the signature @p1', async ({ request }) => {
  let l = await senders(request);
  expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ name: '', signature: '', is_default: 1, effective_name: '' });
  await call(request, 'POST', '/api/settings', { practice_name: 'Praxis Musterstadt' });
  expect((await senders(request))[0].effective_name).toBe('Praxis Musterstadt');
  const add = await call(request, 'POST', '/api/senders', { name: 'Zweigpraxis <b>Nord</b>', signature: 'Zweigpraxis Nord\r\nMusterweg 1\r\n40210 Musterstadt' });
  expect(add.status).toBe(200);
  l = await senders(request);
  expect(l[1]).toMatchObject({ name: 'Zweigpraxis <b>Nord</b>', signature: 'Zweigpraxis Nord\nMusterweg 1\n40210 Musterstadt', is_default: 0 });
  expect((await call(request, 'POST', '/api/senders', { name: 'X', signature: '' }, MANAGER)).status).toBe(403);
  expect((await call(request, 'PUT', `/api/senders/${l[1].id}`, { name: 'Y', signature: '' }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', `/api/senders/${l[1].id}/default`, {}, MANAGER)).status).toBe(403);
  expect((await call(request, 'DELETE', `/api/senders/${l[1].id}`, undefined, MANAGER)).status).toBe(403);
  expect((await call(request, 'GET', '/api/senders', undefined, MANAGER)).status).toBe(200);
  expect((await call(request, 'POST', '/api/senders', { name: 'Zeile 1\nZeile 2', signature: '' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/senders', { name: 'Neun', signature: '1\n2\n3\n4\n5\n6\n7\n8\n9' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/senders', { name: '', signature: 'x' })).status).toBe(400);
  // default: one at a time; removing the default makes the first left the default
  await call(request, 'POST', `/api/senders/${l[1].id}/default`, {});
  l = await senders(request); expect(l.map((x) => x.is_default)).toEqual([0, 1]);
  await call(request, 'DELETE', `/api/senders/${l[1].id}`);
  l = await senders(request); expect(l.map((x) => [x.name, x.is_default])).toEqual([['', 1]]);
  await call(request, 'DELETE', `/api/senders/${l[0].id}`);
  expect(await senders(request)).toEqual([]);                                                              // not seeded again
});

test('E2E-SND-2 a template without the new placeholders reads as today; the picked entry fills them on sending and is stored as a copy; removing the entry changes nothing sent @p1', async ({ request }) => {
  await call(request, 'POST', '/api/settings', { practice_name: 'Praxis Musterstadt' });
  // no placeholders: the built-in text, unchanged; the default is recorded when it goes out
  const a = await draft(request);
  const before = (await msg(request, a.id)).body;
  expect(before).toMatch(/^Guten Tag Testperson \d+, wir haben eine offene Stelle/);
  expect((await call(request, 'POST', `/api/messages/${a.id}/approve`, {})).json.sent).toBe(true);
  expect(await msg(request, a.id)).toMatchObject({ body: before, sender_name: 'Praxis Musterstadt', sender_signature: '' });
  // with placeholders: picked, filled, kept
  expect((await tpl(request, 'first', 'Guten Tag {{name}}, hier ist {{clinic}}. Dürfen wir Sie anrufen?\n\n{{signature}}')).status).toBe(200);
  const s = (await call(request, 'POST', '/api/senders', { name: 'Zweigpraxis Nord', signature: 'Zweigpraxis Nord\nMusterweg 1' })).json.id;
  const b = await draft(request);
  expect((await msg(request, b.id)).body).toContain('{{clinic}}');                                          // still open in the draft
  const pick = await call(request, 'PUT', `/api/messages/${b.id}/sender`, { sender_id: s });
  expect(pick.json).toMatchObject({ id: s, name: 'Zweigpraxis Nord', signature: 'Zweigpraxis Nord\nMusterweg 1' });
  await call(request, 'PUT', `/api/senders/${s}`, { name: 'Später geändert', signature: 'anders' });      // the draft keeps its copy
  expect((await call(request, 'POST', `/api/messages/${b.id}/approve`, {})).json.sent).toBe(true);
  const sent = await msg(request, b.id);
  expect(sent.body).toMatch(/^Guten Tag Testperson \d+, hier ist Zweigpraxis Nord\. Dürfen wir Sie anrufen\?\n\nZweigpraxis Nord\nMusterweg 1$/);
  expect(sent).toMatchObject({ sender_id: s, sender_name: 'Zweigpraxis Nord' });
  const mail = JSON.stringify(await mailbox(request, b.c.email!));
  expect(mail).toContain('Zweigpraxis Nord'); expect(mail).not.toContain('{{');
  await call(request, 'DELETE', `/api/senders/${s}`);
  expect(await msg(request, b.id)).toEqual(sent);                                                          // sent stays as sent
  expect((await call(request, 'PUT', `/api/messages/${b.id}/sender`, { sender_id: (await senders(request))[0].id })).status).toBe(409);   // not after sending
});

test('E2E-SND-3 an open placeholder holds the message back: nothing goes out; unknown placeholders are refused in templates; automatic messages use the default @p1', async ({ request }) => {
  expect((await tpl(request, 'first', 'Guten Tag {{name}}, bitte melden Sie sich. {{praxis}}')).status).toBe(400);
  expect((await tpl(request, 'first', 'Guten Tag {{name}}, bitte melden Sie sich bei uns.\n{{signature}}')).status).toBe(200);
  const a = await draft(request);                                                                          // the default entry has no signature
  const r = await call(request, 'POST', `/api/messages/${a.id}/approve`, {});
  expect(r.json.sent).toBe(false);
  expect(await msg(request, a.id)).toMatchObject({ state: 'blocked', block_reason: 'unfilled_placeholder' });
  expect(await mailbox(request, a.c.email!)).toHaveLength(0);
  // the default gets a signature: a new draft without a pick goes out with it
  const d = (await senders(request))[0];
  await call(request, 'PUT', `/api/senders/${d.id}`, { name: 'Praxis Muster', signature: 'Praxis Muster\nTel. 0000 000000' });
  const b = await draft(request);
  expect((await call(request, 'POST', `/api/messages/${b.id}/approve`, {})).json.sent).toBe(true);
  expect((await msg(request, b.id)).body).toMatch(/bei uns\.\nPraxis Muster\nTel\. 0000 000000$/);
});

test('E2E-SND-4 the thank-you after Accept has a template too; a follow-up task takes the picked entry; WhatsApp records who it was written as; no name in an email header @p1', async ({ request }) => {
  expect((await tpl(request, 'ack', 'Guten Tag {{name}}, danke für Ihre Bewerbung bei {{clinic}}.\n{{signature}}')).status).toBe(200);
  const s = (await call(request, 'POST', '/api/senders', { name: 'Praxis Süd', signature: 'Praxis Süd\nAm Markt 2' })).json.id;
  const app = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss. Lebenslauf anbei.', from_name: 'Testbewerberin Dank', from_email: 'dank@mail.example', from_mobile: '0171 1234567' })).json.id;
  await call(request, 'POST', `/api/applications/${app}/whatsapp-opened`, { sender_id: s });
  const au = ((await call(request, 'GET', '/api/audit')).json as any[]).find((x) => x.action === 'whatsapp_opened');
  expect(JSON.stringify(au)).toContain('Praxis Süd');
  const acc = (await call(request, 'POST', `/api/applications/${app}/accept`, { prof: 'mfa' })).json;
  const ack = ((await call(request, 'GET', '/api/messages')).json as any[]).find((x) => x.kind === 'ack' && x.candidate_id === acc.candidate_id);
  expect(ack.body).toContain('{{clinic}}');
  await call(request, 'PUT', `/api/messages/${ack.id}/sender`, { sender_id: s });
  expect((await call(request, 'POST', `/api/messages/${ack.id}/approve`, {})).json.sent).toBe(true);
  expect((await msg(request, ack.id)).body).toContain('danke für Ihre Bewerbung bei Praxis Süd.\nPraxis Süd\nAm Markt 2');
  const mails = await mailbox(request, 'dank@mail.example');
  expect(mails).toHaveLength(1);
  const raw = JSON.stringify(mails[0]); const head = raw.slice(0, raw.indexOf('Am Markt'));
  expect(mails[0].subject || '').not.toContain('Praxis');
  expect(head).not.toMatch(/From:[^\\]*Praxis/);
  // a follow-up task: picked on the task, carried to the message
  const c = await mkCandidate(request);
  await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, {}).then((m) => call(request, 'POST', `/api/messages/${m.json.message_id}/approve`, {}));
  await call(request, 'POST', '/test/advance-business-days', { days: 3 }); await call(request, 'POST', '/test/tick', {});
  const t = ((await call(request, 'GET', '/api/tasks')).json as any[]).find((x) => x.kind === 'follow_up' && x.candidate_id === c.id);
  expect(t).toBeTruthy();
  expect((await call(request, 'PUT', `/api/tasks/${t.id}/sender`, { sender_id: s })).status).toBe(200);
  await call(request, 'POST', `/api/tasks/${t.id}/approve`, {});
  const f = ((await call(request, 'GET', '/api/messages')).json as any[]).find((x) => x.kind === 'follow' && x.candidate_id === c.id);
  expect(f).toMatchObject({ sender_id: s, sender_name: 'Praxis Süd' });
});
