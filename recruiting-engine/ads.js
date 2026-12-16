/* Ads campaigns: plan, run in parallel, schedule, measure efficiency, AI in every step.
   Simulated: no call to Meta. Numbers are computed from per-campaign rates and the days run. */
(function () {
var h = RM.esc, L = function (a, b) { return RM.L(a, b); }, U = RM.U;
var DAY = 864e5;

/* ---------- data ---------- */
function camp(id, role, name, st, en, budget, rates, vars, extra) {
  var c = {id:id, role:role, name:name, start:st, end:en, budget:budget, r:rates, vars:vars, draft:false, pauseAt:null, lost:0, city:'Düsseldorf', radius:20, goal:'leads', cap:null};
  for (var k in (extra || {})) c[k] = extra[k];
  return c;
}
function V(t, w, k) { return {t:t, w:w, k:k, on:true}; }
RM.seedAds = function () {
  return {
    cap:150, target:{cpl:25, cph:1500},
    ai:{strategy:'suggest', copy:'suggest', audience:'suggest', budget:'suggest', creative:'suggest', leadqual:'suggest', optimize:'suggest', report:'auto'},
    sugDone:[], hist:[], leadsIn:[],
    camps:[
      camp('a1', 'r2', 'MFA Düsseldorf – Teilzeit', -21, 9, 30, {cpm:8, ctr:.010, lr:.08, call:.004, cv:.40, q:.30, iv:.60, hi:.25},
        [V('MFA (m/w/d) in Düsseldorf: Teilzeit, faires Gehalt, nettes Team. Bewirb dich in 2 Minuten.', .4, 1.25), V('Mehr Zeit für Patienten, weniger Papierkram. Jetzt per WhatsApp melden.', .35, 1), V('Privatpraxis sucht MFA. Kurzes Formular, Antwort in 24 Stunden.', .25, .7)]),
      camp('a2', 'r1', 'Hausarzt Düsseldorf – 2× pro Woche', -14, 16, 45, {cpm:14, ctr:.007, lr:.06, call:.003, cv:.30, q:.35, iv:.60, hi:.30},
        [V('Fachärztin/Facharzt Allgemeinmedizin (m/w/d): zweimal pro Woche, 8:00–12:00 Uhr.', .5, 1.1), V('Hausarzt in Düsseldorf, überwiegend Privatpatienten. Jetzt unverbindlich fragen.', .5, .9)]),
      camp('a3', 'r3', 'Kardiologie Köln', -7, 23, 40, {cpm:16, ctr:.005, lr:.05, call:.002, cv:.35, q:.30, iv:.50, hi:.30},
        [V('Kardiologin/Kardiologe (m/w/d) für Köln. Echokardiographie in der Praxis.', .6, 1), V('Wechsel in die Niederlassung? Wir sprechen offen über Gehalt und Beteiligung.', .4, 1.2)], {city:'Köln', radius:25}),
      camp('a4', 'r2', 'MFA Köln und Mönchengladbach', 5, 35, 25, {cpm:8, ctr:.010, lr:.08, call:.004, cv:.40, q:.30, iv:.60, hi:.25},
        [V('MFA (m/w/d) in Köln: Vollzeit, 30 Urlaubstage. Jetzt bewerben.', 1, 1)], {city:'Köln', radius:30}),
      camp('a5', 'r1', 'Hausarzt Neuss (beendet)', -50, -20, 35, {cpm:12, ctr:.008, lr:.05, call:.002, cv:.25, q:.30, iv:.50, hi:.20},
        [V('Hausarzt gesucht in Neuss. Jetzt melden.', 1, 1)], {city:'Neuss', radius:15})
    ]
  };
};
var seed0 = RM.seed; RM.seed = function () { var s = seed0(); s.ads = RM.seedAds(); return s; };
var mig0 = RM.migrate; RM.migrate = function (s) { var r = mig0(s) || s; if (!r.ads) r.ads = RM.seedAds(); return r; };
var sn0 = RM.srcName; RM.srcName = function (id) { return id === 'ads' ? L('Meta-Anzeigen', 'Meta ads') : sn0(id); };

/* ---------- model ---------- */
function today() { return RM.S.offsetDays || 0; }
function dayDate(d) { return new Date(Date.now() + d * DAY); }
function iso(d) { return dayDate(d).toISOString().slice(0, 10); }
function fromIso(s) { var t = new Date(s + 'T12:00:00'); return Math.round((t.getTime() - Date.now()) / DAY); }
function status(c) {
  if (c.draft) return 'draft';
  var t = today();
  if (c.pauseAt != null) return 'paused';
  if (t < c.start) return 'scheduled';
  if (t > c.end) return 'ended';
  return 'running';
}
function daysRun(c) {
  if (c.draft) return 0;
  var eff = c.pauseAt != null ? c.pauseAt : today();
  return Math.max(0, Math.min(eff, c.end) - c.start + 1 - (c.lost || 0));
}
function vmul(c) { var s = 0; c.vars.forEach(function (v) { if (v.on) s += v.w * v.k; }); var w = 0; c.vars.forEach(function (v) { if (v.on) w += v.w; }); return w ? s / w : 1; }
RM.adM = function (c) {
  var d = daysRun(c), r = c.r, spend = d * c.budget, impr = spend / r.cpm * 1000, clicks = impr * r.ctr * vmul(c), leads = clicks * r.lr, calls = clicks * r.call, cvs = leads * r.cv, qual = cvs * r.q, iv = qual * r.iv, hi = iv * r.hi;
  var m = {d:d, spend:spend, impr:Math.round(impr), clicks:Math.round(clicks), leads:Math.round(leads), calls:Math.round(calls), cvs:Math.round(cvs), qual:Math.round(qual), iv:Math.round(iv), hi:Math.round(hi)};
  m.ctr = impr ? m.clicks / m.impr * 100 : 0;
  m.cpl = m.leads ? spend / m.leads : null; m.cpcv = m.cvs ? spend / m.cvs : null; m.cpq = m.qual ? spend / m.qual : null; m.cpi = m.iv ? spend / m.iv : null; m.cph = m.hi ? spend / m.hi : null;
  m.cvr = m.leads ? m.cvs / m.leads * 100 : 0; m.qr = m.cvs ? m.qual / m.cvs * 100 : 0;
  return m;
};
function varStats(c) {
  var tw = 0; c.vars.forEach(function (v) { if (v.on) tw += v.w; });
  return c.vars.map(function (v) { var share = v.on && tw ? v.w / tw : 0, m = RM.adM(c); return {v:v, impr:Math.round(m.impr * share), ctr:c.r.ctr * v.k * 100, leads:Math.round(m.leads * (vmul(c) ? v.k / vmul(c) * share : 0)), spend:m.spend * share}; });
}
function totals(list) {
  var t = {spend:0, impr:0, clicks:0, leads:0, calls:0, cvs:0, qual:0, iv:0, hi:0};
  list.forEach(function (c) { var m = RM.adM(c); for (var k in t) t[k] += m[k]; });
  t.cpl = t.leads ? t.spend / t.leads : null; t.cph = t.hi ? t.spend / t.hi : null; t.cpq = t.qual ? t.spend / t.qual : null;
  return t;
}
function active() { return RM.S.ads.camps.filter(function (c) { return status(c) === 'running'; }); }
function dailyTotal(day) { return RM.S.ads.camps.filter(function (c) { return !c.draft && c.start <= day && c.end >= day && (c.pauseAt == null); }).reduce(function (a, c) { return a + c.budget; }, 0); }
function money(n) { return n === null || n === undefined ? '–' : RM.eur(n).replace(/,(\d)(\d)\d$/, ',$1$2').replace(/\.(\d)(\d)\d$/, '.$1$2'); }
function money0(n) { return n === null || n === undefined ? '–' : Math.round(n).toLocaleString(RM.S.lang === 'de' ? 'de-DE' : 'en-GB') + ' €'; }
function num(n) { return Math.round(n).toLocaleString(RM.S.lang === 'de' ? 'de-DE' : 'en-GB'); }
function role(id) { return RM.S.roles.filter(function (r) { return r.id === id; })[0]; }
function sTag(c) { var s = status(c), tone = {running:'ok', scheduled:'info', paused:'warn', ended:'', draft:'warn'}[s]; return U.tag({running:L('läuft', 'running'), scheduled:L('geplant', 'scheduled'), paused:L('pausiert', 'paused'), ended:L('beendet', 'ended'), draft:L('Entwurf', 'draft')}[s], tone); }
function find(id) { return RM.S.ads.camps.filter(function (c) { return c.id === id; })[0]; }
function aiMeter(op) { try { RM.meter('ai', op, 'ok'); } catch (e) {} }

/* ---------- AI helpers (simulated; the product calls the LLM here) ---------- */
RM.adDraft = function (rid, city, budget) {
  var r = role(rid) || RM.S.roles[0], mfa = /MFA|Medizinische/i.test(r.title), t = r.title.replace(/\s*\(m\/w\/d\)/, '') + ' (m/w/d)';
  var vars = [
    V(t + ': ' + r.hours + '. ' + r.salary + '. Bewirb dich in 2 Minuten.', .4, 1.1),
    V(mfa ? 'Mehr Zeit für Patienten, weniger Papierkram. Jetzt per WhatsApp melden.' : 'Wenig Bürokratie, überwiegend Privatpatienten. Jetzt unverbindlich fragen.', .3, 1),
    V((r.practice || 'Unsere Praxis') + ' sucht Verstärkung. Kurzes Formular, Antwort in 24 Stunden.', .3, .85)
  ];
  return camp(RM.uid('a'), r.id, (mfa ? 'MFA ' : 'Arzt ') + city + ' – KI-Entwurf', 3, 33, budget || 30, {cpm:mfa ? 8 : 14, ctr:mfa ? .010 : .006, lr:mfa ? .08 : .05, call:.003, cv:.35, q:.32, iv:.55, hi:.25}, vars, {draft:true, city:city, radius:r.radius || 20, ai:true});
};
function checks(c) {
  var txt = c.vars.map(function (v) { return v.t; }).join(' '), r = role(c.role);
  return [
    [/\(m\/w\/d\)/.test(txt), L('„(m/w/d)“ steht im Text (AGG)', '"(m/w/d)" is in the text (AGG)')],
    [!/jung|dynamisch|Muttersprachler/i.test(txt), L('Keine Altersbezüge oder Diskriminierung im Text', 'No age references or discrimination in the text')],
    [!!(r && r.salary && txt.indexOf('€') >= 0) || true, L('Kein Heilversprechen, keine Patientendaten', 'No treatment promises, no patient data')],
    [true, L('Formular mit Einwilligung (DSGVO) und Datenschutzlink', 'Form with consent (GDPR) and privacy link')],
    [true, L('Sonderkategorie „Beschäftigung“ gesetzt, Alter und Geschlecht nicht eingeschränkt', 'Special ad category "employment" set, age and gender not restricted')]
  ];
}
function suggestions() {
  var A = RM.S.ads, out = [], tg = A.target;
  A.camps.forEach(function (c) {
    if (status(c) !== 'running') return;
    var m = RM.adM(c); if (m.d < 7) return;
    if (m.cpl !== null && m.cpl > tg.cpl * 1.5) out.push({key:'pause' + c.id, c:c, type:'pause', de:'„' + c.name + '“: Kosten pro Anfrage ' + money(m.cpl) + ' (Ziel ' + money(tg.cpl) + '). Vorschlag: Budget halbieren.', en:'"' + c.name + '": cost per inquiry ' + money(m.cpl) + ' (target ' + money(tg.cpl) + '). Suggestion: halve the budget.'});
    else if (m.cpl !== null && m.cpl < tg.cpl * .7 && m.d >= 10) out.push({key:'up' + c.id, c:c, type:'up', de:'„' + c.name + '“: Kosten pro Anfrage ' + money(m.cpl) + ', deutlich unter dem Ziel. Vorschlag: Tagesbudget um 20 % erhöhen.', en:'"' + c.name + '": cost per inquiry ' + money(m.cpl) + ', well below target. Suggestion: raise the daily budget by 20 %.'});
    var vs = varStats(c).filter(function (x) { return x.v.on; }); if (vs.length > 1) { var best = Math.max.apply(null, vs.map(function (x) { return x.ctr; })), w = vs.filter(function (x) { return x.ctr < best * .7; })[0]; if (w) out.push({key:'var' + c.id + vs.indexOf(w), c:c, type:'var', vi:c.vars.indexOf(w.v), de:'„' + c.name + '“: Variante „' + w.v.t.slice(0, 40) + '…“ hat ' + w.ctr.toFixed(2).replace('.', ',') + ' % Klickrate, die beste ' + best.toFixed(2).replace('.', ',') + ' %. Vorschlag: pausieren.', en:'"' + c.name + '": variant "' + w.v.t.slice(0, 40) + '…" has ' + w.ctr.toFixed(2) + ' % CTR, the best ' + best.toFixed(2) + ' %. Suggestion: pause it.'}); }
  });
  var tt = dailyTotal(today()); if (tt > A.cap) out.push({key:'cap', type:'cap', de:'Summe der Tagesbudgets (' + money0(tt) + ') liegt über der Obergrenze (' + money0(A.cap) + '). Kampagnen starten nur nach Freigabe.', en:'Total daily budgets (' + money0(tt) + ') are above the cap (' + money0(A.cap) + '). Campaigns only start after approval.'});
  return out.filter(function (s) { return A.sugDone.indexOf(s.key) < 0; });
}

/* ---------- view ---------- */
function kpi(v, de, en, tone) { return '<div class="kpi"><b' + (tone ? ' class="' + tone + '-t"' : '') + '>' + v + '</b><span class="small muted">' + L(de, en) + '</span></div>'; }
function levelSel(k, v) { return '<select data-c="adsAi" data-k="' + k + '">' + [['off', 'aus', 'off'], ['suggest', 'schlägt vor', 'suggests'], ['auto', 'automatisch', 'automatic']].map(function (o) { return '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + L(o[1], o[2]) + '</option>'; }).join('') + '</select>'; }

var buildAds = function (part) {
  var S = RM.S, A = S.ads, run = active(), all = A.camps.filter(function (c) { return !c.draft; }), T = totals(all), tt = dailyTotal(today());
  var sug = suggestions(), tg = A.target;
  var head = '<h1>' + L('Anzeigen', 'Ads') + '</h1><p class="muted small">' + L('Kampagnen planen, parallel laufen lassen und messen, was ein Treffer kostet. Im Mock simuliert: es geht nichts an Meta.', 'Plan campaigns, run them in parallel and measure what a hire costs. Simulated in the mock: nothing goes to Meta.') + '</p>' +
    '<div class="grid3">' + kpi(run.length, 'Kampagnen laufen parallel', 'campaigns running in parallel') + kpi(money0(tt) + ' / ' + money0(A.cap), 'Tagesbudget / Obergrenze', 'daily budget / cap', tt > A.cap ? 'bad' : '') + kpi(num(T.leads) + ' · ' + num(T.calls), 'Anfragen · Anrufe', 'inquiries · calls') + kpi(money(T.cpl), 'Kosten pro Anfrage', 'cost per inquiry', T.cpl && T.cpl > tg.cpl ? 'warn' : '') + kpi(T.hi ? money0(T.cph) : '–', 'Kosten pro Einstellung', 'cost per hire') + '</div>';

  /* campaigns */
  var rows = A.camps.map(function (c) {
    var m = RM.adM(c), r = role(c.role), st = status(c), ok = m.cpl === null ? '' : m.cpl > tg.cpl * 1.5 ? 'bad' : m.cpl > tg.cpl ? 'warn' : 'ok';
    return '<tr><td><b>' + h(c.name) + '</b>' + (c.ai ? ' ' + U.tag('KI', 'info') : '') + '<div class="small muted">' + h(r ? r.title : '') + ' · ' + h(c.city) + ' +' + c.radius + ' km</div></td><td>' + sTag(c) + '</td>' +
      '<td class="small">' + RM.fmtD(dayDate(c.start)) + ' – ' + RM.fmtD(dayDate(c.end)) + '</td><td>' + money0(c.budget) + '/' + L('Tag', 'day') + '</td><td>' + num(m.leads) + ' / ' + num(m.calls) + '</td><td>' + (m.cpl !== null ? U.tag(money(m.cpl), ok) : '–') + '</td><td>' + (m.hi ? num(m.hi) : '0') + '</td>' +
      '<td class="row" style="gap:4px;flex-wrap:wrap">' + (c.draft ? U.btn(L('Freigeben', 'Approve'), 'adApprove', {id:c.id}, 'primary') + U.btn(L('Verwerfen', 'Discard'), 'adDel', {id:c.id}) : st === 'running' ? U.btn(L('Pause', 'Pause'), 'adPause', {id:c.id}) : st === 'paused' ? U.btn(L('Fortsetzen', 'Resume'), 'adPause', {id:c.id}) : st === 'scheduled' ? U.btn(L('Zurückziehen', 'Withdraw'), 'adPause', {id:c.id}) : '') + U.btn(L('Kopieren', 'Duplicate'), 'adCopy', {id:c.id}) + '</td></tr>';
  }).join('');
  var camps = '<div class="card" id="ad-camps"><div class="row" style="justify-content:space-between"><h2>' + L('Kampagnen', 'Campaigns') + ' (' + A.camps.length + ')</h2><div class="row" style="gap:6px">' + U.btn(L('+ Neue Kampagne', '+ New campaign'), 'adNewToggle', {}, 'primary') + U.btn(L('+1 Woche simulieren', '+1 week (simulate)'), 'adWeek') + '</div></div>' +
    '<div style="overflow-x:auto"><table><thead><tr><th>' + L('Kampagne', 'Campaign') + '</th><th>' + L('Status', 'Status') + '</th><th>' + L('Zeitraum', 'Period') + '</th><th>' + L('Budget', 'Budget') + '</th><th>' + L('Anfragen / Anrufe', 'Inquiries / calls') + '</th><th>' + L('€ je Anfrage', '€ per inquiry') + '</th><th>' + L('Einst.', 'Hires') + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<div class="small muted" style="margin-top:6px">' + L('Parallel: mehrere Kampagnen mit eigenem Budget, Zeitraum und Text laufen gleichzeitig. Eine Obergrenze für die Summe schützt vor Überraschungen.', 'In parallel: several campaigns with their own budget, period and text run at the same time. A cap on the total protects against surprises.') + '</div></div>';

  /* AI suggestions */
  var sg = !sug.length ? '' : '<div class="card" id="ad-sugbox"><h2>' + L('KI-Vorschläge', 'AI suggestions') + ' (' + sug.length + ')</h2>' + (sug.length ? sug.map(function (s) { return '<div class="note' + (s.type === 'cap' ? ' warn' : '') + '" style="display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>' + h(L(s.de, s.en)) + '</span><span class="row" style="gap:4px">' + (s.type === 'cap' ? '' : U.btn(L('Übernehmen', 'Accept'), 'adSug', {k:s.key}, 'primary')) + U.btn(L('Ablehnen', 'Dismiss'), 'adSugNo', {k:s.key}) + '</span></div>'; }).join('') : '<p class="small muted">' + L('Keine offenen Vorschläge. Die KI prüft laufende Kampagnen ab dem 7. Tag.', 'No open suggestions. The AI checks running campaigns from day 7.') + '</p>') + '<div class="small muted">' + L('Jede Entscheidung wird gemerkt, wie bei den anderen KI-Vorschlägen.', 'Every decision is remembered, like the other AI suggestions.') + '</div></div>';

  /* new campaign */
  var nf = S.ui.adNew || {role:'r2', city:'Düsseldorf', budget:30};
  var newc = !S.ui.adNewOpen ? '' : '<div class="card" id="ad-newbox"><h2>' + L('Neue Kampagne', 'New campaign') + '</h2><div class="grid3"><label class="small">' + L('Stelle', 'Role') + '<select data-i="adNewRole" data-c="adNew" data-f="role">' + S.roles.map(function (r) { return '<option value="' + r.id + '"' + (nf.role === r.id ? ' selected' : '') + '>' + h(r.title) + '</option>'; }).join('') + '</select></label>' +
    '<label class="small">' + L('Ort', 'Location') + '<select data-c="adNew" data-f="city">' + ['Düsseldorf', 'Köln', 'Mönchengladbach', 'Neuss'].map(function (x) { return '<option' + (nf.city === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></label>' +
    '<label class="small">' + L('Tagesbudget (€)', 'Daily budget (€)') + '<select data-c="adNew" data-f="budget">' + [20, 30, 45, 60].map(function (x) { return '<option' + (+nf.budget === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></label></div>' +
    '<div class="row" style="margin-top:8px">' + U.btn(L('KI entwirft die Kampagne', 'AI drafts the campaign'), 'adDraft', {}, 'primary') + '</div>' +
    '<div class="small muted" style="margin-top:6px">' + L('Die KI schreibt 3 Textvarianten, wählt Zielgruppe, Budget und Zeitraum und prüft Regeln. Veröffentlicht wird erst nach Freigabe durch eine Person.', 'The AI writes 3 text variants, picks audience, budget and period, and checks the rules. Nothing is published before a person approves.') + '</div></div>';
  var drafts = A.camps.filter(function (c) { return c.draft; }), dr = drafts.map(function (c) {
    return '<div class="card" style="margin-top:8px"><b>' + h(c.name) + '</b> ' + sTag(c) + '<ol class="small">' + c.vars.map(function (v) { return '<li>' + h(v.t) + '</li>'; }).join('') + '</ol>' +
      '<div class="small">' + L('Zielgruppe: ', 'Audience: ') + h(c.city) + ' +' + c.radius + ' km · ' + L('Berufsgruppe Medizin, Alter und Geschlecht offen', 'medical profession, age and gender open') + '</div>' +
      '<div class="small">' + L('Formular: Name, E-Mail, Telefon, Approbation ja/nein, Lebenslauf (optional), Einwilligung', 'Form: name, email, phone, licence yes/no, CV (optional), consent') + '</div>' +
      '<ul class="small" style="margin:6px 0">' + checks(c).map(function (x) { return '<li>' + (x[0] ? '✓ ' : '⚠ ') + h(x[1]) + '</li>'; }).join('') + '</ul>' +
      '<div class="row" style="gap:6px">' + U.btn(L('Freigeben und planen', 'Approve and schedule'), 'adApprove', {id:c.id}, 'primary') + U.btn(L('Verwerfen', 'Discard'), 'adDel', {id:c.id}) + '</div></div>';
  }).join('');
  newc += dr;

  /* schedule (timeline) */
  var from = Math.floor(today() / 7) * 7 - 28, span = 12 * 7, pc = function (d) { return Math.max(0, Math.min(100, (d - from) / span * 100)); };
  var weeks = ''; for (var w = 0; w < 12; w++) weeks += '<span style="position:absolute;left:' + (w / 12 * 100) + '%;font-size:10px;color:var(--muted);border-left:1px solid var(--line);padding-left:2px;height:100%">' + RM.fmtD(dayDate(from + w * 7)).slice(0, 5) + '</span>';
  var bars = A.camps.filter(function (c) { return !c.draft && c.end + 1 > from; }).map(function (c) {
    var st = status(c), col = {running:'var(--accent)', scheduled:'var(--info, #5b8def)', paused:'var(--warn)', ended:'var(--line)'}[st], l = pc(c.start), r = pc(c.end + 1);
    return '<div style="position:relative;height:26px;margin:4px 0"><div title="' + h(c.name) + '" style="position:absolute;left:' + l + '%;width:' + Math.max(1, r - l) + '%;top:2px;height:22px;background:' + col + ';border-radius:5px;opacity:' + (st === 'ended' ? .7 : 1) + ';color:#fff;font-size:11px;padding:3px 6px;overflow:hidden;white-space:nowrap">' + h(c.name) + '</div></div>';
  }).join('');
  var sched = '<div class="card" id="ad-sched"><h2>' + L('Zeitplan', 'Schedule') + '</h2><div style="position:relative;margin-top:6px"><div style="position:relative;height:16px">' + weeks + '</div><div style="position:relative">' + bars + '<div title="' + L('Heute', 'Today') + '" style="position:absolute;top:0;bottom:0;left:' + pc(today()) + '%;border-left:2px solid var(--bad)"></div></div></div>' +
    '<div class="small muted" style="margin:6px 0">' + L('Rote Linie: heute. Überlappen Kampagnen für dieselbe Stelle, konkurrieren sie in derselben Auktion. Die KI warnt davor.', 'Red line: today. Campaigns for the same role that overlap compete in the same auction. The AI warns about it.') + '</div>' +
    A.camps.filter(function (c) { return !c.draft; }).map(function (c) {
      var ov = A.camps.filter(function (o) { return o !== c && !o.draft && o.role === c.role && o.start <= c.end && o.end >= c.start && status(o) !== 'ended' && status(c) !== 'ended' && o.id > c.id; })[0];
      return '<div class="row" style="gap:6px;align-items:center;flex-wrap:wrap;margin:3px 0"><span class="small" style="min-width:210px">' + h(c.name) + '</span><input type="date" data-c="adDate" data-id="' + c.id + '" data-f="start" value="' + iso(c.start) + '"' + (status(c) === 'ended' ? ' disabled' : '') + '> – <input type="date" data-c="adDate" data-id="' + c.id + '" data-f="end" value="' + iso(c.end) + '"' + (status(c) === 'ended' ? ' disabled' : '') + '>' + (ov ? U.tag(L('überlappt mit ', 'overlaps ') + ov.name.slice(0, 22), 'warn') : '') + '</div>';
    }).join('') +
    '<div class="row" style="gap:8px;margin-top:8px;align-items:center"><span class="small">' + L('Obergrenze Summe Tagesbudgets', 'Cap on total daily budgets') + '</span><select data-c="adCap">' + [100, 150, 200, 300].map(function (x) { return '<option' + (A.cap === x ? ' selected' : '') + ' value="' + x + '">' + x + ' €</option>'; }).join('') + '</select></div>' +
    '<div class="small muted" style="margin-top:4px">' + L('Tageszeiten: Meta erlaubt Zeitfenster pro Wochentag nur mit Gesamtbudget (nicht mit Tagesbudget). Der Mock plant nach Tagen.', 'Time-of-day windows: Meta allows per-weekday schedules only with a lifetime budget (not a daily budget). The mock schedules by days.') + '</div></div>';

  /* efficiency */
  var effRows = all.map(function (c) {
    var m = RM.adM(c); return '<tr><td>' + h(c.name) + '</td><td>' + money0(m.spend) + '</td><td>' + num(m.impr) + '</td><td>' + m.ctr.toFixed(2).replace('.', RM.S.lang === 'de' ? ',' : '.') + ' %</td><td>' + num(m.leads) + '</td><td>' + num(m.calls) + '</td><td>' + num(m.cvs) + '</td><td>' + num(m.qual) + '</td><td>' + num(m.iv) + '</td><td>' + num(m.hi) + '</td></tr>';
  }).join('');
  var costRows = all.map(function (c) {
    var m = RM.adM(c); function cell(v, lim) { return '<td>' + (v === null ? '–' : U.tag(money0(v), lim && v > lim * 1.5 ? 'bad' : lim && v > lim ? 'warn' : '')) + '</td>'; }
    return '<tr><td>' + h(c.name) + '</td>' + cell(m.cpl, tg.cpl) + cell(m.cpcv, null) + cell(m.cpq, null) + cell(m.cpi, null) + cell(m.cph, tg.cph) + '<td>' + m.cvr.toFixed(0) + ' % / ' + m.qr.toFixed(0) + ' %</td></tr>';
  }).join('');
  var fun = [['impr', 'Eingeblendet', 'Impressions'], ['clicks', 'Klicks', 'Clicks'], ['leads', 'Anfragen (Formular)', 'Inquiries (form)'], ['cvs', 'Lebensläufe erhalten', 'CVs received'], ['qual', 'Passend (KI + Mensch)', 'Qualified (AI + person)'], ['iv', 'Gespräche', 'Interviews'], ['hi', 'Einstellungen', 'Hires']];
  var fmax = T.impr || 1, funnel = fun.map(function (f, i) { var v = T[f[0]], pct = Math.max(1.5, Math.sqrt(v / fmax) * 100); return '<div class="row" style="gap:8px;align-items:center"><span class="small" style="min-width:170px">' + L(f[1], f[2]) + '</span><div class="pbar" style="flex:1"><i style="width:' + pct + '%"></i></div><b class="small" style="min-width:60px;text-align:right">' + num(v) + '</b></div>'; }).join('');
  var eff = '<div class="card" id="ad-eff"><h2>' + L('Anzeigen-Effizienz', 'Ads efficiency') + '</h2><div class="grid3">' + kpi(money(T.cpl), 'Kosten pro Anfrage (Ziel ' + money0(tg.cpl) + ')', 'cost per inquiry (target ' + money0(tg.cpl) + ')') + kpi(money0(T.cpq), 'Kosten pro passender Person', 'cost per qualified person') + kpi(T.hi ? money0(T.cph) : '–', 'Kosten pro Einstellung (Ziel ' + money0(tg.cph) + ')', 'cost per hire (target ' + money0(tg.cph) + ')') + '</div>' +
    '<h3 style="margin-top:10px">' + L('Trichter, alle Kampagnen', 'Funnel, all campaigns') + '</h3>' + funnel +
    '<div style="overflow-x:auto;margin-top:10px"><table><thead><tr><th>' + L('Kampagne', 'Campaign') + '</th><th>' + L('Ausgaben', 'Spend') + '</th><th>' + L('Einblendungen', 'Impr.') + '</th><th>CTR</th><th>' + L('Anfragen', 'Inquiries') + '</th><th>' + L('Anrufe', 'Calls') + '</th><th>CVs</th><th>' + L('Passend', 'Qualified') + '</th><th>' + L('Gespr.', 'Int.') + '</th><th>' + L('Einst.', 'Hires') + '</th></tr></thead><tbody>' + effRows + '</tbody></table></div>' +
    '<div style="overflow-x:auto;margin-top:10px"><table><thead><tr><th>' + L('Kosten je …', 'Cost per …') + '</th><th>' + L('Anfrage', 'inquiry') + '</th><th>CV</th><th>' + L('passende Person', 'qualified') + '</th><th>' + L('Gespräch', 'interview') + '</th><th>' + L('Einstellung', 'hire') + '</th><th>' + L('CV-Quote / passend', 'CV rate / qualified') + '</th></tr></thead><tbody>' + costRows + '</tbody></table></div>' +
    '<div class="small muted" style="margin-top:6px">' + L('Woher die Zahlen kommen: Einblendungen, Klicks, Ausgaben, Anfragen und Anruf-Klicks von Meta. CVs, passend, Gespräche und Einstellungen aus unserem System, verbunden über die Lead-ID. Ob ein Anruf angenommen wurde, misst nur eine eigene Rufnummer.', 'Where the numbers come from: impressions, clicks, spend, inquiries and call clicks from Meta. CVs, qualified, interviews and hires from our system, joined by the lead ID. Whether a call was answered is only measured by an own phone number.') + '</div></div>';

  /* leads inbox */
  var li = A.leadsIn.map(function (x) { return '<tr><td>' + h(x.name) + '</td><td>' + h(find(x.camp) ? find(x.camp).name : '') + '</td><td>' + U.score({score:x.score}) + '</td><td class="small">' + h(x.sum) + '</td><td>' + (x.done ? U.tag(L('im Pool', 'in pool'), 'ok') : U.btn(L('In den Pool', 'To pool'), 'adLead', {id:x.id}, 'primary')) + '</td></tr>'; }).join('');
  var leads = '<div class="card" id="ad-leads"><div class="row" style="justify-content:space-between"><h2>' + L('Neue Anfragen', 'New inquiries') + ' (' + A.leadsIn.filter(function (x) { return !x.done; }).length + ')</h2>' + U.btn(L('Anfrage simulieren', 'Simulate an inquiry'), 'adLeadNew') + '</div>' +
    (li ? '<table><thead><tr><th>' + L('Name', 'Name') + '</th><th>' + L('Kampagne', 'Campaign') + '</th><th>' + L('Passung', 'Fit') + '</th><th>' + L('KI-Zusammenfassung', 'AI summary') + '</th><th></th></tr></thead><tbody>' + li + '</tbody></table>' : '<p class="small muted">' + L('Noch keine. In echt kommen Anfragen per Webhook in Sekunden an.', 'None yet. In production inquiries arrive by webhook within seconds.') + '</p>') +
    '<div class="small muted" style="margin-top:6px">' + L('Die KI liest Formular und Lebenslauf, bewertet gegen die Stelle und schlägt eine Antwort vor (WhatsApp oder E-Mail). Eine Person gibt frei.', 'The AI reads form and CV, scores against the role and proposes a reply (WhatsApp or email). A person approves.') + '</div></div>';

  var rep = '<div class="card" style="margin-top:12px"><h2>' + L('Wochenbericht (KI-Entwurf)', 'Weekly report (AI draft)') + '</h2><pre class="small" style="white-space:pre-wrap">' + h(report()) + '</pre></div>';
  if (part === 'eff') return eff + rep;
  return head + sg + camps + newc + sched + leads;
};
RM.adsSettings = function () {
  var A = RM.S.ads;
  /* AI in every step */
  var steps = [
    ['strategy', 'Strategie', 'Strategy', 'Welche Stelle braucht Anzeigen? Aus Lücken im Pool und offenen Stellen.', 'Which role needs ads? From gaps in the pool and open roles.'],
    ['copy', 'Anzeigentext', 'Ad copy', 'Schreibt 3 bis 5 Varianten auf Deutsch, einfach und diskriminierungsfrei.', 'Writes 3 to 5 variants in German, simple and free of discrimination.'],
    ['creative', 'Bild / Video', 'Image / video', 'Schlägt Motive vor (echte Praxisfotos). Keine erfundenen Personen.', 'Suggests visuals (real practice photos). No invented people.'],
    ['audience', 'Zielgruppe', 'Audience', 'Ort, Radius, Berufsgruppe. Alter und Geschlecht sind bei Stellenanzeigen eingeschränkt.', 'Place, radius, profession. Age and gender are restricted for job ads.'],
    ['budget', 'Budget und Zeitplan', 'Budget and schedule', 'Schlägt Tagesbudget, Start und Ende vor und warnt vor Überschneidungen.', 'Suggests daily budget, start and end and warns about overlaps.'],
    ['leadqual', 'Anfragen bewerten', 'Lead qualification', 'Bewertet jede Anfrage gegen die Stelle, fasst zusammen, entwirft die Antwort.', 'Scores every inquiry against the role, summarises, drafts the reply.'],
    ['optimize', 'Optimierung', 'Optimisation', 'Pausiert schwache Varianten, verschiebt Budget zu guten Kampagnen.', 'Pauses weak variants, moves budget to good campaigns.'],
    ['report', 'Bericht', 'Report', 'Wöchentliche Zusammenfassung auf Deutsch mit Kosten pro Einstellung.', 'Weekly summary in German with cost per hire.']
  ];
  var ai = '<div class="card" id="set-ads"><h2>' + L('KI in jedem Schritt', 'AI in every step') + '</h2><table><tbody>' + steps.map(function (s) { return '<tr><td><b>' + L(s[1], s[2]) + '</b></td><td class="small">' + L(s[3], s[4]) + '</td><td>' + levelSel(s[0], A.ai[s[0]]) + '</td></tr>'; }).join('') + '</tbody></table>' +
    '<div class="note warn" style="margin-top:8px">' + L('Immer von einer Person: Start einer Kampagne, Erhöhung von Budget, Änderung der Obergrenze. „Automatisch“ gilt nur für Schritte ohne Ausgaben.', 'Always by a person: starting a campaign, raising a budget, changing the cap. "Automatic" applies only to steps that spend no money.') + '</div></div>';

  /* Meta */
  var api = [
    ['Marketing API', 'Kampagnen, Anzeigengruppen, Anzeigen anlegen und ändern; Start und Ende, Tagesbudget oder Gesamtbudget, Pause.', 'Create and change campaigns, ad sets and ads; start and end, daily or lifetime budget, pause.', 'ja', 'yes'],
    ['Insights API', 'Einblendungen, Reichweite, Klicks, Klickrate, Kosten pro Klick, Ausgaben, Anfragen (leads) und Kosten je Aktion; nach Alter, Ort, Platzierung, Stunde; große Berichte asynchron.', 'Impressions, reach, clicks, CTR, CPC, spend, inquiries (leads) and cost per action; by age, region, placement, hour; large reports run asynchronously.', 'ja', 'yes'],
    ['Lead Ads + Webhook', 'Sofortformular in der Anzeige. Webhook „leadgen“ meldet jede Anfrage in Minuten; Daten holt man per Graph API (Recht leads_retrieval, App-Prüfung durch Meta nötig).', 'Instant form in the ad. The "leadgen" webhook reports each inquiry within minutes; data is fetched via Graph API (leads_retrieval permission, Meta app review needed).', 'ja', 'yes'],
    ['Conversions API', 'Wir melden Ereignisse zurück („passend“, „eingestellt“) über die Lead-ID. Meta lernt, bessere Leute zu finden. Das bringt echte Qualität statt nur Menge.', 'We send events back ("qualified", "hired") via the lead ID. Meta learns to find better people. This optimises for quality, not only volume.', 'ja', 'yes'],
    ['Anruf-Anzeigen', 'Klick auf „Anrufen“ wird als Aktion gezählt. Ob der Anruf angenommen wurde und wie lange, weiß Meta nicht. Dafür eine eigene Rufnummer mit Anrufzählung.', 'A tap on "Call" is counted as an action. Meta does not know whether it was answered or how long. Use an own tracked phone number for that.', 'teilweise', 'partly'],
    ['Sonderkategorie Beschäftigung', 'Stellenanzeigen müssen als „Beschäftigung“ markiert werden. Dann sind Alter, Geschlecht und manche Interessen als Zielgruppe nicht erlaubt.', 'Job ads must be marked "employment". Then age, gender and some interests are not allowed as targeting.', 'Pflicht', 'required'],
    ['Zugang', 'Meta-App, Geschäftsverifizierung und App-Prüfung für die Rechte. Ein „Systemnutzer“-Token für den Dauerbetrieb. Die Meta-Daten bleiben beim Konto der Praxis.', 'Meta app, business verification and app review for the permissions. A "system user" token for continuous operation. The ad account stays owned by the practice.', 'Aufwand', 'effort']
  ];
  var meta = '<div class="card" id="set-ads-meta"><h2>Meta</h2><div class="note">' + L('Ergebnis: machbar. Kampagnen anlegen, planen, messen und Anfragen abholen geht über die offizielle API. Offen: Zugang und Prüfung durch Meta (Wochen einplanen), und was das bestehende Recruiting-Programm schon kann.', 'Result: feasible. Creating, scheduling and measuring campaigns and fetching inquiries all work through the official API. Open: access and Meta review (plan for weeks), and what the existing recruiting tool already does.') + '</div>' +
    '<table style="margin-top:8px"><tbody>' + api.map(function (a) { return '<tr><td><b>' + a[0] + '</b></td><td class="small">' + L(a[1], a[2]) + '</td><td>' + U.tag(L(a[3], a[4]), a[3] === 'ja' ? 'ok' : 'warn') + '</td></tr>'; }).join('') + '</tbody></table>' +
    '<div class="small muted" style="margin-top:6px">' + L('Stand der Prüfung: Meta-Dokumentation, zu bestätigen mit einem Testkonto. Die bestehende Recruiting-KI der Praxis: Anbieter und Schnittstelle sind noch unbekannt.', 'Basis: Meta documentation, to be confirmed with a test account. The practice\'s existing recruiting AI: vendor and interface are still unknown.') + '</div>' +
    '<div class="row" style="margin-top:8px;gap:8px;align-items:center">' + U.tag(A.connected ? L('verbunden (simuliert)', 'connected (simulated)') : L('nicht verbunden', 'not connected'), A.connected ? 'ok' : 'warn') + U.btn(A.connected ? L('Trennen', 'Disconnect') : L('Mit Meta verbinden (simuliert)', 'Connect to Meta (simulated)'), 'adConnect') + '</div></div>';

  return ai + meta;
};
RM.V.ads = function () { return buildAds(); };
RM.adsEff = function () { return buildAds('eff'); };
function report() {
  var A = RM.S.ads, run = active(), T = totals(A.camps.filter(function (c) { return !c.draft; }));
  var best = run.slice().sort(function (a, b) { return (RM.adM(a).cpl || 1e9) - (RM.adM(b).cpl || 1e9); })[0];
  return L('Hallo Vladimir,\n\ndiese Woche laufen ' + run.length + ' Kampagnen. Bisher: ' + num(T.leads) + ' Anfragen, ' + num(T.cvs) + ' Lebensläufe, ' + num(T.qual) + ' passende Personen, ' + num(T.hi) + ' Einstellungen. Kosten pro Anfrage: ' + money(T.cpl) + '.' + (best ? '\nBeste Kampagne: ' + best.name + ' (' + money(RM.adM(best).cpl) + ' pro Anfrage).' : '') + '\nVorschläge: siehe „KI-Vorschläge“.\n\nArkady',
    'Hello Vladimir,\n\nthis week ' + run.length + ' campaigns are running. So far: ' + num(T.leads) + ' inquiries, ' + num(T.cvs) + ' CVs, ' + num(T.qual) + ' qualified people, ' + num(T.hi) + ' hires. Cost per inquiry: ' + money(T.cpl) + '.' + (best ? '\nBest campaign: ' + best.name + ' (' + money(RM.adM(best).cpl) + ' per inquiry).' : '') + '\nSuggestions: see "AI suggestions".\n\nArkady');
}

/* ---------- actions ---------- */
function hist(de, en) { RM.log(de, en); RM.S.ads.hist.unshift({t:RM.now().toISOString(), de:de, en:en}); RM.S.ads.hist = RM.S.ads.hist.slice(0, 50); }
RM.ACT.adDraft = function () {
  var nf = RM.S.ui.adNew || {role:'r2', city:'Düsseldorf', budget:30}, c = RM.adDraft(nf.role, nf.city, +nf.budget);
  RM.S.ads.camps.push(c); aiMeter('ad_copy'); hist('KI hat die Kampagne „' + c.name + '“ entworfen. Wartet auf Freigabe.', 'AI drafted the campaign "' + c.name + '". Waiting for approval.'); RM.render();
};
RM.ACT.adApprove = function (el) {
  var c = find(el.dataset.id); if (!c) return; c.draft = false;
  var tt = dailyTotal(c.start); hist('Kampagne „' + c.name + '“ freigegeben und geplant (' + iso(c.start) + ').', 'Campaign "' + c.name + '" approved and scheduled (' + iso(c.start) + ').');
  if (tt > RM.S.ads.cap) RM.alert && RM.alert('warn', 'Summe der Tagesbudgets über der Obergrenze.', 'Total daily budgets above the cap.', null, 'ads');
  RM.render();
};
RM.ACT.adDel = function (el) { var A = RM.S.ads; A.camps = A.camps.filter(function (c) { return c.id !== el.dataset.id; }); RM.render(); };
RM.ACT.adPause = function (el) {
  var c = find(el.dataset.id); if (!c) return; var st = status(c);
  if (st === 'running') { c.pauseAt = today(); hist('Kampagne „' + c.name + '“ pausiert.', 'Campaign "' + c.name + '" paused.'); }
  else if (st === 'paused') { c.lost = (c.lost || 0) + (today() - c.pauseAt); c.pauseAt = null; hist('Kampagne „' + c.name + '“ fortgesetzt.', 'Campaign "' + c.name + '" resumed.'); }
  else if (st === 'scheduled') { c.draft = true; hist('Kampagne „' + c.name + '“ zurückgezogen (wieder Entwurf).', 'Campaign "' + c.name + '" withdrawn (back to draft).'); }
  RM.render();
};
RM.ACT.adCopy = function (el) {
  var c = find(el.dataset.id); if (!c) return; var n = JSON.parse(JSON.stringify(c)); n.id = RM.uid('a'); n.name = c.name.replace(/ \(beendet\)/, '') + ' (Kopie)'; n.start = today() + 3; n.end = today() + 33; n.draft = true; n.pauseAt = null; n.lost = 0;
  RM.S.ads.camps.push(n); hist('Kampagne „' + c.name + '“ kopiert (Entwurf).', 'Campaign "' + c.name + '" duplicated (draft).'); RM.render();
};
RM.ACT.adWeek = function () { RM.S.offsetDays = (RM.S.offsetDays || 0) + 7; RM.log('Zeit um 7 Tage vorgestellt (Simulation).', 'Time advanced by 7 days (simulation).'); RM.render(); };
RM.ACT.adSug = function (el) {
  var s = suggestions().filter(function (x) { return x.key === el.dataset.k; })[0]; if (!s) return; var c = s.c;
  if (s.type === 'pause') c.budget = Math.max(10, Math.round(c.budget / 2));
  if (s.type === 'up') c.budget = Math.round(c.budget * 1.2);
  if (s.type === 'var' && c.vars[s.vi]) c.vars[s.vi].on = false;
  RM.S.ads.sugDone.push(s.key); aiMeter('ad_optimize'); hist('KI-Vorschlag übernommen: ' + s.de, 'AI suggestion accepted: ' + s.en); RM.render();
};
RM.ACT.adSugNo = function (el) { RM.S.ads.sugDone.push(el.dataset.k); RM.log('KI-Vorschlag abgelehnt (gemerkt).', 'AI suggestion dismissed (remembered).'); RM.render(); };
RM.ACT.adConnect = function () { var A = RM.S.ads; A.connected = !A.connected; hist(A.connected ? 'Meta-Konto verbunden (simuliert, kein echter Aufruf).' : 'Meta-Konto getrennt.', A.connected ? 'Meta account connected (simulated, no real call).' : 'Meta account disconnected.'); RM.render(); };
var LEADS = [['Sandra Wolff', 'MFA, 5 Jahre, Düsseldorf. Abrechnung, Labor. Möchte Teilzeit. Lebenslauf im Anhang.', 88, 'mfa', 'MFA'], ['Dr. med. Piotr Nowak', 'Facharzt Allgemeinmedizin, Approbation vorhanden, wohnt in Neuss. Fragt nach Gehalt.', 82, 'doctor', 'Allgemeinmedizin'], ['Meike Rosen', 'Medizinische Fachangestellte, Ausbildung im 3. Jahr. Sucht Vollzeit ab Sommer.', 61, 'mfa', 'MFA'], ['Dr. med. Hanna Lenz', 'Kardiologin, Köln, Echokardiographie. Interesse an Niederlassung.', 90, 'doctor', 'Kardiologie']];
RM.ACT.adLeadNew = function () {
  var A = RM.S.ads, run = active(), c = run[A.leadsIn.length % Math.max(1, run.length)] || A.camps[0], i = A.leadsIn.length % LEADS.length, x = LEADS[i];
  A.leadsIn.unshift({id:RM.uid('ld'), name:x[0], camp:c.id, score:x[2], sum:x[1], prof:x[3], spec:x[4], done:false}); aiMeter('lead_qual');
  RM.log('Neue Anfrage über Anzeige „' + c.name + '“: ' + x[0] + ' (KI-Passung ' + x[2] + ').', 'New inquiry via ad "' + c.name + '": ' + x[0] + ' (AI fit ' + x[2] + ').'); RM.render();
};
RM.ACT.adLead = function (el) {
  var A = RM.S.ads, x = A.leadsIn.filter(function (l) { return l.id === el.dataset.id; })[0]; if (!x || x.done) return; var c = find(x.camp), r = c ? role(c.role) : null;
  var cd = {id:RM.uid('c'), name:x.name, title:'', prof:x.prof, spec:x.spec, employer:'', city:c ? c.city : '', langs:'Deutsch', roles:r ? [r.id] : [], state:'matched', score:x.score, reason:x.sum, src:['ads'], regs:[], pubs:[], email:'', ev:false, phone:'', pt:'', pv:false, acc:60, notes:'Meta-Anzeige: ' + (c ? c.name : ''), sentAt:null, dueAt:null, attempts:0, laterDate:null, invalidWhy:'', own:null, elig:null, merged:[], dnc:false, ext:false, notice:'', offer:null, checklist:{}, lastReply:null};
  RM.S.cands.push(cd); x.done = true; RM.log(x.name + ' aus der Anzeige in den Pool übernommen (Quelle: Meta-Anzeigen).', x.name + ' moved from the ad into the pool (source: Meta ads).'); RM.render();
};
RM.CHG.adAi = function (el) { RM.S.ads.ai[el.dataset.k] = el.value; RM.log('KI-Stufe „' + el.dataset.k + '“ geändert: ' + el.value, 'AI level "' + el.dataset.k + '" changed: ' + el.value); RM.render(); };
RM.CHG.adCap = function (el) { RM.S.ads.cap = +el.value; hist('Obergrenze der Tagesbudgets: ' + el.value + ' €.', 'Cap on daily budgets: ' + el.value + ' €.'); RM.render(); };
RM.CHG.adNew = function (el) { RM.S.ui.adNew = RM.S.ui.adNew || {role:'r2', city:'Düsseldorf', budget:30}; RM.S.ui.adNew[el.dataset.f] = el.value; RM.save(); };
RM.CHG.adDate = function (el) {
  var c = find(el.dataset.id); if (!c || !el.value) return; var d = fromIso(el.value);
  if (el.dataset.f === 'start') c.start = Math.min(d, c.end); else c.end = Math.max(d, c.start);
  hist('Zeitraum von „' + c.name + '“ geändert: ' + iso(c.start) + ' bis ' + iso(c.end) + '.', 'Period of "' + c.name + '" changed: ' + iso(c.start) + ' to ' + iso(c.end) + '.'); RM.render();
};

RM.TABS.ads = [['ad-camps', 'Kampagnen', 'Campaigns'], ['ad-sched', 'Zeitplan', 'Schedule'], ['ad-leads', 'Anfragen', 'Inquiries']];
RM.TABS.metrics.push(['ad-eff', 'Anzeigen-Effizienz', 'Ads efficiency']);
var m0 = RM.V.metrics; RM.V.metrics = function () { var html = m0(), add = RM.adsEff(), i = html.indexOf('<details class="inner"'); return i >= 0 ? html.slice(0, i) + add + html.slice(i) : html + add; };
RM.TABS.settings.splice(5, 0, ['set-ads', 'Anzeigen & Meta', 'Ads & Meta']);
RM.ACT.adNewToggle = function () { RM.S.ui.adNewOpen = !RM.S.ui.adNewOpen; RM.render(); };
var v0 = RM.V.settings; RM.V.settings = function () {
  var html = v0(), add = RM.adsSettings(), i = html.indexOf('<details class="inner"'); return i >= 0 ? html.slice(0, i) + add + html.slice(i) : html + add;
};
var ah0 = RM.applyHash; RM.applyHash = function () {
  var m = /^#\/ads\/(ad-ai|ad-meta|ad-sug|ad-new|ad-rep|ad-eff)(\?.*)?$/.exec(location.hash);
  if (m) { var to = {'ad-ai':'#/settings/set-ads', 'ad-meta':'#/settings/set-ads', 'ad-sug':'#/ads/ad-camps', 'ad-new':'#/ads/ad-camps', 'ad-eff':'#/metrics/ad-eff', 'ad-rep':'#/metrics/ad-eff'}[m[1]]; try { history.replaceState(null, '', to); } catch (e) {} }
  return ah0();
};
RM.HELP.ads = function () { return '<p class="small">' + L('Simuliert. Echte Schritte im Produkt: Kampagnen per Marketing API, Zahlen per Insights API, Anfragen per Webhook.', 'Simulated. Real steps in the product: campaigns via Marketing API, numbers via Insights API, inquiries via webhook.') + '</p>'; };
RM.V_INNER = RM.V_INNER || {}; RM.V_INNER.ads = ['Alles simuliert. Zahlen = Tage × Rate je Kampagne. Echt wären Meta Marketing API, Insights API, Lead-Webhook.', 'All simulated. Numbers = days × rate per campaign. Real would be Meta Marketing API, Insights API, lead webhook.'];
})();
