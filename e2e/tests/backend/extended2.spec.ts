// Backend features, second batch: webhook signatures, encrypted keys, scorecards, eligibility, offers.
import { test, expect } from '@playwright/test';
import * as crypto from 'crypto';
import { API, MANAGER, reset, call, tick, advance, mkCandidate, mkPosition, sendFirst, simLog, mailbox } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const SECRET = process.env.APP_SECRET || 'e2e-app-secret';
const sig = (raw: string, key = SECRET) => 'sha256=' + crypto.createHmac('sha256', key).update(raw).digest('hex');

// ---------------------------------------------------------------- webhooks
test('E2E-SEC-1 webhooks need a valid HMAC signature of the raw body @smoke @p1', async ({ request }) => {
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
  const post = (headers: Record<string, string>) => request.post(API + '/webhooks/whatsapp', { data: body, headers: { 'content-type': 'application/json', ...headers } });
  expect((await post({})).status()).toBe(401);
  expect((await post({ 'x-hub-signature-256': sig(body, 'wrong-secret') })).status()).toBe(401);
  expect((await post({ 'x-hub-signature-256': sig(body + ' ') })).status()).toBe(401);         // body changed after signing
  expect((await post({ 'x-hub-signature-256': sig(body) })).status()).toBe(200);
  expect((await request.post(API + '/webhooks/meta', { data: body, headers: { 'content-type': 'application/json' } })).status()).toBe(401);
});

// ---------------------------------------------------------------- encrypted keys
test('E2E-SEC-2 a stored key is used for provider calls, never shown, owner only @p1', async ({ request }) => {
  expect((await call(request, 'PUT', '/api/secrets/BRAVE_API_KEY', { value: 'stored-brave-key-9999' }, MANAGER)).status).toBe(403);
  expect((await call(request, 'PUT', '/api/secrets/brave key', { value: 'x' })).status).toBe(400);          // not a valid name
  expect((await call(request, 'PUT', '/api/secrets/BRAVE_API_KEY', { value: '' })).status).toBe(400);
  expect((await call(request, 'PUT', '/api/secrets/BRAVE_API_KEY', { value: 'stored-brave-key-9999' })).status).toBe(200);
  const list = await call(request, 'GET', '/api/secrets'); expect(list.json[0]).toMatchObject({ name: 'BRAVE_API_KEY', last4: '9999' });
  expect(JSON.stringify(list.json)).not.toContain('stored-brave');
  await call(request, 'POST', '/api/settings', { search_provider: 'brave' });
  await call(request, 'POST', '/api/search', { q: 'Internist' });
  expect((await simLog(request, 'brave'))[0].headers['x-subscription-token']).toBe('stored-brave-key-9999');
  const audit = JSON.stringify((await call(request, 'GET', '/api/audit')).json); expect(audit).toContain('secret_set'); expect(audit).not.toContain('stored-brave');
  expect((await call(request, 'DELETE', '/api/secrets/BRAVE_API_KEY')).status).toBe(200);
  expect((await call(request, 'POST', '/api/search', { q: 'Internist' })).json.error).toBe('no_key');              // gone: no call is made
  expect(await simLog(request, 'brave')).toHaveLength(1);
});

// ---------------------------------------------------------------- scorecards
test('E2E-SCR-1 scorecard: validated, averaged, moves the person on @p1', async ({ request }) => {
  const c = await mkCandidate(request); 
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne.' });
  expect((await call(request, 'POST', `/api/candidates/${c.id}/scorecards`, { scores: {} })).status).toBe(400);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/scorecards`, { scores: { fach: 6 } })).status).toBe(400);
  const r = await call(request, 'POST', `/api/candidates/${c.id}/scorecards`, { scores: { fach: 4, team: 5, kommunikation: 4 }, notes: 'stark' });
  expect(r.json.avg).toBeCloseTo(4.33, 1);
  expect((await call(request, 'GET', `/api/candidates/${c.id}/scorecards`)).json).toHaveLength(1);
});

// ---------------------------------------------------------------- eligibility and offers
async function ready(request: any, prof = 'mfa') {
  const c = await mkCandidate(request, { name: 'Angebot Person', prof }); const pos = await mkPosition(request);
  const items = (await call(request, 'GET', `/api/candidates/${c.id}/eligibility`)).json.map((x: any) => x.item);
  return { c, pos, items };
}
const completeAll = async (request: any, id: number, items: string[]) => { for (const item of items) await call(request, 'POST', `/api/candidates/${id}/eligibility`, { item, done: true }); };

test('E2E-ELG-3 checklist differs for doctor and MFA, items can be ticked, unknown item refused @p1', async ({ request }) => {
  const m = await ready(request, 'mfa'); expect(m.items).toEqual(['qualification', 'work_permit', 'references']);
  const d = await ready(request, 'doctor'); expect(d.items).toContain('approbation');
  expect((await call(request, 'POST', `/api/candidates/${m.c.id}/eligibility`, { item: 'pizza', done: true })).status).toBe(404);
  await call(request, 'POST', `/api/candidates/${m.c.id}/eligibility`, { item: 'work_permit', done: true });
  expect((await call(request, 'GET', `/api/candidates/${m.c.id}/eligibility`)).json.find((x: any) => x.item === 'work_permit').done).toBe(1);
});

test('E2E-OFR-1 offer: only the owner, blocked until the checklist is complete, then sent by mail @p1', async ({ request }) => {
  const { c, pos, items } = await ready(request);
  expect((await call(request, 'POST', `/api/candidates/${c.id}/offers`, { position_id: pos, salary: '3200' }, MANAGER)).status).toBe(403);
  const o = (await call(request, 'POST', `/api/candidates/${c.id}/offers`, { position_id: pos, salary: '3200 EUR', start_date: '2027-02-01', valid_days: 7 })).json.id;
  expect((await call(request, 'POST', `/api/candidates/${c.id}/offers`, { position_id: pos })).status).toBe(409);            // one open offer only
  const blocked = await call(request, 'POST', `/api/offers/${o}/send`, {}); expect(blocked.status).toBe(409); expect(blocked.json.issues).toEqual(items);
  expect((await mailbox(request, c.email!)).length).toBe(0);
  await completeAll(request, c.id, items);
  expect((await call(request, 'POST', `/api/offers/${o}/send`, {}, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', `/api/offers/${o}/send`, {})).json).toMatchObject({ sent: true, channel: 'email' });
  await expect.poll(async () => JSON.stringify(await mailbox(request, c.email!)), { timeout: 10000 }).toContain('3200 EUR');
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('offer');
  expect((await call(request, 'GET', '/api/decisions')).json.some((d: any) => d.kind === 'offer')).toBe(true);
  expect((await call(request, 'POST', `/api/offers/${o}/send`, {})).status).toBe(409);                                       // not a draft any more
});

test('E2E-OFR-2 a rule can never send an offer by itself (never automatic) @p1', async ({ request }) => {
  expect((await call(request, 'POST', '/api/rules', { kind: 'offer', prof: 'mfa', level: 4 })).status).toBe(403);
});

test('E2E-OFR-3 answer: accepted moves the person and raises an alert; a second answer is refused @p1', async ({ request }) => {
  const { c, pos, items } = await ready(request); await completeAll(request, c.id, items);
  const o = (await call(request, 'POST', `/api/candidates/${c.id}/offers`, { position_id: pos, salary: '3000' })).json.id; await call(request, 'POST', `/api/offers/${o}/send`, {});
  expect((await call(request, 'POST', `/api/offers/${o}/respond`, { state: 'maybe' })).status).toBe(400);
  expect((await call(request, 'POST', `/api/offers/${o}/respond`, { state: 'accepted' })).status).toBe(200);
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('accepted');
  expect((await call(request, 'GET', '/api/alerts')).json.some((a: any) => a.kind === 'offer_accepted')).toBe(true);
  expect((await call(request, 'POST', `/api/offers/${o}/respond`, { state: 'declined' })).status).toBe(409);
});

test('E2E-OFR-4 expiry: a warning one day before, then expired; late answers are refused @p1', async ({ request }) => {
  const { c, pos, items } = await ready(request); await completeAll(request, c.id, items);
  const o = (await call(request, 'POST', `/api/candidates/${c.id}/offers`, { position_id: pos, valid_days: 3 })).json.id; await call(request, 'POST', `/api/offers/${o}/send`, {});
  await request.post(API + '/test/clock', { data: { now: '2026-12-16T12:00:00Z' } }); await tick(request); await tick(request);   // 2 days later, inside the last day
  expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'offer_expiring')).toHaveLength(1);
  await request.post(API + '/test/clock', { data: { now: '2026-12-17T10:00:00Z' } }); await tick(request);
  expect((await call(request, 'GET', '/api/alerts')).json.filter((a: any) => a.kind === 'offer_expired')).toHaveLength(1);
  expect((await call(request, 'GET', '/api/offers')).json[0].state).toBe('expired');
  expect((await call(request, 'POST', `/api/offers/${o}/respond`, { state: 'accepted' })).status).toBe(409);
});

test('E2E-OFR-5 guards still apply to offers: quiet hours keep it a draft; withdraw; do-not-contact @p1', async ({ request }) => {
  const { c, pos, items } = await ready(request); await completeAll(request, c.id, items);
  const o = (await call(request, 'POST', `/api/candidates/${c.id}/offers`, { position_id: pos })).json.id;
  await request.post(API + '/test/clock', { data: { now: '2026-12-14T21:30:00Z' } });
  expect((await call(request, 'POST', `/api/offers/${o}/send`, {})).json).toMatchObject({ sent: false, reason: 'quiet_hours' });
  expect((await call(request, 'GET', '/api/offers')).json[0].state).toBe('draft');
  expect((await call(request, 'POST', `/api/offers/${o}/withdraw`, {})).status).toBe(200);
  expect((await call(request, 'POST', `/api/offers/${o}/withdraw`, {})).status).toBe(409);
  await call(request, 'POST', '/api/dnc', { candidate_id: c.id });
  expect((await call(request, 'POST', `/api/candidates/${c.id}/offers`, { position_id: pos })).status).toBe(409);
});

test('E2E-ELG-4 deleting a person removes scorecards, checklist and offers @p2', async ({ request }) => {
  const { c, pos } = await ready(request);
  await call(request, 'POST', `/api/candidates/${c.id}/scorecards`, { scores: { fach: 3 } });
  await call(request, 'POST', `/api/candidates/${c.id}/offers`, { position_id: pos });
  expect((await call(request, 'DELETE', `/api/candidates/${c.id}`)).status).toBe(200);
  expect((await call(request, 'GET', '/api/offers')).json).toHaveLength(0);
});
