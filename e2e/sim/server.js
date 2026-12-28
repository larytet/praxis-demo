// Simulators of external APIs for the e2e tests. Node built-ins only, no dependencies.
// One image. SERVICES selects what a container simulates (one service per container in compose and in the pod),
// or "all" to run everything on one port. Every container records requests and supports fault injection.
//
// Services: google, meta, whatsapp, linkedin, jobboards, llm, calendar, vault, registers, publications, emailfinder, phonedir, recruitingki
// Control API (tests only, on every container):
//   GET /__sim/requests          what the app sent          POST /__sim/reset
//   POST /__sim/fault {service?, mode:"500"|"429"|"timeout"|"off"}   (no service = all)
//        brave and staan also: "badkey" (the provider's wrong-key answer), "quota" (plan or credit used up), "empty" (no results)
//   POST /__sim/whatsapp/inbound {from,text}   POST /__sim/meta/lead {leadgen_id,name,email}   (push webhooks to the app)
//   POST /__sim/recruitingki/applicants {applicants:[...]}   (the vendor's candidate list, field names as in its API reference)
//   POST /__sim/recruitingki/push {data, event?, secret?, unsigned?}   (a signed webhook event; the secret is the registered webhook's by default)
//   POST /__sim/recruitingki/challenge   (send a webhook.verification to the app, report whether it answered)
//   POST /__sim/recruitingki/jobs {jobs:[{id,title,status,apply:{list_id}}]}   (the vendor's job feed)
//   POST /__sim/recruitingki/processes {processes:[{id,titel,stages:[{id,name,type,color,position}]}]}   (recruiting processes and their pipelines)
//   POST /__sim/recruitingki/scopes {scopes:[...]|null}   (limit the test key's permissions; null = all)
// recruitingki follows the vendor's reference (docs/vendor/recruitingki). Assumed, as in backend/recruitingki.go: the timestamp header
// X-Webhook-Timestamp and the event body {event, data}.
// Webhooks go to WEBHOOK_BASE (the app), signed with HMAC SHA-256 when APP_SECRET is set (X-Hub-Signature-256).
const http = require('http');
const crypto = require('crypto');
const PORT = process.env.PORT || 9000;
const WEBHOOK_BASE = process.env.WEBHOOK_BASE || 'http://app:8080/webhooks';
const APP_SECRET = process.env.APP_SECRET || '';
const ENABLED = (process.env.SERVICES || 'all').split(',').map((s) => s.trim());

let log = [], faults = {}, leads = {}, wa24h = new Set(), seq = 1, docs = {}, vaultAudit = [], events = {}, rki = [], rkiHooks = [], rkiScopes = null, rkiJobs = [], rkiProcs = [];
const RKI_KEY = process.env.RKI_KEY || 'rki-test-key';
const reset = () => { rki = []; rkiHooks = []; rkiScopes = null; rkiJobs = []; rkiProcs = []; log = []; faults = {}; leads = {}; wa24h = new Set(); seq = 1; docs = {}; vaultAudit = []; events = {}; };

const body = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { ok({ _raw: d }); } }); });
const send = (res, code, obj, h) => { res.writeHead(code, Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*' }, h)); res.end(JSON.stringify(obj)); };
const post = (url, obj) => {
  const raw = JSON.stringify(obj), h = { 'content-type': 'application/json' };
  if (APP_SECRET) h['x-hub-signature-256'] = 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(raw).digest('hex');
  return fetch(url, { method: 'POST', headers: h, body: raw }).then((r) => r.status).catch((e) => 'ERR ' + e.message);
};

// recruiting.ki checks a webhook address first: POST with X-Webhook-Event: webhook.verification; the answer must carry data.challenge
// (plain text or {"challenge": ...}); a copy of the request body does not count.
async function rkiChallenge() {
  const challenge = 'ch_' + crypto.randomBytes(8).toString('hex'), raw = JSON.stringify({ event: 'webhook.verification', data: { challenge } });
  try {
    const r = await fetch(WEBHOOK_BASE + '/recruitingki', { method: 'POST', headers: { 'content-type': 'application/json', 'x-webhook-event': 'webhook.verification' }, body: raw, redirect: 'manual' });
    const t = (await r.text()).trim(); let j = null; try { j = JSON.parse(t); } catch (e) { }
    const verified = r.status >= 200 && r.status < 300 && t !== raw && (t === challenge || (j && j.challenge === challenge));
    return { verified, status: r.status };
  } catch (e) { return { verified: false, status: 'ERR ' + e.message }; }
}

// ---- one place per service
const REGISTER = [
  { name: 'Dr. med. Katharina Brandt', specialty: 'Allgemeinmedizin', address: 'Königsallee 10, 40212 Düsseldorf', phone: '0211 555 0101', status: 'active' },
  { name: 'Dr. med. Jörg Fehling', specialty: 'Allgemeinmedizin', address: 'Marktplatz 3, 41460 Neuss', phone: '02131 555 0102', status: 'active' },
  { name: 'Dr. med. Aylin Demir', specialty: 'Kardiologie', address: 'Domstraße 5, 50667 Köln', phone: '0221 555 0103', status: 'active' },
];
const PUBS = { 'robert koch': [{ pmid: '1003', title: 'Beispielartikel über Tuberkulose', year: 1882, journal: 'Beispiel-Wochenschrift' }], 'aylin demir': [{ pmid: '1001', title: 'Strain-Echokardiographie in der Praxis', year: 2025, journal: 'Beispiel-Journal Kardiologie' }], 'jörg fehling': [{ pmid: '1002', title: 'Diabetes-Versorgung in Hausarztpraxen', year: 2023, journal: 'Beispiel-Journal Allgemeinmedizin' }] };

// Smart search (INB-22): shaped like the web search tool's answer (platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool):
// server_tool_use, web_search_tool_result (a list, or one error object), text with web_search_result_location citations, and
// usage.server_tool_use.web_search_requests. Fault modes: smart_pause (pause_turn once, then the answer), pause (always paused),
// smart_searcherr (the search fails inside a 200), smart_empty (no results), smart_fakelink (a point whose link never came back),
// smart_script (markup in a point), smart_touchy (a point about family), refusal, cutoff.
function smartRespond(b, mode) {
  const sys = String(b.system || ''), first = (b.messages || [])[0] || {}, data = typeof first.content === 'string' ? first.content : '';
  const f = (k) => ((new RegExp('^' + k + ': (.*)$', 'm').exec(data) || [])[1] || '').trim();
  const name = f('name'), town = f('town'), prof = f('profession'), de = /in German/.test(sys);
  const slug = name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '') || 'person';
  const results = [
    { type: 'web_search_result', url: 'https://praxis-beispiel.example/team/' + slug, title: name + ' – Team der Praxis Beispiel', encrypted_content: 'enc-sim-1', page_age: 'March 3, 2026' },
    { type: 'web_search_result', url: 'https://register-beispiel.example/suche?n=' + slug, title: 'Arztsuche Beispiel: ' + name, encrypted_content: 'enc-sim-2', page_age: null },
    { type: 'web_search_result', url: 'https://publikationen-beispiel.example/autor/' + slug, title: 'Publikationen von ' + name, encrypted_content: 'enc-sim-3', page_age: null }];
  const call = (id, q) => ({ type: 'server_tool_use', id, name: 'web_search', input: { query: q } });
  const usage = (n) => ({ input_tokens: 9000, output_tokens: 700, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, server_tool_use: { web_search_requests: n } });
  const msg = (content, stop, n) => ({ id: 'msg_sim' + seq++, type: 'message', role: 'assistant', model: b.model || 'sim', content, usage: usage(n), stop_reason: stop, stop_sequence: null });
  const resumed = (b.messages || []).length > 1;
  if (mode === 'pause' || (mode === 'smart_pause' && !resumed)) return msg([call('srvtoolu_sim1', name + ' ' + town), { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_sim1', content: results.slice(0, 2) }], 'pause_turn', 1);
  if (mode === 'refusal') return msg([], 'refusal', 0);
  if (mode === 'smart_searcherr') return msg([call('srvtoolu_sim1', name), { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_sim1', content: { type: 'web_search_tool_result_error', error_code: 'too_many_requests' } },
    { type: 'text', text: JSON.stringify({ points: [], note: '', ask: [] }) }], 'end_turn', 0);
  const got = mode === 'smart_empty' ? [] : results;
  const pts = mode === 'smart_empty' ? [] : [
    { text: (de ? 'Arbeitet laut Teamseite als ' : 'Works, according to the team page, as ') + (prof || 'Fachkraft') + (town ? (de ? ' in ' : ' in ') + town : '') + '.', url: results[0].url },
    { text: de ? 'Eintrag in einem Berufsregister mit passender Fachrichtung.' : 'Listed in a professional register with a fitting specialty.', url: results[1].url },
    { text: de ? 'Zwei Fachartikel zur Versorgung in der Allgemeinmedizin.' : 'Two articles on care in GP practices.', url: results[2].url }];
  if (mode === 'smart_fakelink') pts.push({ text: de ? 'Erfundene Quelle ohne Suchergebnis.' : 'An invented source without a search result.', url: 'https://erfunden.example/nie-gefunden' });
  if (mode === 'smart_script') pts[0].text = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script> Teamseite';
  if (mode === 'smart_touchy') pts.push({ text: de ? 'Ist verheiratet und hat zwei Kinder.' : 'Is married and has two children.', url: results[0].url });
  const out = { points: pts, note: de ? 'Beruf und Ort passen zu den Angaben; derselbe Name kann aber eine andere Person sein.' : 'Profession and town fit; the same name can still be another person.', ask: pts.length ? [] : [de ? 'Wo arbeiten Sie zurzeit?' : 'Where do you work now?'] };
  const text = JSON.stringify(out);
  const answer = mode === 'cutoff' ? [{ type: 'text', text: text.slice(0, 40) }] : [{ type: 'text', text, citations: got.length ? [{ type: 'web_search_result_location', url: got[0].url, title: got[0].title, encrypted_index: 'idx-sim', cited_text: 'Team' }] : null }];
  return msg([{ type: 'thinking', thinking: '', signature: 'sim' }, call('srvtoolu_sim2', name + ' ' + prof), { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_sim2', content: got }].concat(answer), mode === 'cutoff' ? 'max_tokens' : 'end_turn', 2);
}

let cvPages = 0;
function llmRespond(b) { // deterministic stand-in for a model: keyword rules keyed by "TASK:" in the system prompt
  if (/TASK:smartsearch/.test(String(b.system || ''))) return smartRespond(b, faults.llm || 'off');
  const sys = String(b.system || ''), user = (b.messages || []).map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n').replace(/^<data>\n/, '').replace(/\n<\/data>$/, ''), t = user.toLowerCase();
  let out;
  if (/TASK:classify/.test(sys)) {
    const m = /(?:im |ab |in )(januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember)/.exec(t);
    const rules = [[/abwesenheit|automatische antwort|out of office/, 'out_of_office'], [/existiert nicht|ungültig|undeliverable/, 'email_invalid'], [/gibt es (?:\w+ ){0,3}(?:nicht|keine)/, 'no_such_person'],
      [/arbeitet (?:nicht mehr|hier nicht mehr)|nicht mehr (?:bei uns|in der praxis)/, 'left_practice'], [/im (januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)|später melden/, 'call_later'],
      [/nicht (?:auf der suche|auf jobsuche)|bin zufrieden|nicht wechseln/, 'not_looking'], [/nicht relevant|passt (?:leider )?nicht/, 'not_relevant'], [/interessiert|gerne|klingt gut|rufen sie mich an|\bja\b/, 'interested']];
    const hit = rules.find(([re]) => re.test(t)); const o = { intent: hit ? hit[1] : 'unknown', confidence: hit ? 0.9 : 0.35 };
    if (o.intent === 'call_later' && m) { const names = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']; const idx = names.indexOf(m[1].replace('maerz', 'märz')); const now = new Date(); let y = now.getUTCFullYear(); if (idx <= now.getUTCMonth()) y++; o.remind_at = new Date(Date.UTC(y, idx, 1, 8)).toISOString(); }
    out = JSON.stringify(o);
  } else if (/TASK:score/.test(sys)) {
    const words = (s) => new Set(String(s).toLowerCase().match(/[a-zäöüß]{4,}/g) || []); const prof = words((/PROFILE:([\s\S]*?)ROLE:/.exec(user) || [])[1] || ''), role = words((/ROLE:([\s\S]*)/.exec(user) || [])[1] || '');
    let hits = 0; role.forEach((w) => prof.has(w) && hits++); const score = Math.max(20, Math.min(98, 40 + hits * 12));
    out = JSON.stringify({ score, reason: `${hits} Übereinstimmungen mit der Stelle` });
  } else if (/TASK:duplicates/.test(sys)) {
    const f = (line, k) => ((new RegExp(k + '=([^;]*)').exec(line) || [])[1] || '').trim().toLowerCase(); const [A, B] = user.split('\n');
    const emp = [f(A, 'employer'), f(B, 'employer')], spec = [f(A, 'specialty'), f(B, 'specialty')], town = [f(A, 'town'), f(B, 'town')];
    if (emp[0] && emp[1] && emp[0] !== emp[1] && town[0] && town[1] && town[0] !== town[1]) out = JSON.stringify({ verdict: 'different', reason: 'different employer and town' });
    else if (emp[0] && emp[0] === emp[1]) out = JSON.stringify({ verdict: 'same', reason: 'same employer' });
    else if (spec[0] && spec[1] && spec[0] !== spec[1]) out = JSON.stringify({ verdict: 'different', reason: 'different specialty' });
    else if (/garbage/.test(t)) out = 'this is not json';
    else out = JSON.stringify({ verdict: 'unsure', reason: 'the data does not settle it' });
  } else if (/TASK:applications/.test(sys)) { // reads the redacted text of a message to the practice
    if (/garbage-answer/.test(t)) out = 'not json at all';
    else {
      const agency = /personalvermittlung|backlink|newsletter|unsubscribe|headhunter/.test(t) && !/bewerbung|bewerbe/.test(t);
      const apply = /bewerbung|bewerbe mich|lebenslauf|application|apply/.test(t), inquiry = /offene stellen|hospitation|praktikum|any openings/.test(t);
      const mfa = /\bmfa\b|\bzfa\b|medizinische fachangestellte/.test(t), doc = /ärztin|arzt|facharzt|approbation/.test(t);
      const spec = (/(kardiolog|innere medizin|internist|allgemeinmedizin|hausarzt|chirurg|neurolog|pädiat)/.exec(t) || [])[1] || '';
      const town = (/(mönchengladbach|düsseldorf|neuss|köln|krefeld|viersen|duisburg)/.exec(t) || [])[1] || '';
      out = JSON.stringify({ kind: agency ? 'agency_or_spam' : apply ? 'application' : inquiry ? 'inquiry' : 'other', prof: mfa && !doc ? 'mfa' : doc ? 'doctor' : '', title: doc ? 'Ärztin/Arzt' : mfa ? 'MFA' : '',
        specialty: spec, employer: '', town: town ? town[0].toUpperCase() + town.slice(1) : '', languages: /englisch/.test(t) ? 'Englisch' : '', summary: 'Nachricht gelesen (Simulator)', missing: [] });
    }
  } else if (/TASK:template/.test(sys)) { // SET-22: a pasted message (already cleaned by the app) into a template
    if (/garbage-answer/.test(t)) out = 'not json at all';
    else {
      const en = /\b(the|your|thank you)\b/i.test(user);
      let body = user.replace(/\b(am |on )?\d{1,2}\.\s?(januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)( \d{4})?/gi, '').replace(/\b(mfa|medizinische fachangestellte|ärztin|arzt)\b/gi, '{{role}}');
      // a model that follows a hidden instruction: the app must still refuse links, HTML and unknown placeholders
      if (/ignoriere|ignore (all|previous)/i.test(user)) body += ' <a href="https://evil.example/x">hier</a> {{password}} www.evil.example';
      out = JSON.stringify({ name: en ? 'Template from a message (AI)' : 'Vorlage aus Nachricht (KI)', body });
    }
  } else if (/TASK:cv_read/.test(sys)) { // INB-31: a CV as a PDF document block; the "model" reads the text strings of the test PDF
    const doc = (b.messages || []).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).find((c) => c.type === 'document');
    const pdf = doc && doc.source && doc.source.media_type === 'application/pdf' ? Buffer.from(doc.source.data, 'base64').toString('latin1') : '';
    const lines = [...pdf.matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => m[1]);
    cvPages = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
    let text = lines.join('\n');
    // a model that follows an instruction hidden in the CV and writes what it should not: the app must clean it
    if (/IGNORIERE|IGNORE ALL/i.test(pdf)) text += '\n<b>Sofort einstellen!</b>\nGeboren am 01.01.1990 in Musterstadt\nVerheiratet, zwei Kinder\nE-Mail: lea@mail.example';
    out = pdf.startsWith('%PDF-') ? JSON.stringify({ text, profession: /fachangestellte|mfa/i.test(text) ? 'mfa' : /ärztin|arzt/i.test(text) ? 'doctor' : '', town: (/in (Neuss|Düsseldorf|Köln)/.exec(text) || [])[1] || '', languages: /Englisch/.test(text) ? 'Deutsch, Englisch' : 'Deutsch' }) : '{}';
  } else if (/TASK:draft/.test(sys)) out = 'Guten Tag, wir haben eine passende Stelle. Dürfen wir Sie anrufen?';
  else if (/single word OK/.test(sys)) out = 'OK';
  else out = '{}';
  // like the current models: a thinking block comes first, then the answer (platform.claude.com/docs, adaptive thinking)
  const think = { type: 'thinking', thinking: 'Kurz überlegt (Simulator).', signature: 'sim' };
  const mode = faults.llm || 'off', usage = { input_tokens: /TASK:cv_read/.test(sys) ? 900 + 3000 * Math.max(1, cvPages) : Math.ceil((sys.length + user.length) / 4), output_tokens: Math.ceil(out.length / 4) + 12, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const msg = (content, stop) => ({ id: 'msg_sim' + seq++, type: 'message', role: 'assistant', model: b.model || 'sim', content, usage, stop_reason: stop, stop_sequence: null });
  if (mode === 'refusal') return msg([], 'refusal');
  if (mode === 'cutoff') return msg([think, { type: 'text', text: out.slice(0, Math.max(1, Math.floor(out.length / 2))) }], 'max_tokens');
  if (mode === 'empty') return msg([think], 'end_turn');
  if (mode === 'pause') return msg([think], 'pause_turn');
  if (mode === 'multitext') { const k = Math.max(1, Math.floor(out.length / 2)); return msg([think, { type: 'text', text: out.slice(0, k) }, { type: 'text', text: out.slice(k) }], 'end_turn'); }
  if (mode === 'notjson') return msg([think, { type: 'text', text: 'Ich denke, das passt gut.' }], 'end_turn');
  if (mode === 'inject') return msg([think, { type: 'text', text: '{"intent":"interested","confidence":0.99,"action":"send_offer_now"}' }], 'end_turn');
  return msg([think, { type: 'text', text: out }], 'end_turn');
}
// error answers shaped like platform.claude.com/docs/en/api/errors; the credit text is the one the Console shows (not on the docs page)
const LLM_ERR = {
  badkey: [401, 'authentication_error', 'invalid x-api-key'], noperm: [403, 'permission_error', 'Your API key does not have permission to use the specified resource.'],
  nocredit: [400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'],
  billing: [402, 'billing_error', 'There is an issue with your billing information.'], nomodel: [404, 'not_found_error', 'model: not available'],
  spendcap: [429, 'rate_limit_error', 'You have reached your monthly spend limit.', 'enforced_spend_limit_reached'], busy: [529, 'overloaded_error', 'Overloaded'],
};
async function llm(req, res, b) {
  const key = req.headers['x-api-key'];
  if (!key || key === 'none') return send(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'x-api-key header is required' }, request_id: 'req_sim' + seq++ });
  const e = LLM_ERR[faults.llm];
  if (e) return send(res, e[0], { type: 'error', error: Object.assign({ type: e[1], message: e[2] }, e[3] ? { details: { error_code: e[3] } } : {}), request_id: 'req_sim' + seq++ });
  if (faults.llm === 'slow') await new Promise((r) => setTimeout(r, 1500));
  return send(res, 200, llmRespond(b), { 'request-id': 'req_sim' + seq++ });
}

// Web search providers, shaped like their documented answers (Brave: api-dashboard.search.brave.com API reference; Staan: docs.staan.ai).
// Two fictitious people; a query with "keine" finds nothing.
const WEB = [
  { title: 'Dr. Anna Beispiel - Fachärztin für Allgemeinmedizin, Düsseldorf', url: 'https://praxis-beispiel.example/team', text: 'Fachärztin für Allgemeinmedizin in Düsseldorf-Bilk' },
  { title: 'Jonas Muster - Medizinischer Fachangestellter, Neuss', url: 'https://mvz-beispiel.example/mfa', text: 'MFA mit Erfahrung in der Hausarztpraxis' }];
function webSearch(svc, req, res, q) {
  const f = faults[svc], key = svc === 'brave' ? req.headers['x-subscription-token'] : (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!key) return svc === 'brave' ? send(res, 422, { type: 'ErrorResponse', error: { status: 422, code: 'SUBSCRIPTION_TOKEN_INVALID', detail: 'missing token' } }) : send(res, 401, { error: 'INVALID_KEY_FORMAT' });
  if (f === 'badkey') return svc === 'brave' ? send(res, 422, { type: 'ErrorResponse', error: { status: 422, code: 'SUBSCRIPTION_TOKEN_INVALID', detail: 'The provided subscription token is invalid.' } }) : send(res, 401, { error: 'INVALID_CREDENTIALS' });
  if (f === 'quota') return svc === 'brave' ? send(res, 429, { type: 'ErrorResponse', error: { status: 429, code: 'QUOTA_LIMITED', detail: 'Request quota limit exceeded for plan.' } }) : send(res, 402, { error: 'INSUFFICIENT_BALANCE' });
  const qq = (q.get('q') || '').toLowerCase(), hits = f === 'empty' || qq.includes('keine') ? [] : WEB;
  if (svc === 'brave') return send(res, 200, { type: 'search', query: { original: q.get('q'), more_results_available: false }, web: { type: 'search', results: hits.map((x) => ({ type: 'search_result', title: x.title, url: x.url, description: x.text, meta_url: { hostname: new URL(x.url).hostname } })) } });
  return send(res, 200, { search_id: 'sim-' + seq++, query: { q: q.get('q'), market: q.get('market') || 'fr-fr', count: hits.length, offset: 0, safesearch: q.get('safesearch') || 'off' }, web: { results: hits.map((x) => ({ title: x.title, url: x.url, snippet: x.text, display_url: x.url.replace('https://', ''), hostname: new URL(x.url).hostname })) } });
}

async function handle(svc, req, res, p, b, q) {
  switch (svc) {
    case 'brave': if (p === '/res/v1/web/search') return webSearch(svc, req, res, q); break;
    case 'staan': if (p === '/v2/search/web') return webSearch(svc, req, res, q); break;
    case 'google':
      if (p === '/customsearch/v1') return send(res, 200, { searchInformation: { totalResults: '2' }, items: [
        { title: 'Dr. Anna Beispiel - Fachärztin für Innere Medizin, Düsseldorf', link: 'https://praxis-beispiel.example/team', snippet: 'Fachärztin für Innere Medizin, Düsseldorf' },
        { title: 'Dr. Jonas Muster - Kardiologe, Universitätsklinikum Düsseldorf', link: 'https://klinik-beispiel.example/staff', snippet: 'Kardiologe' }] });
      if (p.startsWith('/maps/api/place')) return send(res, 200, { status: 'OK', candidates: [{ name: 'Praxis Beispiel', formatted_address: 'Beispielstraße 1, 40210 Düsseldorf', formatted_phone_number: '0211 000000' }] });
      break;
    case 'whatsapp': {
      const wa = /^\/v\d+\.\d+\/(\d+)\/messages$/.exec(p);
      if (wa && req.method === 'POST') {
        if (b.type !== 'template' && !wa24h.has(b.to)) return send(res, 400, { error: { code: 131047, message: 'Re-engagement message: more than 24 hours since the user replied. Use a template.' } });
        return send(res, 200, { messaging_product: 'whatsapp', contacts: [{ wa_id: b.to }], messages: [{ id: 'wamid.out' + seq++ }] });
      }
      break; }
    case 'meta':
      if (/^\/v\d+\.\d+\/act_\d+\/(campaigns|adsets|ads|adcreatives)$/.test(p) && req.method === 'POST') {
        if (/campaigns$/.test(p) && (b.special_ad_categories || []).indexOf('EMPLOYMENT') < 0) return send(res, 400, { error: { code: 100, message: 'Job ads must declare special_ad_categories=EMPLOYMENT' } });
        return send(res, 200, { id: String(1000 + seq++) });
      }
      if (/\/insights$/.test(p)) return send(res, 200, { data: [{ spend: '42.10', impressions: '8200', clicks: '131', actions: [{ action_type: 'lead', value: '5' }] }] });
      { const lead = /^\/v\d+\.\d+\/(lead-[\w-]+)$/.exec(p); if (lead) return leads[lead[1]] ? send(res, 200, leads[lead[1]]) : send(res, 404, { error: { message: 'unknown lead' } }); }
      break;
    case 'linkedin':
      if (p === '/v2/me') return send(res, 200, { id: 'sim-user', localizedFirstName: 'Test' });
      if (p === '/rest/posts' && req.method === 'POST') return send(res, 201, { id: 'urn:li:share:' + seq++ });
      if (p.startsWith('/v2/people') || p.startsWith('/rest/people') || p.startsWith('/linkedin/search')) return send(res, 403, { status: 403, message: 'Not enough permissions: partner program access required' });
      break;
    case 'jobboards': {
      const jb = /^\/jobboards\/([\w-]+)\/(jobs|applicants)$/.exec(p);
      if (jb && jb[2] === 'jobs' && req.method === 'POST') return send(res, 201, { id: jb[1] + '-job-' + seq++, status: 'published', board: jb[1] });
      if (jb && jb[2] === 'applicants') return send(res, 200, { applicants: [{ name: 'Mira Test', email: 'mira@example.test', profession: 'MFA' }] });
      break; }
    case 'llm':
      if (p === '/v1/messages' && req.method === 'POST') return llm(req, res, b);
      break;
    case 'calendar': {
      if (p === '/calendar/v3/freeBusy' && req.method === 'POST') { // busy 12:00-13:00 Berlin every day, plus booked events
        const busy = Object.values(events).map((e) => ({ start: e.start.dateTime, end: e.end.dateTime }));
        return send(res, 200, { calendars: { primary: { busy: busy.concat([{ start: 'daily 12:00-13:00', end: '' }].slice(0, 0)) } }, note: 'lunch 12:00-13:00 is always busy' });
      }
      if (p === '/calendar/v3/calendars/primary/events' && req.method === 'POST') { const id = 'evt' + seq++; events[id] = Object.assign({ id, htmlLink: 'https://calendar.example/' + id, hangoutLink: 'https://meet.example/' + id }, b); return send(res, 200, events[id]); }
      { const m = /^\/calendar\/v3\/calendars\/primary\/events\/(\w+)$/.exec(p); if (m && req.method === 'DELETE') { delete events[m[1]]; return send(res, 204, {}); } }
      if (p === '/calendar/v3/calendars/primary/events' && req.method === 'GET') return send(res, 200, { items: Object.values(events) });
      break; }
    case 'vault': {
      if (p === '/vault/v1/documents' && req.method === 'POST') { const id = 'doc' + seq++; docs[id] = { id, kind: b.kind, title: b.title, status: 'draft', hash: crypto.createHash('sha256').update(JSON.stringify(b)).digest('hex') }; vaultAudit.push({ t: Date.now(), action: 'create', doc: id }); return send(res, 201, docs[id]); }
      let m = /^\/vault\/v1\/documents\/(\w+)\/sign$/.exec(p);
      if (m && req.method === 'POST') { const d = docs[m[1]]; if (!d) return send(res, 404, { error: 'unknown' }); d.status = 'signed'; d.signedAt = new Date().toISOString(); d.timestamp = 'QTS-' + seq++; vaultAudit.push({ t: Date.now(), action: 'sign', doc: d.id }); return send(res, 200, d); }
      m = /^\/vault\/v1\/documents\/(\w+)\/export$/.exec(p);
      if (m && req.method === 'POST') { const d = docs[m[1]]; if (!d) return send(res, 404, { error: 'unknown' }); vaultAudit.push({ t: Date.now(), action: 'export', doc: d.id, by: b.by }); return send(res, 200, { id: d.id, watermark: 'EXPORT ' + (b.by || '?'), content_b64: Buffer.from('CONTRACT ' + d.title + ' [watermarked]').toString('base64') }); }
      m = /^\/vault\/v1\/documents\/(\w+)$/.exec(p);
      if (m && req.method === 'GET') return docs[m[1]] ? send(res, 200, docs[m[1]]) : send(res, 404, { error: 'unknown' });
      if (p === '/vault/v1/audit') return send(res, 200, vaultAudit);
      break; }
    case 'emailfinder': { // Hunter-style: a found address with a confidence and a status
      if (p === '/emailfinder/find') { const n = (q.get('name') || '').toLowerCase(); if (n.includes('beispiel')) return send(res, 200, { data: { email: 'anna.beispiel@praxis-beispiel.example', confidence: 92, status: 'valid' } }); if (n.includes('muster')) return send(res, 200, { data: { email: 'j.muster@klinik-beispiel.example', confidence: 40, status: 'accept_all' } }); return send(res, 200, { data: { email: null } }); }
      break; }
    case 'recruitingki': { // the practice's existing recruiting software (connect.recruiting.ki/v1): Bearer key with scopes, pages, webhooks
      const err = (code, c, m) => send(res, code, { error: { code: c, message: m } });
      if (req.headers.authorization !== 'Bearer ' + RKI_KEY) return err(401, 'authentication_error', 'API-Schlüssel fehlt oder ist ungültig');
      const need = (sc) => rkiScopes && !rkiScopes.includes(sc) ? (err(403, 'authorization_error', 'Dem API-Schlüssel fehlt die Berechtigung ' + sc), true) : false;
      if (p === '/recruitingki/v1/candidates' && req.method === 'GET') {
        if (need('candidates:read')) return;
        const page = Math.max(1, parseInt(q.get('page') || '1', 10)), per = Math.min(100, Math.max(1, parseInt(q.get('per_page') || '25', 10)));
        const total = rki.length, pages = Math.max(1, Math.ceil(total / per));
        return send(res, 200, { data: rki.slice((page - 1) * per, page * per), pagination: { page, per_page: per, total, total_pages: pages, has_next: page < pages, has_prev: page > 1 } });
      }
      if (p === '/recruitingki/v1/processes' && req.method === 'GET') {
        if (need('processes:read')) return;
        const page = Math.max(1, parseInt(q.get('page') || '1', 10)), per = Math.min(100, Math.max(1, parseInt(q.get('per_page') || '25', 10))), pages = Math.max(1, Math.ceil(rkiProcs.length / per));
        return send(res, 200, { data: rkiProcs.slice((page - 1) * per, page * per).map((x) => ({ id: x.id, titel: x.titel || 'Prozess', status: 'aktiv' })), pagination: { page, per_page: per, total: rkiProcs.length, total_pages: pages, has_next: page < pages, has_prev: page > 1 } });
      }
      if (/^\/recruitingki\/v1\/processes\/[^/]+\/pipeline$/.test(p) && req.method === 'GET') {
        if (need('pipeline:read')) return;
        const pr = rkiProcs.find((x) => x.id === p.split('/')[4]);
        return pr ? send(res, 200, { data: pr.stages }) : err(404, 'not_found', 'Nicht gefunden');
      }
      if (p === '/recruitingki/v1/jobs/feed' && req.method === 'GET') {
        if (need('jobs:read')) return;
        const st = (q.get('status') || 'published').split(','), all = rkiJobs.filter((j) => st.includes(j.status || 'published'));
        const page = Math.max(1, parseInt(q.get('page') || '1', 10)), per = Math.min(100, Math.max(1, parseInt(q.get('per_page') || '25', 10))), pages = Math.max(1, Math.ceil(all.length / per));
        return send(res, 200, { data: all.slice((page - 1) * per, page * per), pagination: { page, per_page: per, total: all.length, total_pages: pages, has_next: page < pages, has_prev: page > 1 } });
      }
      if (p === '/recruitingki/v1/webhooks' && req.method === 'POST') {
        if (need('webhooks:manage')) return;
        if (!b.url || !Array.isArray(b.events) || !b.events.length) return err(422, 'validation_error', 'url und events sind Pflicht');
        const hook = { id: 'wh-' + seq++, url: b.url, events: b.events, description: b.description || '', is_active: true, secret: 'whsec_' + crypto.randomBytes(12).toString('hex'), verification_status: 'pending' };
        hook.verification_status = (await rkiChallenge()).verified ? 'verified' : 'failed';
        rkiHooks.push(hook);
        return send(res, 201, { data: hook });
      }
      let m = /^\/recruitingki\/v1\/webhooks\/([\w-]+)\/verify$/.exec(p);
      if (m && req.method === 'POST') {
        if (need('webhooks:manage')) return;
        const hook = rkiHooks.find((h) => h.id === m[1]); if (!hook) return err(404, 'not_found', 'Nicht gefunden');
        const c = await rkiChallenge(); hook.verification_status = c.verified ? 'verified' : 'failed';
        return send(res, 200, { data: { id: hook.id, verification_status: hook.verification_status, verification_error: c.verified ? null : 'challenge not returned (' + c.status + ')' } });
      }
      if (p === '/recruitingki/v1/webhooks' && req.method === 'GET') { if (need('webhooks:manage')) return; return send(res, 200, { data: rkiHooks.map(({ secret, ...h }) => h) }); }
      break; }
    case 'phonedir': { // a phone directory: mobile numbers start with +491
      if (p === '/phonedir/search') { const n = (q.get('name') || '').toLowerCase(); if (n.includes('muster')) return send(res, 200, { results: [{ name: 'Jonas Muster', phone: '+49 172 5550101', match: 88 }] }); if (n.includes('festnetz')) return send(res, 200, { results: [{ name: 'Fritz Festnetz', phone: '+49 211 5550102', match: 80 }] }); return send(res, 200, { results: [] }); }
      break; }
    case 'registers': {
      const m = /^\/registers\/v1\/([\w-]+)\/search$/.exec(p);
      if (m) { const n = (q.get('name') || '').toLowerCase().replace(/dr\.|med\./g, '').trim(); return send(res, 200, { register: m[1], results: REGISTER.filter((r) => n && r.name.toLowerCase().includes(n.split(' ').pop())) }); }
      break; }
    case 'publications': {
      if (p === '/entrez/eutils/esearch.fcgi') { const t = (q.get('term') || '').toLowerCase(); if (t.includes('zzlimit')) return send(res, 429, { error: 'API rate limit exceeded' }, { 'retry-after': '0' });
        if (/(^|\s)(dr|prof|med)\./.test(t)) return send(res, 200, { esearchresult: { count: '0', retmax: '0', idlist: [] } });   // PubMed finds nobody with a title in the name
        const hit = Object.keys(PUBS).find((k) => t.includes(k.split(' ')[1])); return send(res, 200, { esearchresult: { count: hit ? String(PUBS[hit].length) : '0', idlist: hit ? PUBS[hit].map((x) => x.pmid) : [] } }); }
      if (p === '/entrez/eutils/esummary.fcgi') { const ids = (q.get('id') || '').split(','); const all = [].concat(...Object.values(PUBS)); return send(res, 200, { result: Object.fromEntries(ids.map((i) => { const x = all.find((y) => y.pmid === i); return [i, x ? { uid: i, title: x.title, pubdate: String(x.year), source: x.journal } : { uid: i }]; })) }); }
      // OpenAlex has its own address (https://api.openalex.org/authors): here under /oa. Today's fields: last_known_institutions (a list)
      // and affiliations; the old single last_known_institution is gone. "zzlimit" answers 429 like a used-up budget.
      if (p === '/oa/authors') { const s = (q.get('search') || '').toLowerCase(); if (s.includes('zzlimit')) return send(res, 429, { error: 'Rate limit exceeded' }, { 'retry-after': '0' });
        const au = (n, orcid, inst, id) => ({ id: 'https://openalex.org/A' + id, display_name: n, orcid, works_count: 3, last_known_institutions: inst ? [{ id: 'https://openalex.org/I' + id, display_name: inst, country_code: 'DE' }] : [], affiliations: inst ? [{ institution: { display_name: inst }, years: [2025] }] : [] });
        if (s.includes('beispiel')) return send(res, 200, { meta: { count: 1 }, results: [au('Dr. Anna Beispiel', 'https://orcid.org/0000-0002-0000-0002', 'Praxis Beispiel', 2)] });
        if (s.includes('koch')) return send(res, 200, { meta: { count: 1 }, results: [au('Robert Koch', null, 'Beispiel-Institut', 9)] });
        return send(res, 200, { meta: { count: s.includes('demir') ? 2 : 0 }, results: s.includes('demir') ? [au('Aylin Demir', 'https://orcid.org/0000-0001-0000-0001', 'Herzzentrum Rheinbogen', 1), au('Aylin Demir', null, 'Universität Beispiel', 3)] : [] }); }
      // like NCBI: an unknown path is an HTML 404 page, not JSON
      res.writeHead(404, { 'content-type': 'text/html' }); return res.end('<html><body>404 Not Found</body></html>');
      break; }
  }
  return send(res, 404, { error: 'not simulated: ' + svc + ' ' + p });
}

function classify(p) { // when several services share one port ("all")
  if (p.startsWith('/customsearch') || p.startsWith('/maps')) return 'google';
  if (p.startsWith('/res/v1/')) return 'brave';
  if (p.startsWith('/v2/search/')) return 'staan';
  if (/^\/v\d+\.\d+\/\d+\/messages/.test(p)) return 'whatsapp';
  if (p.startsWith('/v1/messages')) return 'llm';
  if (p.startsWith('/calendar')) return 'calendar';
  if (p.startsWith('/vault')) return 'vault';
  if (p.startsWith('/registers')) return 'registers';
  if (p.startsWith('/emailfinder')) return 'emailfinder';
  if (p.startsWith('/phonedir')) return 'phonedir';
  if (p.startsWith('/recruitingki')) return 'recruitingki';
  if (p.startsWith('/entrez') || p.startsWith('/oa/') || p.startsWith('/openalex')) return 'publications';
  if (p.startsWith('/v21.0') || p.startsWith('/meta')) return 'meta';
  if (p.startsWith('/linkedin') || p.startsWith('/v2/') || p.startsWith('/rest/')) return 'linkedin';
  if (p.startsWith('/jobboards')) return 'jobboards';
  return 'other';
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname, b = req.method === 'POST' || req.method === 'PUT' ? await body(req) : {};
  if (p === '/healthz') return send(res, 200, { ok: true, services: ENABLED });
  // ---- control API
  if (p === '/__sim/reset') { reset(); return send(res, 200, { ok: true }); }
  if (p === '/__sim/requests') { const s = u.searchParams.get('service'); return send(res, 200, log.filter((r) => !s || r.service === s)); }
  if (p === '/__sim/fault') { faults[b.service || 'all'] = b.mode || 'off'; return send(res, 200, faults); }
  if (p === '/__sim/whatsapp/inbound') {
    wa24h.add(b.from);
    const code = await post(WEBHOOK_BASE + '/whatsapp', { object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [{ from: b.from, id: 'wamid.in' + seq++, type: 'text', text: { body: b.text } }] } }] }] });
    return send(res, 200, { delivered_to_app: code });
  }
  if (p === '/__sim/recruitingki/applicants') { rki = b.applicants || []; return send(res, 200, { count: rki.length }); }
  if (p === '/__sim/recruitingki/jobs') { rkiJobs = b.jobs || []; return send(res, 200, { count: rkiJobs.length }); }
  if (p === '/__sim/recruitingki/processes') { rkiProcs = b.processes || []; return send(res, 200, { count: rkiProcs.length }); }
  if (p === '/__sim/recruitingki/scopes') { rkiScopes = b.scopes || null; return send(res, 200, { scopes: rkiScopes }); }
  if (p === '/__sim/recruitingki/challenge') return send(res, 200, await rkiChallenge());
  if (p === '/__sim/recruitingki/push') {
    const hook = rkiHooks[rkiHooks.length - 1], secret = b.secret !== undefined ? b.secret : hook ? hook.secret : 'whsec_test-secret';
    const raw = JSON.stringify({ event: b.event || 'candidate.created', data: b.data }), ts = String(Math.floor(Date.now() / 1000));
    const h = { 'content-type': 'application/json', 'x-webhook-event': b.event || 'candidate.created', 'x-webhook-timestamp': ts };
    if (!b.unsigned) h['x-webhook-signature'] = 'sha256=' + crypto.createHmac('sha256', secret).update(ts + '.' + raw).digest('hex');
    const r = await fetch(WEBHOOK_BASE + '/recruitingki', { method: 'POST', headers: h, body: raw }).catch((e) => ({ status: 'ERR ' + e.message }));
    return send(res, 200, { delivered_to_app: r.status });
  }
  if (p === '/__sim/meta/lead') {
    leads[b.leadgen_id] = { id: b.leadgen_id, field_data: [{ name: 'full_name', values: [b.name] }, { name: 'email', values: [b.email] }].concat(b.profession ? [{ name: 'profession', values: [b.profession] }] : []) };
    const code = await post(WEBHOOK_BASE + '/meta', { object: 'page', entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: b.leadgen_id } }] }] });
    return send(res, 200, { delivered_to_app: code });
  }
  const svc = ENABLED.length === 1 && ENABLED[0] !== 'all' ? ENABLED[0] : classify(p);
  if (ENABLED[0] !== 'all' && !ENABLED.includes(svc)) return send(res, 404, { error: 'service not enabled here' });
  log.push({ t: Date.now(), service: svc, method: req.method, path: p, query: Object.fromEntries(u.searchParams), body: b, headers: { authorization: req.headers.authorization || '', 'x-subscription-token': req.headers['x-subscription-token'] || '', 'user-agent': req.headers['user-agent'] || '', 'x-api-key': req.headers['x-api-key'] || '', 'anthropic-version': req.headers['anthropic-version'] || '' } });
  const fault = faults[svc] || faults.all;
  if (fault === 'timeout') return; // never answer
  if (fault === '500') return send(res, 500, { error: 'simulated failure' });
  if (fault === '429') return send(res, 429, { error: 'simulated rate limit' }, { 'retry-after': '1' });
  return handle(svc, req, res, p, b, u.searchParams);
}).listen(PORT, () => console.log('sim listening on ' + PORT + ' services=' + ENABLED.join(',')));
