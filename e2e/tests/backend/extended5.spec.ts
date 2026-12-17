// Named users and login throttle (NFR-7).
import { test, expect } from '@playwright/test';
import { API, OWNER, MANAGER, reset, call, mkCandidate, mkPosition } from './helpers';

test.beforeEach(async ({ request }) => reset(request));

test('E2E-USR-1 the owner creates a named user; the token is shown once and never listed @p1', async ({ request }) => {
  expect((await call(request, 'POST', '/api/users', { name: 'Frau Berg', role: 'manager' }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/users', { name: '', role: 'manager' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/users', { name: 'X', role: 'admin' })).status).toBe(400);
  const u = await call(request, 'POST', '/api/users', { name: 'Frau Berg', role: 'manager' }); expect(u.status).toBe(200); expect(u.json.token).toHaveLength(48);
  expect((await call(request, 'GET', '/api/state', undefined, u.json.token)).json.user).toMatchObject({ name: 'Frau Berg', role: 'manager' });
  const list = await call(request, 'GET', '/api/users'); expect(list.json.length).toBe(3);
  expect(JSON.stringify(list.json)).not.toContain(u.json.token); expect(JSON.stringify(list.json)).not.toContain('token_hash');
  expect((await call(request, 'GET', '/api/users', undefined, u.json.token)).status).toBe(403);       // a named manager is still a manager
});

test('E2E-USR-2 actions are attributed to the person, not to a role @p1', async ({ request }) => {
  const a = (await call(request, 'POST', '/api/users', { name: 'Frau Berg', role: 'manager' })).json;
  const b = (await call(request, 'POST', '/api/users', { name: 'Herr Roth', role: 'manager' })).json;
  const pos = await mkPosition(request); const c = await mkCandidate(request);
  const m = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos }, a.token);
  await call(request, 'POST', `/api/messages/${m.json.message_id}/approve`, {}, b.token);
  await call(request, 'POST', '/api/kill', { on: true }, a.token);
  const audit = (await call(request, 'GET', '/api/audit')).json;
  expect(audit.find((x: any) => x.action === 'kill_switch').actor).toBe(`user:${a.id}`);
  const users = (await call(request, 'GET', '/api/users')).json; const idOf = (n: string) => users.find((x: any) => x.name === n).id;
  expect(idOf('Herr Roth')).toBe(b.id);
  expect((await call(request, 'GET', '/api/decisions')).json[0].user_id).toBe(b.id);                    // the approval is Herr Roth's
});

test('E2E-USR-3 disable, enable and rotate take effect at once @p1', async ({ request }) => {
  const u = (await call(request, 'POST', '/api/users', { name: 'Frau Berg', role: 'manager' })).json;
  expect((await call(request, 'GET', '/api/state', undefined, u.token)).status).toBe(200);
  expect((await call(request, 'POST', `/api/users/${u.id}/disable`, {})).status).toBe(200);
  expect((await call(request, 'GET', '/api/state', undefined, u.token)).status).toBe(401);
  expect((await call(request, 'POST', `/api/users/${u.id}/enable`, {})).status).toBe(200);
  expect((await call(request, 'GET', '/api/state', undefined, u.token)).status).toBe(200);
  const r = (await call(request, 'POST', `/api/users/${u.id}/rotate`, {})).json;
  expect((await call(request, 'GET', '/api/state', undefined, u.token)).status).toBe(401);
  expect((await call(request, 'GET', '/api/state', undefined, r.token)).status).toBe(200);
  const actions = (await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action);
  for (const a of ['user_created', 'user_disabled', 'user_enabled', 'user_token_rotated']) expect(actions).toContain(a);
});

test('E2E-USR-4 the last active owner cannot be disabled; a second owner makes it possible @p1', async ({ request }) => {
  const owners = (await call(request, 'GET', '/api/users')).json.filter((u: any) => u.role === 'owner'); expect(owners).toHaveLength(1);
  expect((await call(request, 'POST', `/api/users/${owners[0].id}/disable`, {})).status).toBe(409);
  expect((await call(request, 'POST', `/api/users/${owners[0].id}/rotate`, {})).status).toBe(404);        // env users are rotated in .env
  const o2 = (await call(request, 'POST', '/api/users', { name: 'Zweite Inhaberin', role: 'owner' })).json;
  expect((await call(request, 'POST', `/api/users/${owners[0].id}/disable`, {}, o2.token)).status).toBe(200);
  expect((await call(request, 'GET', '/api/state')).status).toBe(401);                                    // the original owner token is dead now
});

test('E2E-SEC-5 too many failed logins block the address for a minute, even with a valid token @p1', async ({ request }) => {
  const A = process.env.AUTH_URL || 'http://app-auth:8080';
  const get = (tok: string) => request.get(A + '/api/state', { headers: { authorization: 'Bearer ' + tok } });
  expect((await get('auth-owner-secret')).status()).toBe(200);
  for (let i = 0; i < 5; i++) expect((await get('guess-' + i)).status()).toBe(401);
  const blocked = await get('auth-owner-secret'); expect(blocked.status()).toBe(429); expect(blocked.headers()['retry-after']).toBe('60');
  expect((await request.get(A + '/healthz')).status()).toBe(200);                                         // health checks are not affected
});
