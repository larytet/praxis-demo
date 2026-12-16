/* Wiring layer: connects Contact, Replies, Decisions & rules and Usage to the Go backend (same origin, /api/...).
   Everything else stays the simulated mock and says so. The mock in ../recruiting-engine is untouched. */
(function () {
var h = RM.esc, L = function (a, b) { return RM.L(a, b); }, U = RM.U;
var BE = RM.BE = { data: null, token: localStorage.getItem('praxis.token') || '', base: localStorage.getItem('praxis.api') || '', drafts: {}, err: '', busy: false };

/* ---------- API client */
BE.api = function (method, path, body) {
  return fetch(BE.base + path, { method: method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + BE.token }, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
    return r.text().then(function (t) {
      var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
      if (r.status === 401) { BE.token = ''; localStorage.removeItem('praxis.token'); RM.render(); throw new Error('unauthorized'); }
      if (!r.ok) { var e = new Error((j && j.error) || ('HTTP ' + r.status)); e.status = r.status; e.issues = j && j.issues; throw e; }
      return j;
    });
  });
};
BE.sync = function () {
  var g = function (p) { return BE.api('GET', p); };
  return Promise.all([g('/api/state'), g('/api/candidates'), g('/api/positions'), g('/api/messages'), g('/api/tasks'), g('/api/replies'), g('/api/suggestions'), g('/api/rules'), g('/api/decisions'), g('/api/usage'), g('/api/alerts')]).then(function (r) {
    BE.data = { state: r[0], cands: r[1], positions: r[2], msgs: r[3], tasks: r[4], replies: r[5], suggestions: r[6], rules: r[7], decisions: r[8], usage: r[9], alerts: r[10] };
    BE.err = '';
    RM.S.alerts = r[10].map(function (a) { return { id: 'b' + a.id, read: !!a.read, de: a.text, en: a.text, t: a.created_at, tone: a.kind === 'positive_reply' ? 'ok' : 'warn', view: a.kind === 'positive_reply' ? 'replies' : 'contact' }; });
    RM.render();
  }).catch(function (e) { if (e.message !== 'unauthorized') { BE.err = e.message; RM.render(); } });
};
// run an action against the backend, report the outcome, refresh
BE.act = function (p, okMsg) {
  return p.then(function (res) { if (okMsg) RM.toast('ok', typeof okMsg === 'function' ? okMsg(res) : okMsg); return BE.sync(); })
    .catch(function (e) { if (e.message !== 'unauthorized') RM.toast('bad', e.message + (e.issues ? ': ' + e.issues.join(', ') : '')); });
};

/* ---------- login (no token yet) */
var baseRender = RM.render;
RM.render = function () {
  if (!BE.token) {
    var S = RM.S; document.documentElement.lang = S.lang;
    document.getElementById('app').innerHTML = '<div class="card" style="max-width:420px;margin:12vh auto"><h1>' + L('Anmelden', 'Sign in') + '</h1><p class="small muted">' + L('Zugangsschlüssel des Inhabers oder der Praxisleitung.', 'Access token of the owner or the practice manager.') + '</p>' +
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
var STATE_MAP = { matched: 'matched', sent: 'sent', second_sent: 'second', verify: 'verify', invalid_contact: 'invalid', interested: 'interested', not_relevant: 'notrel', not_looking: 'notlooking', call_later: 'later', dnc: 'dnc' };
var stTag = function (s) { var k = STATE_MAP[s] || s; return U.tag(RM.stateLbl(k), RM.STATE_TONE[k]); };
var CLS = { interested: ['Interessiert', 'Interested', 'ok'], not_relevant: ['Stelle nicht relevant', 'Role not relevant', ''], not_looking: ['Sucht nicht', 'Not looking', ''], call_later: ['Später melden', 'Call later', 'info'],
  no_such_person: ['Person gibt es nicht', 'No such person', 'bad'], email_invalid: ['E-Mail ungültig', 'Email invalid', 'bad'], left_practice: ['Hat die Praxis verlassen', 'Left the practice', 'bad'], out_of_office: ['Abwesenheit', 'Out of office', 'info'], unknown: ['Unklar', 'Unclear', 'warn'] };
var clsTag = function (i) { var c = CLS[i] || CLS.unknown; return U.tag(L(c[0], c[1]), c[2]); };
var reasonTxt = { do_not_contact: ['Auf der Nicht-kontaktieren-Liste', 'On the do-not-contact list'], quiet_hours: ['Ruhezeit (Nacht, Wochenende oder Feiertag)', 'Quiet hours (night, weekend or holiday)'], daily_limit: ['Tageslimit erreicht', 'Daily limit reached'],
  first_contact_done: ['Erste Nachricht wurde schon gesendet', 'First message was already sent'], role_not_open: ['Stelle ist nicht offen', 'Role is not open'], no_channel: ['Kein Kontaktweg (E-Mail oder Handynummer fehlt)', 'No channel (email or mobile number missing)'],
  kill_switch: ['Notausschalter ist an', 'Kill switch is on'], metering_failed: ['Verbrauchserfassung fehlgeschlagen, nichts gesendet', 'Metering failed, nothing sent'], budget_exceeded: ['Monatsbudget erreicht', 'Monthly budget reached'], provider_error: ['Fehler beim Anbieter', 'Provider error'] };
var rsn = function (r) { var x = reasonTxt[r]; return x ? L(x[0], x[1]) : r; };
var simNote = function () { return '<div class="note">' + L('Simulierte Seite: noch nicht mit dem Backend verbunden. Alle Daten hier sind Beispieldaten.', 'Simulated page: not connected to the backend yet. All data here is sample data.') + '</div>'; };
var loading = function (title) { return '<h1>' + title + '</h1><div class="card">' + (BE.err ? '<div class="note bad">' + h(BE.err) + '</div>' : L('Lädt …', 'Loading …')) + '</div>'; };
var isOwner = function () { return BE.data && BE.data.state.user.role === 'owner'; };
var ownerOnly = function () { return isOwner() ? '' : ' disabled title="' + h(L('Nur der Inhaber', 'Owner only')) + '"'; };
var val = function (id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; };
var byId = function (arr, id) { return arr.filter(function (x) { return x.id === id; })[0]; };
var chanOf = function (c) { return c.channel === 'whatsapp' ? 'WhatsApp' : c.channel === 'email' ? 'E-Mail' : '–'; };

/* ---------- Contact */
RM.TABS.contact = [['people', 'Personen', 'People'], ['approval', 'Zur Freigabe', 'Approval'], ['followups', 'Nachfassen', 'Follow-ups'], ['waiting', 'Wartet', 'Waiting'], ['verifyinbox', 'Kontakt prüfen', 'Verify'], ['templates', 'Vorlagen', 'Templates']];
RM.V.contact = function () {
  var D = BE.data; if (!D) return loading(L('Ansprache & Nachfassen', 'Contact & follow-up'));
  var drafts = D.msgs.filter(function (m) { return m.state === 'draft'; }), fol = D.tasks.filter(function (t) { return t.kind === 'follow_up'; }),
    wait = D.cands.filter(function (c) { return c.state === 'sent' || c.state === 'second_sent'; }), ver = D.cands.filter(function (c) { return c.state === 'verify' || c.state === 'invalid_contact'; }),
    vtasks = D.tasks.filter(function (t) { return t.kind === 'verify_contact'; }), drafted = {}; D.msgs.forEach(function (m) { if (m.state === 'draft') drafted[m.candidate_id] = true; });
  var posOpts = D.positions.filter(function (p) { return p.state === 'open'; }).map(function (p) { return '<option value="' + p.id + '">' + h(p.title) + '</option>'; }).join('');
  var people = '<div class="card" id="people"><h2>' + L('Personen und Stellen', 'People and roles') + ' (' + D.cands.length + ')</h2>' +
    '<div class="row"><input id="bpos-t" placeholder="' + h(L('Neue Stelle, z. B. MFA (m/w/d)', 'New role, e.g. MFA (m/w/d)')) + '" style="flex:1"><button class="btn sm" data-a="bposNew">' + L('Stelle anlegen', 'Create role') + '</button></div>' +
    '<div class="row" style="margin-top:6px"><label class="small muted">' + L('Stelle für neue Entwürfe', 'Role for new drafts') + '</label><select id="bpos" style="width:auto">' + (posOpts || '<option value="">–</option>') + '</select></div>' +
    '<h3 style="margin-top:12px">' + L('Person hinzufügen', 'Add a person') + '</h3><div class="row"><input id="bc-name" placeholder="Name"><select id="bc-prof" style="width:auto"><option value="mfa">MFA</option><option value="doctor">' + L('Arzt', 'Doctor') + '</option></select>' +
    '<input id="bc-email" placeholder="E-Mail"><input id="bc-mobile" placeholder="' + h(L('Handy (49151…)', 'Mobile (49151…)')) + '"><input id="bc-source" placeholder="' + h(L('Quelle (Pflicht)', 'Source (required)')) + '" value="manual"><button class="btn pri sm" data-a="bcandNew">' + L('Hinzufügen', 'Add') + '</button></div>' +
    (D.cands.length ? '<table style="margin-top:10px"><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Status', 'Status') + '</th><th>' + L('Quelle', 'Source') + '</th><th></th></tr></thead><tbody>' + D.cands.map(function (c) {
      return '<tr><td>' + h(c.name) + ' <span class="small muted">' + (c.prof === 'doctor' ? L('Arzt', 'doctor') : 'MFA') + '</span></td><td>' + stTag(c.state) + '</td><td class="small muted">' + h(c.source) + '</td><td>' +
        (c.state === 'matched' && !drafted[c.id] ? U.btn(L('Erste Nachricht entwerfen', 'Draft first message'), 'bDraft', { id: c.id }, 'sm') : '') + (c.state !== 'dnc' ? U.btn(L('Nicht kontaktieren', 'Do not contact'), 'bDnc', { id: c.id }, 'sm') : '') + '</td></tr>';
    }).join('') + '</tbody></table>' : '<p class="muted">' + L('Noch keine Personen. Füge oben eine Person hinzu.', 'No people yet. Add one above.') + '</p>') + '</div>';
  var approval = '<div class="card" id="approval"><h2>' + L('Zur Freigabe', 'Awaiting approval') + ' (' + drafts.length + ')</h2>' + (drafts.length ? drafts.map(function (m) {
    return '<div class="card" style="background:var(--panel2)"><div class="row" style="justify-content:space-between"><b>' + h(m.cand_name) + '</b>' + U.tag(chanOf(m), 'info') + '</div><textarea data-c="bdraft" data-id="' + m.id + '" rows="6">' + h(BE.drafts['m' + m.id] != null ? BE.drafts['m' + m.id] : m.body) + '</textarea>' +
      '<div class="row" style="margin-top:6px">' + U.btn(L('Freigeben und senden', 'Approve and send'), 'bApprove', { id: m.id }, 'pri sm') + '<span class="small muted">' + L('Die Engine sendet nichts ohne diese Freigabe.', 'The engine sends nothing without this approval.') + '</span></div></div>';
  }).join('') : '<p class="muted">' + L('Nichts zur Freigabe.', 'Nothing to approve.') + '</p>') + '</div>';
  var clock = D.state.test_mode ? '<div class="note row">' + L('Testmodus: ', 'Test mode: ') + RM.fmtDT(D.state.now) + U.btn('+1 ' + L('Werktag', 'business day'), 'bAdvance', null, 'sm') + U.btn(L('Worker jetzt ausführen', 'Run worker now'), 'bTick', null, 'sm') + '</div>' : '';
  var followups = '<div class="card" id="followups"><h2>' + L('Nachfassen fällig', 'Follow-ups due') + ' (' + fol.length + ')</h2>' + clock + (fol.length ? fol.map(function (t) {
    return '<div class="card" style="background:var(--panel2)"><b>' + h(t.cand_name) + '</b> ' + U.tag(L('Nachfassen', 'Follow-up'), 'warn') + '<textarea data-c="bdraft" data-id="t' + t.id + '" rows="4">' + h(BE.drafts['t' + t.id] != null ? BE.drafts['t' + t.id] : t.draft) + '</textarea><div class="row" style="margin-top:6px">' +
      U.btn(L('Freigeben und senden', 'Approve and send'), 'bFollow', { id: t.id }, 'pri sm') + U.btn(L('Überspringen', 'Skip'), 'bSkip', { id: t.id }, 'sm') + '</div></div>';
  }).join('') : '<p class="muted">' + L('Nichts fällig. Ein Nachfassen wird nach 2 Werktagen ohne Antwort vorbereitet.', 'Nothing due. A follow-up is prepared after 2 business days without a reply.') + '</p>') + '</div>';
  var waiting = '<div class="card" id="waiting"><h2>' + L('Wartet auf Antwort', 'Awaiting reply') + ' (' + wait.length + ')</h2>' + (wait.length ? '<table><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Versuch', 'Attempt') + '</th><th>' + L('Frist', 'Due') + '</th></tr></thead><tbody>' +
    wait.map(function (c) { return '<tr><td>' + h(c.name) + '</td><td>' + c.attempts + '</td><td>' + (c.due_at ? RM.fmtD(c.due_at) : '–') + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') + '</div>';
  var verify = '<div class="card" id="verifyinbox"><h2>' + L('Kontakt prüfen', 'Verify contact') + ' (' + ver.length + ')</h2>' + (ver.length ? ver.map(function (c) {
    var t = vtasks.filter(function (x) { return x.candidate_id === c.id; })[0];
    return '<div class="row" style="padding:5px 0;border-bottom:1px solid var(--line)"><b>' + h(c.name) + '</b>' + stTag(c.state) + '<span class="small muted">' + h(t && t.draft ? (CLS[t.draft] ? L(CLS[t.draft][0], CLS[t.draft][1]) : t.draft) : L('Zweimal ohne Antwort', 'Two attempts without reply')) + '</span><span class="spacer"></span>' + (t ? U.btn(L('Erledigt', 'Done'), 'bTaskDone', { id: t.id }, 'sm') : '') + '</div>';
  }).join('') : '<p class="muted">–</p>') + '</div>';
  var templates = '<div class="card" id="templates"><h2>' + L('Vorlagen', 'Templates') + '</h2><p class="small muted">' + L('Die Entwürfe erzeugt die Engine (Deutsch oder Englisch je Person) und hängt einen Abmelde-Link an. Vorlagen lassen sich in dieser Version noch nicht bearbeiten.', 'The engine creates the drafts (German or English per person) and appends an unsubscribe link. Templates cannot be edited in this version yet.') + '</p></div>';
  return '<h1>' + L('Ansprache & Nachfassen', 'Contact & follow-up') + '</h1>' + people + approval + followups + waiting + verify + templates;
};
RM.CHG.bdraft = function (el) { BE.drafts[(el.dataset.id.charAt(0) === 't' ? '' : 'm') + el.dataset.id] = el.value; };
RM.ACT.bposNew = function () { var t = val('bpos-t'); if (t) BE.act(BE.api('POST', '/api/positions', { title: t }), L('Stelle angelegt', 'Role created')); };
RM.ACT.bcandNew = function () {
  var b = { name: val('bc-name'), prof: val('bc-prof'), email: val('bc-email'), mobile: val('bc-mobile'), source: val('bc-source') };
  if (!b.name) return RM.toast('warn', L('Name fehlt', 'Name missing'));
  if (!b.email) delete b.email; if (!b.mobile) delete b.mobile;
  BE.act(BE.api('POST', '/api/candidates', b), L('Person hinzugefügt', 'Person added'));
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
    return '<div class="card" style="background:var(--panel2)"><div class="row" style="justify-content:space-between"><b>' + h(t.cand_name) + '</b><span class="small muted">' + RM.fmtDT(r.created_at) + '</span></div><blockquote style="margin:6px 0;padding-left:10px;border-left:3px solid var(--line)">' + h(r.text) + '</blockquote>' +
      '<div class="row"><span class="small muted">' + L('Vorschlag: ', 'Proposal: ') + '</span>' + clsTag(r.intent) + '<span class="small muted">' + Math.round(r.confidence * 100) + ' % ' + L('sicher. Bitte bestätigen oder ändern.', 'sure. Please confirm or change.') + '</span></div>' +
      '<div class="row" style="margin-top:6px"><select data-c="bcls" data-id="' + r.id + '" id="bcls' + r.id + '" style="width:auto">' + INTENTS.map(function (i) { return '<option value="' + i + '"' + (i === r.intent ? ' selected' : '') + '>' + h(L(CLS[i][0], CLS[i][1])) + '</option>'; }).join('') + '</select>' + U.btn(L('Einordnung bestätigen', 'Confirm class'), 'bClassify', { id: r.id }, 'pri sm') + '</div></div>';
  }).join('') : '<p class="muted">' + L('Keine offenen Antworten.', 'No open replies.') + '</p>') + '</div>';
  var cands = D.cands.filter(function (c) { return c.state !== 'dnc'; });
  var done = '<div class="card" id="replydone"><h2>' + L('Alle Antworten', 'All replies') + ' (' + D.replies.length + ')</h2>' + (D.replies.length ? '<table><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Antwort', 'Reply') + '</th><th>' + L('Einordnung', 'Class') + '</th><th>' + L('Status jetzt', 'State now') + '</th></tr></thead><tbody>' + D.replies.slice(0, 40).map(function (r) {
    return '<tr><td>' + h(r.cand_name) + '</td><td class="small">' + h(String(r.text).slice(0, 90)) + '</td><td>' + clsTag(r.intent) + ' <span class="small muted">' + Math.round(r.confidence * 100) + ' %</span></td><td>' + stTag(r.cand_state) + '</td></tr>';
  }).join('') + '</tbody></table>' : '<p class="muted">–</p>') +
    '<h3 style="margin-top:12px">' + L('Antwort eintragen (z. B. nach einem Anruf)', 'Log a reply (for example after a phone call)') + '</h3><div class="row"><select id="br-c" style="width:auto">' + cands.map(function (c) { return '<option value="' + c.id + '">' + h(c.name) + '</option>'; }).join('') + '</select><input id="br-t" placeholder="' + h(L('Text der Antwort', 'Reply text')) + '" style="flex:1"><button class="btn sm" data-a="bReply">' + L('Eintragen', 'Log') + '</button></div></div>';
  return '<h1>' + L('Antworten', 'Replies') + '</h1><div class="note">' + L('Antworten kommen per E-Mail (IMAP) und WhatsApp herein. Jede Einordnung ist ein Vorschlag: Du bestätigst sie hier. Nach vielen gleichen Bestätigungen kann der Inhaber eine Regel anlegen.', 'Replies arrive by email (IMAP) and WhatsApp. Every classification is a proposal: you confirm it here. After many identical confirmations the owner can create a rule.') + '</div>' + list + done;
};
RM.ACT.bClassify = function (el) { var s = document.getElementById('bcls' + el.dataset.id); BE.act(BE.api('POST', '/api/replies/' + el.dataset.id + '/classify', { intent: s.value }), L('Einordnung gespeichert', 'Class saved')); };
RM.ACT.bReply = function () { var c = val('br-c'), t = val('br-t'); if (!c || !t) return; BE.act(BE.api('POST', '/api/replies', { candidate_id: +c, text: t, channel: 'manual' }), function (r) { return L('Eingeordnet als: ', 'Classified as: ') + L(CLS[r.intent][0], CLS[r.intent][1]); }); };

/* ---------- Decisions and rules */
RM.TABS.decisions = [['kill', 'Schalter', 'Controls'], ['suggestions', 'Vorschläge', 'Suggestions'], ['rules', 'Regeln', 'Rules'], ['memory', 'Gedächtnis', 'Memory']];
RM.V.decisions = function () {
  var D = BE.data; if (!D) return loading(L('Entscheidungen & Regeln', 'Decisions & rules'));
  var sg = D.suggestions.filter(function (s) { return s.state === 'open'; });
  var kill = '<div class="card" id="kill"><div class="row" style="justify-content:space-between"><div><b>' + L('Notausschalter', 'Kill switch') + '</b><div class="small muted">' + L('Alle Regeln aus, alles wieder manuell.', 'All rules off, everything manual again.') + '</div></div><label class="row"><input type="checkbox" class="switch" data-c="bkill"' + (D.state.kill ? ' checked' : '') + ' aria-label="kill switch"> ' + (D.state.kill ? U.tag(L('alles manuell', 'all manual'), 'bad') : U.tag(L('Regeln aktiv', 'rules active'), 'ok')) + '</label></div>' +
    '<p class="small muted">' + L('Angemeldet als ', 'Signed in as ') + h(D.state.user.name) + ' (' + h(D.state.user.role) + '). ' + L('Regeln und Vorschläge annehmen darf nur der Inhaber.', 'Only the owner may accept suggestions and change rules.') + ' ' + U.btn(L('Abmelden', 'Sign out'), 'blogout', null, 'sm') + '</p></div>';
  var sug = '<div class="card" id="suggestions"><h2>' + L('Vorschläge', 'Suggestions') + ' (' + sg.length + ')</h2>' + (sg.length ? sg.map(function (s) {
    var off = /^switch_off/.test(s.kind);
    return '<div class="card" style="background:var(--panel2)"><b>' + (off ? L('Regel ausschalten?', 'Switch the rule off?') : L('Muster erkannt: ', 'Pattern found: ')) + '<code>' + h(s.kind) + ' / ' + h(s.prof) + '</code></b> ' + U.tag(s.evidence + '×', 'info') +
      '<p class="small">' + (off ? L('Das Team hat diese automatische Aktion schon mehrfach rückgängig gemacht.', 'The team has undone this automatic action several times already.') : L('Gleiche Entscheidung, immer angenommen. Automatisch ausführen?', 'Same decision, always accepted. Run it automatically?')) + '</p><div class="row">' +
      (off ? '' : '<select id="bsl' + s.id + '" style="width:auto"' + ownerOnly() + '><option value="2">' + L('Stufe 2: Entwurf bereit, ein Klick', 'Level 2: draft ready, one click') + '</option><option value="4">' + L('Stufe 4: automatisch mit Rückgängig-Frist', 'Level 4: automatic with undo window') + '</option></select>') +
      '<button class="btn pri sm" data-a="bSugOk" data-id="' + s.id + '"' + ownerOnly() + '>' + (off ? L('Regel ausschalten', 'Switch rule off') : L('Regel anlegen', 'Create rule')) + '</button>' + U.btn(L('Verwerfen', 'Dismiss'), 'bSugNo', { id: s.id }, 'sm') + '</div></div>';
  }).join('') : '<p class="muted">' + L('Noch keine Vorschläge. Ab 8 gleichen Freigaben in Folge schlägt die Engine eine Regel vor.', 'No suggestions yet. After 8 identical approvals in a row the engine suggests a rule.') + '</p>') + '</div>';
  var sched = D.msgs.filter(function (m) { return m.state === 'scheduled'; });
  var rules = '<div class="card" id="rules"><h2>' + L('Regeln', 'Rules') + ' (' + D.rules.length + ')</h2>' + (D.rules.length ? '<table><thead><tr><th>' + L('Regel', 'Rule') + '</th><th>' + L('Stufe', 'Level') + '</th><th>' + L('Aktiv', 'On') + '</th><th>' + L('Prüfen bis', 'Review by') + '</th></tr></thead><tbody>' + D.rules.map(function (r) {
    return '<tr><td><code>' + h(r.kind) + ' / ' + h(r.prof) + '</code></td><td>' + r.level + '</td><td><input type="checkbox" class="switch" data-c="bpause" data-id="' + r.id + '"' + (r.paused ? '' : ' checked') + ownerOnly() + ' aria-label="rule active"></td><td>' + h(r.review_date || '') + '</td></tr>';
  }).join('') + '</tbody></table>' : '<p class="muted">–</p>') +
    (sched.length ? '<h3 style="margin-top:12px">' + L('Automatische Aktionen mit Rückgängig-Frist', 'Automatic actions with an undo window') + '</h3><table><tbody>' + sched.map(function (m) { return '<tr><td>' + h(m.cand_name) + '</td><td>' + L('sendet um ', 'sends at ') + RM.fmtDT(m.send_after) + '</td><td>' + U.btn(L('Rückgängig', 'Undo'), 'bUndo', { id: m.id }, 'sm') + '</td></tr>'; }).join('') + '</tbody></table>' : '') + '</div>';
  var memory = '<div class="card" id="memory"><div class="row" style="justify-content:space-between"><h2>' + L('Entscheidungsgedächtnis', 'Decision memory') + ' (' + D.decisions.length + ')</h2><span>' + U.btn(L('Exportieren (JSON)', 'Export (JSON)'), 'bExport', null, 'sm') + (D.decisions.length ? U.btn(L('Alle löschen', 'Delete all'), 'bMemClear', null, 'sm danger') : '') + '</span></div>' +
    '<p class="small muted">' + L('Gespeichert werden nur Art, Zusammenhang und Ergebnis, keine Nachrichtentexte.', 'Only the kind, context and result are stored, no message texts.') + '</p>' + (D.decisions.length ? '<table><thead><tr><th>' + L('Art', 'Kind') + '</th><th>' + L('Gruppe', 'Group') + '</th><th>' + L('Kanal', 'Channel') + '</th><th>' + L('Ergebnis', 'Outcome') + '</th><th>' + L('Zeit', 'Time') + '</th></tr></thead><tbody>' + D.decisions.slice().reverse().slice(0, 40).map(function (d) {
      return '<tr><td><code>' + h(d.kind) + '</code></td><td>' + h(d.prof) + '</td><td>' + h(d.channel) + '</td><td>' + U.tag(d.outcome, d.outcome === 'accepted' ? 'ok' : d.outcome === 'rejected' ? 'bad' : 'warn') + '</td><td class="small muted">' + RM.fmtDT(d.created_at) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') + '</div>';
  return '<h1>' + L('Entscheidungen & Regeln', 'Decisions & rules') + '</h1>' + kill + sug + rules + memory;
};
RM.CHG.bkill = function (el) { BE.act(BE.api('POST', '/api/kill', { on: el.checked })); };
RM.CHG.bpause = function (el) { BE.act(BE.api('POST', '/api/rules/' + el.dataset.id + '/pause', { paused: !el.checked })); };
RM.ACT.bSugOk = function (el) { var s = document.getElementById('bsl' + el.dataset.id); BE.act(BE.api('POST', '/api/suggestions/' + el.dataset.id + '/accept', { level: s ? +s.value : 2 }), L('Regel angelegt', 'Rule created')); };
RM.ACT.bSugNo = function (el) { BE.act(BE.api('POST', '/api/suggestions/' + el.dataset.id + '/dismiss', {})); };
RM.ACT.bUndo = function (el) { BE.act(BE.api('POST', '/api/messages/' + el.dataset.id + '/undo', {}), function (r) { return r.undone ? L('Rückgängig gemacht', 'Undone') : L('Frist abgelaufen', 'Undo window is over'); }); };
RM.ACT.bMemClear = function () { BE.act(BE.api('DELETE', '/api/decisions'), L('Gelöscht', 'Deleted')); };
RM.ACT.bExport = function () { BE.api('GET', '/api/export/decisions').then(function (j) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' })); a.download = 'decisions-and-rules.json'; a.click(); }); };

/* ---------- Usage */
RM.V.usage = function () {
  var D = BE.data; if (!D) return loading(L('Nutzung & Rechnungen', 'Usage & billing'));
  var rows = D.usage.rows, by = D.usage.by_integration;
  var table = '<div class="card" id="usage-table"><h2>' + L('Verbrauch nach Anbieter', 'Usage by provider') + '</h2>' + (by.length ? '<table><thead><tr><th>' + L('Anbieter', 'Provider') + '</th><th>' + L('Aufrufe', 'Calls') + '</th><th>' + L('Geschätzte Kosten', 'Estimated cost') + '</th></tr></thead><tbody>' + by.map(function (b) { return '<tr><td>' + h(b.integration) + '</td><td>' + b.calls + '</td><td>' + RM.eur(b.cents / 100) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">' + L('Noch kein Verbrauch.', 'No usage yet.') + '</p>') +
    '<p class="small muted">' + L('Jeder kostenpflichtige Aufruf wird vor dem Aufruf erfasst. Schlägt die Erfassung fehl, findet der Aufruf nicht statt. Die Protokolle enthalten nur Kennungen, keine Kandidatentexte.', 'Every billable call is recorded before the call. If recording fails, the call is not made. The records hold identifiers only, no candidate text.') + '</p></div>';
  var inv = '<div class="card" id="invoice"><h2>' + L('Rechnung', 'Invoice') + '</h2>' + simNote() + '</div>';
  var log = '<div class="card" id="usagelog"><h2>' + L('Protokoll (nur anhängen)', 'Log (append only)') + ' (' + rows.length + ')</h2>' + (rows.length ? '<table><thead><tr><th>#</th><th>' + L('Anbieter', 'Provider') + '</th><th>' + L('Einheit', 'Unit') + '</th><th>' + L('Kennung', 'Reference') + '</th><th>' + L('Ergebnis', 'Result') + '</th><th>' + L('Zeit', 'Time') + '</th></tr></thead><tbody>' + rows.slice().reverse().slice(0, 60).map(function (r) {
    return '<tr><td>' + r.id + '</td><td>' + h(r.integration) + '</td><td>' + h(r.unit) + '</td><td class="small muted">' + h(r.ref) + '</td><td>' + U.tag(r.last_state, r.last_state === 'done' ? 'ok' : r.last_state === 'failed' ? 'bad' : 'warn') + '</td><td class="small muted">' + RM.fmtDT(r.created_at) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') + '</div>';
  return '<h1>' + L('Nutzung & Rechnungen', 'Usage & billing') + '</h1>' + table + inv + log;
};

/* ---------- the other pages stay simulated, and say so */
['overview', 'roles', 'search', 'ads', 'pipeline', 'contracts', 'metrics', 'settings'].forEach(function (v) {
  var f = RM.V[v]; if (!f) return; RM.V[v] = function () { return simNote() + f.apply(this, arguments); };
});

/* ---------- keep data fresh: on navigation, and every 15 s while nothing is being typed */
var nav = RM.ACT.nav; RM.ACT.nav = function (el, e) { nav(el, e); if (BE.token) BE.sync(); };
setInterval(function () { var a = document.activeElement; if (BE.token && BE.data && !(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName))) BE.sync(); }, 15000);
var start = function () { if (BE.token) BE.sync(); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 0); }); else setTimeout(start, 0);
})();
