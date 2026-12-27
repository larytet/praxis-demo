// Load: the app runs with the limits of a Hetzner CX22 (2 vCPU, 4 GB) and SQLite with one writer. No errors, no lost rows, sane latency.
import { test, expect, APIRequestContext } from '@playwright/test';
import { reset, call, API, OWNER } from './helpers';

test.beforeEach(async ({ request }) => reset(request));
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
// ms: wall time at the test runner (its own CPU load counts); server: the server's own time from its Server-Timing header
async function timed(request: APIRequestContext, method: string, path: string, data?: any) {
  const t = Date.now(); const r = await request.fetch(API + path, { method, data, headers: { authorization: 'Bearer ' + OWNER } });
  const m = /app;dur=([\d.]+)/.exec(r.headers()['server-timing'] || '');
  return { ms: Date.now() - t, server: m ? Number(m[1]) : NaN, status: r.status() };
}
async function pool<T>(workers: number, jobs: number, fn: (i: number) => Promise<T>) {
  const out: T[] = []; let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => { while (next < jobs) { const i = next++; out.push(await fn(i)); } }));
  return out;
}

test('E2E-OPS-7 500 concurrent writes and 1000 reads at the same time: no errors, no lost rows @load @p2', async ({ request }) => {
  test.setTimeout(120_000);
  const started = Date.now();
  const [writes, reads] = await Promise.all([
    pool(20, 500, (i) => timed(request, 'POST', '/api/candidates', { name: `Last ${i}`, prof: i % 2 ? 'mfa' : 'doctor', email: `last${i}@example.test`, source: 'load' })),
    pool(20, 1000, (i) => timed(request, 'GET', i % 2 ? '/api/candidates' : '/api/alerts')),
  ]);
  const secs = (Date.now() - started) / 1000;
  const wl = writes.map((x) => x.ms), rl = reads.map((x) => x.ms), ws = writes.map((x) => x.server), rs = reads.map((x) => x.server);
  console.log(`load: ${writes.length} writes + ${reads.length} reads in ${secs.toFixed(1)} s; write p50/p95/p99 = ${pct(wl, .5)}/${pct(wl, .95)}/${pct(wl, .99)} ms; read p50/p95/p99 = ${pct(rl, .5)}/${pct(rl, .95)}/${pct(rl, .99)} ms`);
  expect(writes.filter((x) => x.status !== 200).map((x) => x.status)).toEqual([]);          // no 500 "database is locked"
  expect(reads.filter((x) => x.status !== 200).map((x) => x.status)).toEqual([]);
  expect((await call(request, 'GET', '/api/candidates')).json).toHaveLength(500);             // nothing lost, nothing doubled
  console.log(`server time: write p50/p95/p99 = ${pct(ws, .5)}/${pct(ws, .95)}/${pct(ws, .99)} ms; read p50/p95/p99 = ${pct(rs, .5)}/${pct(rs, .95)}/${pct(rs, .99)} ms`);
  expect(ws.concat(rs).every((x) => Number.isFinite(x))).toBe(true);   // every answer carries the server's time
  // the limit applies to the server's time; the wall time above also counts the test runner's own load, so it is only printed
  expect(pct(ws, .95)).toBeLessThan(1500); expect(pct(rs, .95)).toBeLessThan(1500);
});

test('E2E-OPS-8 40 concurrent metered calls: exactly 40 usage rows, each with a result, and the budget holds @load @p2', async ({ request }) => {
  test.setTimeout(120_000);
  const res = await pool(10, 40, () => timed(request, 'POST', '/api/search', { q: 'Internist' }));
  expect(res.filter((x) => x.status !== 200).map((x) => x.status)).toEqual([]);
  const rows = (await call(request, 'GET', '/api/usage')).json.rows.filter((r: any) => r.integration === 'google');
  expect(rows).toHaveLength(40); expect(rows.every((r: any) => r.last_state === 'done')).toBe(true);
  // a budget under concurrent calls: never exceeded (reserve-before-call is atomic enough with one writer)
  await reset(request);
  await call(request, 'POST', '/api/prices', { integration: 'google', cents: 10 }); await call(request, 'POST', '/api/settings', { budget_cents_google: 100 });
  const out = await pool(10, 30, () => timed(request, 'POST', '/api/search', { q: 'Internist' }));
  const ok = out.filter((x) => x.status === 200).length, stopped = out.filter((x) => x.status === 402).length;
  expect(ok + stopped).toBe(30); expect(ok).toBe(10);          // exactly the budget: 10 calls of 10 cents (a check-then-insert race let an 11th through)
  const spent = (await call(request, 'GET', '/api/usage')).json.by_integration.find((b: any) => b.integration === 'google'); expect(spent.cents).toBeLessThanOrEqual(100);
});

test('E2E-OPS-9 a burst of webhook replies is all processed @load @p2', async ({ request }) => {
  test.setTimeout(120_000);
  const crypto = await import('crypto'); const SECRET = process.env.APP_SECRET || 'e2e-app-secret';
  const ids: string[] = [];
  for (let i = 0; i < 30; i++) { const mobile = `49151${String(1000000 + i)}`; ids.push(mobile); await call(request, 'POST', '/api/candidates', { name: `Wa ${i}`, prof: 'mfa', mobile, source: 'load' }); }
  await pool(10, 30, async (i) => {
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [{ from: ids[i], id: 'wamid.' + i, type: 'text', text: { body: 'Hmm, schwer zu sagen.' } }] } }] }] });
    const r = await request.post(API + '/webhooks/whatsapp', { data: body, headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + crypto.createHmac('sha256', SECRET).update(body).digest('hex') } });
    expect(r.status()).toBe(200);
  });
  expect((await call(request, 'GET', '/api/replies')).json).toHaveLength(30);
  expect((await call(request, 'GET', '/api/tasks?kind=review_reply')).json).toHaveLength(30);
});
