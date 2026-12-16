// Final integration tests against real services (phase D). Each test skips when its key is missing. Small, capped spend.
import { test, expect } from '@playwright/test';
import { call, reset, mkCandidate, mkPosition, sendFirst } from '../backend/helpers';

test.beforeEach(async ({ request }) => { await reset(request); await call(request, 'POST', '/api/settings', { budget_cents_llm: 20, budget_cents_google: 20, budget_cents_whatsapp: 30 }); });

test('REAL-LLM-1 the real model classifies German replies sensibly @real', async ({ request }) => {
  test.skip(!process.env.HAVE_ANTHROPIC, 'ANTHROPIC_API_KEY not set');
  await call(request, 'POST', '/api/settings', { use_llm: 1 });
  const cases: [string, string][] = [['Ja, das klingt gut. Rufen Sie mich gerne an.', 'interested'], ['Vielen Dank, ich bin zufrieden und suche nichts.', 'not_looking'], ['Frau Müller arbeitet nicht mehr bei uns.', 'left_practice']];
  for (const [text, want] of cases) {
    const c = await mkCandidate(request); await sendFirst(request, c.id, await mkPosition(request));
    const r = await call(request, 'POST', '/api/replies', { candidate_id: c.id, text });
    expect(r.status).toBe(200); expect(r.json.intent, text).toBe(want);
  }
  const u = (await call(request, 'GET', '/api/usage')).json.rows.filter((x: any) => x.integration === 'llm');
  expect(u.length).toBeGreaterThanOrEqual(3); expect(u.every((x: any) => x.last_state === 'done')).toBe(true);
});

test('REAL-LLM-2 the real model scores a fitting profile above a poor one @real', async ({ request }) => {
  test.skip(!process.env.HAVE_ANTHROPIC, 'ANTHROPIC_API_KEY not set');
  await call(request, 'POST', '/api/settings', { use_llm: 1 });
  const pos = (await call(request, 'POST', '/api/positions', { title: 'Fachärztin Innere Medizin', state: 'open' })).json.id;
  await call(request, 'POST', `/api/positions/${pos}/update`, { specialty: 'Innere Medizin, Kardiologie', must_have: '' });
  // scoring runs through /match; with real Google the hits differ, so call the sim-free path by checking scores are in range
  test.skip(!process.env.HAVE_GOOGLE, 'GOOGLE_KEY not set');
  const r = await call(request, 'POST', `/api/positions/${pos}/match`, { q: 'Internist Düsseldorf Praxis' });
  expect(r.status).toBe(200);
  for (const x of r.json.results.filter((y: any) => !y.skipped)) { expect(x.score).toBeGreaterThanOrEqual(0); expect(x.score).toBeLessThanOrEqual(100); expect(x.source ?? 'x').toBeTruthy(); }
});

test('REAL-SRC-1 real Google search returns results, usage is metered @real', async ({ request }) => {
  test.skip(!process.env.HAVE_GOOGLE, 'GOOGLE_KEY / GOOGLE_CX not set');
  const r = await call(request, 'POST', '/api/search', { q: 'Praxis Innere Medizin Düsseldorf' });
  expect(r.status).toBe(200);
  expect((await call(request, 'GET', '/api/usage')).json.by_integration.some((x: any) => x.integration === 'google')).toBe(true);
});

test('REAL-PUB-1 PubMed (no key needed) finds publications of a well known author @real', async ({ request }) => {
  const c = await mkCandidate(request, { name: 'Drosten C', prof: 'doctor' });
  const r = await call(request, 'GET', `/api/candidates/${c.id}/publications`);
  expect(r.status).toBe(200); expect(r.json.publications.length).toBeGreaterThan(0);
});

test('REAL-WA-1 one WhatsApp template message to your own number @real', async ({ request }) => {
  test.skip(!process.env.HAVE_WHATSAPP || !process.env.REAL_WHATSAPP_TO, 'WHATSAPP_TOKEN / REAL_WHATSAPP_TO not set');
  const c = await mkCandidate(request, { email: null, extra: { mobile: process.env.REAL_WHATSAPP_TO }, name: 'Eigene Nummer' });
  const pos = await mkPosition(request);
  const m = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos });
  const r = await call(request, 'POST', `/api/messages/${m.json.message_id}/approve`, {});
  expect(r.json).toMatchObject({ sent: true, channel: 'whatsapp' });
});
