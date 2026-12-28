/* Wiring layer: connects Contact, Replies, Decisions & rules and Usage to the Go backend (same origin, /api/...).
   Everything else stays the simulated mock and says so. The mock in ../recruiting-engine is untouched. */
(function () {
var h = RM.esc, L = function (a, b) { return RM.L(a, b); }, U = RM.U;
var BE = RM.BE = { pubs: {}, match: null, data: null, token: localStorage.getItem('praxis.token') || '', base: localStorage.getItem('praxis.api') || '', drafts: {}, err: '', busy: false };

/* ---------- API client */
BE.api = function (method, path, body) {
  // a change sent from a box (a card, an open section, a form row): once it succeeded, the next redraw does not put back what was typed
  // in that box, so a submitted form starts empty (UI-10). A failure keeps the typing.
  var box = null; if (method !== 'GET' && document.activeElement && document.activeElement.closest) { var bx = document.activeElement.closest('details[id], tr[data-fix], [data-snd-entry], .card[id]'); if (bx) box = bx; }
  return fetch(BE.base + path, { method: method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + BE.token }, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
    return r.text().then(function (t) {
      var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
      if (r.status === 401) { BE.token = ''; localStorage.removeItem('praxis.token'); RM.render(); throw new Error('unauthorized'); }
      if (!r.ok) { var e = new Error((j && j.error) || ('HTTP ' + r.status)); e.status = r.status; e.issues = j && j.issues; throw e; }
      if (box) { BE.sentFrom = BE.sentFrom || []; [].forEach.call(box.querySelectorAll('input[id], textarea[id]'), function (f) { BE.sentFrom.push(f.id); }); }
      return j;
    });
  });
};
BE.seq = 0;
// keep = background refresh: typed (not yet submitted) input survives the redraw. An older answer never overwrites a newer one.
BE.sync = function (keep) {
  var mine = ++BE.seq;
  var g = function (p) { return BE.api('GET', p); };
  return Promise.all([g('/api/state'), g('/api/candidates'), g('/api/positions'), g('/api/messages'), g('/api/tasks'), g('/api/replies'), g('/api/suggestions'), g('/api/rules'), g('/api/decisions'), g('/api/usage'), g('/api/alerts'), g('/api/appointments'), BE.api('GET', '/api/contracts').catch(function () { return null; }), g('/api/templates'), g('/api/rules/stats'), g('/api/offers'), g('/api/usage/invoices'), g('/api/prices'), BE.api('GET', '/api/users').catch(function () { return null; }), BE.api('GET', '/api/applications').catch(function () { return []; }), BE.api('GET', '/api/duplicates').catch(function () { return []; })]).then(function (r) {
    if (mine !== BE.seq) return;
    var skip = {}; (Array.isArray(keep) ? keep : []).forEach(function (id) { skip[id] = 1; });
    BE.data = { state: r[0], cands: r[1], positions: r[2], msgs: r[3], tasks: r[4], replies: r[5], suggestions: r[6], rules: r[7], decisions: r[8], usage: r[9], alerts: r[10], appts: r[11], contracts: r[12], templates: r[13], stats: r[14], offers: r[15], invoices: r[16], prices: r[17], users: r[18], apps: r[19] || [], dups: r[20] || [] };
    BE.err = '';
    RM.S.alerts = r[10].map(function (a) { return { id: 'b' + a.id, read: !!a.read, de: a.text, en: a.text, t: a.created_at, tone: a.kind === 'positive_reply' ? 'ok' : 'warn', view: a.kind === 'positive_reply' ? 'replies' : 'contact' }; });
    BE.keepSkip = Object.keys(skip); try { RM.render(); } finally { BE.keepSkip = null; }   // typed text, cursor and focus are kept by RM.render (UI-10)
  }).catch(function (e) { if (e.message !== 'unauthorized' && mine === BE.seq) { BE.err = e.message; RM.render(); } });
};
// run an action against the backend, report the outcome, refresh
// clear: ids of the form just submitted; other typed fields on the page are kept
BE.act = function (p, okMsg, clear) {
  return p.then(function (res) { if (okMsg) RM.toast('ok', typeof okMsg === 'function' ? okMsg(res) : okMsg); return BE.sync(clear || true); })
    .catch(function (e) { if (e.message !== 'unauthorized') RM.toast('bad', e.message + (e.issues ? ': ' + e.issues.join(', ') : '')); });
};

/* the mock engine's alerts are about its sample people (follow-ups due, budgets, …): in the live app the bell shows the server's alerts,
   so these neither pop up as toasts nor go into the list (UI-10; they covered real buttons with made-up names) */
RM.alert = function () {};
/* ---------- login (no token yet) */
var baseRender = RM.render;
RM.render = function () {
  if (!BE.token) {
    var S = RM.S; document.documentElement.lang = S.lang; document.documentElement.dataset.theme = S.theme; if (RM.applyTheme) RM.applyTheme();   // the sign-in page in the chosen theme too
    document.getElementById('app').innerHTML = (RM.brand ? '<header class="top">' + RM.brand() + '</header>' : '') + '<div class="card" style="max-width:420px;margin:12vh auto"><h1>' + L('Anmelden', 'Sign in') + '</h1><p class="small muted">' + L('Zugangsschlüssel des Inhabers oder der Praxisleitung.', 'Access token of the owner or the practice manager.') + '</p>' +
      '<label class="f"><span>Token</span><input type="password" id="btoken" autocomplete="off"></label><div class="row" style="margin-top:8px"><button class="btn pri" data-a="blogin">' + L('Anmelden', 'Sign in') + '</button></div><p class="small bad-t" id="blerr">' + h(BE.loginErr || '') + '</p></div>';
    return;
  }
  baseRender();
};
RM.ACT.blogin = function () {
  var t = document.getElementById('btoken').value.trim(); if (!t) return;
  fetch(BE.base + '/api/state', { headers: { authorization: 'Bearer ' + t } }).then(function (r) {
    if (r.status === 200) { BE.token = t; BE.loginErr = ''; localStorage.setItem('praxis.token', t); RM.render(); BE.sync(); }
    else { BE.loginErr = L('Token ungültig.', 'Invalid token.'); RM.render(); }
  }).catch(function () { BE.loginErr = L('Backend nicht erreichbar.', 'Backend not reachable.'); RM.render(); });
};
document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.id === 'btoken') RM.ACT.blogin(); });
RM.ACT.blogout = function () { BE.token = ''; BE.data = null; localStorage.removeItem('praxis.token'); RM.render(); };

/* ---------- helpers */
var STATE_MAP = { found: 'found', filtered: 'notrel', screen: 'screen', matched: 'matched', sent: 'sent', second_sent: 'second', verify: 'verify', invalid_contact: 'invalid', interested: 'interested', not_relevant: 'notrel', not_looking: 'notlooking', call_later: 'later', dnc: 'dnc' };
var stTag = function (s) { var k = STATE_MAP[s] || s; return U.tag(RM.stateLbl(k), RM.STATE_TONE[k]); };
var CLS = { interested: ['Interessiert', 'Interested', 'ok'], not_relevant: ['Stelle nicht relevant', 'Role not relevant', ''], not_looking: ['Sucht nicht', 'Not looking', ''], call_later: ['Später melden', 'Call later', 'info'],
  no_such_person: ['Person gibt es nicht', 'No such person', 'bad'], email_invalid: ['E-Mail ungültig', 'Email invalid', 'bad'], left_practice: ['Hat die Praxis verlassen', 'Left the practice', 'bad'], out_of_office: ['Abwesenheit', 'Out of office', 'info'], unknown: ['Unklar', 'Unclear', 'warn'] };
var clsTag = function (i) { var c = CLS[i] || CLS.unknown; return U.tag(L(c[0], c[1]), c[2]); };
var reasonTxt = { do_not_contact: ['Auf der Nicht-kontaktieren-Liste', 'On the do-not-contact list'], quiet_hours: ['Ruhezeit (Nacht, Wochenende oder Feiertag)', 'Quiet hours (night, weekend or holiday)'], daily_limit: ['Tageslimit erreicht', 'Daily limit reached'],
  first_contact_done: ['Erste Nachricht wurde schon gesendet', 'First message was already sent'], role_not_open: ['Stelle ist nicht offen', 'Role is not open'], no_channel: ['Kein Kontaktweg (E-Mail oder Handynummer fehlt)', 'No channel (email or mobile number missing)'],
  kill_switch: ['Notausschalter ist an', 'Kill switch is on'], metering_failed: ['Verbrauchserfassung fehlgeschlagen, nichts gesendet', 'Metering failed, nothing sent'], budget_exceeded: ['Monatsbudget erreicht', 'Monthly budget reached'], provider_error: ['Fehler beim Anbieter', 'Provider error'] };
var rsn = function (r) { var x = reasonTxt[r]; return x ? L(x[0], x[1]) : r; };
var simNote = function () { return '<div class="note" id="sim-page">' + L('Simulierte Seite: noch nicht mit dem Server verbunden. Alle Daten hier sind Beispieldaten aus diesem Browser; nichts wird gesendet.', 'Simulated page: not connected to the server yet. All data here is sample data from this browser; nothing is sent.') + '</div>'; };
var loading = function (title) { return '<h1>' + title + '</h1><div class="card">' + (BE.err ? '<div class="note bad">' + h(BE.err) + '</div>' : L('Lädt …', 'Loading …')) + '</div>'; };
var isOwner = function () { return BE.data && BE.data.state.user.role === 'owner'; };
/* web search messages (spec SRC-34): the server sends a code; the page says what it means and what to do. A failed search never
   blocks the page: it is shown where the results would be. */
BE.SEARCH_MSG = {
  search_off: ['Die Websuche ist ausgeschaltet. Der Inhaber wählt den Anbieter unter Einstellungen → Websuche.', 'Web search is switched off. The owner chooses the provider under Settings → Web search.'],
  no_key: ['Für den gewählten Suchanbieter ist kein Schlüssel gespeichert (Einstellungen → Websuche).', 'No key is stored for the chosen search provider (Settings → Web search).'],
  bad_key: ['Der Suchanbieter lehnt den Schlüssel ab. Bitte den Schlüssel prüfen (Einstellungen → Websuche).', 'The search provider refuses the key. Please check the key (Settings → Web search).'],
  rate_limited: ['Zu viele Suchen in kurzer Zeit. Bitte in einer Minute noch einmal versuchen.', 'Too many searches in a short time. Please try again in a minute.'],
  provider_quota: ['Das Guthaben oder Kontingent beim Suchanbieter ist aufgebraucht. Bitte dort aufladen.', 'The credit or quota at the search provider is used up. Please top it up there.'],
  daily_limit_exceeded: ['Das Tageslimit für Websuchen ist erreicht. Morgen geht es weiter, oder der Inhaber erhöht das Limit.', 'The daily limit for web searches is reached. It resets tomorrow, or the owner raises the limit.'],
  budget_exceeded: ['Das Monatsbudget für Websuchen ist aufgebraucht. Der Inhaber kann es unter Einstellungen → Websuche erhöhen.', 'The monthly budget for web searches is used up. The owner can raise it under Settings → Web search.'],
  provider_down: ['Der Suchanbieter ist gerade nicht erreichbar. Bitte später noch einmal versuchen.', 'The search provider cannot be reached right now. Please try again later.'],
  timeout: ['Der Suchanbieter hat nicht rechtzeitig geantwortet. Bitte noch einmal versuchen.', 'The search provider did not answer in time. Please try again.'],
  provider_error: ['Der Suchanbieter hat die Anfrage abgelehnt.', 'The search provider refused the request.'],
  metering_failed: ['Die Suche wurde nicht gestartet: die Kosten konnten nicht erfasst werden.', 'The search was not started: its cost could not be recorded.']
};
BE.searchMsg = function (code) { var m = BE.SEARCH_MSG[code]; return m ? L(m[0], m[1]) : code; };
var ownerOnly = function () { return isOwner() ? '' : ' disabled title="' + h(L('Nur der Inhaber', 'Owner only')) + '"'; };
var val = function (id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; };
var byId = function (arr, id) { return arr.filter(function (x) { return x.id === id; })[0]; };
var chanOf = function (c) { return c.channel === 'whatsapp' ? 'WhatsApp' : c.channel === 'email' ? 'E-Mail' : '–'; };

/* ---------- Contact */
RM.TABS.contact = [['people', 'Personen', 'People'], ['approval', 'Zur Freigabe', 'Approval'], ['followups', 'Nachfassen', 'Follow-ups'], ['appts', 'Termine', 'Appointments'], ['waiting', 'Wartet', 'Waiting'], ['verifyinbox', 'Kontakt prüfen', 'Verify'], ['offers', 'Interview & Angebot', 'Interview & offer']];   // the templates moved to Settings (SET-22)
RM.V.contact = function () {
  var D = BE.data; if (!D) return loading(L('Ansprache & Nachfassen', 'Contact & follow-up'));
  var drafts = D.msgs.filter(function (m) { return m.state === 'draft'; }), fol = D.tasks.filter(function (t) { return t.kind === 'follow_up'; }),
    wait = D.cands.filter(function (c) { return c.state === 'sent' || c.state === 'second_sent'; }), ver = D.cands.filter(function (c) { return c.state === 'verify' || c.state === 'invalid_contact'; }),
    vtasks = D.tasks.filter(function (t) { return t.kind === 'verify_contact'; }), drafted = {}; D.msgs.forEach(function (m) { if (m.state === 'draft') drafted[m.candidate_id] = true; });
  var posOpts = D.positions.filter(function (p) { return p.state === 'open'; }).map(function (p) { return '<option value="' + p.id + '">' + h(p.title) + '</option>'; }).join('');
  var people = '<div class="card" id="people"><h2>' + L('Personen und Stellen', 'People and roles') + ' (' + D.cands.length + ')</h2>' +
    '<div class="row"><input id="bpos-t" aria-label="' + h(L('Titel der neuen Stelle', 'Title of the new role')) + '" placeholder="' + h(L('Neue Stelle, z. B. MFA (m/w/d)', 'New role, e.g. MFA (m/w/d)')) + '" style="flex:1"><button class="btn sm" data-a="bposNew">' + L('Stelle anlegen', 'Create role') + '</button></div>' +
    '<div class="row" style="margin-top:6px"><label class="small muted">' + L('Stelle für neue Entwürfe', 'Role for new drafts') + '</label><select id="bpos" aria-label="' + h(L('Stelle', 'Role')) + '" style="width:auto">' + (posOpts || '<option value="">–</option>') + '</select></div>' +
    '<h3 style="margin-top:12px">' + L('Person hinzufügen', 'Add a person') + '</h3><div class="row"><input id="bc-name" aria-label="' + h(L('Name', 'Name')) + '" placeholder="Name"><select id="bc-prof" aria-label="' + h(L('Beruf', 'Profession')) + '" style="width:auto"><option value="mfa">MFA</option><option value="doctor">' + L('Arzt', 'Doctor') + '</option></select>' +
    '<input id="bc-email" aria-label="' + h(L('E-Mail', 'Email')) + '" placeholder="E-Mail"><input id="bc-mobile" aria-label="' + h(L('Handynummer', 'Mobile number')) + '" placeholder="' + h(L('Handy (49151…)', 'Mobile (49151…)')) + '"><input id="bc-source" aria-label="' + h(L('Quelle (Pflicht)', 'Source (required)')) + '" placeholder="' + h(L('Quelle (Pflicht)', 'Source (required)')) + '" value="manual"><button class="btn pri sm" data-a="bcandNew">' + L('Hinzufügen', 'Add') + '</button></div>' +
    (D.cands.length ? '<table style="margin-top:10px"><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Status', 'Status') + '</th><th>' + L('Quelle', 'Source') + '</th><th></th></tr></thead><tbody>' + D.cands.map(function (c) {
      var reg = c.register_status ? U.tag(c.register_status === 'verified' ? L('Register: bestätigt', 'Register: verified') : c.register_status === 'inactive' ? L('Register: inaktiv', 'Register: inactive') : L('Register: nicht gefunden', 'Register: not found'), c.register_status === 'verified' ? 'ok' : 'warn') : '';
      var pl = BE.pubs[c.id]; if (!pl && c.pubs_json) { try { pl = JSON.parse(c.pubs_json); } catch (e) { pl = null; } }
      if (pl) pl = pl.filter(function (x) { return !x.rejected; });                                   // "not this person": stored, never shown again
      var pubs = pl ? '<div class="small pubs" data-pubs="' + c.id + '">' + (pl.length ? pl.map(function (x) {   // SRC-35: same name, not yet the same person
        return '<div class="pubrow">' + h(x.title) + ' (' + h(x.year) + ') ' + (x.confirmed ? U.tag(L('bestätigt', 'confirmed'), 'ok') : '<span class="tag warn" title="' + h(L('Gefunden über den gleichen Namen. Bitte prüfen, ob es dieselbe Person ist.', 'Found by the same name. Please check that it is the same person.')) + '">' + L('gleicher Name – nicht bestätigt', 'same name – not confirmed') + '</span> ' +
          U.btn(L('Bestätigen', 'Confirm'), 'bPubOk', { id: c.id, p: x.pmid }, 'sm ghost') + U.btn(L('Nicht diese Person', 'Not this person'), 'bPubNo', { id: c.id, p: x.pmid }, 'sm ghost')) + '</div>'; }).join('') : '<span class="muted">' + L('Keine Veröffentlichungen gefunden', 'No publications found') + '</span>') + '</div>' : '';
      return '<tr><td>' + h(c.name) + ' <span class="small muted">' + (c.prof === 'doctor' ? L('Arzt', 'doctor') : 'MFA') + '</span> ' + reg + (c.score != null ? ' ' + U.tag(L('Passung ', 'Fit ') + c.score, c.score >= 60 ? 'ok' : '') : '') + (c.score_reason ? '<div class="small muted">' + h(c.score_reason) + '</div>' : '') + pubs + '</td><td>' + stTag(c.state) + '</td><td class="small muted">' + h(c.source) + '</td><td>' +
        (c.prof === 'doctor' ? U.btn(L('Register prüfen', 'Check register'), 'bRegister', { id: c.id }, 'sm') + U.btn(L('Veröffentlichungen', 'Publications'), 'bPubs', { id: c.id }, 'sm') : '') +
        (c.state === 'matched' && !drafted[c.id] ? U.btn(L('Erste Nachricht entwerfen', 'Draft first message'), 'bDraft', { id: c.id }, 'sm') : '') + (c.state !== 'dnc' ? U.btn(L('Nicht kontaktieren', 'Do not contact'), 'bDnc', { id: c.id }, 'sm') : '') +
        (function () { var x = BE.accByCand ? BE.accByCand(c.id) : null; return x ? BE.undoBtn(x) + (BE.undoAsk === x.id && BE.undoWhere === 'people' ? BE.undoAskBox(x) : '') : ''; })() + '</td></tr>';
    }).join('') + '</tbody></table>' : '<p class="muted">' + L('Noch keine Personen. Füge oben eine Person hinzu.', 'No people yet. Add one above.') + '</p>') + '</div>';
  var approval = '<div class="card" id="approval"><h2>' + L('Zur Freigabe', 'Awaiting approval') + ' (' + drafts.length + ')</h2>' + (drafts.length ? drafts.map(function (m) {
    return '<div class="card" style="background:var(--panel2)"><div class="row" style="justify-content:space-between"><b>' + h(m.cand_name) + '</b>' + U.tag(chanOf(m), 'info') + '</div><textarea data-c="bdraft" data-id="' + m.id + '" rows="6">' + h(BE.drafts['m' + m.id] != null ? BE.drafts['m' + m.id] : m.body) + '</textarea>' + (BE.senderBox ? BE.senderBox('m', m) : '') +
      '<div class="row" style="margin-top:6px">' + U.btn(L('Freigeben und senden', 'Approve and send'), 'bApprove', { id: m.id }, 'pri sm') + (BE.discardBtn ? BE.discardBtn(m) : '') + '<span class="small muted">' + L('Die Engine sendet nichts ohne diese Freigabe.', 'The engine sends nothing without this approval.') + '</span></div></div>';
  }).join('') : '<p class="muted">' + L('Nichts zur Freigabe.', 'Nothing to approve.') + '</p>') + '</div>';
  var clock = D.state.test_mode ? '<div class="note row">' + L('Testmodus: ', 'Test mode: ') + RM.fmtDT(D.state.now) + U.btn('+1 ' + L('Werktag', 'business day'), 'bAdvance', null, 'sm') + U.btn(L('Worker jetzt ausführen', 'Run worker now'), 'bTick', null, 'sm') + '</div>' : '';
  var followups = '<div class="card" id="followups"><h2>' + L('Nachfassen fällig', 'Follow-ups due') + ' (' + fol.length + ')</h2>' + clock + BE.batchBar(fol) + (fol.length ? fol.map(function (t) {
    return '<div class="card" style="background:var(--panel2)"><b>' + h(t.cand_name) + '</b> ' + U.tag(L('Nachfassen', 'Follow-up'), 'warn') + ' ' + U.tag(L('Stufe ', 'Level ') + (t.level || 1), t.level >= 3 ? 'ok' : '') + '<textarea data-c="bdraft" data-id="t' + t.id + '" rows="4">' + h(BE.drafts['t' + t.id] != null ? BE.drafts['t' + t.id] : t.draft) + '</textarea>' + (BE.senderBox ? BE.senderBox('t', t) : '') + '<div class="row" style="margin-top:6px">' +
      U.btn(L('Freigeben und senden', 'Approve and send'), 'bFollow', { id: t.id }, 'pri sm') + U.btn(L('Überspringen', 'Skip'), 'bSkip', { id: t.id }, 'sm') + '</div></div>';
  }).join('') : '<p class="muted">' + L('Nichts fällig. Ein Nachfassen wird nach 2 Werktagen ohne Antwort vorbereitet.', 'Nothing due. A follow-up is prepared after 2 business days without a reply.') + '</p>') + '</div>';
  var waiting = '<div class="card" id="waiting"><h2>' + L('Wartet auf Antwort', 'Awaiting reply') + ' (' + wait.length + ')</h2>' + (wait.length ? '<table><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Versuch', 'Attempt') + '</th><th>' + L('Frist', 'Due') + '</th></tr></thead><tbody>' +
    wait.map(function (c) { return '<tr><td>' + h(c.name) + '</td><td>' + c.attempts + '</td><td>' + (c.due_at ? RM.fmtD(c.due_at) : '–') + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') + '</div>';
  var verify = '<div class="card" id="verifyinbox"><h2>' + L('Kontakt prüfen', 'Verify contact') + ' (' + ver.length + ')</h2>' + (ver.length ? ver.map(function (c) {
    var t = vtasks.filter(function (x) { return x.candidate_id === c.id; })[0];
    return '<div class="row" style="padding:5px 0;border-bottom:1px solid var(--line)"><b>' + h(c.name) + '</b>' + stTag(c.state) + '<span class="small muted">' + h(t && t.draft ? (CLS[t.draft] ? L(CLS[t.draft][0], CLS[t.draft][1]) : t.draft) : L('Zweimal ohne Antwort', 'Two attempts without reply')) + '</span><span class="spacer"></span>' + U.btn(L('Kontaktdaten suchen', 'Find contact data'), 'bFindContact', { id: c.id }, 'sm ghost') + ' ' + (t ? U.btn(L('Erledigt', 'Done'), 'bTaskDone', { id: t.id }, 'sm') : '') + '</div>';
  }).join('') : '<p class="muted">–</p>') + '</div>';
  var cOpts = D.cands.filter(function (c) { return c.state !== 'dnc'; }).map(function (c) { return '<option value="' + c.id + '">' + h(c.name) + '</option>'; }).join('');
  var appts = '<div class="card" id="appts"><h2>' + L('Termine', 'Appointments') + ' (' + D.appts.length + ')</h2><div class="row"><select id="ba-c" aria-label="' + h(L('Person für den Termin', 'Person for the appointment')) + '" style="width:auto">' + cOpts + '</select><input type="datetime-local" id="ba-t" aria-label="' + h(L('Datum und Uhrzeit', 'Date and time')) + '" style="width:auto"><input id="ba-m" value="30" style="width:70px" aria-label="' + h(L('Dauer in Minuten', 'Length in minutes')) + '"><span class="small muted">min</span><button class="btn pri sm" data-a="bAppt">' + L('Termin buchen', 'Book') + '</button></div>' +
    '<p class="small muted">' + L('Mo–Fr 8–18 Uhr (Berlin), ohne Feiertage und Mittagspause 12–13 Uhr. Der Kalender wird auf Konflikte geprüft.', 'Mon–Fri 8–18 (Berlin), no holidays, no lunch 12–13. The calendar is checked for conflicts.') + '</p>' +
    (D.appts.length ? '<table><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Zeit', 'Time') + '</th><th>' + L('Status', 'Status') + '</th><th></th></tr></thead><tbody>' + D.appts.map(function (a) {
      return '<tr><td>' + h(a.cand_name) + '</td><td>' + RM.fmtDT(a.start_at) + '</td><td>' + U.tag(a.state, a.state === 'booked' ? 'info' : a.state === 'done' ? 'ok' : a.state === 'no_show' ? 'bad' : '') + '</td><td>' + (a.state === 'booked' ? U.btn(L('Fand statt', 'Happened'), 'bApptDone', { id: a.id }, 'sm') + U.btn(L('Nicht erschienen', 'No-show'), 'bApptNo', { id: a.id }, 'sm') + U.btn(L('Absagen', 'Cancel'), 'bApptCancel', { id: a.id }, 'sm') : '') + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') + '</div>';
  return '<h1>' + L('Ansprache & Nachfassen', 'Contact & follow-up') + '</h1>' + people + approval + followups + appts + waiting + verify + BE.offersCard(D);
};
RM.CHG.bdraft = function (el) { BE.drafts[(el.dataset.id.charAt(0) === 't' ? '' : 'm') + el.dataset.id] = el.value; };
RM.ACT.bposNew = function () { var t = val('bpos-t'); if (t) BE.act(BE.api('POST', '/api/positions', { title: t }), L('Stelle angelegt', 'Role created'), ['bpos-t']); };
RM.ACT.bcandNew = function () {
  var b = { name: val('bc-name'), prof: val('bc-prof'), email: val('bc-email'), mobile: val('bc-mobile'), source: val('bc-source') };
  if (!b.name) return RM.toast('warn', L('Name fehlt', 'Name missing'));
  if (!b.email) delete b.email; if (!b.mobile) delete b.mobile;
  BE.act(BE.api('POST', '/api/candidates', b), L('Person hinzugefügt', 'Person added'), ['bc-name', 'bc-email', 'bc-mobile']);
};
RM.ACT.bDraft = function (el) { var p = val('bpos'); BE.act(BE.api('POST', '/api/candidates/' + el.dataset.id + '/propose-first', p ? { position_id: +p } : {}), L('Entwurf liegt in „Zur Freigabe“', 'Draft is in "Approval"')); };
RM.ACT.bDnc = function (el) { BE.act(BE.api('POST', '/api/dnc', { candidate_id: +el.dataset.id }), L('Auf die Nicht-kontaktieren-Liste gesetzt', 'Added to the do-not-contact list')); };
var sentMsg = function (res) { return res && res.sent ? L('Gesendet über ', 'Sent via ') + res.channel : L('Nicht gesendet: ', 'Not sent: ') + rsn(res && res.reason); };
var sendAct = function (p) { return p.then(function (res) { RM.toast(res && res.sent ? 'ok' : 'warn', sentMsg(res)); return BE.sync(); }).catch(function (e) { if (e.message !== 'unauthorized') RM.toast('bad', e.message); }); };
RM.ACT.bApprove = function (el) { var d = BE.drafts['m' + el.dataset.id]; delete BE.drafts['m' + el.dataset.id]; sendAct(BE.api('POST', '/api/messages/' + el.dataset.id + '/approve', d != null ? { body: d } : {})); };
RM.ACT.bFollow = function (el) { var d = BE.drafts['t' + el.dataset.id]; delete BE.drafts['t' + el.dataset.id]; sendAct(BE.api('POST', '/api/tasks/' + el.dataset.id + '/approve', d != null ? { body: d } : {})); };
RM.ACT.bSkip = function (el) { BE.act(BE.api('POST', '/api/tasks/' + el.dataset.id + '/reject', {}), L('Übersprungen (als Entscheidung gespeichert)', 'Skipped (recorded as a decision)')); };
RM.ACT.bTaskDone = function (el) { BE.act(BE.api('POST', '/api/tasks/' + el.dataset.id + '/approve', {})); };
RM.ACT.bAdvance = function () { BE.api('POST', '/test/advance-business-days', { days: 1 }).then(function () { return BE.api('POST', '/test/tick', {}); }).then(function () { return BE.sync(); }).catch(function (e) { RM.toast('bad', e.message); }); };
RM.ACT.bTick = function () { BE.act(BE.api('POST', '/test/tick', {}), function (r) { return L('Worker lief: ', 'Worker ran: ') + JSON.stringify(r); }); };

/* ---------- Replies */
var INTENTS = ['interested', 'not_relevant', 'not_looking', 'call_later', 'no_such_person', 'email_invalid', 'left_practice', 'out_of_office'];
RM.V.replies = function () {
  var D = BE.data; if (!D) return loading(L('Antworten', 'Replies'));
  var review = D.tasks.filter(function (t) { return t.kind === 'review_reply' || t.kind === 'review_ooo'; });
  var lastReply = function (cid) { return D.replies.filter(function (r) { return r.candidate_id === cid; })[0]; };
  var list = '<div class="card" id="replylist"><h2>' + L('Zu prüfen', 'To review') + ' (' + review.length + ')</h2>' + (review.length ? review.map(function (t) {
    var r = lastReply(t.candidate_id); if (!r) return '';
    return '<div class="card" style="background:var(--panel2)"><div class="row" style="justify-content:space-between"><b>' + h(t.cand_name) + '</b><span class="small muted">' + RM.fmtDT(r.created_at) + '</span></div><blockquote style="margin:6px 0;padding-left:10px;border-left:3px solid var(--line)">' + h(r.text) + '</blockquote>' + (BE.mailExtras ? BE.mailExtras(r, 'reply') : '') +
      '<div class="row"><span class="small muted">' + L('Vorschlag: ', 'Proposal: ') + '</span>' + clsTag(r.intent) + '<span class="small muted">' + Math.round(r.confidence * 100) + ' % ' + L('sicher. Bitte bestätigen oder ändern.', 'sure. Please confirm or change.') + '</span></div>' +
      '<div class="row" style="margin-top:6px"><select data-c="bcls" data-id="' + r.id + '" id="bcls' + r.id + '" style="width:auto">' + INTENTS.map(function (i) { return '<option value="' + i + '"' + (i === r.intent ? ' selected' : '') + '>' + h(L(CLS[i][0], CLS[i][1])) + '</option>'; }).join('') + '</select>' + U.btn(L('Einordnung bestätigen', 'Confirm class'), 'bClassify', { id: r.id }, 'pri sm') + '</div></div>';
  }).join('') : '<p class="muted">' + L('Keine offenen Antworten.', 'No open replies.') + '</p>') + '</div>';
  var cands = D.cands.filter(function (c) { return c.state !== 'dnc'; });
  var done = '<div class="card" id="replydone"><h2>' + L('Alle Antworten', 'All replies') + ' (' + D.replies.length + ')</h2>' + (D.replies.length ? '<table><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Antwort', 'Reply') + '</th><th>' + L('Einordnung', 'Class') + '</th><th>' + L('Status jetzt', 'State now') + '</th></tr></thead><tbody>' + D.replies.slice(0, 40).map(function (r) {
    return '<tr><td>' + h(r.cand_name) + '</td><td class="small">' + h(String(r.text).slice(0, 90)) + (r.files && r.files.length ? ' <span class="muted" title="' + h(L('Anhänge: ', 'Attachments: ') + r.files.map(function (f) { return f.name; }).join(', ')) + '">📎' + r.files.length + '</span>' : '') + '</td><td>' + clsTag(r.intent) + ' <span class="small muted">' + Math.round(r.confidence * 100) + ' %</span></td><td>' + stTag(r.cand_state) + '</td></tr>';
  }).join('') + '</tbody></table>' : '<p class="muted">–</p>') +
    '<h3 style="margin-top:12px">' + L('Antwort eintragen (z. B. nach einem Anruf)', 'Log a reply (for example after a phone call)') + '</h3><div class="row"><select id="br-c" aria-label="' + h(L('Person', 'Person')) + '" style="width:auto">' + cands.map(function (c) { return '<option value="' + c.id + '">' + h(c.name) + '</option>'; }).join('') + '</select><input id="br-t" aria-label="' + h(L('Text der Antwort', 'Reply text')) + '" placeholder="' + h(L('Text der Antwort', 'Reply text')) + '" style="flex:1"><button class="btn sm" data-a="bReply">' + L('Eintragen', 'Log') + '</button></div></div>';
  // INB-26: with no reply to review, the heading, the note and the review card are not shown; the page keeps its title as a hidden h1,
  // which the wrapper in backend2.js puts at the top. They come back by themselves when a reply waits.
  if (!review.length) return '<h1 class="sr" id="replies-h1">' + L('Antworten', 'Replies') + '</h1>' + done;
  return '<h1>' + L('Antworten', 'Replies') + '</h1><div class="note">' + L('Antworten kommen per E-Mail (IMAP) und WhatsApp herein. Jede Einordnung ist ein Vorschlag: Du bestätigst sie hier. Nach vielen gleichen Bestätigungen kann der Inhaber eine Regel anlegen.', 'Replies arrive by email (IMAP) and WhatsApp. Every classification is a proposal: you confirm it here. After many identical confirmations the owner can create a rule.') + '</div>' + list + done;
};
RM.ACT.bClassify = function (el) { var s = document.getElementById('bcls' + el.dataset.id); BE.act(BE.api('POST', '/api/replies/' + el.dataset.id + '/classify', { intent: s.value }), L('Einordnung gespeichert', 'Class saved')); };
RM.ACT.bReply = function () { var c = val('br-c'), t = val('br-t'); if (!c || !t) return; BE.act(BE.api('POST', '/api/replies', { candidate_id: +c, text: t, channel: 'manual' }), function (r) { return L('Eingeordnet als: ', 'Classified as: ') + L(CLS[r.intent][0], CLS[r.intent][1]); }, ['br-t']); };

/* ---------- Decisions and rules */
RM.TABS.decisions = [['kill', 'Schalter', 'Controls'], ['suggestions', 'Vorschläge', 'Suggestions'], ['rules', 'Regeln', 'Rules'], ['memory', 'Gedächtnis', 'Memory'], ['team', 'Team', 'Team']];
RM.V.decisions = function () {
  var D = BE.data; if (!D) return loading(L('Entscheidungen & Regeln', 'Decisions & rules'));
  var sg = D.suggestions.filter(function (s) { return s.state === 'open'; });
  var kill = '<div class="card" id="kill"><div class="row" style="justify-content:space-between"><div><b>' + L('Notausschalter', 'Kill switch') + '</b><div class="small muted">' + L('Alle Regeln aus, alles wieder manuell.', 'All rules off, everything manual again.') + '</div></div><label class="row"><input type="checkbox" class="switch" data-c="bkill"' + (D.state.kill ? ' checked' : '') + ' aria-label="kill switch"> ' + (D.state.kill ? U.tag(L('alles manuell', 'all manual'), 'bad') : U.tag(L('Regeln aktiv', 'rules active'), 'ok')) + '</label></div>' +
    '<p class="small muted">' + L('Angemeldet als ', 'Signed in as ') + h(D.state.user.name) + ' (' + h(D.state.user.role) + '). ' + L('Regeln und Vorschläge annehmen darf nur der Inhaber.', 'Only the owner may accept suggestions and change rules.') + ' ' + U.btn(L('Abmelden', 'Sign out'), 'blogout', null, 'sm') + '</p>' +
    '<div class="row"><label class="row"><input type="checkbox" class="switch" data-c="bllm"' + (D.state.use_llm ? ' checked' : '') + (D.state.llm_available && isOwner() ? '' : ' disabled') + ' aria-label="ai model"> <b>' + L('KI-Modell für Antworten und Bewertung', 'AI model for replies and scoring') + '</b></label>' +
    '<span class="small muted">' + (D.state.llm_available ? L('Jede Einordnung bleibt ein Vorschlag. Fällt das Modell aus, gelten die eingebauten Regeln.', 'Every class stays a proposal. If the model fails, the built-in rules apply.') : L('Kein Schlüssel: Einstellungen → KI.', 'No key: Settings → AI.')) + '</span></div>' + BE.apCard(D) + '</div>';
  var sug = '<div class="card" id="suggestions"><h2>' + L('Vorschläge', 'Suggestions') + ' (' + sg.length + ')</h2>' + (sg.length ? sg.map(function (s) {
    var off = /^switch_off/.test(s.kind);
    return '<div class="card" style="background:var(--panel2)"><b>' + (off ? L('Regel ausschalten?', 'Switch the rule off?') : L('Muster erkannt: ', 'Pattern found: ')) + '<code>' + h(s.kind) + ' / ' + h(s.prof) + '</code></b> ' + U.tag(s.evidence + '×', 'info') +
      '<p class="small">' + (off ? L('Das Team hat diese automatische Aktion schon mehrfach rückgängig gemacht.', 'The team has undone this automatic action several times already.') : L('Gleiche Entscheidung, immer angenommen. Automatisch ausführen?', 'Same decision, always accepted. Run it automatically?')) + '</p><div class="row">' +
      (off ? '' : '<select id="bsl' + s.id + '" style="width:auto"' + ownerOnly() + '><option value="2">' + L('Stufe 2: Entwurf bereit, ein Klick', 'Level 2: draft ready, one click') + '</option><option value="4">' + L('Stufe 4: automatisch mit Rückgängig-Frist', 'Level 4: automatic with undo window') + '</option></select>') +
      '<button class="btn pri sm" data-a="bSugOk" data-id="' + s.id + '"' + ownerOnly() + '>' + (off ? L('Regel ausschalten', 'Switch rule off') : L('Regel anlegen', 'Create rule')) + '</button>' + U.btn(L('Verwerfen', 'Dismiss'), 'bSugNo', { id: s.id }, 'sm') + '</div></div>';
  }).join('') : '<p class="muted">' + L('Noch keine Vorschläge. Ab 8 gleichen Freigaben in Folge schlägt die Engine eine Regel vor.', 'No suggestions yet. After 8 identical approvals in a row the engine suggests a rule.') + '</p>') + '</div>';
  var sched = D.msgs.filter(function (m) { return m.state === 'scheduled'; });
  var rules = '<div class="card" id="rules"><h2>' + L('Regeln', 'Rules') + ' (' + D.rules.length + ')</h2>' + (D.rules.length ? '<table><thead><tr><th>' + L('Regel', 'Rule') + '</th><th>' + L('Stufe', 'Level') + '</th><th>' + L('Aktiv', 'On') + '</th><th>' + L('Prüfen bis', 'Review by') + '</th><th>' + L('Erledigt', 'Handled') + '</th><th>' + L('Überstimmt', 'Overridden') + '</th><th>' + L('Fehler', 'Errors') + '</th><th>' + L('Zeit gespart', 'Time saved') + '</th></tr></thead><tbody>' + D.rules.map(function (r) {
    var st = (D.stats.rules.filter(function (x) { return x.id === r.id; })[0]) || {};
    return '<tr><td><code>' + h(r.kind) + ' / ' + h(r.prof) + '</code></td><td>' + r.level + '</td><td><input type="checkbox" class="switch" data-c="bpause" data-id="' + r.id + '"' + (r.paused ? '' : ' checked') + ownerOnly() + ' aria-label="rule active"></td><td>' + h(r.review_date || '') + '</td><td>' + (st.handled || 0) + '</td><td>' + (st.overrides || 0) + '</td><td>' + (st.errors || 0) + '</td><td>' + (st.minutes_saved || 0) + ' min</td></tr>';
  }).join('') + '</tbody></table>' : '<p class="muted">–</p>') +
    (sched.length ? '<h3 style="margin-top:12px">' + L('Automatische Aktionen mit Rückgängig-Frist', 'Automatic actions with an undo window') + '</h3><table><tbody>' + sched.map(function (m) { return '<tr><td>' + h(m.cand_name) + '</td><td>' + L('sendet um ', 'sends at ') + RM.fmtDT(m.send_after) + '</td><td>' + U.btn(L('Rückgängig', 'Undo'), 'bUndo', { id: m.id }, 'sm') + '</td></tr>'; }).join('') + '</tbody></table>' : '') + '</div>';
  var memory = '<div class="card" id="memory"><div class="row" style="justify-content:space-between"><h2>' + L('Entscheidungsgedächtnis', 'Decision memory') + ' (' + D.decisions.length + ')</h2><span>' + U.btn(L('Exportieren (JSON)', 'Export (JSON)'), 'bExport', null, 'sm') + (D.decisions.length ? '<button class="btn sm danger" data-a="bMemClear"' + (D.state.user.role === 'owner' ? '' : ' disabled title="' + h(L('Nur der Inhaber', 'Owner only')) + '"') + '>' + L('Alle löschen', 'Delete all') + '</button>' : '') + '</span></div>' +
    '<p class="small muted">' + L('Gespeichert werden nur Art, Zusammenhang und Ergebnis, keine Nachrichtentexte.', 'Only the kind, context and result are stored, no message texts.') + '</p>' + (D.decisions.length ? '<table><thead><tr><th>' + L('Art', 'Kind') + '</th><th>' + L('Gruppe', 'Group') + '</th><th>' + L('Kanal', 'Channel') + '</th><th>' + L('Ergebnis', 'Outcome') + '</th><th>' + L('Zeit', 'Time') + '</th></tr></thead><tbody>' + D.decisions.slice().reverse().slice(0, 40).map(function (d) {
      return '<tr><td><code>' + h(d.kind) + '</code></td><td>' + h(d.prof) + '</td><td>' + h(d.channel) + '</td><td>' + U.tag(d.outcome, d.outcome === 'accepted' ? 'ok' : d.outcome === 'rejected' ? 'bad' : 'warn') + '</td><td class="small muted">' + RM.fmtDT(d.created_at) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') + '</div>';
  return '<h1>' + L('Entscheidungen & Regeln', 'Decisions & rules') + '</h1>' + kill + sug + rules + memory + BE.teamCard(D);
};
RM.CHG.bllm = function (el) { BE.act(BE.api('POST', '/api/settings', { use_llm: el.checked ? 1 : 0 })); };
RM.CHG.bkill = function (el) { BE.act(BE.api('POST', '/api/kill', { on: el.checked })); };
RM.CHG.bpause = function (el) { BE.act(BE.api('POST', '/api/rules/' + el.dataset.id + '/pause', { paused: !el.checked })); };
RM.ACT.bSugOk = function (el) { var s = document.getElementById('bsl' + el.dataset.id); BE.act(BE.api('POST', '/api/suggestions/' + el.dataset.id + '/accept', { level: s ? +s.value : 2 }), L('Regel angelegt', 'Rule created')); };
RM.ACT.bSugNo = function (el) { BE.act(BE.api('POST', '/api/suggestions/' + el.dataset.id + '/dismiss', {})); };
RM.ACT.bUndo = function (el) { BE.act(BE.api('POST', '/api/messages/' + el.dataset.id + '/undo', {}), function (r) { return r.undone ? L('Rückgängig gemacht', 'Undone') : L('Frist abgelaufen', 'Undo window is over'); }); };
RM.ACT.bMemClear = function () { BE.act(BE.api('DELETE', '/api/decisions'), L('Gelöscht', 'Deleted')); };
RM.ACT.bExport = function () { BE.api('GET', '/api/export/decisions').then(function (j) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' })); a.download = 'decisions-and-rules.json'; a.click(); }); };

/* ---------- Usage */
RM.TABS.usage = [['usage-table', 'Verbrauch', 'Usage'], ['prices', 'Preise', 'Prices'], ['invoice', 'Rechnung', 'Invoice'], ['usagelog', 'Protokoll', 'Log']];
RM.V.usage = function () {
  var D = BE.data; if (!D) return loading(L('Nutzung & Rechnungen', 'Usage & billing'));
  var rows = D.usage.rows, by = D.usage.by_integration;
  var table = '<div class="card" id="usage-table"><h2>' + L('Verbrauch nach Anbieter', 'Usage by provider') + '</h2>' + (by.length ? '<table><thead><tr><th>' + L('Anbieter', 'Provider') + '</th><th>' + L('Aufrufe', 'Calls') + '</th><th>' + L('Geschätzte Kosten', 'Estimated cost') + '</th></tr></thead><tbody>' + by.map(function (b) { return '<tr><td>' + h(b.integration) + '</td><td>' + b.calls + '</td><td>' + RM.eur(b.cents / 100) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">' + L('Noch kein Verbrauch.', 'No usage yet.') + '</p>') +
    '<p class="small muted">' + L('Jeder kostenpflichtige Aufruf wird vor dem Aufruf erfasst. Schlägt die Erfassung fehl, findet der Aufruf nicht statt. Die Protokolle enthalten nur Kennungen, keine Kandidatentexte.', 'Every billable call is recorded before the call. If recording fails, the call is not made. The records hold identifiers only, no candidate text.') + '</p></div>';
  var inv = BE.invoiceCard(D) + BE.pricesCard(D);
  var log = '<div class="card" id="usagelog"><h2>' + L('Protokoll (nur anhängen)', 'Log (append only)') + ' (' + rows.length + ')</h2>' + (rows.length ? '<table><thead><tr><th>#</th><th>' + L('Anbieter', 'Provider') + '</th><th>' + L('Einheit', 'Unit') + '</th><th>' + L('Kennung', 'Reference') + '</th><th>' + L('Ergebnis', 'Result') + '</th><th>' + L('Zeit', 'Time') + '</th></tr></thead><tbody>' + rows.slice().reverse().slice(0, 60).map(function (r) {
    return '<tr><td>' + r.id + '</td><td>' + h(r.integration) + '</td><td>' + h(r.unit) + '</td><td class="small muted">' + h(r.ref) + '</td><td>' + U.tag(r.last_state, r.last_state === 'done' ? 'ok' : r.last_state === 'failed' ? 'bad' : 'warn') + '</td><td class="small muted">' + RM.fmtDT(r.created_at) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') + '</div>';
  return '<h1>' + L('Nutzung & Rechnungen', 'Usage & billing') + '</h1>' + table + inv + log;
};


RM.ACT.bRegister = function (el) { BE.act(BE.api('POST', '/api/candidates/' + el.dataset.id + '/verify-register', {}), function (r) { return r.status === 'verified' ? L('Im Register gefunden und aktiv', 'Found in the register and active') : L('Register-Prüfung: ', 'Register check: ') + r.status; }); };
RM.ACT.bPubOk = function (el) { BE.api('POST', '/api/candidates/' + el.dataset.id + '/publications/' + encodeURIComponent(el.dataset.p) + '/confirm', {}).then(function (r) { BE.pubs[el.dataset.id] = r.publications; return BE.sync(true); }).catch(function (e) { RM.toast('bad', e.message); }); };
RM.ACT.bPubNo = function (el) { BE.api('DELETE', '/api/candidates/' + el.dataset.id + '/publications/' + encodeURIComponent(el.dataset.p)).then(function (r) { BE.pubs[el.dataset.id] = r.publications; return BE.sync(true); }).catch(function (e) { RM.toast('bad', e.message); }); };
RM.ACT.bPubs = function (el) { BE.api('GET', '/api/candidates/' + el.dataset.id + '/publications').then(function (r) { BE.pubs[el.dataset.id] = r.publications || []; return BE.sync(); }).catch(function (e) { RM.toast('bad', e.message); }); };
RM.ACT.bAppt = function () {
  var c = val('ba-c'), t = val('ba-t'); if (!c || !t) return RM.toast('warn', L('Person und Zeit wählen', 'Choose a person and a time'));
  BE.act(BE.api('POST', '/api/candidates/' + c + '/appointments', { start: new Date(t).toISOString(), minutes: +val('ba-m') || 30 }), L('Termin gebucht und im Kalender eingetragen', 'Booked and added to the calendar'), ['ba-t']);
};
RM.ACT.bApptCancel = function (el) { BE.act(BE.api('POST', '/api/appointments/' + el.dataset.id + '/cancel', {}), L('Abgesagt, Kalendereintrag gelöscht', 'Cancelled, calendar entry removed')); };
RM.ACT.bApptDone = function (el) { BE.act(BE.api('POST', '/api/appointments/' + el.dataset.id + '/outcome', { state: 'done' })); };
RM.ACT.bApptNo = function (el) { BE.act(BE.api('POST', '/api/appointments/' + el.dataset.id + '/outcome', { state: 'no_show' })); };

/* ---------- Roles: details and matching */
RM.TABS.roles = [['rlist', 'Stellen', 'Roles'], ['rmatch', 'Kandidaten finden', 'Find candidates']];
var RF = [['specialty', 'Fachrichtung', 'Specialty'], ['hours', 'Stunden', 'Hours'], ['salary', 'Gehalt', 'Salary'], ['must_have', 'Muss (Komma-getrennt)', 'Must-have (comma separated)'], ['nice_have', 'Wunsch', 'Nice to have']];
RM.V.roles = function () {
  var D = BE.data; if (!D) return loading(L('Stellen', 'Roles'));
  var list = '<div class="card" id="rlist"><h2>' + L('Stellen', 'Roles') + ' (' + D.positions.length + ')</h2><div class="row"><input id="bpos-t" aria-label="' + h(L('Titel der neuen Stelle', 'Title of the new role')) + '" placeholder="' + h(L('Neue Stelle, z. B. Fachärztin Innere Medizin', 'New role, e.g. Internist')) + '" style="flex:1"><button class="btn sm" data-a="bposNew">' + L('Stelle anlegen', 'Create role') + '</button></div>' +
    D.positions.map(function (p) {
      return '<div class="card" style="background:var(--panel2)"><div class="row" style="justify-content:space-between"><b>' + h(p.title) + '</b>' + U.tag(p.state, p.state === 'open' ? 'ok' : '') + '</div><div class="row">' +
        RF.map(function (f) { return '<label class="f" style="flex:1;min-width:140px"><span>' + L(f[1], f[2]) + '</span><input id="rp' + p.id + '-' + f[0] + '" value="' + h(p[f[0]] || '') + '"></label>'; }).join('') + '</div><div class="row" style="margin-top:6px">' + U.btn(L('Speichern', 'Save'), 'bPosSave', { id: p.id }, 'pri sm') + '</div></div>';
    }).join('') + (D.positions.length ? '' : '<p class="muted">' + L('Noch keine Stellen.', 'No roles yet.') + '</p>') + '</div>';
  var rs = BE.match && BE.match.results || [];
  var match = '<div class="card" id="rmatch"><h2>' + L('Kandidaten finden', 'Find candidates') + '</h2><p class="small muted">' + L('Websuche, Duplikate werden übersprungen, fehlende Muss-Kriterien filtern aus, das KI-Modell bewertet (wenn aktiviert unter Entscheidungen & Regeln). Jede Person bekommt eine Quelle.', 'Web search, duplicates are skipped, a missing must-have filters out, the AI model scores (when switched on under Decisions & rules). Every person gets a source.') + '</p>' +
    '<div class="row"><select id="bm-p" aria-label="' + h(L('Stelle', 'Role')) + '" style="width:auto">' + D.positions.map(function (p) { return '<option value="' + p.id + '">' + h(p.title) + '</option>'; }).join('') + '</select><input id="bm-q" aria-label="' + h(L('Suchanfrage', 'Search query')) + '" placeholder="' + h(L('Suche, z. B. Internist Düsseldorf', 'Query, e.g. Internist Düsseldorf')) + '" style="flex:1"><select id="bm-prof" aria-label="' + h(L('Beruf', 'Profession')) + '" style="width:auto"><option value="doctor">' + L('Arzt', 'Doctor') + '</option><option value="mfa">MFA</option></select><button class="btn pri sm" data-a="bMatch">' + L('Suchen', 'Search') + '</button></div>' +
    (BE.match && BE.match.error ? '<div class="note warn" id="bm-err" role="status" style="margin-top:8px">' + h(BE.searchMsg(BE.match.error)) + '</div>' : '') +
    (BE.match && BE.match.saved === false && rs.length ? '<p class="small muted" style="margin-top:8px">' + L('Die Nutzungsbedingungen dieses Suchanbieters erlauben kein Speichern der Ergebnisse: nichts wurde gespeichert. Übernehmen Sie die passenden Personen einzeln in den Pool.', 'This search provider\'s terms do not allow storing results: nothing was saved. Add the people who fit to the pool one by one.') + '</p>' : '') +
    (BE.match && !BE.match.error ? (rs.length ? '<table style="margin-top:8px"><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Ergebnis', 'Result') + '</th><th>' + L('Passung', 'Fit') + '</th><th>' + L('Grund', 'Reason') + '</th></tr></thead><tbody>' + rs.map(function (x) {
      return '<tr><td>' + (x.link ? '<a href="' + h(x.link) + '" target="_blank" rel="noopener noreferrer">' + h(x.name) + '</a>' : h(x.name)) + '</td><td>' + (x.skipped ? U.tag(L('Duplikat, übersprungen', 'Duplicate, skipped'), '') : stTag(x.state)) +
        (x.saved === false ? ' ' + (x.added ? U.tag(L('im Pool', 'in the pool'), 'ok') : U.btn(L('In den Pool', 'Add to pool'), 'bMatchAdd', { i: rs.indexOf(x) }, 'sm')) : '') + '</td><td>' + (x.score != null ? x.score : '–') + '</td><td class="small muted">' + h(x.reason || '') + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">' + L('Keine Treffer.', 'No results.') + '</p>') : '') + '</div>';
  return '<h1>' + L('Stellen', 'Roles') + '</h1>' + list + match;
};
RM.ACT.bPosSave = function (el) { var id = el.dataset.id, b = {}; RF.forEach(function (f) { b[f[0]] = val('rp' + id + '-' + f[0]); }); BE.act(BE.api('POST', '/api/positions/' + id + '/update', b), L('Gespeichert', 'Saved')); };
RM.ACT.bMatch = function () {
  var p = val('bm-p'); if (!p) return RM.toast('warn', L('Zuerst eine Stelle anlegen', 'Create a role first'));
  RM.toast('info', L('Suche läuft …', 'Searching …'));
  BE.api('POST', '/api/positions/' + p + '/match', { q: val('bm-q'), prof: val('bm-prof') }).then(function (r) { BE.match = r; BE.match.pos = +p; BE.match.prof = val('bm-prof'); return BE.sync(); })
    .catch(function (e) { if (e.message === 'unauthorized') return; if (BE.SEARCH_MSG[e.message]) { BE.match = { error: e.message, results: [] }; RM.render(); } else RM.toast('bad', e.message); });
};
RM.ACT.bMatchAdd = function (el) { // a provider that forbids storing results: a person saves the one they chose (name, link; no snippet)
  var m = BE.match, x = m && m.results[+el.dataset.i]; if (!x) return;
  BE.api('POST', '/api/search/external/add', { items: [{ name: x.name, link: x.link, badges: x.badges || [] }], role_id: m.pos, prof: m.prof || 'doctor' })
    .then(function (r) { x.added = true; RM.toast('ok', L('Zum Pool hinzugefügt. Information innerhalb von ', 'Added to the pool. Inform within ') + r.info_due_days + L(' Tagen.', ' days.')); return BE.sync(true); })
    .catch(function (e) { RM.toast('bad', e.message); });
};

/* ---------- Contracts: owner only */
RM.V.contracts = function () {
  var D = BE.data; if (!D) return loading(L('Verträge', 'Contracts'));
  if (!D.contracts) return '<h1>' + L('Verträge', 'Contracts') + '</h1><div class="card"><div class="note">' + L('Verträge sieht und verwaltet nur der Inhaber.', 'Only the owner sees and manages contracts.') + '</div></div>';
  var opts = D.cands.map(function (c) { return '<option value="' + c.id + '">' + h(c.name) + '</option>'; }).join('');
  var docs = '<div class="card" id="vault-docs"><h2>' + L('Dokumente', 'Documents') + ' (' + D.contracts.length + ')</h2><div class="row"><select id="bk-c" aria-label="' + h(L('Person für den Vertrag', 'Person for the contract')) + '" style="width:auto">' + opts + '</select><input id="bk-t" aria-label="' + h(L('Titel des Vertrags', 'Title of the contract')) + '" placeholder="' + h(L('Titel, z. B. Arbeitsvertrag', 'Title, e.g. Employment contract')) + '" style="flex:1"><button class="btn pri sm" data-a="bContractNew">' + L('Anlegen', 'Create') + '</button></div>' +
    (D.contracts.length ? '<table style="margin-top:8px"><thead><tr><th>' + L('Titel', 'Title') + '</th><th>' + L('Status', 'Status') + '</th><th>' + L('Signiert', 'Signed') + '</th><th></th></tr></thead><tbody>' + D.contracts.map(function (c) {
      return '<tr><td>' + h(c.title) + '</td><td>' + U.tag(c.state, c.state === 'signed' ? 'ok' : 'info') + '</td><td class="small muted">' + (c.signed_at ? RM.fmtDT(c.signed_at) : '–') + '</td><td>' + (c.state === 'draft' ? U.btn(L('Signieren', 'Sign'), 'bContractSign', { id: c.id }, 'pri sm') : '') + U.btn(L('Exportieren (Wasserzeichen)', 'Export (watermarked)'), 'bContractExport', { id: c.id }, 'sm') + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') + '</div>';
  var aud = '<div class="card" id="vault-audit"><h2>' + L('Protokoll', 'Audit log') + '</h2><p class="small muted">' + L('Anlegen, Signieren und Exportieren werden mit Person und Zeit protokolliert (Einstellungen: Audit).', 'Creating, signing and exporting are logged with person and time.') + '</p></div>';
  return '<h1>' + L('Verträge', 'Contracts') + '</h1>' + docs + aud;
};
RM.ACT.bContractNew = function () { var c = val('bk-c'), t = val('bk-t'); if (!c || !t) return; BE.act(BE.api('POST', '/api/contracts', { candidate_id: +c, title: t, kind: 'employment' }), L('Angelegt', 'Created'), ['bk-t']); };
RM.ACT.bContractSign = function (el) { BE.act(BE.api('POST', '/api/contracts/' + el.dataset.id + '/sign', {}), function (r) { return L('Signiert, Zeitstempel ', 'Signed, timestamp ') + r.timestamp; }); };
RM.ACT.bContractExport = function (el) {
  BE.api('POST', '/api/contracts/' + el.dataset.id + '/export', {}).then(function (r) { var a = document.createElement('a'); a.href = 'data:text/plain;base64,' + r.content_b64; a.download = 'contract-' + el.dataset.id + '.txt'; a.click(); RM.toast('ok', L('Exportiert: ', 'Exported: ') + r.watermark); return BE.sync(); }).catch(function (e) { RM.toast('bad', e.message); });
};

/* ---------- simulated parts say so, and only they (spec UI-8): whole pages, the lower part of Search and Metrics (their real cards come
   first), and single cards in Settings. Never on what is real. */
['overview', 'ads', 'pipeline'].forEach(function (v) {
  var f = RM.V[v]; if (!f) return; RM.V[v] = function () { return simNote() + f.apply(this, arguments); };
});
var simPart = function () { return '<div class="note" id="sim-part">' + L('Ab hier simuliert: Beispieldaten aus diesem Browser. Nichts davon kommt vom Server, nichts wird gesendet.', 'Simulated from here on: sample data from this browser. None of it comes from the server, nothing is sent.') + '</div>'; };
['search', 'metrics'].forEach(function (v) {
  var f = RM.V[v]; if (!f) return; RM.V[v] = function () { return simPart() + f.apply(this, arguments); };
});
BE.SIM_CARDS = ['set-reg', 'set-nets', 'set-google', 'set-mcp', 'set-tune', 'set-auto', 'set-timers'];
var setF = RM.V.settings;
if (setF) RM.V.settings = function () {
  var out = setF.apply(this, arguments);
  BE.SIM_CARDS.forEach(function (id) {
    var k = '<div class="card" id="' + id + '"><h2>', i = out.indexOf(k); if (i < 0) return; var e = out.indexOf('</h2>', i);
    out = out.slice(0, e) + ' <span class="tag simtag" title="' + h(L('Wirkt nur auf Beispieldaten in diesem Browser, nicht auf den Server.', 'Acts only on sample data in this browser, not on the server.')) + '">' + L('Simuliert', 'Simulated') + '</span>' + out.slice(e);
  });
  return out;
};

/* ---------- keep data fresh: on navigation, and every 15 s while nothing is being typed */
var nav = RM.ACT.nav; RM.ACT.nav = function (el, e) { nav(el, e); if (BE.token) BE.sync(true); };
setInterval(function () { var a = document.activeElement; if (BE.token && BE.data && !(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName))) BE.sync(true); }, 15000);
var start = function () { if (BE.token) BE.sync(true); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 0); }); else setTimeout(start, 0);
})();
