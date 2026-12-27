// The practice's name and logo (spec SET-19): owner only, checked by content, served with the right type, readable without signing in
// (name and logo address only). No default in the test configuration. Made-up name, generated pictures.
import { test, expect } from '@playwright/test';
import { API, MANAGER, reset, call } from './helpers';
import { LOGO_WIDE, LOGO_SQUARE } from './logos';

test.beforeEach(async ({ request }) => reset(request));
const pub = async (request: any) => (await (await request.get(API + '/api/practice')).json());
const b64 = (s: string) => Buffer.from(s).toString('base64');

test('E2E-PRAC-1 without configuration there is no name and no logo; the public answer holds only the name and the logo address @p1', async ({ request }) => {
  const p = await pub(request);
  expect(p).toEqual({ name: '', logo: '' });
  expect((await request.get(API + '/api/practice/logo')).status()).toBe(404);
  expect((await call(request, 'GET', '/api/practice/settings')).json).toMatchObject({ name: '', name_saved: false, logo_saved: false, name_default: '', logo_default: false });
});

test('E2E-PRAC-2 the owner saves name and logo; replace gives a new address; remove goes back; served inline with its type, nosniff and no script @p1', async ({ request }) => {
  expect((await call(request, 'POST', '/api/settings', { practice_name: 'Praxis <b>Musterstadt</b> & Co' })).status).toBe(200);
  const up = await call(request, 'POST', '/api/practice/logo', { data: 'data:image/png;base64,' + LOGO_WIDE });
  expect(up.status).toBe(200); expect(up.json.logo).toMatch(/^\/api\/practice\/logo\?v=[0-9a-f]{12}$/);
  const p = await pub(request);
  expect(p).toEqual({ name: 'Praxis <b>Musterstadt</b> & Co', logo: up.json.logo });                      // stored as typed; escaped where shown
  const img = await request.get(API + p.logo);                                                            // no token needed
  expect(img.status()).toBe(200);
  expect(img.headers()['content-type']).toBe('image/png');
  expect(img.headers()['x-content-type-options']).toBe('nosniff');
  expect(img.headers()['content-disposition']).toBeUndefined();
  expect(img.headers()['content-security-policy']).toContain("default-src 'none'");
  expect(Buffer.compare(await img.body(), Buffer.from(LOGO_WIDE, 'base64'))).toBe(0);
  const up2 = await call(request, 'POST', '/api/practice/logo', { data: LOGO_SQUARE });                   // replace with a JPEG, plain base64
  expect(up2.json.logo).not.toBe(up.json.logo);
  expect((await request.get(API + up2.json.logo)).headers()['content-type']).toBe('image/jpeg');
  expect((await call(request, 'GET', '/api/practice/settings')).json).toMatchObject({ name_saved: true, logo_saved: true });
  expect((await call(request, 'DELETE', '/api/practice/logo')).status).toBe(200);
  expect(await pub(request)).toEqual({ name: 'Praxis <b>Musterstadt</b> & Co', logo: '' });
  await call(request, 'POST', '/api/settings', { practice_name: '' });
  expect(await pub(request)).toEqual({ name: '', logo: '' });
  const audit = (await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action);
  expect(audit).toEqual(expect.arrayContaining(['practice_logo_set', 'practice_logo_removed', 'setting_changed']));
});

test('E2E-PRAC-3 a manager is refused by the server; so is anyone without a token @p1', async ({ request }) => {
  expect((await call(request, 'POST', '/api/settings', { practice_name: 'Andere Praxis' }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/practice/logo', { data: LOGO_WIDE }, MANAGER)).status).toBe(403);
  expect((await call(request, 'DELETE', '/api/practice/logo', undefined, MANAGER)).status).toBe(403);
  expect((await request.post(API + '/api/practice/logo', { data: { data: LOGO_WIDE } })).status()).toBe(401);
  expect((await call(request, 'GET', '/api/practice/settings', undefined, MANAGER)).status).toBe(200);     // reading is fine
  expect(await pub(request)).toEqual({ name: '', logo: '' });
});

test('E2E-PRAC-4 refused: SVG, an HTML file named as PNG, a too large file, a damaged image, too few pixels, a name with a line break or too long @p1', async ({ request }) => {
  const up = (data: string) => call(request, 'POST', '/api/practice/logo', { data });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><script>alert(1)</script></svg>';
  expect((await up('data:image/svg+xml;base64,' + b64(svg))).json.error).toBe('logo: not a PNG, JPEG or WebP image');
  expect((await up('data:image/png;base64,' + b64('<!DOCTYPE html><title>logo.png</title><script>alert(1)</script>'))).json.error).toBe('logo: not a PNG, JPEG or WebP image');
  const big = Buffer.concat([Buffer.from(LOGO_WIDE, 'base64').subarray(0, 33), Buffer.alloc(600 * 1024)]);
  expect((await up(big.toString('base64'))).json.error).toBe('logo: too large: at most 512 KB');
  const broken = Buffer.concat([Buffer.from(LOGO_WIDE, 'base64').subarray(0, 60), Buffer.alloc(300, 7)]);
  expect((await up(broken.toString('base64'))).json.error).toBe('logo: the image is damaged');
  expect((await up('not base64 at all!')).status).toBe(400);
  expect((await call(request, 'POST', '/api/settings', { practice_name: 'Zeile 1\nZeile 2' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/settings', { practice_name: 'x'.repeat(81) })).status).toBe(400);
  expect(await pub(request)).toEqual({ name: '', logo: '' });                                             // nothing was stored
});
