/* Recruiting engine mock: logic. No server. State lives in RM.S and is saved to localStorage. */
(function () {
var KEY = 'rm.state.v1';
RM.S = null;
RM.toast = function () {};
RM.rerender = function () {};
RM.tmp = { ext: null, lookup: null };

/* ---------- persistence ---------- */
RM.migrate = function (s) {
  var f = RM.seed();
  function fill(a, b) { for (var k in b) { if (a[k] === undefined) a[k] = JSON.parse(JSON.stringify(b[k])); else if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') fill(a[k], b[k]); } }
  fill(s.settings = s.settings || {}, f.settings); fill(s.ui = s.ui || {}, f.ui);
  ['theme', 'lang', 'view'].forEach(function (k) { if (s[k] === undefined) s[k] = f[k]; });
  f.roles.forEach(function (r) { var o = s.roles.filter(function (x) { return x.id === r.id; })[0]; if (!o) s.roles.push(r); else fill(o, {radius:r.radius, noOwn:r.noOwn}); });
  f.cands.forEach(function (c) { if (!s.cands.some(function (x) { return x.id === c.id; })) s.cands.push(c); });
  var oldH = {'Teilzeit oder Vollzeit':RM.HOURS[1], 'Vollzeit':RM.HOURS[0]}; s.roles.forEach(function (r) { if (oldH[r.hours]) r.hours = oldH[r.hours]; });
  if (!s.aiLog) s.aiLog = f.aiLog;
  if (!s.vault) s.vault = f.vault;
  if (!s.saved) s.saved = f.saved;
  if (!s.apps) s.apps = f.apps;
  if (!s.ui.srcInit) { s.ui.scope = 'all'; s.ui.scopeIds = []; s.ui.srcInit = true; }
  s.cands.forEach(function (c) { if (c.own === undefined) c.own = null; if (c.elig === undefined) c.elig = null; });
  return s;
};
RM.load = function () {
  try { var raw = localStorage.getItem(KEY); if (raw) { var s = JSON.parse(raw); if (s && s.v === 1) { RM.S = RM.migrate(s); RM.fillApps(); return; } } } catch (e) {}
  RM.S = RM.seed(); RM.fillApps();
};
RM.save = function () { try { localStorage.setItem(KEY, JSON.stringify(RM.S)); } catch (e) {} };
RM.reset = function () { RM.blocked = {}; var lang = RM.S.lang, theme = RM.S.theme; RM.S = RM.seed(); RM.S.lang = lang; RM.S.theme = theme; RM.fillApps(); RM.tmp = {ext:null, lookup:null}; RM.save(); };
RM.exportJSON = function () { return JSON.stringify(RM.S, null, 1); };
RM.importJSON = function (txt) { var s = JSON.parse(txt); if (!s || s.v !== 1 || !s.cands) throw new Error('format'); RM.S = s; RM.fillApps(); RM.save(); };

/* ---------- helpers ---------- */
RM.L = function (de, en) { return RM.S.lang === 'de' ? de : en; };
RM.T = function (a) { return RM.S.lang === 'de' ? a[0] : a[1]; };
RM.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
RM.now = function () { return new Date(Date.now() + RM.S.offsetDays * 864e5); };
RM.iso = function (d) { var p = function (x) { return String(x).padStart(2, '0'); }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
RM.isBiz = function (d) { var w = d.getDay(); return w !== 0 && w !== 6 && RM.HOLIDAYS.indexOf(RM.iso(d)) < 0; };
RM.addBiz = function (d, n) { var x = new Date(d.getTime()); while (n > 0) { x = new Date(x.getTime() + 864e5); if (RM.isBiz(x)) n--; } return x; };
RM.fmtD = function (d) { d = typeof d === 'string' ? new Date(d) : d; return d.toLocaleDateString(RM.S.lang === 'de' ? 'de-DE' : 'en-GB', {day:'2-digit',month:'2-digit',year:'numeric'}); };
RM.fmtDT = function (d) { d = typeof d === 'string' ? new Date(d) : d; return RM.fmtD(d) + ' ' + d.toLocaleTimeString(RM.S.lang === 'de' ? 'de-DE' : 'en-GB', {hour:'2-digit',minute:'2-digit'}); };
RM.eur = function (n) { return (n || 0).toLocaleString(RM.S.lang === 'de' ? 'de-DE' : 'en-GB', {style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:3}); };
RM.uid = function (p) { return p + Math.random().toString(36).slice(2, 8); };
RM.fold = function (s) { return String(s || '').toLowerCase().replace(/ß/g, 'ss').replace(/[äàá]/g, 'a').replace(/[öòó]/g, 'o').replace(/[üùú]/g, 'u').replace(/[éèê]/g, 'e').replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u'); };
RM.cand = function (id) { return RM.S.cands.filter(function (c) { return c.id === id; })[0]; };
RM.rf = function (r, f) {
  if (!r) return '';
  if (RM.S && RM.S.lang === 'en' && RM.ROLE_EN[r.id] && RM.ROLE_EN[r.id][f] !== undefined) {
    var de = RM.seedRoles().filter(function (x) { return x.id === r.id; })[0];
    if (de && JSON.stringify(de[f]) === JSON.stringify(r[f])) return RM.ROLE_EN[r.id][f];
  }
  return typeof r[f] === 'string' ? RM.tx(r[f]) : r[f];
};
RM.role = function (id) { return RM.S.roles.filter(function (r) { return r.id === id; })[0]; };
RM.stateLbl = function (st) { return RM.T(RM.STATE_LBL[st] || [st, st]); };
RM.log = function (de, en) { RM.S.log.unshift({t:RM.now().toISOString(), de:de, en:en}); RM.S.log = RM.S.log.slice(0, 120); };
RM.srcName = function (id) {
  var a = RM.REGISTERS.filter(function (x) { return x.id === id; })[0]; if (a) return RM.T(a.n);
  var b = RM.PUBS.filter(function (x) { return x.id === id; })[0]; if (b) return b.n;
  var c = RM.NETS.filter(function (x) { return x.id === id; })[0]; if (c) return RM.T(c.n);
  return id;
};
RM.hl = function (text, terms) {
  var t = RM.esc(RM.tx(text)); if (!terms || !terms.length) return t;
  terms.forEach(function (w) { if (w.length < 2) return; var re = new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'); t = t.replace(re, '<mark>$1</mark>'); });
  return t;
};

/* ---------- names, query parsing, pool search ---------- */
var TITLES = ['dr', 'med', 'prof', 'dipl', 'dres', 'pd'];
RM.normName = function (n) { return RM.fold(n).replace(/[^a-z\s-]/g, ' ').replace(/-/g, ' ').split(/\s+/).filter(function (t) { return t && TITLES.indexOf(t) < 0; }); };
RM.specKey = function (spec) {
  var f = RM.fold(spec), best = null;
  RM.SPECS.forEach(function (g) { g.w.forEach(function (w) { if (f.indexOf(RM.fold(w)) >= 0) best = best || g.k; }); });
  return best;
};
var STOP = ['umkreis','km','eigene','eigenen','eigener','keine','ohne','kein','praxis','own','practice','within','around','um','oder','or','wohnen','wohnt','live','living','radius','innerhalb','without','no','who','die','that','have','haben','und','in','mit','und','fur','erfahrung','suche','finde','such','the','and','with','experience','find','looking','for','nach','von','der','die','das','im','a','an','of'];
RM.parseQuery = function (text) {
  var f = RM.fold(text), out = {prof:null, spec:null, specs:[], city:null, radius:null, own:null, terms:[], chips:[]};
  var toks = f.split(/[^a-z0-9]+/).filter(Boolean), used = {};
  RM.PROFS.mfa.concat(['mfas']).forEach(function (w) { if (toks.indexOf(RM.fold(w)) >= 0 || f.indexOf('medizinische fachangestellte') >= 0 || f.indexOf('medical assistant') >= 0) out.prof = 'mfa'; });
  if (!out.prof) RM.PROFS.doctor.forEach(function (w) { if (toks.indexOf(RM.fold(w)) >= 0) out.prof = 'doctor'; });
  if (!out.prof && toks.some(function (t) { return /^(fach|haus)?(arzt|aerzt)|^arztin/.test(t); })) out.prof = 'doctor';
  RM.SPECS.forEach(function (g) { g.w.forEach(function (w) { var fw = RM.fold(w); if (out.specs.indexOf(g.k) < 0 && (toks.indexOf(fw) >= 0 || (fw.indexOf(' ') > 0 && f.indexOf(fw) >= 0))) { out.spec = out.spec || g.k; out.specs.push(g.k); fw.split(' ').forEach(function (p) { used[p] = 1; }); } }); });
  RM.CITIES.forEach(function (c) { var fc = RM.fold(c); if (!out.city && toks.indexOf(fc) >= 0) { out.city = fc; used[fc] = 1; } });
  var rm = f.match(/(\d+)\s*km/); if (rm) out.radius = +rm[1];
  if (/(keine|ohne|kein)\s+(eigene[nr]?\s+)?(arzt)?praxis|no own practice|without (an )?own practice|not self.employed|nicht niedergelassen/.test(f)) out.own = false;
  else if (/eigene[nr]?\s+(arzt)?praxis|own practice/.test(f)) out.own = true;
  var skip = {}; RM.PROFS.mfa.concat(RM.PROFS.doctor).forEach(function (w) { RM.fold(w).split(' ').forEach(function (x) { if (RM.fold(w).indexOf(' ') > 0) skip[x] = 1; }); skip[RM.fold(w)] = 1; });
  toks.forEach(function (t) { if (t.length > 2 && STOP.indexOf(t) < 0 && !used[t] && !skip[t] && !/^\d+(km)?$/.test(t) && !/^(fach|haus)?(arzt|aerzt)|^arztin/.test(t)) out.terms.push(t); });
  if (out.prof) out.chips.push({k:'prof', label:out.prof === 'mfa' ? 'MFA' : RM.L('Arzt/Ärztin', 'Doctor')});
  if (out.spec) out.chips.push({k:'spec', label:RM.SPECS.filter(function (g) { return g.k === out.spec; })[0].w[0]});
  if (out.spec) { out.chips = out.chips.filter(function (c) { return c.k !== 'spec'; }); out.chips.push({k:'spec', label:out.specs.map(function (k) { var w = RM.SPECS.filter(function (g) { return g.k === k; })[0].w[0]; return w.charAt(0).toUpperCase() + w.slice(1); }).join(' / ')}); }
  if (out.city) { var cn = RM.CITIES.filter(function (c) { return RM.fold(c) === out.city; })[0] || out.city; out.chips.push({k:'city', label:(out.radius ? RM.L('Umkreis ', 'Within ') + out.radius + ' km ' + RM.L('um ', 'of ') : '') + cn.charAt(0).toUpperCase() + cn.slice(1)}); }
  if (out.own === false) out.chips.push({k:'own', label:RM.L('keine eigene Praxis', 'no own practice')});
  if (out.own === true) out.chips.push({k:'own', label:RM.L('eigene Praxis', 'own practice')});
  out.terms.forEach(function (t) { out.chips.push({k:'term', v:t, label:'„' + t + '“'}); });
  return out;
};
RM.hay = function (c) {
  var rp = RM.S.replies.filter(function (r) { return r.cand === c.id; }).map(function (r) { return r.text; }).join(' ');
  return RM.fold([c.name, c.spec, RM.DICT[c.spec] || '', c.employer, c.city, c.reason, RM.DICT[c.reason] || '', c.notes, c.langs, c.pubs.map(function (p) { return p.t; }).join(' '), RM.stateLbl(c.state), rp].join(' '));
};
RM.geoKm = function (a, b) {
  var A = RM.GEO[geoKey(a)], B = RM.GEO[geoKey(b)];
  if (!A || !B) return null;
  var r = Math.PI / 180, dl = (B[1] - A[1]) * r, dp = (B[0] - A[0]) * r, x = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(A[0] * r) * Math.cos(B[0] * r) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
};
function geoKey(n) { var f = RM.fold(n || ''); for (var k in RM.GEO) if (RM.fold(k) === f) return k; return null; }
RM.inRadius = function (city, center, km) { var d = RM.geoKm(center, city); return d !== null && d <= km; };
RM.matchItem = function (c, p) {
  if (p.prof && c.prof !== p.prof) return null;
  if (p.specs && p.specs.length > 1 && p.specs.indexOf(RM.specKey(c.spec)) < 0) return null;
  if (!(p.specs && p.specs.length > 1) && p.spec && RM.specKey(c.spec) !== p.spec && !(p.spec === 'kardio' && RM.fold(c.spec + ' ' + c.reason).indexOf('kardio') >= 0)) return null;
  if (p.city && p.radius) { if (!RM.inRadius(c.city, p.city, p.radius)) return null; }
  else if (p.city && RM.fold(c.city) !== p.city) return null;
  if (p.own !== null && p.own !== undefined && c.prof === 'doctor' && c.own !== null && c.own !== undefined && c.own !== p.own) return null;
  var h = RM.hay(c), hits = 0;
  for (var i = 0; i < p.terms.length; i++) { if (h.indexOf(p.terms[i]) < 0) return null; hits++; }
  return hits;
};
RM.poolSearch = function (text, parsed) {
  var p = parsed || RM.parseQuery(text), out = [];
  RM.S.cands.forEach(function (c) { var h = RM.matchItem(c, p); if (h !== null) out.push({c:c, hits:h}); });
  return {parsed:p, list:out.map(function (x) { return x.c; })};
};
RM.filterSort = function (list) {
  var f = RM.S.ui.filters || {}, out = list.filter(function (c) {
    if (f.role && c.roles.indexOf(f.role) < 0) return false;
    if (f.state && c.state !== f.state) return false;
    if (f.source && c.src.indexOf(f.source) < 0) return false;
    if (f.reg && !c.regs.some(function (r) { return r.id === f.reg && r.st === 'found'; })) return false;
    if (f.ver === 'yes' && !(c.ev || c.pv)) return false;
    if (f.ver === 'no' && (c.ev || c.pv)) return false;
    if (f.city && RM.fold(c.city) !== RM.fold(f.city)) return false;
    if (f.radius && !RM.inRadius(c.city, f.center || 'Mönchengladbach', +f.radius)) return false;
    if (f.own === 'no' && c.own !== false) return false;
    if (f.own === 'yes' && c.own !== true) return false;
    if (f.own === 'unknown' && c.prof === 'doctor' && c.own !== null && c.own !== undefined) return false;
    if (f.minScore && c.score < +f.minScore) return false;
    return true;
  });
  var s = RM.S.ui.sort, key = {name:function (c) { return RM.fold(c.name).replace(/^(dr|med)\s+/, ''); },
    role:function (c) { return c.roles[0] || 'z'; }, pub:function (c) { return -Math.max.apply(null, [0].concat(c.pubs.map(function (p) { return p.y; }))); },
    contact:function (c) { return -c.acc; }, score:function (c) { return -c.score; }}[s] || function () { return 0; };
  out.sort(function (a, b) { var x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : 0; });
  return out;
};

/* ---------- AI accuracy: what a person did with each AI suggestion ---------- */
RM.AI_KINDS = {draft:['E-Mail-Entwurf', 'Email draft'], candidate:['Kandidat annehmen oder ablehnen', 'Accept or reject candidate'], reply:['Einordnung der Antwort', 'Reply classification'], application:['Lesen einer Bewerbung', 'Reading an application']};
RM.editMag = function (a, b) {
  var x = String(a || '').split(/\s+/).filter(Boolean), y = String(b || '').split(/\s+/).filter(Boolean);
  if (!x.length || !y.length) return x.join(' ') === y.join(' ') ? 'same' : 'major';
  var m = [], i, j; for (i = 0; i <= x.length; i++) { m[i] = []; for (j = 0; j <= y.length; j++) m[i][j] = 0; }
  for (i = 1; i <= x.length; i++) for (j = 1; j <= y.length; j++) m[i][j] = x[i - 1] === y[j - 1] ? m[i - 1][j - 1] + 1 : Math.max(m[i - 1][j], m[i][j - 1]);
  var ch = 1 - m[x.length][y.length] / Math.max(x.length, y.length);
  return ch === 0 ? 'same' : ch < 0.2 ? 'minor' : 'major';
};
RM.aiOut = function (kind, out, detail) { var S = RM.S; S.aiLog = S.aiLog || []; S.aiLog.unshift({t:RM.now().toISOString(), kind:kind, out:out, detail:detail || '', sample:false, model:S.settings.aiModel}); };
RM.aiByModel = function () { var m = {}; (RM.S.aiLog || []).forEach(function (e) { var k = e.model || 'claude-sonnet-5-5'; m[k] = m[k] || {n:0, ok:0, same:0}; m[k].n++; if (e.out === 'same' || e.out === 'minor') m[k].ok++; if (e.out === 'same') m[k].same++; }); return m; };
RM.aiModelName = function (id) { var n = id; RM.AI_PROVIDERS.forEach(function (p) { p.models.forEach(function (m) { if (m[0] === id) n = m[1]; }); }); return n; };
RM.aiCandidate = function (c, newState) {
  if (c.state !== 'matched' && c.state !== 'found') return;
  var rec = c.score >= 80;
  if (newState === 'approved') RM.aiOut('candidate', rec ? 'same' : 'major', c.name);
  if (newState === 'rejected') RM.aiOut('candidate', rec ? 'rejected' : 'same', c.name);
};
RM.aiAccuracy = function () {
  var out = {}; Object.keys(RM.AI_KINDS).forEach(function (k) { out[k] = {same:0, minor:0, major:0, rejected:0, n:0, live:0}; });
  (RM.S.aiLog || []).forEach(function (e) { var o = out[e.kind]; if (!o) return; o[e.out]++; o.n++; if (!e.sample) o.live++; });
  return out;
};

/* ---------- eligibility, permits, salary reference ---------- */
RM.eligOf = function (c) {
  c.elig = c.elig || {}; var pay = RM.S.settings.payer, list = [];
  RM.ELIG.forEach(function (it) {
    if (it.who === 'doctor' && c.prof !== 'doctor') return;
    if (!c.elig[it.k]) {
      var st = 'open';
      if (it.k === 'permit') st = 'na';
      if (it.k === 'kv') st = pay === 'statutory' ? 'open' : 'na';
      if (it.k === 'sidejob') st = (c.own === false && /klinik|mvz/i.test(c.employer || '')) ? 'open' : 'na';
      if (it.k === 'clearance') st = 'na';
      c.elig[it.k] = {st:st, date:null};
    }
    list.push({it:it, v:c.elig[it.k]});
  });
  return list;
};
RM.eligSummary = function (c) { var l = RM.eligOf(c).filter(function (x) { return x.v.st !== 'na'; }); return {done:l.filter(function (x) { return x.v.st === 'received'; }).length, total:l.length}; };
RM.criticalOpen = function (c) { return RM.eligOf(c).filter(function (x) { return x.it.crit && x.v.st !== 'received' && x.v.st !== 'na'; }); };
RM.earliestStart = function (c) {
  var lead = RM.S.settings.lead, now = RM.now(), best = null, why = [];
  RM.eligOf(c).forEach(function (x) {
    if (!x.it.lead || x.v.st === 'received' || x.v.st === 'na') return;
    var base = x.v.st === 'requested' && x.v.date ? new Date(x.v.date) : now, d = new Date(base.getTime() + (lead[x.it.lead] || 6) * 7 * 864e5);
    why.push({k:x.it.k, d:d}); if (!best || d > best) best = d;
  });
  return {date:best, why:why};
};
RM.euro = function (str) { var m = String(str || '').replace(/\./g, '').match(/\d{4,6}/); return m ? +m[0] : null; };
RM.salaryNote = function (prof, str) {
  var ref = RM.S.settings.salaryRef[prof === 'mfa' ? 'mfa' : 'doctor'], v = RM.euro(str), low = v !== null && v < ref[0];
  return {ref:ref, low:low, v:v};
};

/* ---------- metering and budgets ---------- */
RM.spend = function (int) { var t = 0; RM.S.usage.forEach(function (u) { if (!int || u.int === int) t += u.cost; }); return t; };
RM.pct = function (int) { var b = int ? RM.S.settings.budgets[int] : RM.S.settings.budgets._total; return b ? RM.spend(int) / b * 100 : 0; };
RM.blocked = {};
RM.meter = function (int, op, outc, candId, roleId, units) {
  var d = RM.INT[int]; if (!d) return null;
  if (RM.blocked[int]) { RM.log('Aufruf ' + int + ' gestoppt: Budget erreicht, Freigabe nötig.', 'Call to ' + int + ' stopped: budget reached, approval needed.'); return null; }
  var pr = d[4], n = units || 1, cost = (outc === 'miss' && !d[5]) ? 0 : pr * n;
  var u = {id:RM.uid('u'), t:RM.now().toISOString(), int:int, op:op, units:n, price:pr, cost:cost, out:outc, role:roleId || null, cand:candId || null};
  RM.S.usage.unshift(u);
  RM.checkBudget(int);
  return u;
};
RM.checkBudget = function (int) {
  var S = RM.S, b = S.settings.budgets[int]; if (!b) return;
  S.budgetFlag = S.budgetFlag || {};
  var p = RM.pct(int), fl = S.budgetFlag[int] || 0, nm = RM.T(RM.INT[int]);
  if (p >= 100 && fl < 100) { S.budgetFlag[int] = 100; RM.blocked[int] = true; RM.alert('bad', 'Budget erreicht: ' + nm + '. Quelle gestoppt, bitte freigeben.', 'Budget reached: ' + nm + '. Source stopped, please approve.', null, 'usage'); }
  else if (p >= 80 && fl < 80) { S.budgetFlag[int] = 80; RM.alert('warn', '80 % des Budgets verbraucht: ' + nm + '.', '80 % of the budget used: ' + nm + '.', null, 'usage'); }
};
RM.approveBudget = function (int) { var S = RM.S; S.settings.budgets[int] = Math.round(S.settings.budgets[int] * 1.5 * 100) / 100; RM.blocked[int] = false; S.budgetFlag[int] = 80; RM.log('Budget für ' + int + ' um 50 % erhöht und freigegeben (durch Person).', 'Budget for ' + int + ' raised by 50 % and approved (by a person).'); RM.save(); };
RM.bumpTo = function (int, pct) {
  var d = RM.INT[int], b = RM.S.settings.budgets[int], guard = 0;
  while (RM.pct(int) < pct && guard++ < 400) { RM.S.usage.unshift({id:RM.uid('u'), t:RM.now().toISOString(), int:int, op:'find_email', units:1, price:d[4], cost:d[4], out:'hit', role:'r1', cand:null}); }
  RM.S.budgetFlag = RM.S.budgetFlag || {}; RM.checkBudget(int);
};
RM.alert = function (tone, de, en, cand, view, key) {
  var S = RM.S; if (key && S.alerts.some(function (a) { return a.key === key; })) return;
  var a = {id:RM.uid('a'), t:RM.now().toISOString(), tone:tone, de:de, en:en, cand:cand || null, view:view || null, read:false, key:key || null};
  S.alerts.unshift(a); S.alerts = S.alerts.slice(0, 80); RM.toast(tone, RM.L(de, en), a);
};

/* ---------- external search (simulated sources) ---------- */
RM.srcIds = function () {
  var s = RM.S.settings, ids = [];
  s.regs.forEach(function (r) { if (r.on) ids.push(r.id); });
  s.pubs.forEach(function (r) { if (r.on && (r.id === 'pubmed' || r.id === 'openalex')) ids.push(r.id); });
  s.nets.forEach(function (r) { if (r.on) ids.push(r.id); });
  return ids;
};
RM.supports = function (id, p) {
  if (/^reg_|^pubmed$|^openalex$|^board_a$/.test(id)) return p.prof !== 'mfa';
  if (id === 'board_mfa') return p.prof !== 'doctor';
  return true;
};
RM.cost = function (ids) { var t = 0.004; ids.forEach(function (id) { if (RM.INT[id]) t += RM.INT[id][4]; }); return t; };
RM.runExternal = function (text, ids, cb) {
  var p = RM.parseQuery(text), st = {}, items = {}, left = ids.length;
  RM.meter('ai', 'parse_query', 'ok');
  RM.log('Suche „' + text + '“ über ' + ids.length + ' Quellen gestartet; KI zerlegt die Anfrage in Filter.', 'Search "' + text + '" started across ' + ids.length + ' sources; AI turns the query into filters.');
  var tmp = {q:text, parsed:p, ids:ids, status:{}, items:[], done:ids.length === 0};
  RM.tmp.ext = tmp;
  ids.forEach(function (id, i) {
    tmp.status[id] = {st:'searching', n:0};
    var delay = 350 + (i * 270) % 1400;
    var fin = function (s, n) { tmp.status[id] = {st:s, n:n}; if (--left === 0) { tmp.done = true; RM.finishExternal(tmp); } cb(); };
    if (RM.S.ui.slow === id) { setTimeout(function () { RM.log('Quelle ' + id + ': Zeitüberschreitung.', 'Source ' + id + ': timeout.'); fin('timeout', 0); }, 2600); return; }
    setTimeout(function () {
      if (RM.S.ui.offline === id) { RM.log('Quelle ' + id + ' ist offline.', 'Source ' + id + ' is offline.'); return fin('failed', 0); }
      if (!RM.supports(id, p)) return fin('unsupported', 0);
      var found = RM.EXT.concat(RM.tmp.extra || []).filter(function (c) { return c.src.indexOf(id) >= 0 && RM.matchItem(c, p) !== null; });
      RM.meter(id, 'search', 'ok');
      found.forEach(function (c) { var ex = tmp.items.filter(function (x) { return x.id === c.id; })[0]; if (ex) { if (ex.found.indexOf(id) < 0) ex.found.push(id); } else tmp.items.push({id:c.id, c:JSON.parse(JSON.stringify(c)), found:[id]}); });
      RM.log('Quelle ' + id + ': ' + found.length + ' Treffer.', 'Source ' + id + ': ' + found.length + ' results.');
      fin('ok', found.length);
    }, delay);
  });
  cb();
  return tmp;
};
RM.finishExternal = function (tmp) {
  tmp.items.forEach(function (it) {
    it.dups = RM.findDups(it.c, RM.S.cands);
    var others = tmp.items.filter(function (o) { return o !== it; }).map(function (o) { return o.c; });
    RM.meter('ai', 'dup_compare', 'ok', null, null, it.dups.length || 1);
  });
  RM.log('Duplikatprüfung: ' + tmp.items.filter(function (i) { return i.dups.length; }).length + ' Ergebnisse mit möglichem Duplikat im Pool.', 'Duplicate check: ' + tmp.items.filter(function (i) { return i.dups.length; }).length + ' results with a possible duplicate in the pool.');
};

/* ---------- duplicates: cheap pairs first, then full-profile comparison (simulated AI) ---------- */
RM.nameScore = function (a, b) {
  var ta = RM.normName(a), tb = RM.normName(b);
  if (ta.slice().sort().join(' ') === tb.slice().sort().join(' ')) return 1;
  var la = ta.filter(function (t) { return t.length > 1; }), lb = tb.filter(function (t) { return t.length > 1; });
  var shared = la.filter(function (t) { return lb.indexOf(t) >= 0; });
  if (shared.length >= 2) return 0.8;
  if (shared.length === 1) {
    var ia = ta.filter(function (t) { return t.length === 1; }).concat(la.filter(function (t) { return t !== shared[0]; }).map(function (t) { return t[0]; }));
    var ib = tb.filter(function (t) { return t.length === 1; }).concat(lb.filter(function (t) { return t !== shared[0]; }).map(function (t) { return t[0]; }));
    return ia.some(function (x) { return ib.indexOf(x) >= 0; }) ? 0.8 : 0.4;
  }
  return 0;
};
RM.compare = function (a, b) {
  var ns = RM.nameScore(a.name, b.name), agree = [], conflict = [], s = ns * 40;
  if (ns) agree.push({de:'Name ähnlich (' + a.name + ' / ' + b.name + ')', en:'Similar name (' + a.name + ' / ' + b.name + ')'});
  var ka = RM.specKey(a.spec), kb = RM.specKey(b.spec), sameSpec = (ka && ka === kb) || RM.fold(a.spec) === RM.fold(b.spec);
  if (sameSpec) { s += 15; agree.push({de:'Fachgebiet gleich (' + a.spec + ')', en:'Same specialty (' + a.spec + ')'}); }
  else if (a.spec && b.spec) { s -= 15; conflict.push({de:'Fachgebiet verschieden (' + a.spec + ' / ' + b.spec + ')', en:'Different specialty (' + a.spec + ' / ' + b.spec + ')'}); }
  if (a.employer && b.employer) { if (RM.fold(a.employer) === RM.fold(b.employer)) { s += 15; agree.push({de:'Arbeitgeber gleich', en:'Same employer'}); } else { s -= 5; conflict.push({de:'Arbeitgeber verschieden (' + a.employer + ' / ' + b.employer + ')', en:'Different employer (' + a.employer + ' / ' + b.employer + ')'}); } }
  if (a.city && b.city) { if (RM.fold(a.city) === RM.fold(b.city)) { s += 10; agree.push({de:'Ort gleich (' + a.city + ')', en:'Same city (' + a.city + ')'}); } else { s -= 15; conflict.push({de:'Ort verschieden (' + a.city + ' / ' + b.city + ')', en:'Different city (' + a.city + ' / ' + b.city + ')'}); } }
  if (a.email && b.email && a.email === b.email) { s += 25; agree.push({de:'Gleiche E-Mail-Adresse', en:'Same email address'}); }
  if (a.phone && b.phone && a.phone === b.phone) { s += 15; agree.push({de:'Gleiche Telefonnummer', en:'Same phone number'}); }
  s = Math.max(0, Math.min(100, Math.round(s)));
  return {score:s, verdict:ns === 0 ? 'different' : s >= 75 ? 'likely' : s >= 45 ? 'possible' : 'different', agree:agree, conflict:conflict, nameScore:ns};
};
RM.findDups = function (item, pool) {
  var out = [];
  pool.forEach(function (c) { if (c.id === item.id) return; if (RM.nameScore(item.name, c.name) === 0) return; var r = RM.compare(item, c); if (r.verdict !== 'different' || r.nameScore >= 1) out.push({other:c.id, res:r}); });
  return out.sort(function (a, b) { return b.res.score - a.res.score; });
};
RM.addToPool = function (it) {
  var S = RM.S, c = JSON.parse(JSON.stringify(it.c)); c.ext = false; c.state = 'found'; c.src = it.found.length ? it.found.slice() : c.src; c.roles = S.ui.roleSel ? [S.ui.roleSel] : [];
  c.id = RM.uid('c'); c.score = 0; c.reason = '';
  var d = RM.findDups(c, S.cands).filter(function (x) { return x.res.verdict !== 'different'; });
  if (d.length) {
    d.forEach(function (x) { S.dups.push({id:RM.uid('d'), a:x.other, b:c, res:x.res, status:'open'}); });
    RM.log(c.name + ': mögliches Duplikat, zur Prüfung gestellt.', c.name + ': possible duplicate, sent to review.');
    RM.alert('warn', 'Mögliches Duplikat zur Prüfung: ' + c.name, 'Possible duplicate for review: ' + c.name, null, 'search', 'dup' + c.name);
    return 'review';
  }
  S.cands.push(c); RM.log(c.name + ' zum Pool hinzugefügt.', c.name + ' added to the pool.'); RM.save(); return 'added';
};
RM.mergeDup = function (dupId) {
  var S = RM.S, d = S.dups.filter(function (x) { return x.id === dupId; })[0]; if (!d) return;
  var a = RM.cand(d.a), b = d.b; if (!a) return;
  var before = JSON.parse(JSON.stringify(a));
  b.src.forEach(function (x) { if (a.src.indexOf(x) < 0) a.src.push(x); });
  b.regs.forEach(function (r) { if (!a.regs.some(function (q) { return q.id === r.id; })) a.regs.push(r); });
  b.pubs.forEach(function (p) { if (!a.pubs.some(function (q) { return q.t === p.t; })) a.pubs.push(p); });
  if (!a.email && b.email) { a.email = b.email; a.ev = b.ev; }
  if (!a.phone && b.phone) { a.phone = b.phone; a.pt = b.pt; a.pv = b.pv; }
  a.acc = Math.max(a.acc, b.acc); a.dnc = a.dnc || b.dnc;
  a.merged.push({name:b.name, src:b.src.slice(), at:RM.now().toISOString()});
  S.merges.unshift({id:RM.uid('mg'), dupId:dupId, a:a.id, before:before, b:b, at:RM.now().toISOString()});
  d.status = 'merged'; RM.record('dup', d.res.verdict, 'merged', a.name + ' + ' + b.name);
  RM.log('Zusammengeführt: ' + b.name + ' in ' + a.name + '. Quelle jedes Wertes bleibt erhalten, Rückgängig möglich.', 'Merged: ' + b.name + ' into ' + a.name + '. The source of every value is kept, unmerge possible.');
  RM.save();
};
RM.unmerge = function (mid) {
  var S = RM.S, m = S.merges.filter(function (x) { return x.id === mid; })[0]; if (!m) return;
  var i = S.cands.findIndex(function (c) { return c.id === m.a; }); if (i >= 0) S.cands[i] = m.before;
  var d = S.dups.filter(function (x) { return x.id === m.dupId; })[0]; if (d) d.status = 'open';
  S.merges = S.merges.filter(function (x) { return x !== m; });
  RM.log('Zusammenführung rückgängig gemacht.', 'Merge undone.'); RM.save();
};
RM.notSame = function (dupId) { var d = RM.S.dups.filter(function (x) { return x.id === dupId; })[0]; if (!d) return; d.status = 'distinct'; var c = JSON.parse(JSON.stringify(d.b)); c.ext = false; c.state = 'found'; RM.S.cands.push(c); RM.record('dup', d.res.verdict, 'distinct', c.name); RM.log(c.name + ' als eigene Person in den Pool aufgenommen.', c.name + ' added to the pool as a separate person.'); RM.save(); };

/* ---------- decision memory and learned suggestions ---------- */
RM.ELIGIBLE = {followup:true, 'class':true, verify:true, send1:false, dup:false, offer:false, reject:false};
RM.record = function (type, ctx, out, detail) {
  var S = RM.S; S.decisions.unshift({id:RM.uid('dc'), t:RM.now().toISOString(), type:type, ctx:ctx, out:out, detail:detail || '', by:'Praxisteam'});
  S.decisions = S.decisions.slice(0, 300); RM.evaluate();
};
RM.ruleKey = function (type, ctx) { return type + '|' + ctx; };
RM.evaluate = function () {
  var S = RM.S, th = S.settings.thresholds, groups = {};
  S.decisions.forEach(function (d) { var k = RM.ruleKey(d.type, d.ctx); (groups[k] = groups[k] || []).push(d); });
  Object.keys(groups).forEach(function (k) {
    var g = groups[k].slice(0, 30), n = g.length; if (n < th.n) return;
    var cnt = {}; g.forEach(function (d) { cnt[d.out] = (cnt[d.out] || 0) + 1; });
    var top = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; })[0], pct = Math.round(cnt[top] / n * 100);
    if (pct < th.pct) return;
    if (S.rules.some(function (r) { return r.key === k; }) || S.suggestions.some(function (s) { return s.key === k && s.status !== 'dismissed' ? true : (s.key === k && s.status === 'dismissed'); })) return;
    var type = k.split('|')[0], ctx = k.split('|')[1], elig = RM.ELIGIBLE[type] !== false && (top === 'accepted' || type === 'class');
    var sg = {id:RM.uid('sg'), key:k, type:type, ctx:ctx, n:n, pct:pct, out:top, examples:g.slice(0, 3).map(function (d) { return d.detail; }), status:elig ? 'open' : 'blocked', at:RM.now().toISOString()};
    S.suggestions.unshift(sg);
    RM.alert('info', elig ? 'Neuer Vorschlag zur Automatisierung (' + type + ', ' + ctx + ').' : 'Muster erkannt, aber ' + type + ' bleibt manuell.', elig ? 'New automation suggestion (' + type + ', ' + ctx + ').' : 'Pattern found, but ' + type + ' stays manual.', null, 'decisions');
    RM.log('Entscheidungsgedächtnis: ' + n + ' ähnliche Entscheidungen, ' + pct + ' % einig → ' + (elig ? 'Vorschlag' : 'blockiert (nie automatisch)') + '.', 'Decision memory: ' + n + ' similar decisions, ' + pct + ' % agree → ' + (elig ? 'suggestion' : 'blocked (never automatic)') + '.');
  });
};
RM.acceptSuggestion = function (id, level) {
  var S = RM.S, sg = S.suggestions.filter(function (s) { return s.id === id; })[0]; if (!sg || sg.status !== 'open' || sg.type === 'off') return;
  sg.status = 'accepted';
  var rev = new Date(RM.now().getTime() + 90 * 864e5).toISOString();
  S.rules.unshift({id:RM.uid('ru'), key:sg.key, type:sg.type, ctx:sg.ctx, level:level, on:true, owner:'Praxisinhaber', created:RM.now().toISOString(), review:rev, handled:0, overrides:0});
  RM.log('Regel angelegt (Stufe ' + level + ') nach Freigabe durch den Inhaber: ' + sg.key, 'Rule created (level ' + level + ') after owner approval: ' + sg.key); RM.save();
};
RM.dismissSuggestion = function (id) { var s = RM.S.suggestions.filter(function (x) { return x.id === id; })[0]; if (s) s.status = 'dismissed'; RM.save(); };
RM.ruleFor = function (type, ctx) { var S = RM.S; if (S.settings.kill) return null; return S.rules.filter(function (r) { return r.on && r.type === type && r.ctx === ctx; })[0] || null; };

/* ---------- reply classification ---------- */
/* Simulated. In the product an LLM reads the whole reply (and the thread) and returns intent, confidence and a short reason. */
RM.classify = function (text) {
  var f = RM.fold(text);
  var R = [
    ['emaildead', /mailer-daemon|existiert nicht|user unknown|undeliverable|nicht zustellbar|does not exist|doesn.?t exist|550 /],
    ['faxnotphone', /\bfax\b/],
    ['phoneonly', /(nur|only).{0,30}(telefon|phone).{0,40}(kein|no|not).{0,12}whatsapp|kein whatsapp|no whatsapp|not on whatsapp/],
    ['noperson', /nicht mehr bei uns|arbeitet nicht mehr|no longer works|keine person|there is no (such )?person|unbekannt|gibt es (hier )?nicht/],
    ['later', /(im|in) (marz|april|mai|juni|juli|januar|februar|sommer|herbst)|spater|call (me )?later|in (a few|\d+) months|in \d+ monaten|noch einmal bei mir/],
    ['notlooking', /suche (\w+ )?(keine|nicht)|nicht auf der suche|not looking|nicht wechseln|kein interesse|no interest|zufrieden|happy where/],
    ['notrel', /passt (leider )?nicht|nicht relevant|not relevant|not a fit|nicht in vollzeit|andere stelle|kein profil/],
    ['interested', /interess|gerne|gern |klingt gut|telefon|gesprach|call|sounds (good|interesting)|\bja\b|\byes\b|termin/]
  ];
  var RS = {
    emaildead:['Die Nachricht ist eine Zustellfehlermeldung: Die E-Mail-Adresse ist ungültig.', 'The message is a delivery failure: the email address is not valid.'],
    faxnotphone:['Die angegebene Nummer ist ein Faxanschluss, kein Telefon.', 'The number given is a fax line, not a phone.'],
    phoneonly:['Die Person ist nur telefonisch erreichbar, nicht über WhatsApp.', 'The person can only be reached by phone, not on WhatsApp.'],
    noperson:['Die Person arbeitet dort nicht mehr oder es gibt sie dort nicht.', 'The person no longer works there or does not exist there.'],
    later:['Die Person möchte später noch einmal angesprochen werden.', 'The person wants to be contacted again later.'],
    notlooking:['Die Person sucht aktuell keine neue Stelle.', 'The person is not looking for a new job right now.'],
    notrel:['Die Stelle passt nicht zum Profil oder zu den Wünschen der Person.', 'The role does not fit the person\'s profile or wishes.'],
    interested:['Die Person zeigt Interesse und ist offen für ein Gespräch.', 'The person shows interest and is open to a conversation.']
  };
  for (var i = 0; i < R.length; i++) { if (R[i][1].test(f)) return {cls:R[i][0], conf:R[i][0] === 'interested' ? 88 : 94, why:RM.L(RS[R[i][0]][0], RS[R[i][0]][1])}; }
  return {cls:'other', conf:35, why:RM.L('Die Absicht ist nicht eindeutig. Bitte selbst entscheiden.', 'The intent is not clear. Please decide yourself.')};
};
RM.CLS = {
  interested:{st:'interested',de:'Interessiert',en:'Interested',tone:'ok'}, notrel:{st:'notrel',de:'Stelle nicht relevant',en:'Role not relevant',tone:''},
  notlooking:{st:'notlooking',de:'Sucht nicht',en:'Not looking',tone:''}, later:{st:'later',de:'Später melden',en:'Call later',tone:'info'},
  noperson:{st:'invalid',de:'Person nicht vorhanden',en:'No such person',tone:'bad',why:['Person nicht vorhanden','No such person']},
  emaildead:{st:'invalid',de:'E-Mail existiert nicht',en:'Email does not exist',tone:'bad',why:['E-Mail existiert nicht','Email does not exist']},
  faxnotphone:{st:'invalid',de:'Fax, kein Telefon',en:'Fax, not a phone',tone:'bad',why:['Fax, kein Telefon','Fax, not a phone']},
  phoneonly:{st:'invalid',de:'Nur Telefon, kein WhatsApp',en:'Phone only, no WhatsApp',tone:'bad',why:['Nur Telefon, kein WhatsApp','Phone only, no WhatsApp']},
  other:{st:null,de:'Unklar',en:'Unclear',tone:'warn'}
};
RM.applyClass = function (replyId, cls, auto) {
  var S = RM.S, r = S.replies.filter(function (x) { return x.id === replyId; })[0]; if (!r || r.done) return;
  var c = RM.cand(r.cand), d = RM.CLS[cls]; r.done = true; r.cls = cls; r.auto = !!auto;
  if (c && d.st) {
    c.state = d.st; c.lastReply = r.text; c.invalidWhy = d.why ? RM.T(d.why) : '';
    if (cls === 'later') { var m = RM.fold(r.text).match(/(januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember)/); var mi = m ? ['januar','februar','marz','april','mai','juni','juli','august','september','oktober','november','dezember'].indexOf(m[1]) : 2; var y = RM.now().getFullYear(); if (mi <= RM.now().getMonth()) y++; c.laterDate = y + '-' + String(mi + 1).padStart(2, '0') + '-01'; }
    if (cls === 'interested') RM.alert('ok', 'Positive Antwort: ' + c.name, 'Positive reply: ' + c.name, c.id, 'pipeline', 'pos' + r.id);
    if (r.int === undefined) { var rh = RM.meter('ai', 'classify', 'ok', c.id); }
  }
  if (!auto) RM.aiOut('reply', r.proposed && r.proposed !== cls ? 'major' : 'same', c ? c.name : '');
  if (!auto) RM.record('class', r.proposed || cls, r.proposed && r.proposed !== cls ? 'changed:' + cls : 'accepted', (c ? c.name : '') + ': ' + cls);
  else { var ru = RM.ruleFor('class', r.proposed); if (ru) ru.handled++; RM.S.autoLog.unshift({id:RM.uid('al'), t:RM.now().toISOString(), kind:'class', reply:replyId, cand:r.cand, rule:ru && ru.id, undo:true}); }
  RM.log((auto ? 'Automatisch (Regel): ' : 'Bestätigt: ') + (c ? c.name : '') + ' → ' + cls, (auto ? 'Automatic (rule): ' : 'Confirmed: ') + (c ? c.name : '') + ' → ' + cls);
  RM.save();
};
RM.addReply = function (candId, text) {
  var S = RM.S, r = {id:RM.uid('m'), cand:candId, t:RM.now().toISOString(), text:text}; r.proposed = RM.classify(text).cls; S.replies.unshift(r);
  var ru = RM.ruleFor('class', r.proposed);
  if (ru && ru.level === 4 && r.proposed !== 'other') RM.applyClass(r.id, r.proposed, true);
  else if (RM.apStep('classify') && r.proposed !== 'other' && RM.apRoom()) { RM.applyClass(r.id, r.proposed, true); if (RM.S.autoLog[0]) RM.S.autoLog[0].ap = true; }
  else RM.alert(r.proposed === 'interested' ? 'ok' : 'info', 'Neue Antwort von ' + (RM.cand(candId) || {}).name, 'New reply from ' + (RM.cand(candId) || {}).name, candId, 'replies');
  RM.save(); return r;
};

/* ---------- contact, follow-up timers ---------- */
RM.fill = function (tpl, c, role) {
  var last = RM.normName(c.name).slice(-1)[0] || ''; var an = (/^dr/i.test(c.name) ? 'Dr. ' : '') + last.charAt(0).toUpperCase() + last.slice(1);
  var anrede = c.prof === 'doctor' ? (RM.S.lang === 'de' ? 'Frau/Herr ' + an : an) : c.name.split(' ')[0];
  return tpl.replace(/{{anrede}}/g, anrede).replace(/{{rolle}}/g, role ? RM.rf(role, 'title') : '').replace(/{{fach}}/g, c.spec).replace(/{{ort}}/g, c.city).replace(/{{warum}}/g, role ? RM.rf(role, 'why') : '');
};
RM.channel = function (c) { if (c.email) return c.ev ? 'email_ok' : 'email'; if (c.phone && c.pt === 'mobile' && c.pv) return 'wa'; if (c.phone && c.pt === 'mobile') return 'wa_unverified'; return 'none'; };
RM.draftFor = function (c, role) { var ch = RM.channel(c), k = (ch === 'wa' || ch === 'wa_unverified') ? 'wa' : c.prof === 'mfa' ? 'mfa' : 'doctor'; return RM.fill(RM.TEMPLATES[k][RM.S.lang], c, role); };
RM.followDays = function (c) { return c.followDays || RM.S.settings.followDays; };
RM.sendFirst = function (candId, text, edited, auto) {
  var c = RM.cand(candId); if (!c || c.dnc) return false;
  var ch = RM.channel(c); if (ch === 'none') return false;
  if (ch === 'wa' || ch === 'wa_unverified') RM.meter('whatsapp', 'send', 'ok', c.id, c.roles[0]);
  c.state = 'sent'; c.sentAt = RM.now().toISOString(); c.attempts = 1; c.dueAt = RM.addBiz(RM.now(), RM.followDays(c)).toISOString(); c.lastMsg = text;
  if (!auto) RM.record('send1', c.prof, edited ? 'edited' : 'accepted', c.name);
  if (!auto) RM.aiOut('draft', RM.editMag(c.aiDraft || RM.fill(RM.TEMPLATES[c.prof === 'mfa' ? 'mfa' : 'doctor'][RM.S.lang], c, RM.role(c.roles[0])), text), c.name); c.aiDraft = null;
  RM.log((auto ? 'Autopilot: Nachricht an ' : 'Nachricht an ') + c.name + (auto ? ' gesendet (' : ' nach Freigabe gesendet (') + ch + '). Nachfassen fällig: ' + RM.fmtD(c.dueAt) + '.', (auto ? 'Autopilot: message to ' : 'Message to ') + c.name + (auto ? ' sent (' : ' sent after approval (') + ch + '). Follow-up due: ' + RM.fmtD(c.dueAt) + '.');
  RM.save(); return true;
};
RM.due = function () {
  var S = RM.S, now = RM.now().getTime(), out = [];
  S.cands.forEach(function (c) {
    if (c.dnc) return;
    if (c.state === 'sent' || c.state === 'second') { var due = c.dueAt || RM.addBiz(new Date(c.sentAt || now), RM.followDays(c)).toISOString(); if (new Date(due).getTime() <= now) out.push({c:c, kind:c.state === 'sent' ? 'followup' : 'verify', due:due}); }
    if (c.state === 'later' && c.laterDate && new Date(c.laterDate).getTime() <= now) out.push({c:c, kind:'recontact', due:c.laterDate});
    if (c.state === 'offer' && c.offer && c.offer.expires && new Date(c.offer.expires).getTime() <= now) out.push({c:c, kind:'offerexp', due:c.offer.expires});
  });
  return out;
};
RM.doFollow = function (candId, auto) {
  var c = RM.cand(candId); if (!c || c.dnc) return;
  if (c.state === 'sent') {
    if (RM.channel(c) === 'wa') RM.meter('whatsapp', 'send', 'ok', c.id);
    c.state = 'second'; c.attempts = 2; c.sentAt = RM.now().toISOString(); c.dueAt = RM.addBiz(RM.now(), RM.followDays(c)).toISOString();
    if (!auto) { RM.record('followup', c.prof, 'accepted', c.name); RM.aiOut('draft', c.fdraft ? RM.editMag(RM.fill(RM.TEMPLATES.follow[RM.S.lang], c, RM.role(c.roles[0])), c.fdraft) : 'same', c.name); }
    RM.log((auto ? 'Automatisch (Regel) ' : '') + 'Nachfassen an ' + c.name + ' gesendet. Nächste Frist: ' + RM.fmtD(c.dueAt) + '.', (auto ? 'Automatic (rule): ' : '') + 'Follow-up sent to ' + c.name + '. Next due: ' + RM.fmtD(c.dueAt) + '.');
  } else if (c.state === 'second') {
    c.state = 'verify'; if (!auto) RM.record('verify', c.prof, 'accepted', c.name);
    RM.log(c.name + ' in den Posteingang „Kontakt prüfen“ verschoben.', c.name + ' moved to the "verify contact" inbox.');
  } else if (c.state === 'later') { c.state = 'matched'; RM.log(c.name + ' wieder aufgenommen (Erinnerung fällig).', c.name + ' picked up again (reminder due).'); }
  RM.save();
};
RM.scanTimers = function () {
  var S = RM.S; RM.autopilot();
  RM.due().forEach(function (d) {
    var key = 'due:' + d.c.id + ':' + d.kind + ':' + d.c.state, c = d.c;
    var ru = d.kind === 'followup' ? RM.ruleFor('followup', c.prof) : d.kind === 'verify' ? RM.ruleFor('verify', c.prof) : null;
    if (!(ru && ru.level === 4) && RM.apStep(d.kind)) { RM.apFollow(d, key); return; }
    if (ru && ru.level === 4) {
      var today = S.autoLog.filter(function (a) { return a.kind === 'followup' && a.t.slice(0, 10) === RM.iso(RM.now()); }).length;
      if (today >= 20 || c.dnc) { RM.log('Regel pausiert für ' + c.name + ': Tageslimit oder Sperrliste.', 'Rule skipped for ' + c.name + ': daily limit or do-not-contact.'); return; }
      if (!S.alerts.some(function (a) { return a.key === key; })) { var prev = {state:c.state, sentAt:c.sentAt, dueAt:c.dueAt, attempts:c.attempts}; RM.doFollow(c.id, true); ru.handled++; S.autoLog.unshift({id:RM.uid('al'), t:RM.now().toISOString(), kind:'followup', cand:c.id, rule:ru.id, prev:prev, undo:true}); S.alerts.unshift({id:RM.uid('a'), t:RM.now().toISOString(), tone:'ok', de:'Regel hat nachgefasst: ' + c.name + ' (rückgängig möglich)', en:'Rule followed up: ' + c.name + ' (undo possible)', cand:c.id, view:'contact', read:false, key:key}); RM.toast('ok', RM.L('Regel hat nachgefasst: ', 'Rule followed up: ') + c.name); }
      return;
    }
    var de = {followup:'Nachfassen fällig: ', verify:'Kontakt prüfen fällig: ', recontact:'Erneut melden fällig: ', offerexp:'Angebot läuft ab: '}[d.kind] + c.name;
    var en = {followup:'Follow-up due: ', verify:'Verify contact due: ', recontact:'Re-contact due: ', offerexp:'Offer expiring: '}[d.kind] + c.name;
    RM.alert(d.kind === 'offerexp' ? 'bad' : 'warn', de, en, c.id, 'contact', key);
  });
  RM.save();
};
RM.advance = function (bizDays) {
  var S = RM.S, d = RM.now(), n = bizDays;
  while (n > 0) { d = new Date(d.getTime() + 864e5); S.offsetDays++; if (RM.isBiz(d)) n--; }
  RM.log('Uhr vorgestellt um ' + bizDays + ' Werktage auf ' + RM.fmtD(RM.now()) + '.', 'Clock advanced by ' + bizDays + ' business days to ' + RM.fmtD(RM.now()) + '.');
  RM.scanTimers();
};
RM.undoAuto = function (id) {
  var S = RM.S, a = S.autoLog.filter(function (x) { return x.id === id; })[0]; if (!a || !a.undo) return; a.undo = false;
  var ru = S.rules.filter(function (r) { return r.id === a.rule; })[0]; if (ru) ru.overrides++;
  if (a.kind === 'followup' || a.kind === 'verify') { var c = RM.cand(a.cand); if (c && a.prev) { c.state = a.prev.state; c.sentAt = a.prev.sentAt; c.dueAt = a.prev.dueAt; c.attempts = a.prev.attempts; } }
  if (a.kind === 'approve' || a.kind === 'send1') { var c2 = RM.cand(a.cand); if (c2 && a.prev) { for (var pk in a.prev) c2[pk] = a.prev[pk]; } }
  if (a.ap) { S.apOverrides = (S.apOverrides || 0) + 1; if (S.apOverrides === 3) RM.alert('warn', 'Der Autopilot wurde dreimal überstimmt. Ausschalten?', 'The autopilot was overridden three times. Switch it off?', null, 'overview'); }
  if (a.kind === 'class') { var r = S.replies.filter(function (x) { return x.id === a.reply; })[0]; if (r) { r.done = false; var cc = RM.cand(a.cand); if (cc) cc.state = 'sent'; } }
  RM.log('Automatische Aktion rückgängig gemacht.', 'Automatic action undone.');
  if (ru && ru.overrides >= 2 && !S.suggestions.some(function (s) { return s.key === 'off|' + ru.key; })) {
    S.suggestions.unshift({id:RM.uid('sg'), key:'off|' + ru.key, type:'off', ctx:ru.key, n:ru.overrides, pct:0, out:'override', examples:[], status:'open', at:RM.now().toISOString(), ruleId:ru.id});
    RM.alert('warn', 'Die Regel „' + ru.key + '“ wurde zweimal überstimmt. Ausschalten?', 'The rule "' + ru.key + '" was overridden twice. Switch it off?', null, 'decisions');
  }
  RM.save();
};

/* ---------- billing validation ---------- */
RM.makeInvoice = function (int) {
  var S = RM.S, d = RM.INT[int], hits = S.usage.filter(function (u) { return u.int === int && u.out === 'hit'; }).length, miss = S.usage.filter(function (u) { return u.int === int && u.out === 'miss'; }).length, pr = d[4];
  var lines = [
    {k:'hit', text:RM.L('Treffer (E-Mail gefunden)', 'Hits (email found)'), qty:hits - 5, price:pr},
    {k:'hit', text:RM.L('Treffer, Sondertarif', 'Hits, special rate'), qty:5, price:Math.round((pr + 0.01) * 1000) / 1000, flag:'price'},
    {k:'miss', text:RM.L('Abfragen ohne Treffer', 'Queries without a hit'), qty:miss, price:pr, flag:'miss'},
    {k:'dup', text:RM.L('Wiederholte Abfragen (gleiche Anfrage-ID)', 'Repeated queries (same request id)'), qty:3, price:pr, flag:'dup'},
    {k:'unk', text:RM.L('Premium-Anreicherung', 'Premium enrichment'), qty:2, price:1.2, flag:'unk'}
  ];
  var inv = {id:RM.uid('iv'), vendor:RM.T(d) + ' (' + RM.L('fiktiv', 'fictional') + ')', int:int, period:RM.L('letzte 30 Tage', 'last 30 days'), lines:lines, total:0};
  lines.forEach(function (l) { l.amount = Math.round(l.qty * l.price * 100) / 100; inv.total += l.amount; }); inv.total = Math.round(inv.total * 100) / 100;
  return inv;
};
RM.compareInvoice = function (inv) {
  var S = RM.S, d = RM.INT[inv.int], tol = S.settings.tol / 100, rows = [], ours = {
    hit:S.usage.filter(function (u) { return u.int === inv.int && u.out === 'hit'; }).length,
    miss:S.usage.filter(function (u) { return u.int === inv.int && u.out === 'miss'; }).length};
  var ourTotal = Math.round(S.usage.filter(function (u) { return u.int === inv.int; }).reduce(function (t, u) { return t + u.cost; }, 0) * 100) / 100;
  inv.lines.forEach(function (l) {
    var r = {line:l, cls:'matched', ours:null, diff:0, tone:'ok'};
    if (l.k === 'hit' && l.flag === 'price') { r.cls = 'price'; r.ours = l.qty * d[4]; r.diff = l.amount - r.ours; }
    else if (l.k === 'hit') { r.ours = (ours.hit - 5) * d[4]; r.diff = l.amount - r.ours; r.cls = Math.abs(r.diff) <= Math.max(0.01, r.ours * tol) ? 'matched' : (r.diff > 0 ? 'more' : 'less'); }
    else if (l.k === 'miss') { r.ours = 0; r.diff = l.amount; r.cls = l.amount > 0 && !d[5] ? 'miss' : 'matched'; }
    else if (l.k === 'dup') { r.ours = 0; r.diff = l.amount; r.cls = 'dup'; }
    else if (l.k === 'unk') { r.ours = null; r.diff = l.amount; r.cls = 'unk'; }
    r.tone = r.cls === 'matched' ? 'ok' : 'bad'; rows.push(r);
  });
  return {rows:rows, ourTotal:ourTotal, vendorTotal:inv.total, diff:Math.round((inv.total - ourTotal) * 100) / 100};
};
RM.CLS_BILL = {matched:['Stimmt','Matched'], more:['Anbieter berechnet mehr','Vendor charged more'], less:['Anbieter berechnet weniger','Vendor charged less'], price:['Preis weicht von der Preistabelle ab','Price differs from the price table'], miss:['Berechnung für Abfrage ohne Treffer','Charge for a query without a hit'], dup:['Doppelte Berechnung','Duplicate charge'], unk:['Position ohne eigenen Nachweis','Item with no record of ours']};
RM.disputeText = function (inv, cmp) {
  var lines = cmp.rows.filter(function (r) { return r.cls !== 'matched'; }).map(function (r) { return '- ' + r.line.text + ': ' + RM.eur(r.line.amount) + ' (' + RM.T(RM.CLS_BILL[r.cls]) + ')'; }).join('\n');
  var sum = cmp.rows.filter(function (r) { return r.cls !== 'matched'; }).reduce(function (t, r) { return t + r.diff; }, 0);
  return RM.L('Guten Tag,\n\nbei der Prüfung Ihrer Rechnung (' + inv.period + ') weichen folgende Positionen von unserer Nutzungsaufzeichnung und Ihrer Preisliste ab:\n' + lines + '\n\nDifferenz insgesamt: ' + RM.eur(sum) + '. Die Liste der Abfragen mit Zeitstempel und Anfrage-ID liegt als Anlage bei. Bitte prüfen Sie die Positionen und senden Sie uns eine Gutschrift oder eine Erklärung.\n\nFreundliche Grüße',
    'Hello,\n\nwhile checking your invoice (' + inv.period + ') the following lines differ from our usage record and your price list:\n' + lines + '\n\nTotal difference: ' + RM.eur(sum) + '. The list of queries with timestamps and request ids is attached. Please review them and send a credit note or an explanation.\n\nBest regards');
};
RM.usageCSV = function () { return 'time,integration,operation,units,unit_price,cost,outcome,role,candidate\n' + RM.S.usage.map(function (u) { return [u.t, u.int, u.op, u.units, u.price, u.cost, u.out, u.role || '', u.cand || ''].join(','); }).join('\n'); };

/* ---------- metrics ---------- */
RM.metrics = function () {
  var S = RM.S, sent = S.cands.filter(function (c) { return c.sentAt; }), rep = S.replies.length, days = [0, 0, 0, 0, 0, 0, 0];
  S.replies.forEach(function (r) { days[new Date(r.t).getDay()]++; });
  var len = S.replies.length ? Math.round(S.replies.reduce(function (t, r) { return t + r.text.length; }, 0) / S.replies.length) : 0;
  var src = {}; S.cands.forEach(function (c) { c.src.forEach(function (s) { (src[s] = src[s] || []).push(c.acc); }); });
  var accs = Object.keys(src).map(function (s) { return {id:s, acc:Math.round(src[s].reduce(function (a, b) { return a + b; }, 0) / src[s].length), n:src[s].length}; }).sort(function (a, b) { return b.acc - a.acc; });
  var rt = {email:'6 h 40 min', whatsapp:'1 h 55 min'};
  return {sent:sent.length, replies:rep, rate:sent.length ? Math.round(rep / sent.length * 100) : 0, days:days, len:len, accs:accs, rt:rt};
};

/* ---------- live lookups (real public APIs, called from the browser) ---------- */
RM.liveLookup = function (name, hint) {
  var parts = RM.normName(name), sur = parts.filter(function (t) { return t.length > 1; }).slice(-1)[0] || '', ini = (parts[0] || '').charAt(0).toUpperCase();
  var pm = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=5&sort=pub+date&term=' + encodeURIComponent(sur + ' ' + ini + '[Author]');
  var oa = 'https://api.openalex.org/authors?per-page=5&search=' + encodeURIComponent(parts.join(' '));
  var out = {name:name, at:new Date().toISOString(), pm:{st:'pending', items:[]}, oa:{st:'pending', items:[]}};
  var hintf = RM.fold(hint || '');
  var p1 = fetch(pm).then(function (r) { return r.json(); }).then(function (j) {
    var ids = (j.esearchresult && j.esearchresult.idlist) || []; out.pm.total = j.esearchresult && j.esearchresult.count;
    if (!ids.length) { out.pm.st = 'ok'; return; }
    return fetch('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=' + ids.join(',')).then(function (r) { return r.json(); }).then(function (s) {
      out.pm.items = ids.map(function (id) { var x = (s.result || {})[id] || {}; return {id:id, t:x.title || '', y:(x.pubdate || '').slice(0, 4), j:x.source || '', au:(x.authors || []).slice(0, 3).map(function (a) { return a.name; }).join(', '), url:'https://pubmed.ncbi.nlm.nih.gov/' + id + '/'}; });
      out.pm.st = 'ok';
    });
  }).catch(function (e) { out.pm.st = 'failed'; out.pm.err = String(e && e.message || e); });
  var p2 = fetch(oa).then(function (r) { return r.json(); }).then(function (j) {
    out.oa.items = (j.results || []).map(function (a) {
      var inst = (a.last_known_institutions && a.last_known_institutions[0]) || (a.affiliations && a.affiliations[0] && a.affiliations[0].institution) || {};
      var instName = inst.display_name || '', f = RM.fold(instName), conf = hintf && (f.indexOf(hintf) >= 0 || hintf.indexOf(f) >= 0 && f) ? 'likely' : 'uncertain';
      return {id:a.id, n:a.display_name, works:a.works_count, cited:a.cited_by_count, inst:instName, country:inst.country_code || '', orcid:a.orcid || '', conf:conf};
    });
    out.oa.st = 'ok';
  }).catch(function (e) { out.oa.st = 'failed'; out.oa.err = String(e && e.message || e); });
  return Promise.all([p1, p2]).then(function () {
    RM.meter('pubmed', 'search', out.pm.st === 'ok' ? 'ok' : 'error'); RM.meter('openalex', 'search', out.oa.st === 'ok' ? 'ok' : 'error');
    RM.log('Live-Abfrage für „' + name + '“: PubMed ' + out.pm.st + ', OpenAlex ' + out.oa.st + '.', 'Live lookup for "' + name + '": PubMed ' + out.pm.st + ', OpenAlex ' + out.oa.st + '.');
    return out;
  });
};

/* ---------- unsolicited applications (simulated reading) ----------
   In the product a model reads the text; here plain rules stand in for it. The model never gets the name, address, number or link
   (redactApp shows what it would see). Nothing becomes a candidate and nothing is sent until a person decides. */
var RE_MAIL = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, RE_TEL = /(?:\+|00)?\d[\d \/().\-]{7,}\d/g, RE_URL = /https?:\/\/\S+/g;
var APP_CITIES = ['Mönchengladbach', 'Düsseldorf', 'Neuss', 'Köln', 'Krefeld', 'Viersen', 'Duisburg', 'Essen', 'Ratingen', 'Meerbusch', 'Willich', 'Korschenbroich', 'Grevenbroich', 'Mettmann'];
var APP_SPEC = [['Kardiologie', /kardiolog/i], ['Innere Medizin', /innere medizin|internist/i], ['Allgemeinmedizin', /allgemeinmedizin|hausarzt|hausärztin/i]];
RM.APP_KIND = {application:['Bewerbung', 'Application', 'info'], inquiry:['Anfrage', 'Inquiry', ''], agency:['Agentur / Werbung', 'Agency / spam', 'bad'], other:['Sonstiges', 'Other', '']};
RM.redactApp = function (text, name) {
  var t = String(text).replace(RE_MAIL, '[email]').replace(RE_URL, '[link]').replace(RE_TEL, '[phone]');
  String(name || '').split(/\s+/).forEach(function (w) { w = w.replace(/[.,]/g, ''); if (w.length >= 3 && !/^(dr|med)$/i.test(w)) t = t.replace(new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), '[name]'); });
  return t;
};
RM.readApp = function (text, files, email) {
  var t = String(text), f = (files || []).join(' ').toLowerCase(), r = {kind:'other', prof:'', spec:'', city:'', langs:'', name:'', roleId:null, why:'', missing:[]};
  var apply = /bewerbung|bewerbe mich|bewerben|lebenslauf|interessiere mich|stelle als/i.test(t), agency = /personalvermittlung|personaldienstleist|unser angebot für sie|backlink|newsletter|abmelden|headhunter|zeitarbeit/i.test(t), inq = /offene stellen|praktikum|famulatur|hospitation/i.test(t);
  r.kind = agency && !apply ? 'agency' : apply ? 'application' : inq ? 'inquiry' : 'other';
  var mfa = /\bmfa\b|\bzfa\b|medizinische[rn]? fachangestellte|arzthelfer/i.test(t), doc = /ärztin|\barzt\b|facharzt|fachärztin|approbation|dr\.? med/i.test(t);
  r.prof = doc && !(mfa && !/approbation|fachärzt|facharzt/i.test(t)) ? 'doctor' : mfa ? 'mfa' : '';
  if (r.prof === 'doctor') APP_SPEC.some(function (x) { if (x[1].test(t)) { r.spec = x[0]; return true; } });
  if (r.prof === 'mfa') r.spec = 'MFA';
  APP_CITIES.some(function (c) { if (RM.fold(t).indexOf(RM.fold(c)) >= 0) { r.city = c; return true; } });
  var ls = [], m, re = /\b(Deutsch|Englisch|Russisch|Hebräisch|Arabisch|Türkisch|Polnisch|Französisch|Spanisch|Italienisch)\b(?:\s*(?:\(|:)?\s*([ABC][12]))?/g;
  while ((m = re.exec(t))) { var l = m[1] + (m[2] ? ' ' + m[2] : ''); if (ls.indexOf(l) < 0) ls.push(l); } r.langs = ls.join(', ');
  var lines = t.split('\n'); for (var i = 0; i < lines.length; i++) { if (/^(mit freundlichen grüßen|viele grüße|beste grüße|freundliche grüße|herzliche grüße|grüße|gruß|danke)[,.!]*$/i.test(lines[i].trim())) { var n = (lines.slice(i + 1).filter(function (x) { return x.trim(); })[0] || '').trim(); if (n && n.length <= 60 && !/[@:\d]/.test(n)) r.name = n; break; } }
  if (r.kind === 'application' || r.kind === 'inquiry') {
    var best = null, bs = 0; RM.S.roles.forEach(function (ro) {
      var isM = /MFA/i.test(ro.spec || ''); if ((r.prof === 'mfa') !== isM || !r.prof) return;
      var sc = 1, why = 'prof'; if (r.spec && r.spec === ro.spec) { sc = 3; why = 'spec'; }
      if (sc > bs) { bs = sc; best = ro; r.why = why; }
    }); if (best) r.roleId = best.id;
  }
  var has = function (w) { return f.indexOf(w) >= 0 || RM.fold(t).indexOf(w) >= 0; };
  if (r.kind !== 'application') return r;
  if (!email && !/\+?\d[\d \-\/]{8,}/.test(t)) r.missing.push('Kontakt');
  if (!has('lebenslauf') && !has('cv')) r.missing.push('Lebenslauf');
  if (r.prof === 'doctor' && !has('approbation')) r.missing.push('Approbation');
  if (r.prof === 'mfa' && !has('zeugnis') && !has('ausbildung')) r.missing.push('Zeugnisse');
  return r;
};
function L2(a, b) { return RM.L(a, b); }
RM.fillApps = function () { if (!RM.S.apps) RM.S.apps = RM.seedApps(); };
RM.makeApp = function (o, t) {
  var rd = RM.readApp(o.text, o.files, o.email); if (o.name) rd.name = o.name;
  return {id:RM.uid('ap'), t:t || RM.now().toISOString(), src:o.src || '', ch:o.ch || 'email', email:o.email || '', phone:o.phone || '', files:(o.files || []).slice(), text:o.text, read:rd, status:'new', cand:null, ack:null};
};
RM.addApp = function (o) {
  var S = RM.S, known = S.cands.filter(function (c) { return o.email && c.email && c.email.toLowerCase() === o.email.toLowerCase(); })[0];
  var a = RM.makeApp(o); S.apps.unshift(a); RM.meter('ai', 'read_application', 'ok'); RM.aiOut('application', 'same', a.read.kind);
  RM.log('Nachricht gelesen: ' + RM.T(RM.APP_KIND[a.read.kind]) + '. Nichts angelegt, nichts gesendet.', 'Message read: ' + RM.APP_KIND[a.read.kind][1] + '. Nothing created, nothing sent.');
  if (a.read.kind === 'application') RM.alert('warn', 'Neue Bewerbung wartet auf Entscheidung: ' + (a.read.name || o.email || 'ohne Namen'), 'New application waiting for a decision: ' + (a.read.name || o.email || 'no name'), null, 'replies', 'app' + a.id);
  if (known) { a.known = known.id; }
  RM.save(); return a;
};
/* recruiting.ki (simulated): applicants from Meta ads arrive through its REST API or a webhook and land in the same inbox as any other unsolicited message.
   Nothing is created as a candidate until a person accepts. The mock stores no key. */
RM.rkiConnect = function (key) {
  var r = RM.S.settings.rki; r.connected = true; r.keyHint = key ? 'rki_live_••••' + String(key).slice(-4) : 'rki_live_••••••••'; r.last = RM.now().toISOString();
  RM.log('recruiting.ki verbunden (simuliert). Der Mock speichert keinen Schlüssel.', 'recruiting.ki connected (simulated). The mock stores no key.'); RM.save();
};
RM.rkiImport = function (one) {
  var S = RM.S, r = S.settings.rki, list = RM.RKI_APPLICANTS, n = 0, take = one ? 1 : list.length;
  for (var i = r.imported; i < list.length && n < take; i++) { var x = list[i]; RM.addApp({ch:'recruiting.ki', src:'recruiting.ki', name:x.name, email:x.email, files:x.files, text:x.text}); n++; r.imported = i + 1; }
  r.last = RM.now().toISOString(); if (one) r.hooks += n; RM.log(n ? n + ' Bewerber von recruiting.ki gelesen (simuliert), als Vorschlag im Posteingang.' : 'Keine neuen Bewerber bei recruiting.ki.', n ? n + ' applicant(s) read from recruiting.ki (simulated), shown as proposals in the inbox.' : 'No new applicants at recruiting.ki.'); RM.save(); return n;
};
RM.acceptApp = function (id) {
  var S = RM.S, a = S.apps.filter(function (x) { return x.id === id; })[0]; if (!a || a.status !== 'new') return;
  var r = a.read, name = r.name || a.email || '', role = r.roleId ? RM.role(r.roleId) : null;
  if (!name || (!a.email && !a.phone)) { RM.toast('warn', RM.L('Name und Kontakt fehlen: bitte von Hand ergänzen oder nachfragen.', 'Name and contact are missing: add them by hand or ask.')); return; }
  var c = {id:'', name:name, title:'', prof:r.prof || 'doctor', spec:r.spec, employer:'', city:r.city, langs:r.langs || 'Deutsch', roles:role ? [role.id] : [], state:'matched', score:0, reason:RM.L('Eigene Bewerbung', 'Own application'), src:[], regs:[], pubs:[], email:a.email, ev:false, phone:a.phone, pt:a.phone ? 'mobile' : '', pv:false, acc:50, notes:'', sentAt:null, dueAt:null, attempts:0, laterDate:null, invalidWhy:'', own:null, elig:null, merged:[], dnc:false, ext:false, notice:'', offer:null, checklist:{}, lastReply:null, inbound:true, legal:'application'};
  var before = S.cands.length, res = RM.addToPool({c:c, found:[]});
  if (res === 'review') { a.status = 'accepted'; a.cand = null; a.review = true; RM.toast('warn', RM.L('Möglicherweise schon bekannt: zur Dublettenprüfung gestellt.', 'Possibly known already: sent to duplicate review.')); RM.save(); return; }
  var cand = S.cands[S.cands.length - 1]; cand.state = 'applied'; cand.roles = role ? [role.id] : []; cand.src = []; cand.inbound = true;
  a.status = 'accepted'; a.cand = cand.id;
  var need = r.missing.filter(function (m) { return m !== 'Kontakt'; });
  var de = 'Guten Tag ' + name + ', vielen Dank für Ihre Bewerbung. Wir lesen sie und melden uns in den nächsten Werktagen. Wir verwenden Ihre Daten nur für diese Bewerbung (Art. 6 Abs. 1 b DSGVO). Sie können jederzeit Auskunft oder Löschung verlangen.' + (need.length ? ' Bitte schicken Sie uns noch: ' + need.join(', ') + '.' : '');
  var en = 'Hello ' + name + ', thank you for your application. We will read it and get back to you within a few working days. We use your data only for this application (Art. 6(1)(b) GDPR). You can ask for access or deletion at any time.' + (need.length ? ' Please also send us: ' + need.join(', ') + '.' : '');
  a.ack = {de:de, en:en, sent:false};
  RM.log(name + ' übernommen (Grundlage: Bewerbung). Dank als Entwurf vorbereitet, noch nicht gesendet.', name + ' accepted (basis: application). Thank-you prepared as a draft, not sent yet.');
  RM.save();
};
RM.sendAck = function (id) {
  var a = RM.S.apps.filter(function (x) { return x.id === id; })[0]; if (!a || !a.ack || a.ack.sent) return;
  a.ack.sent = true; a.ack.at = RM.now().toISOString(); var c = RM.cand(a.cand); if (c) c.infoGiven = a.ack.at;
  RM.log('Dank gesendet (von einer Person bestätigt). Gilt als Information nach Art. 13.', 'Thank-you sent (confirmed by a person). Counts as the information under Art. 13.'); RM.save();
};
RM.dismissApp = function (id, why) {
  var a = RM.S.apps.filter(function (x) { return x.id === id; })[0]; if (!a || a.status !== 'new') return;
  a.status = 'dismissed'; a.why = why; a.decidedAt = RM.now().toISOString();
  if (why === 'spam') { a.text = ''; a.email = ''; a.phone = ''; a.read = {kind:'other', prof:'', spec:'', city:'', langs:'', name:'', roleId:null, why:'', missing:[]}; }
  RM.log('Bewerbung abgelehnt (' + why + '). Es wird nichts gesendet.', 'Application dismissed (' + why + '). Nothing is sent.'); RM.save();
};

})();

/* ---------- autopilot (owner opt-in; loosens the "never automatic" list for the first message) ---------- */
RM.AP_STEPS = [['approve', 'Passende Personen freigeben', 'Approve good matches'], ['send1', 'Erste Nachricht senden', 'Send the first message'], ['followup', 'Nachfassen', 'Follow up'], ['verify', 'Kein Kontakt: in „Kontakt prüfen“', 'No reply: move to "Verify contact"'], ['classify', 'Klare Antworten einordnen', 'Classify clear replies']];
RM.apOn = function () { var a = RM.S.settings.autopilot; return !!(a && a.on && !RM.S.settings.kill); };
RM.apStep = function (k) { var a = RM.S.settings.autopilot; k = k === 'followup' ? 'followup' : k === 'verify' ? 'verify' : k; return RM.apOn() && !!a.steps[k]; };
RM.apToday = function () { var d = RM.iso(RM.now()); return RM.S.autoLog.filter(function (x) { return x.ap && x.t.slice(0, 10) === d; }).length; };
RM.apRoom = function () { return RM.apToday() < RM.S.settings.autopilot.limit; };
RM.apLog = function (kind, c, prev) { RM.S.autoLog.unshift({id:RM.uid('al'), t:RM.now().toISOString(), kind:kind, cand:c.id, rule:null, prev:prev || null, undo:true, ap:true}); };
RM.apFollow = function (d, key) {
  var S = RM.S, c = d.c; if (c.dnc || !RM.apRoom()) { RM.log('Autopilot pausiert für ' + c.name + ': Tageslimit oder Sperrliste.', 'Autopilot skipped for ' + c.name + ': daily limit or do-not-contact.'); return; }
  var prev = {state:c.state, sentAt:c.sentAt, dueAt:c.dueAt, attempts:c.attempts}; RM.doFollow(c.id, true); RM.apLog(d.kind === 'verify' ? 'verify' : 'followup', c, prev);
};
RM.autopilot = function () {
  if (!RM.apOn()) return 0; var S = RM.S, a = S.settings.autopilot, n = 0;
  if (a.steps.approve) S.cands.filter(function (c) { return c.state === 'matched' && !c.dnc && !c.ext && (c.score || 0) >= a.minScore && RM.channel(c) !== 'none' && !(c.prof === 'doctor' && c.own === true); }).forEach(function (c) {
    if (!RM.apRoom()) return; var prev = {state:c.state}; c.state = 'approved'; RM.apLog('approve', c, prev); n++;
    RM.log('Autopilot: ' + c.name + ' freigegeben (Passung ' + c.score + ').', 'Autopilot: ' + c.name + ' approved (score ' + c.score + ').');
  });
  if (a.steps.send1) S.cands.filter(function (c) { return c.state === 'approved' && !c.dnc && RM.channel(c) !== 'none'; }).forEach(function (c) {
    if (!RM.apRoom()) return; var prev = {state:c.state, sentAt:c.sentAt, dueAt:c.dueAt, attempts:c.attempts, lastMsg:c.lastMsg}, txt = c.draft || RM.draftFor(c, RM.role(c.roles[0]));
    if (RM.sendFirst(c.id, txt, false, true)) { RM.apLog('send1', c, prev); n++; }
  });
  if (n) { RM.alert('ok', 'Autopilot: ' + n + ' Aktionen ausgeführt (rückgängig möglich).', 'Autopilot: ' + n + ' actions done (undo possible).', null, 'decisions'); RM.save(); }
  return n;
};
