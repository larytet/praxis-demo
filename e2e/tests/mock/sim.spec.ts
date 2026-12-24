// Contract tests of the simulators themselves. They protect the suite: the backend tests rely on these behaviours.
import { test, expect } from '@playwright/test';
const SIM = process.env.SIM_URL || 'http://localhost:9000';

test.beforeEach(async ({ request }) => { await request.post(SIM + '/__sim/reset'); });

test('SIM-google search and places answer and are recorded @smoke', async ({ request }) => {
  const r = await request.get(SIM + '/customsearch/v1?q=Internist+Düsseldorf&cx=x&key=k');
  expect((await r.json()).items.length).toBeGreaterThan(0);
  expect((await request.get(SIM + '/maps/api/place/findplacefromtext/json?input=Praxis')).ok()).toBeTruthy();
  const log = await (await request.get(SIM + '/__sim/requests?service=google')).json();
  expect(log).toHaveLength(2);
});

test('SIM-whatsapp enforces the 24 h template rule and delivers inbound webhooks @smoke', async ({ request }) => {
  const free = await request.post(SIM + '/v21.0/111/messages', { data: { messaging_product: 'whatsapp', to: '49170000', type: 'text', text: { body: 'Hallo' } } });
  expect(free.status()).toBe(400);
  expect((await free.json()).error.code).toBe(131047);
  const tpl = await request.post(SIM + '/v21.0/111/messages', { data: { messaging_product: 'whatsapp', to: '49170000', type: 'template', template: { name: 'first_contact', language: { code: 'de' } } } });
  expect(tpl.ok()).toBeTruthy();
});

test('SIM-meta requires EMPLOYMENT special ad category and returns insights @smoke', async ({ request }) => {
  const bad = await request.post(SIM + '/v21.0/act_1/campaigns', { data: { name: 'MFA Düsseldorf', objective: 'OUTCOME_LEADS' } });
  expect(bad.status()).toBe(400);
  const ok = await request.post(SIM + '/v21.0/act_1/campaigns', { data: { name: 'MFA Düsseldorf', objective: 'OUTCOME_LEADS', special_ad_categories: ['EMPLOYMENT'] } });
  expect(ok.ok()).toBeTruthy();
  const ins = await (await request.get(SIM + '/v21.0/123/insights')).json();
  expect(ins.data[0].spend).toBe('42.10');
});

test('SIM-linkedin has no candidate search (partner program only) @smoke', async ({ request }) => {
  expect((await request.get(SIM + '/linkedin/search?q=arzt')).status()).toBe(403);
  expect((await request.get(SIM + '/v2/people?q=arzt')).status()).toBe(403);
  expect((await request.post(SIM + '/rest/posts', { data: { commentary: 'Wir suchen' } })).status()).toBe(201);
});

test('SIM-jobboards publish a job and list applicants @smoke', async ({ request }) => {
  const j = await request.post(SIM + '/jobboards/stellenmarkt-free/jobs', { data: { title: 'MFA (m/w/d)' } });
  expect((await j.json()).status).toBe('published');
  expect((await (await request.get(SIM + '/jobboards/stellenmarkt-free/applicants')).json()).applicants.length).toBe(1);
});

test('SIM-fault injection: 500 and 429 per service, then off @smoke', async ({ request }) => {
  await request.post(SIM + '/__sim/fault', { data: { service: 'google', mode: '429' } });
  const r = await request.get(SIM + '/customsearch/v1?q=x');
  expect(r.status()).toBe(429);
  expect(r.headers()['retry-after']).toBe('1');
  await request.post(SIM + '/__sim/fault', { data: { service: 'google', mode: 'off' } });
  expect((await request.get(SIM + '/customsearch/v1?q=x')).ok()).toBeTruthy();
});
