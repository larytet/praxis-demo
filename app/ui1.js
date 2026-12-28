/* UI part 1: shell, helpers, overview, roles, settings, bell, toasts */
(function () {
var h = RM.esc, L = function (a, b) { return RM.L(a, b); };
var U = RM.U = {};
RM.V = {}; RM.ACT = {}; RM.CHG = {}; RM.INNER = {}; RM.HELP = {};

U.tag = function (t, tone) { return '<span class="tag ' + (tone || '') + '">' + h(t) + '</span>'; };
U.stateTag = function (c) { return U.tag(RM.stateLbl(c.state), RM.STATE_TONE[c.state]); };
U.btn = function (label, act, data, cls) { var d = ''; for (var k in (data || {})) d += ' data-' + k + '="' + h(data[k]) + '"'; return '<button class="btn ' + (cls || '') + '" data-a="' + act + '"' + d + '>' + label + '</button>'; };
U.scoreCls = function (s) { return s >= 80 ? 'hi' : s >= 60 ? 'mid' : 'lo'; };
U.score = function (c) { return c.score ? '<span class="score ' + U.scoreCls(c.score) + '" title="' + h(L('Passung zur Stelle', 'Fit to the role')) + '">' + c.score + '</span>' : '<span class="score" style="background:var(--panel2);color:var(--muted)">–</span>'; };
U.go = function (v) { RM.S.view = v; RM.S.ui.sel = null; RM.render(); var m = document.getElementById('main'); if (m) m.scrollTop = 0; };
U.help = function (v) { return RM.HELP[v] ? '<details class="inner" open><summary>' + L('Was passiert hier?', 'What happens here?') + '</summary>' + RM.HELP[v]() + '</details>' : ''; };
U.row = function (a, b) { return '<tr><th>' + a + '</th><td>' + b + '</td></tr>'; };
U.regList = function () { return RM.REGISTERS.concat(RM.S.settings.customRegs || []); };
U.regName = function (id) { var r = U.regList().filter(function (x) { return x.id === id; })[0]; return r ? RM.T(r.n) : RM.srcName(id); };
U.srcBadge = function (id) { return U.tag(/^reg_/.test(id) ? U.regName(id).split(' (')[0] : RM.srcName(id).split(' (')[0], /^reg_/.test(id) ? 'info' : ''); };

var NAV = [
  ['overview', ['Übersicht', 'Overview'], ''],
  ['_g', ['Pipeline', 'Pipeline']],
  ['roles', ['Stellen', 'Roles'], 'high'], ['search', ['Suche & Passung', 'Search & match'], 'high'], ['ads', ['Anzeigen', 'Ads'], 'med'],
  ['contact', ['Ansprache & Nachfassen', 'Contact & follow-up'], 'med'], ['replies', ['Antworten', 'Replies'], 'med'],
  ['pipeline', ['Gespräch bis Start', 'Interview to start'], 'low'],
  ['_g', ['Steuerung', 'Control']],
  ['decisions', ['Entscheidungen & Regeln', 'Decisions & rules'], 'med'], ['contracts', ['Verträge', 'Contracts'], 'med'], ['usage', ['Nutzung & Rechnungen', 'Usage & billing'], 'med'], ['metrics', ['Kennzahlen', 'Metrics'], 'low'],
  ['settings', ['Einstellungen', 'Settings'], 'high']
];
var DEPTH = {high:['hoch', 'deep'], med:['mittel', 'medium'], low:['leicht', 'light']};

function nav() {
  var S = RM.S, badge = RM.navBadges ? RM.navBadges() : {replies:S.replies.filter(function (r) { return !r.done; }).length, contact:RM.due().length, decisions:S.suggestions.filter(function (s) { return s.status === 'open'; }).length, search:S.dups.filter(function (d) { return d.status === 'open'; }).length};
  return '<nav class="nav" aria-label="Navigation">' + NAV.map(function (n) {
    if (n[0] === '_g') return '<div class="grp">' + h(RM.T(n[1])) + '</div>';
    return '<button data-a="nav" data-v="' + n[0] + '" class="' + (S.view === n[0] ? 'on' : '') + '"' + (S.view === n[0] ? ' aria-current="page"' : '') + '><span>' + h(RM.T(n[1])) + (badge[n[0]] ? ' <span class="tag bad">' + badge[n[0]] + '</span>' : '') + '</span>' + (n[2] ? '<span class="depth" title="' + h(L('Tiefe im Mock', 'Depth in the mock')) + '">' + h(RM.T(DEPTH[n[2]])) + '</span>' : '') + '</button>';
  }).join('') + '<div class="grp">' + L('Daten', 'Data') + '</div><div class="small muted" style="padding:0 10px">' + L('Teile mit dem Hinweis „Simuliert“ zeigen Beispieldaten aus diesem Browser. Alles andere zeigt echte Daten vom Server.', 'Parts marked "Simulated" show sample data from this browser. Everything else shows real data from the server.') + '</div></nav>';
}
function top() {
  var S = RM.S, unread = S.alerts.filter(function (a) { return !a.read; }).length;
  return '<header class="top">' + (RM.brand ? RM.brand() : '<div class="brand">' + L('Recruiting-Engine', 'Recruiting engine') + '<small>' + L('Mit Backend verbunden', 'Connected to the backend') + '</small></div>') + '<div class="spacer"></div>' +
    '<span class="small muted nowrap" title="' + h(L('Uhrzeit des Servers (Europe/Berlin). Fristen und Ruhezeiten richten sich nach ihr.', 'The server\'s time (Europe/Berlin). Timers and quiet hours follow it.')) + '">' + L('Serverzeit', 'Server time') + ': <b>' + (RM.BE && RM.BE.data ? RM.fmtDT(RM.BE.data.state.now) : '…') + '</b></span>' +
    '<button class="btn pri" data-a="guide">' + L('Guide me', 'Guide me') + '</button>' +
    (function () { var on = RM.apTop ? RM.apTop() : RM.apOn(); return '<button class="btn ap' + (on ? ' on' : '') + '" data-a="apToggle"' + (RM.apTop ? ' title="' + h(L('Stand des Autopiloten auf dem Server. Öffnet die Karte, in der der Inhaber ihn schaltet; ändert nichts.', 'The autopilot\'s state on the server. Opens the card where the owner switches it; changes nothing.')) + '"' : ' aria-pressed="' + on + '"') + '>' + (on ? '● ' : '○ ') + L('Autopilot', 'Autopilot') + ': ' + (on ? L('An', 'On') : L('Aus', 'Off')) + '</button>'; })() +
    (function () {   // UI-10: icons; the accessible name is the tooltip; unseen news: a dot, and a description for screen readers
      var news = RM.newsUnseen && RM.newsUnseen();
      return '<button class="btn icon" data-a="toggleSide" aria-label="Show me" title="Show me" aria-expanded="' + !!S.side + '" aria-controls="sidepanel"' + (news ? ' aria-describedby="news-dot-t"' : '') + '>' + RM.ICON.help + (news ? '<span class="ndot" aria-hidden="true"></span><span class="sr" id="news-dot-t">' + L('Neues verfügbar', 'News available') + '</span>' : '') + '</button>';
    })() +
    '<div class="seg" role="group" aria-label="Language"><button data-a="lang" data-l="de" class="' + (S.lang === 'de' ? 'on' : '') + '">DE</button><button data-a="lang" data-l="en" class="' + (S.lang === 'en' ? 'on' : '') + '">EN</button></div>' +
    (function () {   // UI-10: shows where the click leads: a sun in a dark theme, a moon in a light one
      var dark = RM.themeMode(S.theme) === 'dark', t = dark ? L('Zu hellem Farbschema wechseln', 'Switch to light theme') : L('Zu dunklem Farbschema wechseln', 'Switch to dark theme');
      return '<button class="btn icon" data-a="theme" data-mode="' + (dark ? 'dark' : 'light') + '" title="' + h(t) + '" aria-label="' + h(t) + '">' + (dark ? RM.ICON.sun : RM.ICON.moon) + '</button>';
    })() +
    '<button class="btn icon" data-a="bell" aria-label="' + h(L('Hinweise', 'Alerts')) + '" title="' + h(L('Hinweise und fällige Aufgaben', 'Alerts and due tasks')) + '">🔔' + (unread ? '<span class="badge">' + unread + '</span>' : '') + '</button></header>';
}
function bellPanel() {
  var S = RM.S; if (!S.ui.bell) return '';
  return '<div class="bellp" role="dialog" aria-label="' + h(L('Hinweise', 'Alerts')) + '"><div class="row" style="justify-content:space-between;margin-bottom:6px"><b>' + L('Hinweise', 'Alerts') + '</b><span>' + U.btn(L('Alle gelesen', 'Mark all read'), 'readAll', null, 'sm') + '</span></div>' +
    (S.alerts.length ? S.alerts.slice(0, 25).map(function (a) { return '<button type="button" class="it" data-a="openAlert" data-id="' + a.id + '"><span class="row" style="justify-content:space-between"><span>' + (a.read ? '' : '<b style="color:var(--accent)">● </b><span class="sr">' + L('Ungelesen: ', 'Unread: ') + '</span>') + h(L(a.de, a.en)) + '</span><span class="small muted nowrap">' + RM.fmtD(a.t) + '</span></span></button>'; }).join('') : '<div class="empty">' + L('Keine Hinweise.', 'No alerts.') + '</div>') + '</div>';
}
RM.toast = function (tone, msg, a) {
  var box = document.getElementById('toasts'); if (!box) return;
  var el = document.createElement('div'); el.className = 'toast ' + (tone || ''); el.textContent = msg;
  el.addEventListener('click', function () { if (a && a.view) { RM.S.view = a.view; RM.render(); } el.remove(); });
  box.insertBefore(el, box.firstChild); while (box.children.length > 4) box.lastChild.remove();
  setTimeout(function () { el.remove(); }, 5000);
};

RM.render = function () {
  var S = RM.S, root = document.getElementById('app'), m = document.getElementById('main'), st = m ? m.scrollTop : 0, prev = RM._lastView;
  document.documentElement.dataset.theme = S.theme; RM.applyTheme(); document.documentElement.classList.toggle('sideopen', !!S.side); document.documentElement.lang = S.lang;   // sideopen: toasts stay clear of the side panel (UI-10)
  var view = RM.V[S.view] ? S.view : 'overview';
  root.innerHTML = top() + '<div class="body' + (S.side ? '' : ' noside') + '">' + nav() + '<main class="main" id="main">' + RM.tabify(view, RM.V[view]()) + '</main>' + (S.side ? RM.sidePanel() : '') + '</div>' + bellPanel() + (RM.drawer ? RM.drawer() : '') + (RM.guideHtml ? RM.guideHtml() : '');
  var m2 = document.getElementById('main'); if (m2 && prev === view) m2.scrollTop = st; RM._lastView = view;
  RM.save();
};

/* ---------- overview ---------- */
RM.HELP.overview = function () { return '<p>' + L('Der Mock zeigt den ganzen Einstellungsweg einer Praxis: Stelle beschreiben, Kandidaten suchen und bewerten, ansprechen, nachfassen, Antworten sortieren, Termine, Angebot, Start. Tief ausgearbeitet sind Stellen, Einstellungen und Suche. Alle anderen Schritte sind leichter.', 'The mock shows the whole hiring path of a practice: describe the role, search and match candidates, contact, follow up, sort replies, schedule, offer, start. Roles, settings and search are worked out in depth. The other steps are lighter.') + '</p>'; };
RM.V.overview = function () {
  var S = RM.S, k = function (n, lbl, v) { return v ? '<button type="button" class="kpi" data-a="nav" data-v="' + v + '"><b>' + n + '</b><span class="small muted">' + lbl + '</span></button>' : '<div class="kpi"><b>' + n + '</b><span class="small muted">' + lbl + '</span></div>'; };
  var funnel = RM.STAGES.map(function (sg) { var n = S.cands.filter(function (c) { return sg[2].indexOf(c.state) >= 0; }).length; return {k:sg[0], l:RM.T(sg[1]), n:n}; }), mx = Math.max.apply(null, funnel.map(function (f) { return f.n; }).concat([1]));
  return '<h1>' + L('Übersicht', 'Overview') + '</h1><p class="muted">' + L('Ein Mock für die Praxisleitung: Ärztinnen, Ärzte und MFA für die Praxen finden und ansprechen. Alles hier ist simuliert, nichts wird wirklich gesendet.', 'A mock for the practice management: finding and contacting doctors and MFAs for the practices. Everything here is simulated, nothing is really sent.') + '</p>' +
    (RM.apOn() ? '<div class="note warn row"><b>' + L('Autopilot ist an.', 'Autopilot is on.') + '</b> ' + RM.apToday() + ' / ' + S.settings.autopilot.limit + ' ' + L('Aktionen heute.', 'actions today.') + '<span class="spacer"></span>' + U.btn(L('Aktionen ansehen', 'View actions'), 'nav', {v:'decisions'}, 'sm') + U.btn(L('Ausschalten', 'Switch off'), 'apToggle', null, 'sm') + '</div>' : '') +
    '<div class="note ok"><b>' + L('Immer ein Mensch im Spiel.', 'A person is always in the loop.') + '</b> ' + L('Die Engine bereitet vor (Entwürfe, Vorschläge, Erinnerungen). Eine Person bestätigt. Im Hintergrund merkt sich die Engine die Entscheidungen des Praxisteams und schlägt nur dann Automatik vor, wenn ein Muster klar ist.', 'The engine prepares (drafts, proposals, reminders). A person confirms. In the background the engine remembers the practice staff\'s decisions and suggests automation only when a pattern is clear.') + '</div>' +
    '<div class="grid3" style="margin:12px 0">' + k(S.roles.filter(function (r) { return r.state === 'open'; }).length, L('offene Stellen', 'open roles'), 'roles') + k(S.cands.length, L('Personen im Pool', 'people in the pool'), 'search') + k(RM.due().length, L('Nachfassen fällig', 'follow-ups due'), 'contact') +
    k(S.replies.filter(function (r) { return !r.done; }).length, L('Antworten zu prüfen', 'replies to review'), 'replies') + k(S.suggestions.filter(function (s) { return s.status === 'open'; }).length, L('Vorschläge zur Automatik', 'automation suggestions'), 'decisions') + k(RM.eur(RM.spend()), L('Kosten Dritter, 30 Tage', 'third-party cost, 30 days'), 'usage') + '</div>' +
    '<div class="card" id="funnel"><h2>' + L('Wo stehen die Kandidaten?', 'Where are the candidates?') + '</h2>' + funnel.map(function (f) { return '<div class="row" style="margin:5px 0"><span style="width:150px">' + h(f.l) + '</span><div class="pbar" style="flex:1"><i style="width:' + Math.round(f.n / mx * 100) + '%"></i></div><b style="width:28px;text-align:right">' + f.n + '</b></div>'; }).join('') + '</div>' +
    '<div class="card" id="depth"><h2>' + L('Wie tief ist welcher Schritt im Mock?', 'How deep is each step in the mock?') + '</h2><table><tbody>' +
    [['roles', 'Stellen beschreiben', 'Describe roles', 'high', 'Editor, Muss- und Kann-Kriterien, KI-Entwurf, mehrere Stellen', 'Editor, must-haves and nice-to-haves, AI draft, several roles'],
     ['settings', 'Einstellungen & Integrationen', 'Settings & integrations', 'high', 'Register (Auswahlliste), Publikationsquellen, Google, MCP, Feintuning', 'Registers (drop-down), publication sources, Google, MCP, tuning'],
     ['search', 'Suche & Passung', 'Search & match', 'high', 'Freitext im Pool und über alle Quellen, Brief mit Registerstatus, Duplikate, echte Publikationsabfrage', 'Free text in the pool and across sources, brief with register status, duplicates, real publication lookup'],
     ['contact', 'Ansprache & Nachfassen', 'Contact & follow-up', 'med', 'Freigabe, Vorlagen, Frist nach 2 Werktagen', 'Approval, templates, 2-business-day timer'],
     ['replies', 'Antworten', 'Replies', 'med', 'Einordnung und Sonderfälle', 'Classification and edge cases'],
     ['decisions', 'Entscheidungsgedächtnis', 'Decision memory', 'med', 'Vorschläge, Regeln, Rückgängig', 'Suggestions, rules, undo'],
     ['usage', 'Nutzung & Rechnungen', 'Usage & billing', 'med', 'Messung, Budgets, Rechnungsprüfung', 'Metering, budgets, invoice check'],
     ['pipeline', 'Gespräch, Termin, Angebot, Start', 'Interview, schedule, offer, start', 'low', 'Je eine Karte', 'One card each'],
     ['metrics', 'Kennzahlen', 'Metrics', 'low', 'Fünf Kennzahlen', 'Five metrics']].map(function (r) { return '<tr><td><a href="#" data-a="nav" data-v="' + r[0] + '">' + L(r[1], r[2]) + '</a></td><td>' + U.tag(RM.T(DEPTH[r[3]]), r[3] === 'high' ? 'acc' : r[3] === 'med' ? 'info' : '') + '</td><td class="small muted">' + L(r[4], r[5]) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
    '<div class="card" id="storage"><h2>' + L('Was ist echt?', 'What is real?') + '</h2><p class="small">' + L('Diese Übersicht ist simuliert. Was wirklich verbunden ist, zeigt „Show me“ → „Innenleben“, gelesen vom Server.', 'This overview is simulated. What is really connected is shown in "Show me" → "Inner works", read from the server.') + '</p><div class="row">' + U.btn(L('Innenleben öffnen', 'Open Inner works'), 'sideInner') + '</div></div>' + U.help('overview');
};

/* ---------- roles (deep) ---------- */
RM.HELP.roles = function () { return '<ul class="small"><li>' + L('Muss-Kriterien werden zu harten Filtern. Kann-Kriterien geben Punkte in der Bewertung.', 'Must-haves become hard filters. Nice-to-haves give points in the score.') + '</li><li>' + L('Der KI-Entwurf ist im Mock simuliert (feste Bausteine). Im Produkt würde Claude aus wenigen Zeilen oder einer alten Anzeige einen Entwurf schreiben. Jeder Aufruf wird in „Nutzung“ gezählt.', 'The AI draft is simulated in the mock (fixed building blocks). In the product Claude would write a draft from a few lines or an old ad. Every call is counted in "Usage".') + '</li><li>' + L('Eine Person kann mehrere Stellen passen. Die Engine schickt ihr trotzdem nur eine erste Nachricht.', 'One person can match several roles. The engine still sends only one first message.') + '</li><li>' + L('Schließen oder „Besetzt“ stoppt die Ansprache für diese Stelle.', 'Closing or "Filled" stops outreach for this role.') + '</li></ul>'; };
function roleSel() { var S = RM.S; return RM.role(S.ui.roleEdit) || S.roles[0]; }
RM.V.roles = function () {
  var S = RM.S, r = roleSel(), n = S.cands.filter(function (c) { return c.roles.indexOf(r.id) >= 0; }).length;
  var f = function (k, lbl, v, ph) { return '<label class="f"><span>' + lbl + '</span><input type="text" data-c="rf" data-f="' + k + '" value="' + h(v || '') + '"' + (ph ? ' placeholder="' + h(ph) + '"' : '') + '></label>'; };
  var ta = function (k, lbl, arr, rows) { return '<label class="f"><span>' + lbl + '</span><textarea data-c="rf" data-f="' + k + '" data-list="' + (Array.isArray(arr) ? 1 : 0) + '" rows="' + (rows || 4) + '">' + h(Array.isArray(arr) ? arr.join('\n') : arr) + '</textarea></label>'; };
  return '<h1>' + L('Stellen', 'Roles') + '</h1><div class="grid2" style="grid-template-columns:260px minmax(0,1fr)"><div><div class="card" style="padding:8px">' + S.roles.map(function (x) { return '<div class="cr ' + (x.id === r.id ? 'sel' : '') + '" data-a="roleSel" data-id="' + x.id + '" style="display:block"><b>' + h(RM.rf(x,'title')) + '</b><div class="small muted">' + h(RM.rf(x,'practice')) + '</div><div style="margin-top:3px">' + U.tag(RM.T(RM.ROLE_STATE[x.state]), x.state === 'open' ? 'ok' : x.state === 'hold' ? 'warn' : '') + ' ' + '<button type="button" class="chip" data-a="roleCands" data-id="' + x.id + '">' + S.cands.filter(function (c) { return c.roles.indexOf(x.id) >= 0; }).length + ' ' + L('Personen', 'people') + ' →</button>' + '</div></div>'; }).join('') + '</div>' + U.btn(L('Neue Stelle', 'New role'), 'roleNew', null, 'pri') + '</div>' +
    '<div class="card" id="role-editor"><div class="row" style="justify-content:space-between"><h2>' + h(RM.rf(r,'title') || L('Neue Stelle', 'New role')) + '</h2><div class="row">' + U.btn(L('KI-Entwurf', 'AI draft'), 'roleAI', {id:r.id}) + U.btn(L('Suche für diese Stelle', 'Search for this role'), 'roleSearch', {id:r.id}, 'pri') + '</div></div>' +
    '<div class="grid2">' + titleField(r) + locField(r) + specField(r) +
    '<label class="f"><span>' + L('Art der Stelle', 'Kind of position') + '</span><select data-c="rf" data-f="kind"><option value="employed"' + (r.kind === 'employed' ? ' selected' : '') + '>' + L('Angestellt', 'Employed') + '</option><option value="partner"' + (r.kind === 'partner' ? ' selected' : '') + '>' + L('Partnerschaft', 'Partner position') + '</option></select></label>' +
    hoursField(r) + radiusField(r) + '<label class="f"><span>' + L('Start', 'Start date') + '</span><input type="date" data-c="rf" data-f="start" value="' + h(r.start) + '"></label>' + RM.combo('role|salary', L('Gehalt', 'Salary'), RM.SALARIES, r.salary) +
    '<label class="f"><span>' + L('Status', 'Status') + '</span><select data-c="rf" data-f="state">' + Object.keys(RM.ROLE_STATE).map(function (s) { return '<option value="' + s + '"' + (r.state === s ? ' selected' : '') + '>' + h(RM.T(RM.ROLE_STATE[s])) + '</option>'; }).join('') + '</select></label></div>' +
    '<div class="grid2">' + chips(r, 'must', L('Muss-Kriterien (werden harte Filter)', 'Must-haves (become hard filters)')) + chips(r, 'nice', L('Kann-Kriterien (geben Punkte)', 'Nice-to-haves (give points)')) + '</div>' +
    '<div class="small">' + RM.salaryHint(/mfa|fachangestellte/i.test(r.title + r.spec) ? 'mfa' : 'doctor', r.salary).replace('<div class="small', '<span class="small').replace('</div>', '</span>') + '</div>' +
    ta('why', L('Warum zu uns? (kommt in jede Nachricht)', 'Why join us? (goes into every message)'), RM.rf(r,'why'), 3) +
    '<div class="note">' + L('Diese Stelle hat ', 'This role has ') + '<b>' + n + '</b> ' + L('zugeordnete Personen. Wird die Stelle „Besetzt“ oder „Geschlossen“, stoppt die Ansprache und offene Gespräche bekommen eine höfliche Absage zur Prüfung.', 'assigned people. If the role becomes "Filled" or "Closed", outreach stops and open conversations get a polite closing note for review.') + '</div></div></div>' + U.help('roles');
};
RM.ACT.roleSel = function (el) { RM.S.ui.roleEdit = el.dataset.id; RM.render(); };
RM.ACT.roleNew = function () {
  var r = {id:RM.uid('r'), title:RM.TITLES[0], practice:RM.LOCATIONS[0].v, spec:RM.SPEC_BASE[0], kind:'employed', hours:RM.HOURS[1], start:RM.in2m(), salary:RM.SALARIES[0], state:'draft', radius:20, noOwn:true, must:['Facharzt Allgemeinmedizin', 'Approbation', 'Deutsch C1'], nice:['Weiterbildungsermächtigung'], why:'Kleines Team, moderne Ausstattung, planbare Zeiten, Fortbildung wird bezahlt.', created:RM.now().toISOString()};
  RM.S.roles.unshift(r); RM.S.ui.roleEdit = r.id; RM.log('Neue Stelle als Entwurf angelegt, mit Standardwerten.', 'New role created as a draft, with default values.'); RM.render();
};
RM.ACT.roleAI = function (el) {
  var r = RM.role(el.dataset.id), t = RM.fold(r.title + ' ' + r.spec), mfa = /mfa|fachangestellte/.test(t), kardio = /kardio/.test(t);
  RM.meter('ai', 'role_draft', 'ok', null, r.id);
  r.must = r.must.length ? r.must : mfa ? ['Abgeschlossene MFA-Ausbildung', 'Erfahrung in der Abrechnung'] : kardio ? ['Facharzt Kardiologie', 'Echokardiographie'] : ['Facharzt', 'Approbation', 'Deutsch C1'];
  r.nice = r.nice.length ? r.nice : mfa ? ['Impfmanagement', 'Laborerfahrung', 'EKG'] : ['Weiterbildungsermächtigung', 'Sonografie'];
  r.why = r.why || L('Kleines Team, moderne Ausstattung, planbare Zeiten, Fortbildung wird bezahlt.', 'Small team, modern equipment, predictable hours, training is paid.');
  RM.log('KI-Entwurf für die Stelle erzeugt (simuliert). Eine Person prüft und ändert ihn.', 'AI draft created for the role (simulated). A person reviews and edits it.'); RM.render();
};
RM.ACT.roleCands = function (el) { var S = RM.S; S.ui.filters = {role:el.dataset.id}; S.ui.q = ''; S.ui.ign = {}; S.ui.tab = 'pool'; S.ui.fpop = null; RM.tmp.defDone = true; U.go('search'); };
RM.ACT.roleSearch = function (el) {
  var r = RM.role(el.dataset.id), S = RM.S; S.ui.roleSel = r.id;
  var city = (RM.LOCATIONS.filter(function (x) { return x.v === r.practice; })[0] || {city:'Düsseldorf'}).city, mfa = /mfa|fachangestellte/i.test(r.title + r.spec);
  S.ui.q = mfa ? RM.L('MFA im Umkreis von ' + (r.radius || 20) + ' km um ' + city, 'MFA within ' + (r.radius || 20) + ' km of ' + city)
    : RM.L('Fachärzte ' + (r.spec || '') + ' im Umkreis von ' + (r.radius || 20) + ' km um ' + city + (r.noOwn ? ' ohne eigene Praxis' : ''), 'Specialists in ' + RM.tx(r.spec || '') + ' within ' + (r.radius || 20) + ' km of ' + city + (r.noOwn ? ' without own practice' : '')); S.ui.ign = {}; S.ui.filters = {};
  S.ui.tab = 'pool'; S.ui.run = true; U.go('search');
};
RM.combo = function (id, label, list, cur) {
  var S = RM.S, p0 = id.split('|'), key = p0[0] === 'offer' ? 'offer.' + p0[2] : 'role.' + p0[1], all = list.slice().concat((S.custom && S.custom[key]) || []);
  if (cur && all.indexOf(cur) < 0) all.push(cur);
  var add = S.ui.combo === id ? '<div class="row" style="margin-top:6px"><input type="text" id="cb-in" style="width:200px">' + U.btn(L('Hinzufügen', 'Add'), 'comboAdd', {id:id}, 'sm pri') + U.btn(L('Abbrechen', 'Cancel'), 'comboCancel', null, 'sm') + '</div>' : '';
  return '<div><label class="f"><span>' + label + '</span><select data-c="combo" data-id="' + h(id) + '"><option value=""' + (cur ? '' : ' selected') + '>–</option>' + all.map(function (x) { return '<option value="' + h(x) + '"' + (x === cur ? ' selected' : '') + '>' + h(RM.tx(x)) + '</option>'; }).join('') + '<option value="__new">' + L('+ Anderer Wert …', '+ Other value …') + '</option></select></label>' + add + '</div>';
};
RM.comboSet = function (id, v) {
  var p = id.split('|'), S = RM.S;
  if (p[0] === 'role') roleSel()[p[1]] = v;
  else if (p[0] === 'offer') { var c = RM.cand(p[1]); c.offer = c.offer || {salary:'', hours:'', start:'', expires:'', status:'draft'}; c.offer[p[2]] = v; }
};
RM.CHG.combo = function (el) {
  var id = el.dataset.id;
  if (el.value === '__new') { RM.S.ui.combo = id; RM.render(); var i = document.getElementById('cb-in'); if (i) i.focus(); return; }
  RM.comboSet(id, el.value); RM.S.ui.combo = null; RM.save(); RM.render();
};
RM.ACT.comboAdd = function (el) {
  var i = document.getElementById('cb-in'), v = i ? i.value.trim() : ''; if (!v) return;
  var id = el.dataset.id, S = RM.S, p = id.split('|'), key = p[0] === 'offer' ? 'offer.' + p[2] : 'role.' + p[1];
  S.custom = S.custom || {}; S.custom[key] = S.custom[key] || []; if (S.custom[key].indexOf(v) < 0) S.custom[key].push(v);
  RM.comboSet(id, v); S.ui.combo = null; RM.save(); RM.render();
};
RM.ACT.comboCancel = function () { RM.S.ui.combo = null; RM.render(); };
function chips(r, f, label) {
  var S = RM.S, sel = r[f] || [], all = RM.CRIT.concat((S.custom && S.custom.crit) || []), open = S.ui.critMenu === f, other = r[f === 'must' ? 'nice' : 'must'] || [];
  sel.forEach(function (x) { if (all.indexOf(x) < 0) all.push(x); });
  var menu = open ? '<div class="menu" id="crit-menu-' + f + '">' + all.filter(function (x) { return other.indexOf(x) < 0; }).map(function (x) { return '<label><input type="checkbox" data-c="critChk" data-f="' + f + '" data-v="' + h(x) + '"' + (sel.indexOf(x) >= 0 ? ' checked' : '') + '><span>' + h(RM.tx(x)) + '</span></label>'; }).join('') + '<div class="row" style="padding:6px"><input type="text" id="crit-' + f + '" placeholder="' + L('Eigenes Kriterium …', 'Own criterion …') + '" style="width:170px">' + U.btn(L('Hinzufügen', 'Add'), 'critAdd', {f:f}, 'sm') + '</div></div>' : '';
  return '<div class="f"><span>' + label + '</span><div class="pop"><button type="button" class="btn" data-a="critMenu" data-f="' + f + '" aria-haspopup="true" aria-expanded="' + open + '">' + L('Auswählen', 'Select') + ' (' + sel.length + ') ▾</button>' + menu + '</div>' + (sel.length ? '<div class="chips" style="margin-top:6px">' + sel.map(function (x) { return '<span class="chip on">' + h(RM.tx(x)) + '</span>'; }).join('') + '</div>' : '<div class="small muted" style="margin-top:6px">' + L('Nichts ausgewählt.', 'Nothing selected.') + '</div>') + '</div>';
}
RM.ACT.critMenu = function (el) { var u = RM.S.ui; u.critMenu = u.critMenu === el.dataset.f ? null : el.dataset.f; RM.render(); };
RM.CHG.critChk = function (el) { var r = roleSel(), f = el.dataset.f, v = el.dataset.v; r[f] = r[f] || []; var i = r[f].indexOf(v); if (el.checked && i < 0) r[f].push(v); if (!el.checked && i >= 0) r[f].splice(i, 1); RM.save(); RM.render(); };
RM.ACT.crit = function (el) { var r = roleSel(), f = el.dataset.f, v = el.dataset.v; r[f] = r[f] || []; var i = r[f].indexOf(v); if (i >= 0) r[f].splice(i, 1); else r[f].push(v); RM.save(); RM.render(); };
RM.ACT.critAdd = function (el) {
  var f = el.dataset.f, i = document.getElementById('crit-' + f), v = i ? i.value.trim() : ''; if (!v) return;
  var S = RM.S, r = roleSel(); S.custom = S.custom || {}; S.custom.crit = S.custom.crit || [];
  if (RM.CRIT.concat(S.custom.crit).indexOf(v) < 0) S.custom.crit.push(v);
  r[f] = r[f] || []; if (r[f].indexOf(v) < 0) r[f].push(v); RM.save(); RM.render();
};
function titleField(r) {
  var S = RM.S, cur = r.title || '', list = RM.TITLES.concat(S.titles || []); if (cur && list.indexOf(cur) < 0) list.push(cur);
  var add = S.ui.titleNew ? '<div class="row" style="margin-top:6px"><input type="text" id="titlenew" placeholder="' + L('z. B. Physiotherapeut/in (m/w/d)', 'e.g. Physiotherapist (m/f/d)') + '" style="width:220px">' + U.btn(L('Hinzufügen', 'Add'), 'titleAdd', null, 'sm pri') + U.btn(L('Abbrechen', 'Cancel'), 'titleCancel', null, 'sm') + '</div>' : '';
  return '<div><label class="f"><span>' + L('Titel', 'Title') + '</span><select data-c="rtitle"><option value=""' + (cur ? '' : ' selected') + '>–</option>' + list.map(function (x) { return '<option value="' + h(x) + '"' + (x === cur ? ' selected' : '') + '>' + h(RM.tx(x)) + '</option>'; }).join('') + '<option value="__new">' + L('+ Neuer Titel …', '+ New title …') + '</option></select></label>' + add + '</div>';
}
RM.CHG.rtitle = function (el) {
  if (el.value === '__new') { RM.S.ui.titleNew = true; RM.render(); var i = document.getElementById('titlenew'); if (i) i.focus(); return; }
  roleSel().title = el.value; RM.S.ui.titleNew = false; RM.save(); RM.render();
};
RM.ACT.titleAdd = function () {
  var i = document.getElementById('titlenew'), v = i ? i.value.trim() : ''; if (!v) return;
  var S = RM.S; S.titles = S.titles || [];
  if (RM.TITLES.concat(S.titles).indexOf(v) < 0) { S.titles.push(v); RM.log('Neuer Titel angelegt: ' + v, 'New title added: ' + v); }
  roleSel().title = v; S.ui.titleNew = false; RM.save(); RM.render();
};
RM.ACT.titleCancel = function () { RM.S.ui.titleNew = false; RM.render(); };
function radiusField(r) {
  return '<div><label class="f"><span>' + L('Suchumkreis', 'Search radius') + '</span><select data-c="rf" data-f="radius">' + RM.RADII.map(function (n) { return '<option value="' + n + '"' + (+r.radius === n ? ' selected' : '') + '>' + n + ' km</option>'; }).join('') + '</select></label><label class="row small" style="margin-top:4px"><input type="checkbox" data-c="rfb" data-f="noOwn"' + (r.noOwn ? ' checked' : '') + '> ' + L('nur Ärzte ohne eigene Praxis', 'only doctors without own practice') + '</label></div>';
}
RM.CHG.rfb = function (el) { roleSel()[el.dataset.f] = el.checked; RM.save(); };
function hoursField(r) {
  var cur = r.hours || '', list = RM.HOURS.slice(); if (cur && list.indexOf(cur) < 0) list.push(cur);
  return '<label class="f"><span>' + L('Arbeitszeit', 'Hours') + '</span><select data-c="rf" data-f="hours"><option value=""' + (cur ? '' : ' selected') + '>–</option>' + list.map(function (x) { return '<option value="' + h(x) + '"' + (x === cur ? ' selected' : '') + '>' + h(RM.tx(x)) + '</option>'; }).join('') + '</select></label>';
}
function locField(r) {
  var cur = r.practice || '', list = RM.LOCATIONS.map(function (x) { return x.v; });
  if (cur && list.indexOf(cur) < 0) list.push(cur);
  return '<label class="f"><span>' + L('Praxis / Standort', 'Practice / location') + '</span><select data-c="rf" data-f="practice"><option value=""' + (cur ? '' : ' selected') + '>–</option>' + list.map(function (x) { return '<option value="' + h(x) + '"' + (x === cur ? ' selected' : '') + '>' + h(RM.tx(x)) + '</option>'; }).join('') + '</select></label>';
}
function specList(r) {
  var out = RM.SPEC_BASE.concat(RM.S.specs || []), cur = RM.rf(r, 'spec'), seen = {};
  if (r.spec && out.indexOf(r.spec) < 0) out.push(r.spec);
  return out.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; });
}
function specField(r) {
  var S = RM.S, cur = r.spec || '', list = specList(r), custom = S.specs || [];
  var opts = '<option value=""' + (cur ? '' : ' selected') + '>–</option>' + list.map(function (x) { return '<option value="' + h(x) + '"' + (x === cur ? ' selected' : '') + '>' + h(RM.tx(x)) + '</option>'; }).join('') + '<option value="__new">' + L('+ Neues Fachgebiet …', '+ New specialty …') + '</option>';
  var add = S.ui.specNew ? '<div class="row" style="margin-top:6px"><input type="text" id="specnew" placeholder="' + L('z. B. Urologie', 'e.g. Urology') + '" style="width:160px">' + U.btn(L('Hinzufügen', 'Add'), 'specAdd', null, 'sm pri') + U.btn(L('Abbrechen', 'Cancel'), 'specCancel', null, 'sm') + '</div>' : '';
  var mng = custom.length ? '<details style="margin-top:6px"><summary class="small muted">' + L('Meine Fachgebiete bearbeiten', 'Edit my specialties') + ' (' + custom.length + ')</summary>' + custom.map(function (x, i) { return '<div class="row" style="margin-top:4px"><input type="text" data-c="specRename" data-i0="' + i + '" value="' + h(x) + '" style="width:160px">' + U.btn(L('Löschen', 'Delete'), 'specDel', {i:i}, 'sm danger') + '</div>'; }).join('') + '</details>' : '';
  return '<label class="f"><span>' + L('Fachgebiet', 'Specialty') + '</span><select data-c="rspec">' + opts + '</select></label>' + add + mng;
}
RM.CHG.rspec = function (el) {
  var r = roleSel();
  if (el.value === '__new') { RM.S.ui.specNew = true; RM.render(); var i = document.getElementById('specnew'); if (i) i.focus(); return; }
  r.spec = el.value; RM.S.ui.specNew = false; RM.save(); RM.render();
};
RM.ACT.specAdd = function () {
  var i = document.getElementById('specnew'), v = i ? i.value.trim() : ''; if (!v) return;
  var S = RM.S; S.specs = S.specs || [];
  var all = RM.SPEC_BASE.concat(S.specs), ex = all.filter(function (x) { return RM.fold(x) === RM.fold(v); })[0];
  if (!ex) { S.specs.push(v); RM.log('Neues Fachgebiet angelegt: ' + v, 'New specialty added: ' + v); }
  roleSel().spec = ex || v; S.ui.specNew = false; RM.save(); RM.render();
};
RM.ACT.specCancel = function () { RM.S.ui.specNew = false; RM.render(); };
RM.CHG.specRename = function (el) {
  var S = RM.S, i = +el.dataset.i0, old = S.specs[i], v = el.value.trim(); if (!v || v === old) { RM.render(); return; }
  S.specs[i] = v; S.roles.forEach(function (r) { if (r.spec === old) r.spec = v; }); RM.log('Fachgebiet umbenannt: ' + old + ' → ' + v, 'Specialty renamed: ' + old + ' → ' + v); RM.save(); RM.render();
};
RM.ACT.specDel = function (el) {
  var S = RM.S, i = +el.dataset.i, old = S.specs[i]; S.specs.splice(i, 1);
  S.roles.forEach(function (r) { if (r.spec === old) r.spec = ''; }); RM.log('Fachgebiet gelöscht: ' + old + ' (Stellen ohne Fachgebiet markiert).', 'Specialty deleted: ' + old + ' (roles left without a specialty).'); RM.save(); RM.render();
};
RM.CHG.rf = function (el) {
  var r = roleSel(), f = el.dataset.f, v = el.value; if (f === 'radius') v = +v; r[f] = el.dataset.list === '1' ? v.split('\n').map(function (x) { return x.trim(); }).filter(Boolean) : v;
  if (f === 'state' && (v === 'filled' || v === 'closed')) RM.log('Stelle ' + v + ': Ansprache für diese Stelle gestoppt.', 'Role ' + v + ': outreach for this role stopped.');
  RM.save(); if (f === 'title' || f === 'state') RM.render();
};

/* ---------- settings (deep) ---------- */
RM.HELP.settings = function () { return '<ul class="small"><li>' + L('Register: Die Beispiel-Einträge sind erfunden. Welche echten Register es gibt, was sie veröffentlichen und ob ein automatischer Abruf erlaubt ist, muss vorher geprüft werden.', 'Registers: the example entries are invented. Which real registers exist, what they publish and whether automatic lookup is allowed must be checked first.') + '</li><li>' + L('Echt angebunden sind PubMed und OpenAlex (Aufruf direkt aus dem Browser). Alles andere ist simuliert oder nur ein Link.', 'PubMed and OpenAlex are really connected (called directly from the browser). Everything else is simulated or just a link.') + '</li><li>' + L('Schlüssel (API-Keys) gehören im Produkt in einen Server-Speicher. Dieser Mock speichert keine Schlüssel.', 'In the product, keys (API keys) belong in server-side storage. This mock stores no keys.') + '</li></ul>'; };
function sw(g, id, on, dis) { return '<input type="checkbox" class="switch" data-c="sw" data-g="' + g + '" data-id="' + id + '"' + (on ? ' checked' : '') + (dis ? ' disabled' : '') + ' aria-label="' + h(id) + '">'; }
function getS(g, id) { return RM.S.settings[g].filter(function (x) { return x.id === id; })[0]; }
RM.V.settings = function () {
  var S = RM.S, st = S.settings, regs = U.regList(), active = regs.filter(function (r) { var s = getS('regs', r.id); return s && s.on; });
  var menu = S.ui.regMenu ? '<div class="menu" id="reg-menu">' + regs.map(function (r) { var s = getS('regs', r.id) || {on:false}; return '<label><input type="checkbox" data-c="sw" data-g="regs" data-id="' + r.id + '"' + (s.on ? ' checked' : '') + '><span><b>' + h(RM.T(r.n)) + '</b><br><span class="small muted">' + h(RM.T(r.cov)) + ' · ' + h(RM.T(r.acc)) + '</span></span></label>'; }).join('') + '<div class="small muted" style="padding:6px">' + L('Beispiel-Einträge, erfunden.', 'Example entries, invented.') + '</div></div>' : '';
  var sect = function (id, title, body) { return '<div class="card" id="' + id + '"><h2>' + title + '</h2>' + body + '</div>'; };
  return '<h1>' + L('Einstellungen & Integrationen', 'Settings & integrations') + '</h1>' +
  sect('set-reg', L('Register', 'Registers'), '<p class="small muted">' + L('Wähle, in welchen Registern die Engine Ärztinnen und Ärzte prüft. Mehrere sind möglich.', 'Choose which registers the engine uses to check doctors. Several can be active.') + '</p>' +
    '<div class="row"><div class="pop"><button class="btn" data-a="regMenu" aria-haspopup="true" aria-expanded="' + !!S.ui.regMenu + '">' + L('Register auswählen', 'Choose registers') + ' (' + active.length + ') ▾</button>' + menu + '</div></div>' +
    '<table style="margin-top:10px"><thead><tr><th>' + L('Register', 'Register') + '</th><th>' + L('Abdeckung', 'Coverage') + '</th><th>' + L('Zugang', 'Access') + '</th><th>' + L('Status', 'Status') + '</th><th></th></tr></thead><tbody>' +
    (active.length ? active.map(function (r) { var s = getS('regs', r.id); return '<tr><td>' + h(RM.T(r.n)) + '</td><td>' + h(RM.T(r.cov)) + '</td><td>' + h(RM.T(r.acc)) + '</td><td>' + U.tag(s.st === 'ok' ? L('verbunden (simuliert)', 'connected (simulated)') : L('Fehler', 'error'), s.st === 'ok' ? 'ok' : 'bad') + '</td><td>' + U.btn(L('Testen', 'Test'), 'test', {id:r.id}, 'sm') + '</td></tr>'; }).join('') : '<tr><td colspan="5" class="muted">' + L('Kein Register aktiv.', 'No register active.') + '</td></tr>') + '</tbody></table>' +
    '<div class="note warn">' + L('MFA stehen in keinem öffentlichen Register. Die Registerprüfung gilt nur für Ärztinnen und Ärzte (noch zu bestätigen).', 'MFAs are not in a public register. Register verification applies to doctors only (to be confirmed).') + '</div>' +
    '<div class="row"><input type="text" id="newreg-n" aria-label="' + h(L('Name des eigenen Registers', 'Name of the custom register')) + '" placeholder="' + h(L('Eigenes Register: Name', 'Custom register: name')) + '" style="max-width:240px"><input type="text" id="newreg-u" aria-label="' + h(L('Adresse des Registers (URL oder API)', 'Address of the register (URL or API)')) + '" placeholder="URL / API" style="max-width:240px">' + U.btn(L('Hinzufügen', 'Add'), 'regAdd', null, 'sm') + '</div>') +
  sect('set-pub', L('Publikationsquellen', 'Publication sources'), '<table><tbody>' + RM.PUBS.map(function (p) { var s = getS('pubs', p.id); return '<tr><td>' + sw('pubs', p.id, s.on) + '</td><td>' + h(p.n) + '</td><td>' + (p.wired ? U.tag(L('live im Mock', 'live in the mock'), 'ok') : U.tag(L('später', 'later'))) + '</td></tr>'; }).join('') + '</tbody></table><p class="small muted">' + L('Die fünf Quellen PubMed, Europe PMC, Crossref, OpenAlex und ORCID haben bei einem Test am 15.12.2026 den Abruf aus dem Browser erlaubt (nur Header geprüft, Limits und Nutzungsbedingungen nicht).', 'PubMed, Europe PMC, Crossref, OpenAlex and ORCID allowed browser calls in a header test on 15 Dec 2026 (headers only; limits and terms of use were not checked).') + '</p>') +
  sect('set-nets', L('Stellenbörsen und Netzwerke', 'Job boards and networks'), '<table><tbody>' + RM.NETS.map(function (n) { var s = getS('nets', n.id); return '<tr><td>' + sw('nets', n.id, s.on) + '</td><td>' + h(RM.T(n.n)) + '</td><td>' + U.tag(RM.T(n.kind)) + '</td><td class="small muted">' + h(RM.T(n.note)) + '</td></tr>'; }).join('') + '</tbody></table>') +
  sect('set-google', L('Google-Schnittstellen', 'Google APIs'), '<table><tbody>' + RM.GOOGLE.map(function (g) { var s = getS('google', g.id); return '<tr><td>' + sw('google', g.id, s.on) + '</td><td>' + h(RM.T(g.n)) + '</td><td class="small muted">' + (g.note ? h(RM.T(g.note)) : L('nicht im Mock', 'not in the mock')) + '</td></tr>'; }).join('') + '</tbody></table><p class="small muted">' + L('Google Scholar: keine offizielle Schnittstelle (noch zu prüfen). Die Engine ruft keine Google-Ergebnisseiten ab.', 'Google Scholar: no official API (to be checked). The engine does not scrape Google result pages.') + '</p>') +
  sect('set-mcp', L('MCP-Server', 'MCP servers'), '<table><tbody>' + RM.MCPS.map(function (m) { var s = getS('mcps', m.id); return '<tr><td>' + sw('mcps', m.id, s.on) + '</td><td><code>' + h(m.n) + '</code></td><td class="small muted">' + m.tools.join(', ') + '</td><td>' + U.tag(s.on ? L('verbunden (simuliert)', 'connected (simulated)') : L('aus', 'off'), s.on ? 'ok' : '') + '</td></tr>'; }).join('') + '</tbody></table>') +
  sect('set-ai', L('KI-Modell', 'AI model'), aiSettings(st)) +
  sect('set-tune', L('Feintuning der Quellen', 'Source tuning'), '<p class="small muted">' + L('Reihenfolge, in der Datenquellen für Kontaktdaten befragt werden (Wasserfall). Es wird nur bei einem Treffer bezahlt, wenn die Preistabelle das vorsieht.', 'The order in which data sources are asked for contact details (waterfall). You pay only on a hit where the price table says so.') + '</p><table><tbody>' + st.order.map(function (id, i) { return '<tr><td>' + (i + 1) + '</td><td>' + h(RM.T(RM.INT[id])) + '</td><td class="small muted">' + RM.eur(RM.INT[id][4]) + ' / ' + h(RM.T([RM.INT[id][2], RM.INT[id][3]])) + '</td><td>' + U.btn('<span aria-hidden="true">↑</span><span class="sr">' + L('Nach oben', 'Move up') + '</span>', 'ord', {i:i, d:-1}, 'sm') + ' ' + U.btn('<span aria-hidden="true">↓</span><span class="sr">' + L('Nach unten', 'Move down') + '</span>', 'ord', {i:i, d:1}, 'sm') + '</td></tr>'; }).join('') + '</tbody></table>' +
    '<div class="grid3"><label class="f"><span>' + L('Mindest-Datenqualität (%)', 'Minimum data quality (%)') + '</span><input type="number" data-c="cfg" data-f="minq" value="' + (st.minq == null ? 60 : st.minq) + '" min="0" max="100"></label><label class="f"><span>' + L('Stopp, wenn Treffer gefunden', 'Stop when found') + '</span><select data-c="cfg" data-f="stopHit"><option value="1"' + (st.stopHit !== '0' ? ' selected' : '') + '>' + L('ja', 'yes') + '</option><option value="0"' + (st.stopHit === '0' ? ' selected' : '') + '>' + L('nein', 'no') + '</option></select></label></div>') +
  sect('set-auto', L('Autopilot', 'Autopilot'), (function () {
    var ap = st.autopilot, chk = function (f, on) { return '<input type="checkbox" data-c="apCfg" data-f="' + f + '"' + (on ? ' checked' : '') + '>'; };
    return '<div class="note ' + (RM.apOn() ? 'ok' : '') + '"><label class="row" style="gap:8px"><input type="checkbox" data-c="apCfg" data-f="on"' + (ap.on ? ' checked' : '') + '><b>' + L('Autopilot einschalten', 'Switch the autopilot on') + '</b></label><div class="small muted">' + L('Ohne Autopilot bestätigt eine Person jeden Schritt. Mit Autopilot laufen die gewählten Schritte von selbst. Nur der Inhaber schaltet ihn ein, denn er lockert die Liste „nie automatisch“ für die erste Nachricht. Jede Aktion steht im Protokoll und lässt sich rückgängig machen. Der Notausschalter stoppt alles.', 'Without the autopilot a person confirms every step. With it the chosen steps run by themselves. Only the owner switches it on, because it loosens the "never automatic" list for the first message. Every action is logged and can be undone. The kill switch stops everything.') + '</div></div>' +
      '<div class="grid3"><label class="f"><span>' + L('Freigabe ab Passung', 'Approve from score') + '</span><select data-c="apCfg" data-f="minScore">' + [70, 75, 80, 85, 90, 95].map(function (n) { return '<option value="' + n + '"' + (ap.minScore === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></label><label class="f"><span>' + L('Aktionen pro Tag (Limit)', 'Actions per day (limit)') + '</span><input type="number" min="1" max="200" data-c="apCfg" data-f="limit" value="' + ap.limit + '"></label></div>' +
      '<h3>' + L('Diese Schritte laufen automatisch', 'These steps run automatically') + '</h3>' + RM.AP_STEPS.map(function (x) { return '<label class="row" style="gap:8px;padding:3px 0">' + chk('s:' + x[0], ap.steps[x[0]]) + '<span>' + L(x[1], x[2]) + '</span></label>'; }).join('') +
      '<div class="note warn small" style="margin-top:8px"><b>' + L('Bleibt immer bei einer Person:', 'Always stays with a person:') + '</b> ' + L('Angebote, Verträge, Absagen, Löschen von Daten, Personen auf der Sperrliste, Personen ohne Kontaktweg, Ärzte mit eigener Praxis, Antworten, die die KI nicht klar einordnet, und Suchen über der Kostengrenze.', 'offers, contracts, rejections, deleting data, people on the do-not-contact list, people with no contact channel, doctors with their own practice, replies the AI cannot classify clearly, and searches above the cost limit.') + '</div>';
  })()) +
  sect('set-theme', L('Farbschema', 'Colour theme'), '<p class="small muted">' + L('Wähle ein helles und ein dunkles Schema. „Automatisch“ zeigt das passende, so wie der Computer oder Browser eingestellt ist, und wechselt mit ihm. Die Taste „Hell / Dunkel“ oben ist eine eigene Wahl. Gespeichert in diesem Browser.', 'Pick a light and a dark theme. "Automatic" shows the one that matches your computer or browser and changes with it. The "Light / Dark" button at the top is an own choice. Saved in this browser.') + '</p>' + RM.themeOpts(S) + ['light', 'dark'].map(function (m) { return '<h3>' + L(m === 'light' ? 'Hell' : 'Dunkel', m === 'light' ? 'Light' : 'Dark') + '</h3><div class="themes">' + RM.THEMES.filter(function (t) { return t[1] === m; }).map(function (t) { return '<button class="thm' + (S.theme === t[0] ? ' on' : '') + '" data-a="setTheme" data-id="' + t[0] + '" aria-pressed="' + (S.theme === t[0]) + '"><div class="sw"><i style="background:' + t[4] + '"></i><i style="background:' + t[5] + '"></i><i style="background:' + t[6] + '"></i></div>' + h(L(t[2], t[3])) + '</button>'; }).join('') + '</div>'; }).join('') + '<h3>' + L('Feinabstimmung', 'Fine-tune') + ': ' + h(L((RM.THEMES.filter(function (t) { return t[0] === S.theme; })[0] || [])[2], (RM.THEMES.filter(function (t) { return t[0] === S.theme; })[0] || [])[3])) + '</h3><p class="small muted">' + L('Ändere einzelne Farben. Die Änderung gilt sofort und wird für dieses Schema gespeichert. „Zurücksetzen“ stellt das Schema wieder her.', 'Change single colours. The change applies at once and is saved for this theme. "Reset" restores the theme.') + '</p><div class="tv">' + RM.THEME_VARS.map(function (v) { return '<label class="tvi"><input type="color" data-tv="' + v[0] + '" value="' + RM.themeVal(v[0]) + '" aria-label="' + h(L(v[1], v[2])) + '"><span>' + h(L(v[1], v[2])) + '</span></label>'; }).join('') + '</div><div class="row">' + U.btn(L('Zurücksetzen', 'Reset this theme'), 'themeReset', null, 'sm') + (((S.themeCustom || {})[S.theme]) ? '<span class="small muted">' + L('Angepasst', 'Customised') + '</span>' : '') + '</div>') +
  sect('set-timers', L('Fristen, Kalender, Grenzen', 'Timers, calendar, limits'), '<div class="grid3"><label class="f"><span>' + L('Praxistyp (Patienten)', 'Practice type (patients)') + '</span><select data-c="payer">' + RM.PAYER.map(function (p) { return '<option value="' + p[0] + '"' + (st.payer === p[0] ? ' selected' : '') + '>' + L(p[1], p[2]) + '</option>'; }).join('') + '</select></label><label class="f"><span>' + L('Gespeicherte Suche beim Öffnen der Suche', 'Saved search on opening Search') + '</span><select data-c="cfg" data-f="savedDefault">' + [['freq', L('die am häufigsten genutzte', 'the most used')], ['recent', L('die zuletzt genutzte', 'the most recent')], ['none', L('keine (leeres Feld)', 'none (empty box)')]].map(function (o) { return '<option value="' + o[0] + '"' + (st.savedDefault === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' + [['kv', L('Dauer KV-Genehmigung (Wochen)', 'Statutory approval lead time (weeks)')], ['permit', L('Dauer Aufenthaltstitel (Wochen)', 'Residence permit lead time (weeks)')], ['recog', L('Dauer Anerkennung (Wochen)', 'Recognition lead time (weeks)')]].map(function (k) { return '<label class="f"><span>' + k[1] + '</span><input type="number" min="0" max="52" data-c="cfg2" data-g="lead" data-f="' + k[0] + '" value="' + st.lead[k[0]] + '"></label>'; }).join('') + [['mfa', 0, L('MFA-Referenz von (€/Monat)', 'MFA reference from (€/month)')], ['mfa', 1, L('MFA-Referenz bis', 'MFA reference to')], ['doctor', 0, L('Arzt-Referenz von', 'Doctor reference from')], ['doctor', 1, L('Arzt-Referenz bis', 'Doctor reference to')]].map(function (k) { return '<label class="f"><span>' + k[2] + '</span><input type="number" min="0" step="100" data-c="cfg3" data-g="' + k[0] + '" data-i0="' + k[1] + '" value="' + st.salaryRef[k[0]][k[1]] + '"></label>'; }).join('') + '</div><p class="small muted">' + L('Referenzwerte sind Beispiele. Bitte mit den aktuellen Tarifverträgen ersetzen.', 'Reference values are examples. Please replace them with the current collective agreements.') + '</p><div class="grid3"><label class="f"><span>' + L('Nachfassen nach (Werktage)', 'Follow-up after (business days)') + '</span><input type="number" data-c="cfg" data-f="followDays" value="' + st.followDays + '" min="1" max="10"></label>' +
    '<label class="f"><span>' + L('Bundesland (Feiertage)', 'State (public holidays)') + '</span><select data-c="cfg" data-f="state"><option>NRW</option></select></label><label class="f"><span>' + L('Festgefahren nach (Tage)', 'Stuck after (days)') + '</span><input type="number" data-c="cfg" data-f="stuckDays" value="' + st.stuckDays + '"></label>' +
    '<label class="f"><span>' + L('Stelle zu lange offen (Tage)', 'Role open too long (days)') + '</span><input type="number" data-c="cfg" data-f="openDays" value="' + st.openDays + '"></label><label class="f"><span>' + L('Angebot gültig (Werktage)', 'Offer valid (business days)') + '</span><input type="number" data-c="cfg" data-f="offerDays" value="' + st.offerDays + '"></label><label class="f"><span>' + L('Talentpool erneut melden (Monate)', 'Talent pool re-contact (months)') + '</span><input type="number" data-c="cfg" data-f="poolMonths" value="' + st.poolMonths + '"></label></div>' +
    '<p class="small muted">' + L('Ruhezeiten: keine Nachrichten nachts und an Feiertagen. Ein Timer sendet nie selbst, er legt eine Aufgabe mit Entwurf an (außer eine freigegebene Regel gilt).', 'Quiet hours: no messages at night or on holidays. A timer never sends by itself, it creates a task with a draft (unless an approved rule applies).') + '</p>') +
  U.help('settings');
};
RM.ACT.regMenu = function () { RM.S.ui.regMenu = !RM.S.ui.regMenu; RM.render(); };
RM.ACT.regAdd = function () {
  var n = document.getElementById('newreg-n').value.trim(); if (!n) return; var S = RM.S; S.settings.customRegs = S.settings.customRegs || [];
  var id = 'reg_' + RM.uid('c'); S.settings.customRegs.push({id:id, n:[n, n], cov:['Eigene Angabe', 'Custom'], acc:['Eigene Quelle', 'Custom source']}); S.settings.regs.push({id:id, on:true, st:'ok'});
  RM.log('Eigenes Register hinzugefügt: ' + n + ' (Zugang und Bedingungen noch zu prüfen).', 'Custom register added: ' + n + ' (access and terms still to be checked).'); RM.render();
};
RM.ACT.test = function (el) { RM.log('Verbindungstest ' + el.dataset.id + ': ok (simuliert).', 'Connection test ' + el.dataset.id + ': ok (simulated).'); RM.toast('ok', L('Test ok (simuliert)', 'Test ok (simulated)')); RM.render(); };
RM.ACT.ord = function (el) { var o = RM.S.settings.order, i = +el.dataset.i, j = i + +el.dataset.d; if (j < 0 || j >= o.length) return; var t = o[i]; o[i] = o[j]; o[j] = t; RM.log('Reihenfolge der Quellen geändert.', 'Source order changed.'); RM.render(); };
RM.CHG.sw = function (el) { var s = getS(el.dataset.g, el.dataset.id); if (s) { s.on = el.checked; RM.log(el.dataset.id + (el.checked ? ' eingeschaltet' : ' ausgeschaltet') + '.', el.dataset.id + (el.checked ? ' switched on' : ' switched off') + '.'); } RM.render(); };
function aiSettings(st) {
  var P = RM.AI_PROVIDERS, cur = P.filter(function (p) { return p.id === st.aiProv; })[0] || P[0], grp = {};
  var provSel = Object.keys(RM.AI_GROUPS).map(function (g) { return '<optgroup label="' + h(L(RM.AI_GROUPS[g][0], RM.AI_GROUPS[g][1])) + '">' + P.filter(function (p) { return p.g === g; }).map(function (p) { return '<option value="' + p.id + '"' + (p.id === cur.id ? ' selected' : '') + '>' + h(p.n) + '</option>'; }).join('') + '</optgroup>'; }).join('');
  var modOpts = function (sel, withDefault) { return (withDefault ? '<option value=""' + (!sel ? ' selected' : '') + '>' + L('wie Standard', 'same as default') + '</option>' : '') + cur.models.map(function (m) { return '<option value="' + m[0] + '"' + (m[0] === sel ? ' selected' : '') + '>' + h(m[1]) + '</option>'; }).join(''); };
  var loc = {eu:[L('Rechenzentren in der EU. Ein Auftragsverarbeitungsvertrag ist nötig.', 'Data centres in the EU. A data processing agreement is needed.'), 'info'], us_eu:[L('USA oder EU je nach Vertrag und Region. Ein Auftragsverarbeitungsvertrag und eine Grundlage für Datenübermittlung sind nötig. Rechtlich prüfen.', 'US or EU depending on contract and region. A data processing agreement and a basis for data transfer are needed. Check legally.'), 'warn'], us:[L('Anbieter in den USA. Personenbezogene Daten von Bewerbern würden die EU verlassen. Nur mit rechtlicher Prüfung.', 'US provider. Candidate personal data would leave the EU. Only after a legal check.'), 'bad'], own:[L('Die Daten bleiben auf deiner eigenen Hardware. Du betreibst und sicherst den Server selbst.', 'Data stays on your own hardware. You run and secure the server yourself.'), 'ok']}[cur.loc];
  var ep = cur.g === 'onprem' ? '<label class="f"><span>' + L('Adresse des Servers', 'Server address') + '</span><input type="text" data-c="cfg" data-f="aiEndpoint" value="' + h(st.aiEndpoint) + '" placeholder="' + h(cur.ep) + '"></label>' : '<label class="f"><span>' + L('API-Schlüssel', 'API key') + '</span><input type="text" disabled value="sk-••••••••••••" aria-label="API key"></label>';
  var tasks = '<table><thead><tr><th>' + L('Aufgabe', 'Task') + '</th><th>' + L('Modell', 'Model') + '</th></tr></thead><tbody>' + RM.AI_TASKS.map(function (t) { return '<tr><td>' + L(t[1], t[2]) + '</td><td><select data-c="aiTask" data-k="' + t[0] + '" style="width:auto">' + modOpts(st.aiTask[t[0]], true) + '</select></td></tr>'; }).join('') + '</tbody></table>';
  return '<div class="grid2"><label class="f"><span>' + L('Anbieter', 'Provider') + '</span><select data-c="aiProv">' + provSel + '</select></label><label class="f"><span>' + L('Standardmodell', 'Default model') + '</span><select data-c="aiModel">' + modOpts(st.aiModel, false) + '</select></label>' + ep + '</div>' +
    '<div class="note ' + loc[1] + '" style="margin-top:8px">' + loc[0] + '</div>' +
    '<h3 style="margin-top:10px">' + L('Anderes Modell je Aufgabe (optional)', 'A different model per task (optional)') + '</h3><p class="small muted">' + L('Kleine, billige Modelle genügen oft für das Einordnen von Antworten. Große Modelle für Entwürfe und den Brief.', 'Small, cheap models often suffice for classifying replies. Large models for drafts and the brief.') + '</p>' + tasks +
    '<p class="small muted" style="margin-top:8px">' + L('Offene Modelle laufen bei einem Hosting-Anbieter oder auf eigener Hardware. Qualität und Deutsch unterscheiden sich stark. Prüfe jedes Modell im Tab „KI-Genauigkeit“ der Kennzahlen, bevor du es einsetzt. Die Liste ist ein Beispiel. Angebot, Regionen, Preise und Bedingungen müssen vorher geprüft werden. Im Mock ist die KI simuliert und es wird kein Schlüssel gespeichert.', 'Open-weight models run at a hosting provider or on your own hardware. Quality and German ability differ a lot. Test each model in the "AI accuracy" tab of Metrics before you use it. The list is an example. Offer, regions, prices and terms must be checked first. In the mock the AI is simulated and no key is stored.') + '</p>';
}
RM.CHG.aiProv = function (el) { var st = RM.S.settings, p = RM.AI_PROVIDERS.filter(function (x) { return x.id === el.value; })[0]; st.aiProv = p.id; st.aiModel = p.models[0][0]; st.aiTask = {parse:'', match:'', draft:'', classify:''}; if (p.g !== 'onprem') st.aiEndpoint = ''; RM.log('KI-Anbieter: ' + p.n, 'AI provider: ' + p.n); RM.render(); };
RM.CHG.aiModel = function (el) { RM.S.settings.aiModel = el.value; RM.log('Standardmodell: ' + RM.aiModelName(el.value), 'Default model: ' + RM.aiModelName(el.value)); RM.render(); };
RM.CHG.aiTask = function (el) { RM.S.settings.aiTask[el.dataset.k] = el.value; RM.render(); };
RM.CHG.payer = function (el) { RM.S.settings.payer = el.value; RM.S.cands.forEach(function (c) { if (c.elig && c.elig.kv && c.elig.kv.st !== 'received' && c.elig.kv.st !== 'requested') delete c.elig.kv; }); RM.log('Praxistyp geändert. Die KV-Genehmigung ist nun ' + (el.value === 'statutory' ? 'Pflicht.' : 'optional.'), 'Practice type changed. Statutory approval is now ' + (el.value === 'statutory' ? 'required.' : 'optional.')); RM.render(); };
RM.CHG.cfg2 = function (el) { RM.S.settings[el.dataset.g][el.dataset.f] = Math.max(0, +el.value || 0); RM.render(); };
RM.CHG.cfg3 = function (el) { RM.S.settings.salaryRef[el.dataset.g][+el.dataset.i0] = Math.max(0, +el.value || 0); RM.render(); };
RM.CHG.cfg = function (el) { var v = el.type === 'number' ? +el.value : el.value; RM.S.settings[el.dataset.f] = v; RM.log('Einstellung ' + el.dataset.f + ' = ' + v, 'Setting ' + el.dataset.f + ' = ' + v); RM.render(); };
RM.CHG['import'] = function (el) { var f = el.files[0]; if (!f) return; var r = new FileReader(); r.onload = function () { try { RM.importJSON(r.result); RM.toast('ok', L('Importiert', 'Imported')); } catch (e) { RM.toast('bad', L('Datei nicht lesbar', 'File not readable')); } RM.render(); }; r.readAsText(f); };

/* ---------- shell actions ---------- */
RM.ACT.nav = function (el, e) { if (e) e.preventDefault(); RM.S.ui.bell = false; U.go(el.dataset.v); };
RM.ACT.lang = function (el) { RM.S.lang = el.dataset.l; RM.render(); };
RM.ACT.apToggle = function () { RM.CHG.apCfg({dataset:{f:'on'}, type:'checkbox', checked:!RM.apOn() && !RM.S.settings.kill ? true : false}); };
RM.CHG.apCfg = function (el) {
  var S = RM.S, ap = S.settings.autopilot, f = el.dataset.f;
  if (f === 'on') { ap.on = !!el.checked; RM.log(ap.on ? 'Autopilot eingeschaltet (Inhaber).' : 'Autopilot ausgeschaltet.', ap.on ? 'Autopilot switched on (owner).' : 'Autopilot switched off.'); if (ap.on && S.settings.kill) RM.toast('warn', L('Der Notausschalter ist an. Der Autopilot tut nichts, bis er aus ist.', 'The kill switch is on. The autopilot does nothing until it is off.')); }
  else if (f.indexOf('s:') === 0) ap.steps[f.slice(2)] = !!el.checked;
  else ap[f] = Math.max(1, +el.value || 1);
  if (ap.on) { var n = RM.autopilot(); RM.scanTimers(); if (!n) RM.toast('ok', L('Autopilot ist an. Es gibt gerade nichts zu tun.', 'Autopilot is on. Nothing to do right now.')); }
  RM.save(); RM.render();
};
RM.ACT.theme = function () { RM.S.theme = RM.themeMode(RM.S.theme) === 'dark' ? (RM.S.themeLight || 'light') : (RM.S.themeDark || 'dark'); RM.S.themePref = RM.themeMode(RM.S.theme); RM.render(); };   // the header button is an own choice (UI-14)
RM.THEME_VARS = [['bg', 'Seitenhintergrund', 'Page background'], ['panel', 'Karten', 'Cards'], ['panel2', 'Zweitflächen', 'Secondary areas'], ['text', 'Text', 'Text'], ['muted', 'Zweittext', 'Secondary text'], ['line', 'Linien', 'Borders'], ['accent', 'Akzent (Tasten)', 'Accent (buttons)']];
RM.applyTheme = function () {
  var r = document.documentElement, S = RM.S, hc = window.RMTheme ? RMTheme.hc(S) : false, c = hc ? {} : (S.themeCustom || {})[S.theme] || {};   // high contrast uses its own colours (UI-14)
  r.dataset.mode = RM.themeMode(S.theme); if (hc) r.setAttribute('data-hc', ''); else r.removeAttribute('data-hc');   // SET-21: light or dark; the header logo follows it by CSS
  RM.THEME_VARS.concat([['accent-soft'], ['accent-ink']]).forEach(function (v) { r.style.removeProperty('--' + v[0]); });
  Object.keys(c).forEach(function (k) { r.style.setProperty('--' + k, c[k]); });
  if (c.accent) {
    var m = /^#([0-9a-f]{6})$/i.exec(c.accent), lum = m ? (parseInt(m[1].slice(0, 2), 16) * 0.299 + parseInt(m[1].slice(2, 4), 16) * 0.587 + parseInt(m[1].slice(4, 6), 16) * 0.114) : 0;
    r.style.setProperty('--accent-ink', lum > 150 ? '#111' : '#fff'); r.style.setProperty('--accent-soft', 'color-mix(in srgb, ' + c.accent + ' 16%, var(--panel))');
  }
};
RM.themeVal = function (k) { var c = (RM.S.themeCustom || {})[RM.S.theme] || {}, v = c[k] || getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim(); if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + v.slice(1).split('').map(function (x) { return x + x; }).join(''); return /^#[0-9a-f]{6}$/i.test(v) ? v : '#888888'; };
RM.themeOpts = function (S) {
  var grp = function (k, legend, opts, cur) { return '<fieldset class="optset"><legend>' + legend + '</legend>' + opts.map(function (o) { return '<label><input type="radio" name="' + k + '" data-c="' + k + '" value="' + o[0] + '"' + (cur === o[0] ? ' checked' : '') + '> ' + o[1] + '</label>'; }).join('') + '</fieldset>'; };
  return '<div class="row" style="gap:16px;flex-wrap:wrap;align-items:flex-start">' +
    grp('themePref', L('Hell oder dunkel', 'Light or dark'), [['auto', L('Automatisch (wie Computer oder Browser)', 'Automatic (like the computer or browser)')], ['light', L('Hell', 'Light')], ['dark', L('Dunkel', 'Dark')]], S.themePref || 'auto') +
    grp('contrast', L('Hoher Kontrast', 'High contrast'), [['auto', L('Automatisch (wie Computer oder Browser)', 'Automatic (like the computer or browser)')], ['on', L('An', 'On')], ['off', L('Aus', 'Off')]], S.contrast || 'auto') + '</div>';
};
RM.ACT.themeReset = function () { if (RM.S.themeCustom) delete RM.S.themeCustom[RM.S.theme]; RM.render(); };
document.addEventListener('input', function (e) {
  var el = e.target.closest && e.target.closest('[data-tv]'); if (!el) return;
  var S = RM.S; S.themeCustom = S.themeCustom || {}; (S.themeCustom[S.theme] = S.themeCustom[S.theme] || {})[el.dataset.tv] = el.value; RM.applyTheme(); RM.save();
});
RM.ACT.setTheme = function (el) { var id = el.dataset.id, m = RM.themeMode(id), S = RM.S; if (m === 'dark') S.themeDark = id; else S.themeLight = id; if (S.themePref !== 'auto' || !window.RMTheme || RMTheme.resolve(S) !== id) S.themePref = m; S.theme = id; RM.render(); };   // with Automatic, picking a theme of the mode on screen keeps Automatic
/* Light/dark Automatic and high contrast (UI-14): follow the computer or browser live, without a reload */
RM.CHG.themePref = function (el) { var S = RM.S; S.themePref = el.value; S.theme = RMTheme.resolve(S); RM.render(); var f = document.querySelector('input[data-c="themePref"][value="' + el.value + '"]'); if (f) f.focus(); };
RM.CHG.contrast = function (el) { RM.S.contrast = el.value; RM.render(); var f = document.querySelector('input[data-c="contrast"][value="' + el.value + '"]'); if (f) f.focus(); };
(function () {
  var follow = function () { var S = RM.S; if (!S || !window.RMTheme) return; if (S.themePref === 'auto') S.theme = RMTheme.resolve(S); RM.render(); };
  ['(prefers-color-scheme: dark)', '(prefers-contrast: more)', '(forced-colors: active)'].forEach(function (q) { try { var m = window.matchMedia(q); if (m.addEventListener) m.addEventListener('change', follow); else m.addListener(follow); } catch (e) {} });
})();
RM.ICON = {   // inline, in the text colour; hidden from screen readers (the button has the name)
  help: '<svg class="ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.1v.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.3" r="1.25" fill="currentColor"/></svg>',
  sun: '<svg class="ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g></svg>',
  eye: '<svg class="ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  eyeOff: '<svg class="ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 20L20 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  moon: '<svg class="ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M20 14.6A8.5 8.5 0 0 1 9.4 4a8.5 8.5 0 1 0 10.6 10.6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'
};
RM.ACT.sideInner = function () { RM.S.side = true; RM.S.sideTab = 'inner'; RM.render(); };
RM.ACT.toggleSide = function () { RM.S.side = !RM.S.side; RM.render(); };
RM.ACT.bell = function () { RM.S.ui.bell = !RM.S.ui.bell; RM.render(); };
RM.ACT.readAll = function () { RM.S.alerts.forEach(function (a) { a.read = true; }); RM.render(); };
RM.ACT.openAlert = function (el) { var a = RM.S.alerts.filter(function (x) { return x.id === el.dataset.id; })[0]; if (a) { a.read = true; RM.S.ui.bell = false; if (a.view) RM.S.view = a.view; } RM.render(); };
RM.ACT.reset = function () { RM.reset(); RM.toast('ok', L('Demo-Daten zurückgesetzt', 'Demo data reset')); RM.scanTimers(); RM.render(); };
RM.ACT['export'] = function () { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([RM.exportJSON()], {type:'application/json'})); a.download = 'recruiting-mock-state.json'; a.click(); };
})();
