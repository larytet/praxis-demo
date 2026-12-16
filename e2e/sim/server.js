// Simulators of external APIs for the e2e tests. Node built-ins only, no dependencies.
// One process, several fake services on one port, selected by path. Everything is recorded and can be inspected.
// Control API (tests only):  GET /__sim/requests?service=whatsapp   POST /__sim/reset
//   POST /__sim/fault {service, mode:"500"|"429"|"timeout"|"off"}
//   POST /__sim/whatsapp/inbound {from, text}   POST /__sim/meta/lead {leadgen_id, name, email}
// Webhooks go to WEBHOOK_BASE (the app), for example http://app:8080/webhooks/whatsapp
const http = require('http');
const PORT = process.env.PORT || 9000;
const WEBHOOK_BASE = process.env.WEBHOOK_BASE || 'http://app:8080/webhooks';

let log = [], faults = {}, leads = {}, wa24h = new Set(), seq = 1;
const reset = () => { log = []; faults = {}; leads = {}; wa24h = new Set(); seq = 1; };

const FAKE_DOCS = [
  { name: 'Dr. Anna Beispiel', title: 'Fachärztin für Innere Medizin, Düsseldorf', url: 'https://praxis-beispiel.example/team' },
  { name: 'Dr. Jonas Muster', title: 'Kardiologe, Universitätsklinikum Düsseldorf', url: 'https://klinik-beispiel.example/staff' },
];
const body = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { ok({ _raw: d }); } }); });
const send = (res, code, obj, h) => { res.writeHead(code, Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*' }, h)); res.end(JSON.stringify(obj)); };
const post = (url, obj) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) }).then((r) => r.status).catch((e) => 'ERR ' + e.message);

function service(path) {
  if (path.startsWith('/customsearch') || path.startsWith('/maps')) return 'google';
  if (/^\/v\d+\.\d+\/\d+\/messages/.test(path) || path.startsWith('/whatsapp')) return 'whatsapp';
  if (path.startsWith('/v21.0') || path.startsWith('/meta')) return 'meta';
  if (path.startsWith('/linkedin') || path.startsWith('/v2/') || path.startsWith('/rest/')) return 'linkedin';
  if (path.startsWith('/jobboards')) return 'jobboards';
  return 'other';
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname, b = req.method === 'POST' ? await body(req) : {};
  if (p === '/healthz') return send(res, 200, { ok: true });
  // ---- control API
  if (p === '/__sim/reset') { reset(); return send(res, 200, { ok: true }); }
  if (p === '/__sim/requests') { const s = u.searchParams.get('service'); return send(res, 200, log.filter((r) => !s || r.service === s)); }
  if (p === '/__sim/fault') { faults[b.service] = b.mode; return send(res, 200, faults); }
  if (p === '/__sim/whatsapp/inbound') {
    wa24h.add(b.from);
    const code = await post(WEBHOOK_BASE + '/whatsapp', { object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [{ from: b.from, id: 'wamid.in' + seq++, type: 'text', text: { body: b.text } }] } }] }] });
    return send(res, 200, { delivered_to_app: code });
  }
  if (p === '/__sim/meta/lead') {
    leads[b.leadgen_id] = { id: b.leadgen_id, field_data: [{ name: 'full_name', values: [b.name] }, { name: 'email', values: [b.email] }] };
    const code = await post(WEBHOOK_BASE + '/meta', { object: 'page', entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: b.leadgen_id } }] }] });
    return send(res, 200, { delivered_to_app: code });
  }

  const svc = service(p);
  log.push({ t: Date.now(), service: svc, method: req.method, path: p, query: Object.fromEntries(u.searchParams), body: b });
  const f = faults[svc];
  if (f === 'timeout') return; // never answer
  if (f === '500') return send(res, 500, { error: 'simulated failure' });
  if (f === '429') return send(res, 429, { error: 'simulated rate limit' }, { 'retry-after': '1' });

  // ---- Google: Programmable Search (web) and Places
  if (p === '/customsearch/v1') return send(res, 200, { searchInformation: { totalResults: String(FAKE_DOCS.length) }, items: FAKE_DOCS.map((d) => ({ title: d.name + ' - ' + d.title, link: d.url, snippet: d.title })) });
  if (p.startsWith('/maps/api/place')) return send(res, 200, { status: 'OK', candidates: [{ name: 'Praxis Beispiel', formatted_address: 'Beispielstraße 1, 40210 Düsseldorf', formatted_phone_number: '0211 000000' }] });
  // ---- WhatsApp Cloud API: outside the 24 h window only approved templates are allowed
  const wa = /^\/v\d+\.\d+\/(\d+)\/messages$/.exec(p);
  if (wa && req.method === 'POST') {
    if (b.type !== 'template' && !wa24h.has(b.to)) return send(res, 400, { error: { code: 131047, message: 'Re-engagement message: more than 24 hours since the user replied. Use a template.' } });
    return send(res, 200, { messaging_product: 'whatsapp', contacts: [{ wa_id: b.to }], messages: [{ id: 'wamid.out' + seq++ }] });
  }
  // ---- Meta Marketing API
  if (/^\/v\d+\.\d+\/act_\d+\/(campaigns|adsets|ads|adcreatives)$/.test(p) && req.method === 'POST') {
    if ((b.special_ad_categories || []).indexOf('EMPLOYMENT') < 0 && /campaigns$/.test(p)) return send(res, 400, { error: { code: 100, message: 'Job ads must declare special_ad_categories=EMPLOYMENT' } });
    return send(res, 200, { id: String(1000 + seq++) });
  }
  if (/\/insights$/.test(p)) return send(res, 200, { data: [{ spend: '42.10', impressions: '8200', clicks: '131', actions: [{ action_type: 'lead', value: '5' }] }] });
  const lead = /^\/v\d+\.\d+\/(lead-[\w-]+)$/.exec(p);
  if (lead) return leads[lead[1]] ? send(res, 200, leads[lead[1]]) : send(res, 404, { error: { message: 'unknown lead' } });
  // ---- LinkedIn: there is no open candidate search; that is the point of the test
  if (p === '/v2/me') return send(res, 200, { id: 'sim-user', localizedFirstName: 'Test' });
  if (p === '/rest/posts' && req.method === 'POST') return send(res, 201, { id: 'urn:li:share:' + seq++ });
  if (p.startsWith('/v2/people') || p.startsWith('/rest/people') || p.startsWith('/linkedin/search')) return send(res, 403, { status: 403, message: 'Not enough permissions: partner program access required' });
  // ---- Free job boards (publish an ad, list applicants)
  const jb = /^\/jobboards\/([\w-]+)\/(jobs|applicants)$/.exec(p);
  if (jb && jb[2] === 'jobs' && req.method === 'POST') return send(res, 201, { id: jb[1] + '-job-' + seq++, status: 'published', board: jb[1] });
  if (jb && jb[2] === 'applicants') return send(res, 200, { applicants: [{ name: 'Mira Test', email: 'mira@example.test', profession: 'MFA' }] });
  return send(res, 404, { error: 'not simulated: ' + p });
}).listen(PORT, () => console.log('sim listening on ' + PORT));
