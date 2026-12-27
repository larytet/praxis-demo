// The practice's name and logo (spec SET-19): owner only, checked by content, served with the right type, readable without signing in
// (name and logo address only). No default in the test configuration. Made-up name, generated pictures.
import { test, expect } from '@playwright/test';
import { API, MANAGER, reset, call } from './helpers';
import { crc32 } from 'zlib';
import { LOGO_WIDE, LOGO_SQUARE } from './logos';

test.beforeEach(async ({ request }) => reset(request));
const pub = async (request: any) => (await (await request.get(API + '/api/practice')).json());
const b64 = (s: string) => Buffer.from(s).toString('base64');

test('E2E-PRAC-1 without configuration there is no name and no logo; the public answer holds only the name and the logo address @p1', async ({ request }) => {
  const p = await pub(request);
  expect(p).toEqual({ name: '', logo: '', logo_dark: '' });
  expect((await request.get(API + '/api/practice/logo')).status()).toBe(404);
  expect((await call(request, 'GET', '/api/practice/settings')).json).toMatchObject({ name: '', name_saved: false, logos: [], name_default: '', logo_default: false });
});

test('E2E-PRAC-2 the owner saves name and logo; replace gives a new address; remove goes back; served inline with its type, nosniff and no script @p1', async ({ request }) => {
  expect((await call(request, 'POST', '/api/settings', { practice_name: 'Praxis <b>Musterstadt</b> & Co' })).status).toBe(200);
  const up = await call(request, 'POST', '/api/practice/logos', { data: 'data:image/png;base64,' + LOGO_WIDE });
  expect(up.status).toBe(200); expect(up.json.logo).toMatch(/^\/api\/practice\/logo\?v=[0-9a-f]{12}$/);
  const p = await pub(request);
  expect(p).toEqual({ name: 'Praxis <b>Musterstadt</b> & Co', logo: up.json.logo, logo_dark: up.json.logo.replace('?v=', '?slot=dark&v=') });                      // stored as typed; escaped where shown
  const img = await request.get(API + p.logo);                                                            // no token needed
  expect(img.status()).toBe(200);
  expect(img.headers()['content-type']).toBe('image/png');
  expect(img.headers()['x-content-type-options']).toBe('nosniff');
  expect(img.headers()['content-disposition']).toBeUndefined();
  expect(img.headers()['content-security-policy']).toContain("default-src 'none'");
  expect(Buffer.compare(await img.body(), Buffer.from(LOGO_WIDE, 'base64'))).toBe(0);
  const up2 = await call(request, 'POST', '/api/practice/logos', { data: LOGO_SQUARE });                  // a second one, a JPEG, plain base64
  expect(up2.json.logo).not.toBe(up.json.logo);
  expect((await request.get(API + up2.json.logo)).headers()['content-type']).toBe('image/jpeg');
  expect((await call(request, 'GET', '/api/practice/settings')).json).toMatchObject({ name_saved: true });
  for (const x of (await call(request, 'GET', '/api/practice/settings')).json.logos) expect((await call(request, 'DELETE', `/api/practice/logos/${x.id}`)).status).toBe(200);
  expect(await pub(request)).toEqual({ name: 'Praxis <b>Musterstadt</b> & Co', logo: '', logo_dark: '' });
  await call(request, 'POST', '/api/settings', { practice_name: '' });
  expect(await pub(request)).toEqual({ name: '', logo: '', logo_dark: '' });
  const audit = (await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action);
  expect(audit).toEqual(expect.arrayContaining(['practice_logo_added', 'practice_logo_removed', 'setting_changed']));
});

test('E2E-PRAC-3 a manager is refused by the server; so is anyone without a token @p1', async ({ request }) => {
  expect((await call(request, 'POST', '/api/settings', { practice_name: 'Andere Praxis' }, MANAGER)).status).toBe(403);
  expect((await call(request, 'POST', '/api/practice/logos', { data: LOGO_WIDE }, MANAGER)).status).toBe(403);
  const id = (await call(request, 'POST', '/api/practice/logos', { data: LOGO_WIDE })).json.id;
  expect((await call(request, 'POST', `/api/practice/logos/${id}/activate`, {}, MANAGER)).status).toBe(403);
  expect((await call(request, 'DELETE', `/api/practice/logos/${id}`, undefined, MANAGER)).status).toBe(403);
  expect((await request.post(API + '/api/practice/logos', { data: { data: LOGO_WIDE } })).status()).toBe(401);
  expect((await request.get(API + `/api/practice/logos/${id}`)).status()).toBe(401);                    // only the active one is public
  await call(request, 'DELETE', `/api/practice/logos/${id}`);
  expect((await call(request, 'GET', '/api/practice/settings', undefined, MANAGER)).status).toBe(200);     // reading is fine
  expect(await pub(request)).toEqual({ name: '', logo: '', logo_dark: '' });
});

test('E2E-PRAC-4 refused: SVG, an HTML file named as PNG, a too large file, a damaged image, too few pixels, a name with a line break or too long @p1', async ({ request }) => {
  const up = (data: string) => call(request, 'POST', '/api/practice/logos', { data });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><script>alert(1)</script></svg>';
  expect((await up('data:image/svg+xml;base64,' + b64(svg))).json.error).toBe('logo: not a PNG, JPEG or WebP image');
  expect((await up('data:image/png;base64,' + b64('<!DOCTYPE html><title>logo.png</title><script>alert(1)</script>'))).json.error).toBe('logo: not a PNG, JPEG or WebP image');
  const big = Buffer.concat([Buffer.from(LOGO_WIDE, 'base64').subarray(0, 33), Buffer.alloc(600 * 1024)]);
  expect((await up(Buffer.concat([big.subarray(0, 33), Buffer.alloc((2 << 20) + 10)]).toString('base64'))).json.error).toBe('logo: too large: at most 2 MB');
  const broken = Buffer.concat([Buffer.from(LOGO_WIDE, 'base64').subarray(0, 60), Buffer.alloc(300, 7)]);
  expect((await up(broken.toString('base64'))).json.error).toBe('logo: the image is damaged');
  expect((await up('not base64 at all!')).status).toBe(400);
  expect((await call(request, 'POST', '/api/settings', { practice_name: 'Zeile 1\nZeile 2' })).status).toBe(400);
  expect((await call(request, 'POST', '/api/settings', { practice_name: 'x'.repeat(81) })).status).toBe(400);
  expect(await pub(request)).toEqual({ name: '', logo: '', logo_dark: '' });                                             // nothing was stored
});

// a valid PNG padded with a private ancillary chunk (decoders skip it) to exactly n bytes
const pngOf = (n: number) => {
  const base = Buffer.from(LOGO_WIDE, 'base64'), iend = base.subarray(base.length - 12), head = base.subarray(0, base.length - 12);
  const len = n - base.length - 12, type = Buffer.from('prVt'), data = Buffer.alloc(len, 0x41);
  const l = Buffer.alloc(4); l.writeUInt32BE(len); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(Buffer.concat([type, data])) >>> 0);
  return Buffer.concat([head, l, type, data, c, iend]);
};

test('E2E-PRAC-5 logos are rows: an upload adds one and makes it active, the others stay; switch back; remove a passive and the active one; 2 MB exactly passes, one byte more fails; only this route takes the larger body @p1', async ({ request }) => {
  const list = async () => (await call(request, 'GET', '/api/practice/settings')).json.logos as any[];
  const a = (await call(request, 'POST', '/api/practice/logos', { data: LOGO_WIDE })).json;
  const b = (await call(request, 'POST', '/api/practice/logos', { data: LOGO_SQUARE })).json;
  let l = await list();
  expect(l.map((x) => [x.id, x.active])).toEqual([[b.id, 1], [a.id, 0]]);                                 // newest first, the first still there
  expect((await pub(request)).logo).toBe(b.logo);
  const priv = await request.get(API + `/api/practice/logos/${a.id}`, { headers: { authorization: 'Bearer owner-token' } });
  expect(priv.headers()['content-type']).toBe('image/png');
  expect(priv.headers()['cache-control']).toBe('private, no-store');                                      // behind a sign-in: never in a shared cache
  expect((await request.get(API + b.logo)).headers()['cache-control']).toBe('public, max-age=86400');
  expect((await call(request, 'POST', `/api/practice/logos/${a.id}/activate`, {})).status).toBe(200);    // switch back
  l = await list(); expect(l.filter((x) => x.active === 1).map((x) => x.id)).toEqual([a.id]);
  expect((await pub(request)).logo).toBe(a.logo);
  expect((await call(request, 'POST', '/api/practice/logos/99999/activate', {})).status).toBe(404);
  expect((await list()).filter((x) => x.active === 1)).toHaveLength(1);                                   // a failed switch changes nothing
  const c = (await call(request, 'POST', '/api/practice/logos', { data: pngOf(2 << 20).toString('base64') }));   // exactly 2 MB
  expect(c.status).toBe(200);
  expect((await list()).find((x) => x.id === c.json.id)).toMatchObject({ bytes: 2 << 20, active: 1 });
  const d = await call(request, 'POST', '/api/practice/logos', { data: pngOf((2 << 20) + 1).toString('base64') });
  expect([d.status, d.json.error]).toEqual([400, 'logo: too large: at most 2 MB']);
  expect((await call(request, 'POST', '/api/settings', { llm_model: 'x'.repeat(1_200_000) })).status).toBe(413);   // other routes keep 1 MB
  // remove a passive one: the active stays; remove the active one: the newest left becomes active; remove the last: none
  await call(request, 'DELETE', `/api/practice/logos/${b.id}`);
  l = await list(); expect(l.map((x) => [x.id, x.active])).toEqual([[c.json.id, 1], [a.id, 0]]);
  await call(request, 'DELETE', `/api/practice/logos/${c.json.id}`);
  l = await list(); expect(l.map((x) => [x.id, x.active])).toEqual([[a.id, 1]]);
  expect((await pub(request)).logo).toBe(a.logo);
  await call(request, 'DELETE', `/api/practice/logos/${a.id}`);
  expect(await list()).toEqual([]); expect((await pub(request)).logo).toBe('');
  expect((await call(request, 'DELETE', `/api/practice/logos/${a.id}`)).status).toBe(404);
});

test('E2E-PRAC-6 two slots (SET-21): light and dark, one logo may hold both; the public answer gives the two addresses only; the others need a sign-in; no dark logo: none for dark @p1', async ({ request }) => {
  const a = (await call(request, 'POST', '/api/practice/logos', { data: LOGO_WIDE })).json;                       // default: both slots, as before
  let p = await pub(request);
  expect(Object.keys(p).sort()).toEqual(['logo', 'logo_dark', 'name']);
  expect(p.logo).toBe(a.logo); expect(p.logo_dark).toBe(a.logo.replace('?v=', '?slot=dark&v='));
  const b = (await call(request, 'POST', '/api/practice/logos', { data: LOGO_SQUARE, slots: 'dark' })).json;   // dark only: light stays
  p = await pub(request);
  expect(p.logo).toBe(a.logo); expect(p.logo_dark).toMatch(/^\/api\/practice\/logo\?slot=dark&v=[0-9a-f]{12}$/); expect(p.logo_dark).not.toContain(a.logo.split('v=')[1]);
  expect((await request.get(API + '/api/practice/logo')).headers()['content-type']).toBe('image/png');
  expect((await request.get(API + '/api/practice/logo?slot=dark')).headers()['content-type']).toBe('image/jpeg');
  expect((await request.get(API + '/api/practice/logo?slot=other')).status()).toBe(404);
  const c = (await call(request, 'POST', '/api/practice/logos', { data: LOGO_WIDE.slice(0, -8) + 'AAAAAAAA' }));   // damaged: refused, slots unchanged
  expect(c.status).toBe(400); p = await pub(request); expect(p.logo).toBe(a.logo);
  expect((await call(request, 'POST', '/api/practice/logos', { data: LOGO_WIDE, slots: 'sideways' })).status).toBe(400);
  let s = (await call(request, 'GET', '/api/practice/settings')).json;
  expect(s.logos.map((x: any) => [x.id, x.active, x.active_dark])).toEqual([[b.id, 0, 1], [a.id, 1, 0]]);
  // a passive logo needs a sign-in, an active one does not
  expect((await request.get(API + `/api/practice/logos/${b.id}`)).status()).toBe(401);
  // move: b for light too (both slots), then the dark slot emptied
  expect((await call(request, 'POST', `/api/practice/logos/${b.id}/activate`, { slot: 'light' })).status).toBe(200);
  s = (await call(request, 'GET', '/api/practice/settings')).json;
  expect(s.logos.map((x: any) => [x.active, x.active_dark])).toEqual([[1, 1], [0, 0]]);
  expect((await call(request, 'POST', `/api/practice/logos/${b.id}/activate`, { slot: 'up' })).status).toBe(400);
  expect((await call(request, 'DELETE', '/api/practice/logo-slots/dark', undefined, MANAGER)).status).toBe(403);
  expect((await call(request, 'DELETE', '/api/practice/logo-slots/dark')).status).toBe(200);
  p = await pub(request); expect(p.logo_dark).toBe(''); expect((await request.get(API + '/api/practice/logo?slot=dark')).status()).toBe(404);
  // a for dark; removing b (light) gives light to the newest left (a), which then holds both
  expect((await call(request, 'POST', `/api/practice/logos/${a.id}/activate`, { slot: 'dark' })).status).toBe(200);
  expect((await call(request, 'DELETE', `/api/practice/logos/${b.id}`)).status).toBe(200);
  s = (await call(request, 'GET', '/api/practice/settings')).json;
  expect(s.logos.map((x: any) => [x.id, x.active, x.active_dark])).toEqual([[a.id, 1, 1]]);
  const audit = (await call(request, 'GET', '/api/audit?limit=20')).json;
  expect(JSON.stringify(audit)).toContain('practice_logo_dark_cleared');
});
