/* Mail as it really arrives (spec INB-27..31): the quoted old message folded away, attachments listed (name, type, size) with "Open"
   (fetched from the mailbox on the click, never stored) and, for a PDF, "Read CV with Claude" (only on a click, after the estimated
   cost and what is sent are shown), the collapsed list "Automatic emails", and the mailbox's state in Settings (tab "Mailbox").
   Nothing here sends a message. */
(function () {
var BE = RM.BE, h = RM.esc, L = function (a, b) { return RM.L(a, b); }, U = RM.U;

var kb = function (n) { n = +n || 0; return n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', RM.S.lang === 'en' ? '.' : ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; };
var KIND = { pdf: ['PDF', 'PDF'], word: ['Word', 'Word'], image: ['Bild', 'Image'], other: ['Datei', 'File'] };
var cents = function (c) { c = +c || 0; return c < 1 ? (c.toFixed(2) + ' ct').replace('.', RM.S.lang === 'en' ? '.' : ',') : (c / 100).toFixed(2).replace('.', RM.S.lang === 'en' ? '.' : ',') + ' $'; };
var ERR = {
  mailbox_off: ['Das Postfach ist nicht verbunden.', 'The mailbox is not connected.'],
  mail_gone: ['Die E-Mail ist nicht mehr im Postfach (gelöscht oder verschoben).', 'The email is no longer in the mailbox (deleted or moved).'],
  file_too_large: ['Die Datei ist zu groß. Bitte im Mailprogramm öffnen.', 'The file is too large. Please open it in the mail program.'],
  mail_login: ['Anmeldung am Postfach abgelehnt.', 'The mailbox login was refused.'],
  ai_off: ['Die KI ist ausgeschaltet (Einstellungen, KI).', 'The AI is switched off (Settings, AI).'],
  only_pdf: ['Nur PDF-Dateien können gelesen werden.', 'Only PDF files can be read.'],
  not_pdf: ['Die Datei ist kein lesbares PDF.', 'The file is not a readable PDF.'],
  pdf_protected: ['Das PDF ist mit einem Passwort geschützt und kann nicht gelesen werden.', 'The PDF is password-protected and cannot be read.'],
  too_many_pages: ['Das PDF hat zu viele Seiten (höchstens 20).', 'The PDF has too many pages (at most 20).'],
  budget_exceeded: ['Das Monatslimit der KI ist erreicht.', "The AI's monthly limit is reached."]
};
var errText = function (e) { var m = /\b([a-z_]+)\b/.exec(String(e && e.message || '')); var k = m && ERR[m[1]] ? m[1] : null; return k ? L(ERR[k][0], ERR[k][1]) : String(e && e.message || e); };

/* ---------- the quoted old message (INB-27): folded, the stored text stays as it came */
var quoteFold = function (q, id) {
  if (!q) return '';
  return '<details class="quoted small"><summary>' + L('Zitierte ältere Nachricht', 'Quoted earlier message') + '</summary><div class="muted dettext" style="white-space:pre-wrap">' + h(q) + '</div></details>';
};

/* ---------- attachments (INB-30, INB-31) */
BE.cvAsk = null;   // file id whose "Read CV" question is open
BE.cvBusy = null;
var filesBlock = function (files) {
  if (!files || !files.length) return '';
  return '<div class="mailfiles small">' + files.map(function (f) {
    var k = KIND[f.kind] || KIND.other, ask = BE.cvAsk && BE.cvAsk.id === f.id ? BE.cvAsk : null;
    var read = f.kind === 'pdf' ? '<button type="button" class="btn sm ghost" data-a="bCvAsk" data-id="' + f.id + '" title="' + h(L('Schickt die ganze Datei – mit Name, Adresse und Foto – an Claude (Anthropic). Erst nach einer Frage mit den geschätzten Kosten.', 'Sends the whole file – with name, address and photo – to Claude (Anthropic). Only after a question with the estimated cost.')) + '"' + (f.ai_text ? ' disabled' : '') + '>✦ ' + L('Lebenslauf von Claude lesen lassen', 'Have Claude read the CV') + '</button>'
      : '<span class="muted">' + L('wird nicht gelesen', 'not read') + '</span>';
    return '<div class="mailfile" data-file="' + f.id + '">📎 <b>' + h(f.name) + '</b> <span class="muted">' + L(k[0], k[1]) + ', ' + kb(f.size) + '</span> ' +
      '<button type="button" class="btn sm ghost" data-a="bFileOpen" data-id="' + f.id + '" title="' + h(L('Holt die Datei jetzt aus dem Postfach und lädt sie herunter. Sie wird bei uns nicht gespeichert.', 'Fetches the file from the mailbox now and downloads it. It is not stored by us.')) + '">' + L('Öffnen', 'Open') + '</button> ' + read +
      (ask ? '<div class="note warn" role="alertdialog" aria-labelledby="cvq-' + f.id + '" id="cvask-' + f.id + '"><b id="cvq-' + f.id + '">' + L('Lebenslauf von Claude lesen lassen?', 'Have Claude read the CV?') + '</b><br>' +
        L('Die ganze Datei geht an Claude (Anthropic), mit Name, Adresse und Foto. Gespeichert wird nur der gelesene Text, markiert als „von KI gelesen, nicht geprüft“; Angaben zu Gesundheit, Familie, Religion, Alter, Herkunft und Foto werden weggelassen.',
          'The whole file goes to Claude (Anthropic), with name, address and photo. Only the text read is saved, marked "read by AI, not checked"; details on health, family, religion, age, origin and the photo are left out.') +
        '<br>' + (ask.est ? L('Geschätzte Kosten: ', 'Estimated cost: ') + cents(ask.est.low_cents) + ' – ' + cents(ask.est.high_cents) + (ask.est.ai_on ? '' : ' · <b>' + L('Die KI ist ausgeschaltet.', 'The AI is switched off.') + '</b>') : L('Kosten werden geschätzt …', 'Estimating the cost …')) +
        '<div style="margin-top:6px">' + U.btn(L('Ja, an Claude senden', 'Yes, send to Claude'), 'bCvRead', { id: f.id }, 'sm pri') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bCvNo', { id: f.id }, 'sm ghost') + '</div></div>' : '') +
      (BE.cvBusy === f.id ? '<div class="small muted" role="status">' + L('Claude liest …', 'Claude is reading …') + '</div>' : '') +
      (f.ai_text ? '<div class="cvread" id="cvread-' + f.id + '">' + U.tag(L('Von KI gelesen, nicht geprüft', 'Read by AI, not checked'), 'warn') + ' <span class="muted">' + h(String(f.ai_by || '').replace(/^user:/, '')) + ', ' + h(f.ai_at ? RM.fmtDT(f.ai_at) : '') + (f.ai_cents != null ? ', ' + L('Kosten ', 'cost ') + cents(f.ai_cents) : '') + '</span>' +
        '<div class="dettext" style="white-space:pre-wrap">' + h(f.ai_text) + '</div>' + hintsLine(f) +
        '<button type="button" class="btn sm ghost" data-a="bCvDel" data-id="' + f.id + '">' + L('Gelesenen Text löschen', 'Delete the text read') + '</button></div>' : '') + '</div>';
  }).join('') + '</div>';
};
var hintsLine = function (f) {
  var hi = f.ai_hints || {}, app = f._app, keys = ['prof', 'town', 'languages'].filter(function (k) { return hi[k]; });
  if (!keys.length) return '';
  var name = { prof: ['Beruf', 'Profession'], town: ['Ort', 'Town'], languages: ['Sprachen', 'Languages'] };
  var show = function (k) { return k === 'prof' ? (hi.prof === 'doctor' ? L('Ärztin/Arzt', 'Doctor') : 'MFA') : hi[k]; };
  return '<div class="small">' + L('Vorschläge (bitte prüfen): ', 'Suggestions (please check): ') + keys.map(function (k) {
    return L(name[k][0], name[k][1]) + ': ' + h(show(k)) + (app ? ' <button type="button" class="btn sm ghost" data-a="bCvHint" data-id="' + f.id + '" data-app="' + app + '" data-k="' + k + '">' + L('Übernehmen', 'Use') + '</button>' : '');
  }).join(' · ') + '</div>';
};
// for the review card of a reply (backend.js) and the application rows
BE.mailExtras = function (x, what) {
  var files = (x.files || []).map(function (f) { var c = Object.assign({}, f); if (what === 'app' && x.state === 'new') c._app = x.id; return c; });
  return quoteFold(x.quoted, x.id) + filesBlock(files);
};
var det0 = BE.detText;
BE.detText = function (x) {
  if (!x || x.own_text == null) return det0(x);
  return det0(Object.assign({}, x, { text: x.own_text })) + BE.mailExtras(x, 'app');
};

var allFiles = function () {
  var out = [];
  (BE.apps || []).concat(BE.appsAuto || [], BE.appsGone || [], BE.appsAcc || []).forEach(function (x) { (x.files || []).forEach(function (f) { out.push(f); }); });
  ((BE.data && BE.data.replies) || []).forEach(function (r) { (r.files || []).forEach(function (f) { out.push(f); }); });
  return out;
};
var fileById = function (id) { return allFiles().filter(function (f) { return f.id === id; })[0]; };
var refresh = function () { BE.apps = null; BE.appsAuto = null; BE.appsGone = null; BE.appsAcc = null; return BE.sync(true); };

RM.ACT.bFileOpen = function (el) {
  var id = +el.dataset.id, f = fileById(id) || { name: 'datei' };
  // signed-in only: the token goes in the header, so the file comes by fetch and is handed to the browser as a download
  fetch('/api/mail-files/' + id, { headers: { authorization: 'Bearer ' + BE.token } }).then(function (r) {
    if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || ('HTTP ' + r.status)); });
    return r.blob();
  }).then(function (b) {
    var u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 30000);
  }).catch(function (e) { RM.toast('bad', errText(e)); });
};
RM.ACT.bCvAsk = function (el) {
  var id = +el.dataset.id; BE.cvAsk = { id: id, est: null }; RM.render();
  BE.api('GET', '/api/mail-files/' + id + '/estimate').then(function (r) { if (BE.cvAsk && BE.cvAsk.id === id) { BE.cvAsk.est = r; RM.render(); } var b = document.querySelector('[data-a="bCvRead"][data-id="' + id + '"]'); if (b) b.focus(); })
    .catch(function (e) { RM.toast('bad', errText(e)); });
};
RM.ACT.bCvNo = function (el) { var id = +el.dataset.id; BE.cvAsk = null; RM.render(); var b = document.querySelector('[data-a="bCvAsk"][data-id="' + id + '"]'); if (b) b.focus(); };
RM.ACT.bCvRead = function (el) {
  var id = +el.dataset.id; if (BE.cvBusy) return; BE.cvAsk = null; BE.cvBusy = id; RM.render();
  BE.api('POST', '/api/mail-files/' + id + '/read', {}).then(function (r) {
    BE.cvBusy = null; RM.toast('ok', L('Gelesen. Kosten: ', 'Read. Cost: ') + cents(r.cents) + '. ' + L('Bitte prüfen: von KI gelesen, nicht geprüft.', 'Please check: read by AI, not checked.'));
    return refresh();
  }).catch(function (e) { BE.cvBusy = null; RM.toast('bad', errText(e)); RM.render(); });
};
RM.ACT.bCvDel = function (el) {
  BE.api('DELETE', '/api/mail-files/' + el.dataset.id + '/read').then(function () { RM.toast('ok', L('Gelesener Text gelöscht', 'Text read deleted')); return refresh(); }).catch(function (e) { RM.toast('bad', errText(e)); });
};
RM.ACT.bCvHint = function (el) {
  var f = fileById(+el.dataset.id), k = el.dataset.k, body = {}; if (!f || !f.ai_hints) return;
  body[k] = f.ai_hints[k];
  BE.api('PUT', '/api/applications/' + el.dataset.app + '/fix', body).then(function () { RM.toast('ok', L('Übernommen (als Korrektur, rückgängig machbar)', 'Used (as a correction, can be reset)')); return refresh(); })
    .catch(function (e) { RM.toast('bad', e.message); });
};

/* ---------- "Automatic emails" (INB-28): collapsed, not counted; one click moves a mail to the open list */
BE.appsAuto = null; BE.appsAutoOpen = false;
var autoLoad = function () {
  if (!BE.token || BE.appsAuto || BE.appsAutoLoading) return; BE.appsAutoLoading = true;
  BE.api('GET', '/api/applications?state=auto').then(function (r) { BE.appsAuto = r; BE.appsAutoLoading = false; if (r.length) RM.render(); })   // an empty list looks the same: no re-render.catch(function () { BE.appsAutoLoading = false; BE.appsAuto = []; });
};
var autoCard = function () {
  autoLoad(); var g = BE.appsAuto || [];
  return '<details id="apps-auto" style="margin-top:8px"' + (BE.appsAutoOpen ? ' open' : '') + '><summary data-a="bAutoToggle" id="apps-auto-sum">' + L('Automatische E-Mails', 'Automatic emails') + ' (' + g.length + ')</summary>' +
    '<p class="small muted">' + L('Newsletter, Benachrichtigungen, Abwesenheitsnotizen und E-Mails von „noreply“-Adressen, die nicht wie eine Bewerbung aussehen. Nichts wird gelöscht; sie zählen nicht als offen. Ist doch eine Bewerbung dabei: „In die offene Liste“.',
      'Newsletters, notifications, out-of-office notes and mail from "noreply" addresses that do not read like an application. Nothing is deleted; they do not count as open. If one is an application after all: "To the open list".') + '</p>' +
    (g.length ? '<table class="apptab autotab"><caption class="sr">' + L('Automatische E-Mails', 'Automatic emails') + '</caption><thead><tr><th scope="col">' + L('Absender', 'Sender') + '</th><th scope="col">' + L('Betreff', 'Subject') + '</th><th scope="col">' + L('Eingang', 'Received') + '</th><th scope="col" class="cdet">' + L('Angaben', 'Details') + '</th><th scope="col">' + L('Entscheidung', 'Decision') + '</th></tr></thead><tbody>' +
      g.map(function (x) {
        return '<tr data-auto="' + x.id + '"><td>' + h(x.from_name || x.from_email || L('(unbekannt)', '(unknown)')) + '<div class="small muted">' + h(x.from_email || '') + '</div></td><td class="small">' + h(x.subject || '') + '</td>' +
          '<td class="small muted">' + h(x.created_at ? RM.fmtDT(x.created_at) : '') + '</td><td class="cdet">' + (x.kind === 'unreadable' ? U.tag(L('Nicht lesbar', 'Could not be read'), 'bad') + ' ' : '') + BE.detText(x) + '</td>' +
          '<td>' + (x.kind === 'unreadable' ? '' : '<button type="button" class="btn sm ghost" data-a="bAutoToOpen" data-id="' + x.id + '">' + L('In die offene Liste', 'To the open list') + '</button>') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="small muted">' + L('Keine.', 'None.') + '</p>') + '</details>';
};
RM.ACT.bAutoToggle = function (el, ev) { if (ev) ev.preventDefault(); BE.appsAutoOpen = !BE.appsAutoOpen; BE.redraw('apps-auto-sum'); };
RM.ACT.bAutoToOpen = function (el) {
  BE.api('POST', '/api/applications/' + el.dataset.id + '/to-open', {}).then(function () { RM.toast('ok', L('In die offene Liste verschoben. Nichts wurde gesendet.', 'Moved to the open list. Nothing was sent.')); return refresh(); })
    .catch(function (e) { RM.toast('bad', e.message); });
};
var ac0 = BE.appsCard;
BE.appsCard = function () {
  var out = ac0.apply(this, arguments), i = out.indexOf('<details style="margin-top:8px" id="ba-paste">');
  return i >= 0 ? out.slice(0, i) + autoCard() + out.slice(i) : out + autoCard();
};

/* ---------- Settings, tab "Mailbox" (INB-29): the state in plain words, never the password */
var MB_ERR = {
  no_password: ['Kein Passwort hinterlegt. Ohne Passwort wird keine Anmeldung versucht.', 'No password stored. Without a password no login is tried.'],
  login: ['Anmeldung abgelehnt: Benutzer oder Passwort falsch. Bei Gmail ist ein App-Passwort nötig.', 'Login refused: user or password wrong. Gmail needs an app password.'],
  connect: ['Der Mailserver ist nicht erreichbar.', 'The mail server cannot be reached.'],
  timeout: ['Der Mailserver antwortet nicht rechtzeitig.', 'The mail server does not answer in time.'],
  tls: ['Die sichere Verbindung zum Mailserver ist fehlgeschlagen.', 'The secure connection to the mail server failed.'],
  protocol: ['Der Mailserver hat unerwartet geantwortet.', 'The mail server answered unexpectedly.'],
  too_large: ['Eine E-Mail war zu groß zum Lesen.', 'An email was too large to read.']
};
BE.mbox = null; BE.mboxAt = 0;
// loads only while the Mailbox tab is open, and renders again only when the state changed (no re-render under another tab's fields)
var mboxOpen = function () { var vt = (RM.S.ui && RM.S.ui.vt) || {}; return RM.S.view === 'settings' && vt.settings === 'set-mail'; };
var mboxLoad = function (force) {
  if (!BE.token || !mboxOpen() || (!force && Date.now() - BE.mboxAt < 30000)) return; BE.mboxAt = Date.now();
  BE.api('GET', '/api/mailbox').then(function (r) { var same = JSON.stringify(r) === JSON.stringify(BE.mbox); BE.mbox = r; if (!same && mboxOpen()) RM.render(); }).catch(function () {});
};
BE.mboxCard = function () {
  mboxLoad(); var m = BE.mbox;
  var body = !m ? '<p class="small muted">' + L('Lädt …', 'Loading …') + '</p>' : m.state === 'off'
    ? '<p>' + U.tag(L('aus', 'off'), '') + ' ' + L('Das Postfach wird nicht gelesen. Eingeschaltet wird es in der Server-Konfiguration (Mailserver und Passwort).', 'The mailbox is not read. It is switched on in the server configuration (mail server and password).') + '</p>'
    : '<p id="mbox-state">' + (m.state === 'ok' ? U.tag(L('liest', 'reading'), 'ok') : m.state === 'error' ? U.tag(L('Fehler', 'error'), 'bad') : U.tag(L('noch nicht gelesen', 'not read yet'), 'info')) + ' ' +
      L('Alle 30 Sekunden wird nach neuen E-Mails gesehen.', 'New mail is looked for every 30 seconds.') + '</p>' +
      '<p class="small">' + L('Zuletzt erfolgreich gelesen: ', 'Last successful read: ') + '<b>' + (m.last_ok_at ? h(RM.fmtDT(m.last_ok_at)) : L('noch nie', 'never')) + '</b></p>' +
      (m.error ? '<div class="note bad small" role="status" id="mbox-error"><b>' + h(L((MB_ERR[m.error] || MB_ERR.protocol)[0], (MB_ERR[m.error] || MB_ERR.protocol)[1])) + '</b><br>' +
        L('Seit ', 'Since ') + h(RM.fmtDT(m.error_since)) + (m.fails > 1 ? ', ' + m.fails + L(' Versuche', ' tries') : '') + (m.next_try_at ? '. ' + L('Nächster Versuch: ', 'Next try: ') + h(RM.fmtDT(m.next_try_at)) + L(' (nach Fehlern wird länger gewartet)', ' (after failures it waits longer)') : '') + '</div>' : '') +
      (m.unreadable ? '<p class="small">' + U.tag(m.unreadable + ' ' + L('nicht lesbar', 'could not be read'), 'warn') + ' ' + L('Sie stehen unter Antworten, „Automatische E-Mails“.', 'They are under Replies, "Automatic emails".') + '</p>' : '') +
      (m.password ? U.btn(L('Jetzt prüfen', 'Check now'), 'bMboxPoll', {}, 'sm') : '');
  return '<div class="card" id="set-mail"><h2>' + L('E-Mail-Postfach', 'Mailbox') + '</h2>' + body +
    '<p class="small muted">' + L('Anhänge werden nie bei uns gespeichert: nur Name, Typ und Größe. „Öffnen“ holt die Datei beim Klick aus dem Postfach.', 'Attachments are never stored by us: only name, type and size. "Open" fetches the file from the mailbox on the click.') + '</p></div>';
};
RM.ACT.bMboxPoll = function () {
  BE.api('POST', '/api/mail/poll', {}).then(function (r) { RM.toast('ok', L('Postfach gelesen: ', 'Mailbox read: ') + r.processed + L(' neu', ' new')); BE.apps = null; BE.appsAuto = null; mboxLoad(true); return BE.sync(true); })
    .catch(function () { RM.toast('bad', L('Das Postfach konnte nicht gelesen werden; der Grund steht hier.', 'The mailbox could not be read; the reason is shown here.')); mboxLoad(true); });
};
RM.TABS.settings.push(['set-mail', 'E-Mail-Postfach', 'Mailbox']);
var st0 = RM.V.settings;
RM.V.settings = function () {
  var out = st0.apply(this, arguments); if (!BE.token || !BE.data) return out;
  var card = BE.mboxCard(), hi = out.lastIndexOf('<details class="inner"');
  return hi >= 0 ? out.slice(0, hi) + card + out.slice(hi) : out + card;
};
// Inner works: the mailbox row says whether reading works, not only whether a host is set
var in0 = RM.innerStatus;
RM.innerStatus = function () {
  var out = in0.apply(this, arguments), c = BE.conn && BE.conn.c, m = c && c.mailbox;
  if (!m || m.state !== 'error') return out;
  return out.replace(/(<tr data-conn="email_inbox"><td>[^<]*<\/td><td>)[\s\S]*?(<\/td><\/tr>)/, '$1' + U.tag(L('Postfach: Fehler beim Lesen (siehe Einstellungen, E-Mail-Postfach)', 'Mailbox: reading fails (see Settings, Mailbox)'), 'bad') + '$2');
};
// tooltips of the buttons above (the same box as all buttons: title -> data-tip, aria-description)
var TIPS = {
  bCvRead: ['Schickt die ganze PDF-Datei jetzt an Claude. Kostet so viel wie oben geschätzt; die echten Kosten stehen danach hier.', 'Sends the whole PDF file to Claude now. Costs about the estimate above; the real cost is shown here afterwards.'],
  bCvNo: ['Nichts wird gesendet.', 'Nothing is sent.'],
  bCvDel: ['Löscht den von der KI gelesenen Text. Die Datei bleibt im Postfach.', 'Deletes the text the AI read. The file stays in the mailbox.'],
  bCvHint: ['Übernimmt den Vorschlag als Korrektur der Bewerbung; das Original bleibt und kann zurückgesetzt werden.', 'Uses the suggestion as a correction of the application; the original stays and can be reset.'],
  bAutoToOpen: ['Zeigt diese E-Mail unter den offenen Bewerbungen. Es wird nichts gesendet.', 'Shows this email among the open applications. Nothing is sent.'],
  bAutoToggle: ['Zeigt oder verbirgt die automatischen E-Mails.', 'Shows or hides the automatic emails.'],
  bMboxPoll: ['Liest das Postfach jetzt einmal, ohne die Wartezeit nach Fehlern.', 'Reads the mailbox once now, without the wait after failures.']
};
var ar0 = RM.afterRender;
RM.afterRender = function () {
  var root = document.getElementById('app');
  if (root) root.querySelectorAll('[data-a]').forEach(function (el) { var p = TIPS[el.dataset.a]; if (p && !el.title && !el.getAttribute('data-tip')) el.title = L(p[0], p[1]); });
  if (ar0) ar0();
};
})();
