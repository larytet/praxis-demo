import { APIRequestContext, expect } from '@playwright/test';
import * as net from 'net';

export const API = process.env.API_URL || 'http://app:8080';
export const SIM = process.env.SIM_URL || 'http://sim:9000';
// With docker-compose.sims.yml every service has its own container: SIM_<SERVICE>_URL. Without it everything is on SIM.
export const SERVICES = ['google', 'meta', 'whatsapp', 'linkedin', 'jobboards', 'llm', 'calendar', 'vault', 'registers', 'publications', 'emailfinder', 'phonedir', 'recruitingki', 'brave', 'staan'];
export const simBase = (svc: string) => process.env['SIM_' + svc.toUpperCase() + '_URL'] || SIM;
export const MAIL = process.env.MAIL_URL || 'http://greenmail:8080';
export const OWNER = 'owner-token', MANAGER = 'manager-token';
export const MON_10 = '2026-12-14T09:00:00Z';      // Monday 10:00 Berlin, a business day

export async function reset(request: APIRequestContext, clock = MON_10) {
  for (const b of new Set(SERVICES.map(simBase))) await request.post(b + '/__sim/reset');
  expect((await request.post(API + '/test/reset')).ok()).toBeTruthy();
  await request.post(API + '/test/clock', { data: { now: clock } });
}
export async function call(request: APIRequestContext, method: string, path: string, data?: any, token = OWNER, headers: Record<string, string> = {}) {
  const r = await request.fetch(API + path, { method, data, headers: { authorization: 'Bearer ' + token, ...headers } });
  let json: any = null; try { json = await r.json(); } catch (_) {}
  return { status: r.status(), json };
}
export const tick = (request: APIRequestContext) => request.post(API + '/test/tick').then((r) => r.json());
export const advance = (request: APIRequestContext, days: number) => request.post(API + '/test/advance-business-days', { data: { days } });

let seq = 0;
export async function mkCandidate(request: APIRequestContext, o: any = {}) {
  seq++; const email = o.email === null ? undefined : (o.email || `kandidat${seq}.${Date.now()}@example.test`);
  const r = await call(request, 'POST', '/api/candidates', { name: o.name || 'Testperson ' + seq, prof: o.prof || 'mfa', email, mobile: o.mobile, source: o.source || 'register:test', lang: 'de', ...o.extra, ...(o.email === null ? {} : {}) });
  return { id: r.json.id as number, email };
}
export async function mkPosition(request: APIRequestContext, state = 'open') { return (await call(request, 'POST', '/api/positions', { title: 'MFA (m/w/d)', state })).json.id as number; }
export async function sendFirst(request: APIRequestContext, candId: number, posId?: number) {
  const m = await call(request, 'POST', `/api/candidates/${candId}/propose-first`, { position_id: posId });
  return call(request, 'POST', `/api/messages/${m.json.message_id}/approve`, {});
}

// ---- tiny SMTP client to play the candidate who answers by email
export function smtpDeliver(from: string, to: string, subject: string, text: string, raw?: string) {
  return new Promise<void>((resolve, reject) => {
    const sock = net.connect({ host: 'greenmail', port: +(process.env.SMTP_PORT || 3025) });
    const steps = ['HELO test', `MAIL FROM:<${from}>`, `RCPT TO:<${to}>`, 'DATA']; let i = -1, data = false;
    let buf = '';
    sock.on('data', (d) => { buf += d.toString(); let k; while ((k = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, k); buf = buf.slice(k + 2); if (/^\d{3}-/.test(l)) continue; const c = +l.slice(0, 3);
      if (c >= 400) { sock.destroy(); return reject(new Error(l)); }
      if (data) { sock.write('QUIT\r\n'); sock.end(); return resolve(); }
      i++; if (i < steps.length) sock.write(steps[i] + '\r\n'); else { data = true; sock.write((raw ?? `From: ${from}\r\nTo: ${to}\r\nSubject: ${subject}\r\n\r\n${text}`) + '\r\n.\r\n'); } } });
    sock.on('error', reject);
  });
}
// Mail that arrived at an address, read through the GreenMail REST API.
export async function mailbox(request: APIRequestContext, addr: string) {
  const r = await request.get(`${MAIL}/api/user/${encodeURIComponent(addr)}/messages/`);
  return r.ok() ? ((await r.json()) as any[]) : [];
}
export const simLog = async (request: APIRequestContext, service: string) => (await (await request.get(`${simBase(service)}/__sim/requests?service=${service}`)).json()) as any[];

export const simFault = (request: APIRequestContext, service: string, mode: string) => request.post(simBase(service) + '/__sim/fault', { data: { service, mode } });

// Owner trusts the model for replies (rule kind classify, level 4) so a confident class is applied at once. Without it a person confirms.
export const trustReplies = async (request: APIRequestContext) => { for (const prof of ['mfa', 'doctor']) await call(request, 'POST', '/api/rules', { kind: 'classify', prof, level: 4 }); };

// AI-1: the AI needs a key entered in Settings (the test stack has none in its configuration); a made-up key for the simulator
export const AI_KEY = 'sk-ant-sim-0000-test-key-9f3a';
export async function aiOn(request: APIRequestContext) {
  expect((await call(request, 'PUT', '/api/secrets/ANTHROPIC_API_KEY', { value: AI_KEY })).status).toBe(200);
  expect((await call(request, 'POST', '/api/settings', { use_llm: 1 })).status).toBe(200);
}
