/* Second part of the wiring layer: autopilot, templates, team, interview and offer, prices and invoices, batch approval.
   Loaded after backend.js, which calls these card builders. The mock in ../recruiting-engine is untouched. */
(function () {
var BE = RM.BE, h = RM.esc, L = function (a, b) { return RM.L(a, b); }, U = RM.U;
var val = function (id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; };
var isOwner = function (D) { return D && D.state.user.role === 'owner'; };
var ownerOnly = function (D) { return isOwner(D) ? '' : ' disabled title="' + h(L('Nur der Inhaber', 'Owner only')) + '"'; };
BE.elig = {}; BE.newToken = null;

/* ---------- autopilot (inside the controls card) */
BE.apCard = function (D) {
  var s = D.state, ap = D.stats.autopilot;
  return '<div class="card" style="background:var(--panel2);margin-top:8px" id="autopilot"><div class="row" style="justify-content:space-between"><label class="row"><input type="checkbox" class="switch" data-c="bap"' + (s.autopilot ? ' checked' : '') + ownerOnly(D) + ' aria-label="autopilot"> <b>' + L('Autopilot', 'Autopilot') + '</b></label>' +
    (s.autopilot ? U.tag(L('Heute ', 'Today ') + s.autopilot_today + ' / ' + s.autopilot_limit, 'warn') : U.tag(L('aus', 'off'), '')) + '</div>' +
    '<p class="small muted">' + L('Nur der Inhaber schaltet ihn ein. Er schickt erste Nachrichten für gute Treffer (nach der Rückgängig-Frist), fasst nach und setzt klare Antworten um. Nie automatisch: Angebote, Verträge, Absagen, Löschen, unklare Antworten. Tageslimit, Ruhezeiten, Sperrliste und Notausschalter gelten immer. Nach 3 Rückgängig-Aktionen wird vorgeschlagen, ihn auszuschalten.', 'Only the owner switches it on. It sends first messages for good matches (after the undo window), follows up and applies clear replies. Never automatic: offers, contracts, rejections, deletions, unclear replies. Daily limit, quiet hours, do-not-contact list and kill switch always apply. After 3 undos it suggests switching it off.') + '</p>' +
    '<div class="row"><label class="small muted">' + L('Tageslimit', 'Daily limit') + ' <input id="bap-l" value="' + s.autopilot_limit + '" style="width:70px"' + ownerOnly(D) + '></label><label class="small muted">' + L('Mindest-Passung', 'Minimum fit') + ' <input id="bap-m" value="' + (D.state.autopilot_min_score || 85) + '" style="width:70px"' + ownerOnly(D) + '></label>' +
    '<button class="btn sm" data-a="bApSave"' + ownerOnly(D) + '>' + L('Speichern', 'Save') + '</button><span class="small muted">' + L('Insgesamt ', 'Total ') + ap.total + L(', rückgängig ', ', undone ') + ap.undone + '</span></div></div>';
};
RM.CHG.bap = function (el) { BE.act(BE.api('POST', '/api/autopilot', { on: el.checked }), el.checked ? L('Autopilot an', 'Autopilot on') : L('Autopilot aus', 'Autopilot off')); };
RM.ACT.bApSave = function () { BE.act(BE.api('POST', '/api/autopilot', { on: !!BE.data.state.autopilot, limit: +val('bap-l'), min_score: +val('bap-m') }), L('Gespeichert', 'Saved')); };

/* ---------- batch approval (level 3) and level per follow-up */
BE.batchBar = function (fol) {
  var n = fol.filter(function (t) { return t.level >= 3; }).length;
  return n ? '<div class="note row">' + L('Stufe-3-Regel: ' + n + ' Nachrichten vorab freigegeben. ', 'Level-3 rule: ' + n + ' messages are pre-approved. ') + U.btn(L('Alle freigeben und senden', 'Approve and send all'), 'bBatch', null, 'pri sm') + '</div>' : '';
};
RM.ACT.bBatch = function () {
  BE.api('POST', '/api/tasks/approve-batch', {}).then(function (r) { RM.toast(r.blocked ? 'warn' : 'ok', L('Gesendet: ', 'Sent: ') + r.sent + L(', blockiert: ', ', blocked: ') + r.blocked + (r.skipped_level ? L(', übersprungen (Stufe): ', ', skipped (level): ') + r.skipped_level : '')); return BE.sync(); }).catch(function (e) { RM.toast('bad', e.message); });
};

/* ---------- templates */
BE.tplCard = function (D) {
  return '<div class="card" id="templates"><h2>' + L('Vorlagen', 'Templates') + '</h2><p class="small muted">' + L('Platzhalter: {{name}} (Person), {{clinic}} (Praxisname) und {{signature}} (Signatur) – Praxis und Signatur wählt man beim Senden. Keine Links: den Abmelde-Link fügt die Engine immer selbst an. Neue Entwürfe nutzen den neuen Text, bestehende bleiben.', 'Placeholders: {{name}} (person), {{clinic}} (practice name) and {{signature}} (signature) – the practice and signature are picked when sending. No links: the engine always adds the opt-out link itself. New drafts use the new text, existing ones stay.') + '</p>' +
    D.templates.map(function (t) {
      return '<div class="card" style="background:var(--panel2)"><div class="row" style="justify-content:space-between"><b>' + (t.kind === 'first' ? L('Erste Nachricht', 'First message') : t.kind === 'ack' ? L('Dank nach Übernahme', 'Thank-you after accepting') : L('Nachfassen', 'Follow-up')) + ' · ' + t.lang.toUpperCase() + '</b>' + (t.overridden ? U.tag(L('angepasst', 'customised'), 'info') : U.tag(L('Standard', 'default'), '')) + '</div>' +
        '<textarea id="bt-' + t.kind + '-' + t.lang + '" aria-label="' + h((t.kind === 'first' ? L('Erste Nachricht', 'First message') : t.kind === 'ack' ? L('Dank nach Übernahme', 'Thank-you after accepting') : L('Nachfassen', 'Follow-up')) + ' (' + t.lang + ')') + '" rows="3"' + ownerOnly(D) + '>' + h(t.body) + '</textarea><div class="row" style="margin-top:6px"><button class="btn pri sm" data-a="bTplSave" data-k="' + t.kind + '" data-l="' + t.lang + '"' + ownerOnly(D) + '>' + L('Speichern', 'Save') + '</button>' +
        (t.overridden ? '<button class="btn sm" data-a="bTplReset" data-k="' + t.kind + '" data-l="' + t.lang + '"' + ownerOnly(D) + '>' + L('Standard wiederherstellen', 'Restore default') + '</button>' : '') + '</div></div>';
    }).join('') + '</div>';
};
RM.ACT.bTplSave = function (el) { BE.act(BE.api('PUT', '/api/templates/' + el.dataset.k + '/' + el.dataset.l, { body: val('bt-' + el.dataset.k + '-' + el.dataset.l) }), L('Vorlage gespeichert', 'Template saved')); };
RM.ACT.bTplReset = function (el) { BE.act(BE.api('DELETE', '/api/templates/' + el.dataset.k + '/' + el.dataset.l), L('Standard wiederhergestellt', 'Default restored')); };

/* ---------- interview and offer: eligibility, scorecard, offers */
var ITEM = { approbation: ['Approbation', 'Medical licence'], register: ['Registereintrag', 'Register entry'], work_permit: ['Arbeitserlaubnis', 'Work permit'], references: ['Referenzen', 'References'], qualification: ['Abschluss (MFA)', 'Qualification (MFA)'] };
var OFR = { draft: ['Entwurf', 'Draft', ''], sent: ['Gesendet', 'Sent', 'info'], accepted: ['Angenommen', 'Accepted', 'ok'], declined: ['Abgelehnt', 'Declined', 'bad'], expired: ['Abgelaufen', 'Expired', 'warn'], withdrawn: ['Zurückgezogen', 'Withdrawn', ''] };
BE.offersCard = function (D) {
  var opts = D.cands.filter(function (c) { return c.state !== 'dnc'; }).map(function (c) { return '<option value="' + c.id + '">' + h(c.name) + '</option>'; }).join('');
  var el = BE.elig;
  var elig = '<h3>' + L('Genehmigungen (Checkliste)', 'Eligibility checklist') + '</h3><div class="row"><select id="be-p" aria-label="' + h(L('Person', 'Person')) + '" data-c="belig" style="width:auto"><option value="">–</option>' + opts + '</select>' +
    (el.id ? '</div><div class="row">' + el.items.map(function (i) { return '<label class="row"><input type="checkbox" data-c="beligtick" data-item="' + i.item + '"' + (i.done ? ' checked' : '') + '> ' + h(L((ITEM[i.item] || [i.item, i.item])[0], (ITEM[i.item] || [i.item, i.item])[1])) + '</label>'; }).join('') + '</div>' : '</div>');
  var score = '<h3 style="margin-top:12px">' + L('Bewertungsbogen nach dem Gespräch', 'Interview scorecard') + '</h3><div class="row"><select id="bs-p" aria-label="' + h(L('Person', 'Person')) + '" style="width:auto">' + opts + '</select>' +
    ['fach:Fachlich:Skills', 'team:Team:Team', 'komm:Kommunikation:Communication'].map(function (x) { var p = x.split(':'); return '<label class="small muted">' + L(p[1], p[2]) + ' <input id="bs-' + p[0] + '" value="3" style="width:50px"></label>'; }).join('') +
    '<input id="bs-n" aria-label="' + h(L('Notiz zur Bewertung', 'Note on the score')) + '" placeholder="' + h(L('Notiz', 'Note')) + '" style="flex:1"><button class="btn sm" data-a="bScore">' + L('Speichern', 'Save') + '</button></div><p class="small muted">' + L('1 bis 5. Ab Durchschnitt 4 kommt die Person auf die Shortlist.', '1 to 5. An average of 4 or more puts the person on the shortlist.') + '</p>';
  var offers = '<h3 style="margin-top:12px">' + L('Angebote', 'Offers') + ' (' + D.offers.length + ')</h3><p class="small muted">' + L('Nur der Inhaber legt Angebote an und sendet sie, und erst wenn die Checkliste vollständig ist. Angebote sind nie automatisch.', 'Only the owner creates and sends offers, and only when the checklist is complete. Offers are never automatic.') + '</p>' +
    '<div class="row"><select id="bo-p" aria-label="' + h(L('Person für das Angebot', 'Person for the offer')) + '" style="width:auto"' + ownerOnly(D) + '>' + opts + '</select><input id="bo-s" aria-label="' + h(L('Gehalt', 'Salary')) + '" placeholder="' + h(L('Gehalt', 'Salary')) + '" style="width:120px"' + ownerOnly(D) + '><input id="bo-d" aria-label="' + h(L('Startdatum', 'Start date')) + '" type="date" style="width:auto"' + ownerOnly(D) + '><input id="bo-v" value="7" style="width:50px" aria-label="' + h(L('Gültig in Tagen', 'Valid for days')) + '"' + ownerOnly(D) + '><span class="small muted">' + L('Tage gültig', 'days valid') + '</span><button class="btn pri sm" data-a="bOfferNew"' + ownerOnly(D) + '>' + L('Angebot anlegen', 'Create offer') + '</button></div>' +
    (D.offers.length ? '<table style="margin-top:8px"><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Gehalt', 'Salary') + '</th><th>' + L('Status', 'Status') + '</th><th>' + L('Gilt bis', 'Valid until') + '</th><th></th></tr></thead><tbody>' + D.offers.map(function (o) {
      var st = OFR[o.state] || [o.state, o.state, ''];
      return '<tr><td>' + h(o.cand_name) + '</td><td>' + h(o.salary || '') + '</td><td>' + U.tag(L(st[0], st[1]), st[2]) + '</td><td class="small muted">' + (o.expires_at ? RM.fmtD(o.expires_at) : '–') + '</td><td>' +
        (o.state === 'draft' ? '<button class="btn pri sm" data-a="bOfferSend" data-id="' + o.id + '"' + ownerOnly(D) + '>' + L('Senden', 'Send') + '</button>' : '') +
        (o.state === 'sent' ? U.btn(L('Angenommen', 'Accepted'), 'bOfferAns', { id: o.id, s: 'accepted' }, 'sm') + U.btn(L('Abgelehnt', 'Declined'), 'bOfferAns', { id: o.id, s: 'declined' }, 'sm') : '') +
        (o.state === 'draft' || o.state === 'sent' ? '<button class="btn sm" data-a="bOfferWd" data-id="' + o.id + '"' + ownerOnly(D) + '>' + L('Zurückziehen', 'Withdraw') + '</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table>' : '');
  return '<div class="card" id="offers"><h2>' + L('Interview & Angebot', 'Interview & offer') + '</h2>' + elig + score + offers + '</div>';
};
RM.CHG.belig = function (el) {
  if (!el.value) { BE.elig = {}; return RM.render(); }
  BE.api('GET', '/api/candidates/' + el.value + '/eligibility').then(function (items) { BE.elig = { id: el.value, items: items }; RM.render(); var s = document.getElementById('be-p'); if (s) s.value = el.value; }).catch(function (e) { RM.toast('bad', e.message); });
};
RM.CHG.beligtick = function (el) {
  var id = BE.elig.id; BE.api('POST', '/api/candidates/' + id + '/eligibility', { item: el.dataset.item, done: el.checked }).then(function () { return BE.api('GET', '/api/candidates/' + id + '/eligibility'); })
    .then(function (items) { BE.elig = { id: id, items: items }; RM.render(); var s = document.getElementById('be-p'); if (s) s.value = id; }).catch(function (e) { RM.toast('bad', e.message); });
};
RM.ACT.bScore = function () {
  var c = val('bs-p'); if (!c) return;
  var sc = { fach: +val('bs-fach'), team: +val('bs-team'), komm: +val('bs-komm') };
  BE.act(BE.api('POST', '/api/candidates/' + c + '/scorecards', { scores: sc, notes: val('bs-n') }), function (r) { return L('Gespeichert, Durchschnitt ', 'Saved, average ') + r.avg.toFixed(1); }, ['bs-n']);
};
RM.ACT.bOfferNew = function () {
  var c = val('bo-p'); if (!c) return;
  BE.act(BE.api('POST', '/api/candidates/' + c + '/offers', { salary: val('bo-s'), start_date: val('bo-d'), valid_days: +val('bo-v') || 7 }), L('Angebot angelegt (Entwurf)', 'Offer created (draft)'), ['bo-s', 'bo-d']);
};
RM.ACT.bOfferSend = function (el) {
  BE.api('POST', '/api/offers/' + el.dataset.id + '/send', {}).then(function (r) { RM.toast(r.sent ? 'ok' : 'warn', r.sent ? L('Angebot gesendet', 'Offer sent') : L('Nicht gesendet: ', 'Not sent: ') + r.reason); return BE.sync(); })
    .catch(function (e) { RM.toast('bad', e.message === 'eligibility_incomplete' && e.issues ? L('Checkliste unvollständig: ', 'Checklist incomplete: ') + e.issues.join(', ') : e.message); });
};
RM.ACT.bOfferAns = function (el) { BE.act(BE.api('POST', '/api/offers/' + el.dataset.id + '/respond', { state: el.dataset.s }), L('Antwort gespeichert', 'Answer saved')); };
RM.ACT.bOfferWd = function (el) { BE.act(BE.api('POST', '/api/offers/' + el.dataset.id + '/withdraw', {}), L('Zurückgezogen', 'Withdrawn')); };

/* ---------- team (named users) */
// the server refuses to disable the last active owner: the button says so instead of failing (UI-10)
var lastOwner = function (D, u) { return u.role === 'owner' && !u.disabled && D.users.filter(function (x) { return x.role === 'owner' && !x.disabled; }).length === 1; };
BE.teamCard = function (D) {
  if (!D.users) return '<div class="card" id="team"><h2>' + L('Team', 'Team') + '</h2><div class="note">' + L('Nur der Inhaber verwaltet das Team.', 'Only the owner manages the team.') + '</div></div>';
  return '<div class="card" id="team"><h2>' + L('Team', 'Team') + ' (' + D.users.length + ')</h2><p class="small muted">' + L('Jede Person hat einen eigenen Zugangsschlüssel. Aktionen und Entscheidungen werden der Person zugeordnet. Der Schlüssel wird nur einmal angezeigt.', 'Every person has their own access token. Actions and decisions are attributed to the person. The token is shown only once.') + '</p>' +
    (BE.newToken ? '<div class="note"><b>' + h(BE.newToken.name) + '</b>: <code id="bnewtoken">' + h(BE.newToken.token) + '</code> <button class="btn sm" data-a="bTokDone">' + L('Gesehen', 'Seen') + '</button></div>' : '') +
    '<div class="row"><input id="bu-n" aria-label="' + h(L('Name der Person', 'Name of the user')) + '" placeholder="' + h(L('Name', 'Name')) + '"><select id="bu-r" aria-label="' + h(L('Rolle', 'Role')) + '" style="width:auto"><option value="manager">' + L('Praxisleitung', 'Practice manager') + '</option><option value="owner">' + L('Inhaber', 'Owner') + '</option></select><button class="btn pri sm" data-a="bUserNew">' + L('Person anlegen', 'Add person') + '</button></div>' +
    '<table style="margin-top:8px"><thead><tr><th>' + L('Name', 'Name') + '</th><th>' + L('Rolle', 'Role') + '</th><th>' + L('Status', 'Status') + '</th><th></th></tr></thead><tbody>' + D.users.map(function (u) {
      return '<tr><td>' + h(u.name) + (u.seeded ? ' <span class="small muted">(.env)</span>' : '') + '</td><td>' + h(u.role) + '</td><td>' + (u.disabled ? U.tag(L('gesperrt', 'disabled'), 'bad') : U.tag(L('aktiv', 'active'), 'ok')) + '</td><td>' +
        (u.disabled ? U.btn(L('Freigeben', 'Enable'), 'bUserEn', { id: u.id }, 'sm') : lastOwner(D, u) ? '<button class="btn sm" disabled data-a="bUserDis" data-id="' + u.id + '" title="' + h(L('Der letzte aktive Inhaber kann nicht gesperrt werden.', 'The last active owner cannot be disabled.')) + '">' + L('Sperren', 'Disable') + '</button>' : U.btn(L('Sperren', 'Disable'), 'bUserDis', { id: u.id }, 'sm')) + (u.seeded ? '' : U.btn(L('Neuer Schlüssel', 'New token'), 'bUserRot', { id: u.id }, 'sm')) + '</td></tr>'; }).join('') + '</tbody></table></div>';
};
RM.ACT.bUserNew = function () {
  var n = val('bu-n'); if (!n) return RM.toast('warn', L('Name fehlt', 'Name missing'));
  BE.api('POST', '/api/users', { name: n, role: val('bu-r') }).then(function (r) { BE.newToken = { name: n, token: r.token }; return BE.sync(['bu-n']); }).catch(function (e) { RM.toast('bad', e.message); });
};
RM.ACT.bUserRot = function (el) {
  BE.api('POST', '/api/users/' + el.dataset.id + '/rotate', {}).then(function (r) { var u = BE.data.users.filter(function (x) { return String(x.id) === el.dataset.id; })[0]; BE.newToken = { name: u ? u.name : '', token: r.token }; return BE.sync(); }).catch(function (e) { RM.toast('bad', e.message); });
};
RM.ACT.bUserDis = function (el) { BE.act(BE.api('POST', '/api/users/' + el.dataset.id + '/disable', {}), L('Gesperrt', 'Disabled')); };
RM.ACT.bUserEn = function (el) { BE.act(BE.api('POST', '/api/users/' + el.dataset.id + '/enable', {}), L('Freigegeben', 'Enabled')); };
RM.ACT.bTokDone = function () { BE.newToken = null; RM.render(); };

/* ---------- prices, invoices, CSV */
BE.pricesCard = function (D) {
  return '<div class="card" id="prices"><h2>' + L('Preise', 'Prices') + '</h2><p class="small muted">' + L('Preis je Einheit in Cent. Der Inhaber kann ihn ändern; die Schätzung auf dieser Seite nutzt ihn. Monatsbudgets stehen unter Einstellungen (API: budget_cents_…).', 'Price per unit in cents. The owner can change it; the estimate on this page uses it.') + '</p>' +
    '<table><thead><tr><th>' + L('Anbieter', 'Provider') + '</th><th>' + L('Einheit', 'Unit') + '</th><th>' + L('Cent', 'Cents') + '</th><th></th></tr></thead><tbody>' + D.prices.slice().sort(function (a, b) { return a.integration < b.integration ? -1 : 1; }).map(function (p) {
      return '<tr><td>' + h(p.integration) + (p.overridden ? ' ' + U.tag(L('angepasst', 'custom'), 'info') : '') + '</td><td>' + h(p.unit) + '</td><td><input id="bp-' + p.integration + '" aria-label="' + h(L('Preis in Cent für ', 'Price in cents for ') + p.integration) + '" value="' + p.cents + '" style="width:80px"' + ownerOnly(D) + '></td><td><button class="btn sm" data-a="bPriceSave" data-i="' + p.integration + '"' + ownerOnly(D) + '>' + L('Speichern', 'Save') + '</button></td></tr>'; }).join('') + '</tbody></table></div>';
};
RM.ACT.bPriceSave = function (el) { BE.act(BE.api('POST', '/api/prices', { integration: el.dataset.i, cents: +val('bp-' + el.dataset.i) }), L('Preis gespeichert', 'Price saved')); };
BE.invoiceCard = function (D) {
  var month = (D.state.now || '').slice(0, 7);
  return '<div class="card" id="invoice"><h2>' + L('Rechnung prüfen', 'Check an invoice') + '</h2><p class="small muted">' + L('Rechnungsbetrag des Anbieters mit der Schätzung vergleichen. Mehr als 10 % Abweichung ist eine Beanstandung und löst eine Meldung aus.', "Compare the provider's invoice with the estimate. More than 10 % apart is a dispute and raises an alert.") + '</p>' +
    '<div class="row"><select id="bi-i" aria-label="' + h(L('Anbieter der Rechnung', 'Provider of the invoice')) + '" style="width:auto"' + ownerOnly(D) + '>' + D.prices.map(function (p) { return '<option value="' + p.integration + '">' + h(p.integration) + '</option>'; }).join('') + '</select><input id="bi-m" aria-label="' + h(L('Monat (JJJJ-MM)', 'Month (YYYY-MM)')) + '" value="' + h(month) + '" style="width:90px"' + ownerOnly(D) + '><input id="bi-c" aria-label="' + h(L('Betrag in Cent', 'Amount in cents')) + '" placeholder="' + h(L('Betrag in Cent', 'Amount in cents')) + '" style="width:130px"' + ownerOnly(D) + '><button class="btn pri sm" data-a="bInvoice"' + ownerOnly(D) + '>' + L('Prüfen', 'Check') + '</button>' +
    U.btn(L('Protokoll als CSV', 'Log as CSV'), 'bCsv', null, 'sm') + '</div>' +
    (D.invoices.length ? '<table style="margin-top:8px"><thead><tr><th>' + L('Anbieter', 'Provider') + '</th><th>' + L('Monat', 'Month') + '</th><th>' + L('Rechnung', 'Invoice') + '</th><th>' + L('Schätzung', 'Estimate') + '</th><th>' + L('Abweichung', 'Difference') + '</th><th></th></tr></thead><tbody>' + D.invoices.map(function (v) {
      return '<tr><td>' + h(v.integration) + '</td><td>' + h(v.month) + '</td><td>' + v.cents + '</td><td>' + v.est_cents + '</td><td>' + Math.round(v.diff_pct) + ' %</td><td>' + U.tag(v.state === 'ok' ? L('in Ordnung', 'ok') : L('Beanstandung', 'dispute'), v.state === 'ok' ? 'ok' : 'bad') + '</td></tr>'; }).join('') + '</tbody></table>' : '') + '</div>';
};
RM.ACT.bInvoice = function () {
  BE.act(BE.api('POST', '/api/usage/invoice', { integration: val('bi-i'), month: val('bi-m'), cents: +val('bi-c') }), function (r) { return (r.state === 'ok' ? L('In Ordnung', 'Within 10 %') : L('Beanstandung', 'Dispute')) + ' (' + Math.round(r.diff_pct) + ' %)'; }, ['bi-c']);
};
RM.ACT.bCsv = function () {
  fetch(BE.base + '/api/usage.csv', { headers: { authorization: 'Bearer ' + BE.token } }).then(function (r) { return r.blob(); }).then(function (b) { var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'usage.csv'; a.click(); }).catch(function (e) { RM.toast('bad', e.message); });
};

/* ---------- live metrics (from the backend) above the simulated ones on the Metrics page */
BE.met = null; BE.metAt = 0;
var pc = function (x) { return Math.round((x || 0) * 100) + ' %'; };
RM.ACT.bSrcPause = function (el) { BE.act(BE.api('POST', '/api/sources/pause', { source: el.dataset.s, on: el.dataset.on === '1' }), el.dataset.on === '1' ? L('Quelle pausiert', 'Source paused') : L('Quelle fortgesetzt', 'Source resumed')).then(function () { BE.metAt = 0; RM.render(); }); };
var m0 = RM.V.metrics;
RM.V.metrics = function () {
  if (BE.token && Date.now() - BE.metAt > 10000) { BE.metAt = Date.now(); BE.api('GET', '/api/metrics').then(function (m) { BE.met = m; RM.render(); }).catch(function () {}); }
  var m = BE.met, card = '<div class="card" id="live-metrics"><h2>' + L('Echte Zahlen aus dem Backend', 'Live figures from the backend') + '</h2>';
  if (!m) card += '<p class="muted">' + L('Wird geladen …', 'Loading …') + '</p>';
  else {
    var days = Object.keys(m.reply_weekdays || {}).map(function (d) { return h(d) + ': ' + m.reply_weekdays[d]; }).join(', ') || '–';
    card += '<div class="row">' + U.tag(L('Kontaktiert ', 'Contacted ') + m.contacted, '') + U.tag(L('Geantwortet ', 'Replied ') + m.replied, '') + U.tag(L('Antwortquote ', 'Response rate ') + pc(m.response_rate), 'info') + U.tag(L('Ø Antwortlänge ', 'Avg reply length ') + Math.round(m.avg_reply_length) + L(' Zeichen', ' chars'), '') + '</div>' +
      '<p class="small muted">' + L('Antworten nach Wochentag: ', 'Replies by weekday: ') + days + '</p>' +
      '<p class="small muted">' + L('Ø Antwortzeit je Person: ', 'Avg response time per person: ') + Math.round(m.response_minutes_avg) + ' min</p>' +
      '<h3>' + L('Antwortzeit je Anbieter (Aufrufe)', 'Response time per integration (calls)') + '</h3>' + (m.latency.length ? '<table><thead><tr><th>' + L('Anbieter', 'Provider') + '</th><th>' + L('Aufrufe', 'Calls') + '</th><th>Ø ms</th><th>p95 ms</th><th>max ms</th></tr></thead><tbody>' + m.latency.map(function (x) { return '<tr><td>' + h(x.integration) + '</td><td>' + x.calls + '</td><td>' + Math.round(x.avg_ms) + '</td><td>' + Math.round(x.p95_ms) + '</td><td>' + x.max_ms + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') +
      '<h3 style="margin-top:12px">' + L('Kontaktdaten je Quelle', 'Contact accuracy per source') + '</h3><p class="small muted">' + L('Anteil der erreichten Personen mit brauchbaren Kontaktdaten. Bei schlechter Quelle gibt es eine Meldung; der Inhaber kann sie pausieren.', 'Share of reached people with usable contact data. A poor source raises an alert; the owner can pause it.') + '</p>' +
      (m.source_accuracy.length ? '<table><thead><tr><th>' + L('Quelle', 'Source') + '</th><th>' + L('Erreicht', 'Reached') + '</th><th>' + L('Ungültig', 'Invalid') + '</th><th>' + L('Genauigkeit', 'Accuracy') + '</th><th></th></tr></thead><tbody>' + m.source_accuracy.map(function (x) { return '<tr><td>' + h(x.source) + '</td><td>' + x.reached + '</td><td>' + x.invalid + '</td><td>' + U.tag(pc(x.accuracy), x.poor ? 'bad' : 'ok') + '</td><td>' + (x.paused ? U.tag(L('pausiert', 'paused'), 'warn') + ' ' : '') + '<button class="btn sm" data-a="bSrcPause" data-s="' + h(x.source) + '" data-on="' + (x.paused ? 0 : 1) + '"' + ownerOnly(BE.data) + '>' + (x.paused ? L('Fortsetzen', 'Resume') : L('Pausieren', 'Pause')) + '</button></td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') +
      '<h3 style="margin-top:12px">' + L('Quellenqualität', 'Source quality') + '</h3>' + (m.sources.length ? '<table><thead><tr><th>' + L('Quelle', 'Source') + '</th><th>' + L('Personen', 'People') + '</th><th>' + L('Geantwortet', 'Replied') + '</th><th>' + L('Positiv', 'Positive') + '</th><th>' + L('E-Mail geprüft', 'Email verified') + '</th></tr></thead><tbody>' + m.sources.map(function (x) { return '<tr><td>' + h(x.source) + '</td><td>' + x.candidates + '</td><td>' + x.replied + '</td><td>' + x.positive + '</td><td>' + x.verified + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">–</p>') +
      '<h3 style="margin-top:12px">' + L('KI-Genauigkeit je Art', 'Accuracy per kind of suggestion') + '</h3><p class="small muted">' + L('Anteil ohne Änderung übernommen. Autopilot-Aktionen zählen nicht als menschliche Entscheidung. Klein = bis 20 % der Wörter geändert.', 'Share accepted without change. Autopilot actions are not counted as human decisions. Minor = up to 20 % of the words changed.') + '</p>' +
      (m.ai_accuracy.length ? '<table><thead><tr><th>' + L('Art', 'Kind') + '</th><th>' + L('Gesamt', 'Total') + '</th><th>' + L('Übernommen', 'Accepted') + '</th><th>' + L('Geändert (klein / groß)', 'Edited (minor / major)') + '</th><th>' + L('Nicht übernommen', 'Not accepted') + '</th><th>%</th></tr></thead><tbody>' + m.ai_accuracy.filter(function (x) { return !/^autopilot/.test(x.kind); }).map(function (x) { return '<tr><td>' + h(x.kind) + '</td><td>' + x.total + '</td><td>' + x.accepted + '</td><td>' + x.edited + ' (' + x.minor + ' / ' + x.major + ')</td><td>' + x.not_accepted + '</td><td>' + pc(x.accept_rate) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">' + L('Noch keine Entscheidungen.', 'No decisions yet.') + '</p>') + '</div>';
    return card + m0.apply(this, arguments);
  }
  return card + '</div>' + m0.apply(this, arguments);
};
/* ---------- search page: the real pool (parsed search box, filters), outside search, duplicate review, information duty */
BE.pool = { q: '', parsed: null, rows: null, ext: null, dups: null, info: null, at: 0 };
var chipsHtml = function (p) { return (p.chips || []).map(function (c) { return U.tag(typeof c === 'string' ? c : (c.label || JSON.stringify(c)), 'info'); }).join(' '); };
var verdictTone = function (v) { return v === 'likely' ? 'warn' : ''; };
var keepQ = function () { var e = document.getElementById('bp-q'); if (e) BE.pool.q = e.value.trim(); };
var poolLoad = function () { // duplicates and the information duty are cheap lists: refresh them every few seconds
  if (!BE.token || Date.now() - BE.pool.at < 5000) return; BE.pool.at = Date.now();
  Promise.all([BE.api('GET', '/api/duplicates'), BE.api('GET', '/api/information-duty')]).then(function (r) { BE.pool.dups = r[0]; BE.pool.info = r[1]; keepQ(); RM.render(); var e = document.getElementById('bp-q'); if (e && !e.value) e.value = BE.pool.q; }).catch(function () {});
};
BE.poolCard = function () {
  poolLoad(); var P = BE.pool, D = BE.data, c = '<div class="card" id="live-pool"><h2>' + L('Pool durchsuchen (echte Daten)', 'Search the pool (live data)') + '</h2>' +
    '<div class="row"><input id="bp-q" aria-label="' + h(L('Suche in eigenen Worten', 'Search in your own words')) + '" style="flex:1" value="' + h(P.q) + '" placeholder="' + h(L('z. B. Fachärzte für Innere Medizin im Umkreis von 20 km um Mönchengladbach ohne eigene Praxis', 'e.g. internists within 20 km of Mönchengladbach, no own practice')) + '"><button class="btn sm" data-a="bPoolSearch">' + L('Suchen', 'Search') + '</button>' +
    '<button class="btn sm ghost" data-a="bExtSearch">' + L('Auch außerhalb suchen', 'Search outside too') + '</button></div>';
  if (P.parsed) c += '<p class="small muted" style="margin-top:6px">' + L('Erkannte Filter: ', 'Recognised filters: ') + (chipsHtml(P.parsed) || '–') + '</p>';
  if (P.rows) c += (P.rows.length ? '<table style="margin-top:6px"><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Status', 'Status') + '</th><th>' + L('Entfernung', 'Distance') + '</th><th>' + L('Quelle', 'Source') + '</th></tr></thead><tbody>' + P.rows.map(function (x) {
    return '<tr><td>' + BE.googleName(x.name, x.prof, x.town, '') + (x.selectable === false ? ' ' + U.tag(L('nicht kontaktieren', 'do not contact'), 'bad') : '') + '</td><td>' + U.tag(x.state, '') + '</td><td class="small muted">' + (x.distance_km != null ? Math.round(x.distance_km) + ' km (' + L('Arbeitsort', 'workplace') + ')' : x.location === 'unknown' ? L('Ort unbekannt', 'place unknown') : '–') + '</td><td class="small muted">' + h(x.source) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">' + L('Keine Treffer.', 'No matches.') + '</p>');
  if (P.ext) {
    c += '<h3 style="margin-top:12px">' + L('Außerhalb des Pools (nichts gespeichert, bis Sie es hinzufügen)', 'Outside the pool (nothing is saved until you add it)') + '</h3><p class="small">' + P.ext.sources.map(function (s) { return U.tag(srcLabel(s) + ': ' + (s.status === 'ok' ? s.count : s.status), s.status === 'ok' ? 'ok' : ''); }).join(' ') + ' ' + U.tag(L('Kosten ', 'Cost ') + P.ext.estimated_cents + ' ct', '') + '</p>' +
      P.ext.sources.filter(function (s) { return BE.SEARCH_MSG[s.status]; }).map(function (s) { return '<div class="note warn small" id="ext-web-err" role="status">' + h(srcLabel(s) + ': ' + BE.searchMsg(s.status)) + '</div>'; }).join('') +
      P.ext.sources.filter(function (s) { return s.source === 'publications' && BE.PUB_MSG[s.status]; }).map(function (s) { return '<div class="note warn small" id="ext-pub-err" role="status">' + h(L('Publikationen: ', 'Publications: ') + BE.pubMsg(s.status, s.error)) + '</div>'; }).join('') +
      (P.ext.results.length ? '<table><thead><tr><th>' + L('Person', 'Person') + '</th><th>' + L('Gefunden in', 'Found in') + '</th><th></th></tr></thead><tbody>' + P.ext.results.map(function (x, i) {
        return '<tr><td>' + h(x.name) + (x.employer ? '<div class="small muted">' + h(x.employer) + '</div>' : '') + '</td><td>' + x.badges.map(function (b) { return U.tag(b, 'info'); }).join(' ') + (x.uncertain ? ' <span class="tag warn" data-uncertain="1" tabindex="0" title="' + h(L('Nur der gleiche Name wurde gefunden. Vor dem Hinzufügen prüfen, ob es dieselbe Person ist.', 'Only the same name was found. Check that it is the same person before adding.')) + '">' + L('nur gleicher Name', 'same name only') + '</span>' : '') + '</td><td>' + (x.in_pool ? U.tag(L('schon im Pool', 'already in pool'), '') : U.btn(L('Zum Pool hinzufügen', 'Add to pool'), 'bExtAdd', { i: i }, 'sm')) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">' + L('Keine externen Treffer.', 'No outside matches.') + '</p>');
  }
  if (P.info && P.info.length) c += '<h3 style="margin-top:12px">' + L('Informationspflicht offen', 'Information duty open') + ' (' + P.info.length + ')</h3><table><tbody>' + P.info.map(function (x) {
    return '<tr><td>' + h(x.name) + '</td><td>' + U.tag(x.overdue ? L('überfällig', 'overdue') : x.days_left + ' ' + L('Tage', 'days'), x.overdue ? 'bad' : 'warn') + '</td><td>' + U.btn(L('Information erteilt', 'Information given'), 'bInfoGiven', { id: x.id }, 'sm ghost') + '</td></tr>'; }).join('') + '</tbody></table>';
  if (P.dups && P.dups.length) c += '<h3 style="margin-top:12px">' + L('Mögliche Dubletten', 'Possible duplicates') + ' (' + P.dups.length + ')</h3><table><thead><tr><th>' + L('Paar', 'Pair') + '</th><th>' + L('Begründung', 'Reason') + '</th><th></th></tr></thead><tbody>' + P.dups.map(function (d) {
    return '<tr><td>' + h(d.a.name) + ' / ' + h(d.b.name) + '<div>' + U.tag(d.verdict, verdictTone(d.verdict)) + (d.ai_verdict ? ' ' + U.tag(L('KI: ', 'AI: ') + d.ai_verdict, 'info') : '') + '</div></td><td class="small muted">' + h(d.reason || '') + (d.ai_reason ? '<div>' + h(d.ai_reason) + '</div>' : '') + '</td><td>' +
      U.btn(L('Zusammenführen', 'Merge'), 'bDupDecide', { id: d.id, d: 'merge' }, 'sm') + ' ' + U.btn(L('Verschiedene Personen', 'Different people'), 'bDupDecide', { id: d.id, d: 'different' }, 'sm ghost') + ' ' + U.btn(L('KI-Meinung', 'AI opinion'), 'bDupAI', { id: d.id }, 'sm ghost') + '</td></tr>'; }).join('') + '</tbody></table>';
  return c + '</div>';
};
// the web search source is shown with the provider that answered (spec SRC-34)
var PROV_NAME = { brave: 'Brave', staan: 'Staan', google: 'Google' };
var srcLabel = function (s) { return s.source === 'google' ? L('Web', 'Web') + (s.provider && PROV_NAME[s.provider] ? ' (' + PROV_NAME[s.provider] + ')' : '') : s.source; };
var s0 = RM.V.search;
RM.V.search = function () { return (BE.token ? BE.poolCard() : '') + s0.apply(this, arguments); };
RM.ACT.bPoolSearch = function () {
  keepQ(); var q = BE.pool.q; if (!q) return;
  BE.api('GET', '/api/search/parse?q=' + encodeURIComponent(q)).then(function (p) {
    BE.pool.parsed = p; var f = p.filters || {}, qs = []; Object.keys(f).forEach(function (k) { qs.push(k + '=' + encodeURIComponent(f[k])); }); if (p.q) qs.push('q=' + encodeURIComponent(p.q));
    return BE.api('GET', '/api/candidates?' + qs.join('&'));
  }).then(function (rows) { BE.pool.rows = rows; RM.render(); }).catch(function (e) { RM.toast('bad', e.message); });
};
RM.ACT.bExtSearch = function () {
  keepQ(); var q = (BE.pool.parsed && BE.pool.parsed.q) || BE.pool.q; if (!q) return;
  BE.api('POST', '/api/search/external', { q: q, sources: 'all' }).then(function (r) { BE.pool.ext = r; RM.render(); }).catch(function (e) { RM.toast(e.message === 'approval_required' ? 'warn' : 'bad', e.message === 'approval_required' ? L('Die Suche kostet mehr als das Limit: Freigabe nötig (Einstellungen).', 'The search costs more than the limit: approval needed (settings).') : e.message); });
};
RM.ACT.bExtAdd = function (el) {
  var x = BE.pool.ext.results[+el.dataset.i]; BE.api('POST', '/api/search/external/add', { items: [x] }).then(function (r) { RM.toast('ok', L('Zum Pool hinzugefügt. Information innerhalb von ', 'Added to the pool. Inform within ') + r.info_due_days + L(' Tagen.', ' days.')); x.in_pool = r.added[0]; BE.pool.at = 0; return BE.sync(true); }).catch(function (e) { RM.toast('bad', e.message); });
};
RM.ACT.bInfoGiven = function (el) { BE.pool.at = 0; BE.act(BE.api('POST', '/api/candidates/' + el.dataset.id + '/information-given', {}), L('Vermerkt', 'Recorded')); };
RM.ACT.bDupDecide = function (el) {
  var d = el.dataset.d, body = d === 'merge' ? { decision: 'merge', keep: 'a' } : { decision: 'different' }; BE.pool.at = 0;
  BE.act(BE.api('POST', '/api/duplicates/' + el.dataset.id + '/decide', body), d === 'merge' ? L('Zusammengeführt (rückgängig möglich)', 'Merged (can be undone)') : L('Als verschiedene Personen vermerkt', 'Kept apart'));
};
RM.ACT.bDupAI = function (el) { BE.pool.at = 0; BE.act(BE.api('POST', '/api/duplicates/ai-review', { id: +el.dataset.id }), function (r) { return r.failed ? L('Keine verwertbare Antwort', 'No usable answer') : L('KI-Meinung gespeichert', 'AI opinion saved'); }); };

/* ---------- contact waterfall from the verification inbox (CON-10) */
RM.ACT.bFindContact = function (el) {
  BE.act(BE.api('POST', '/api/candidates/' + el.dataset.id + '/find-contact', {}), function (r) {
    var steps = r.steps.map(function (s) { return s.step + ': ' + s.status; }).join(', ');
    return (r.hit ? L('Treffer, Person ist wieder "matched". ', 'Hit, the person is back to matched. ') : L('Kein Treffer, bleibt im Posteingang. ', 'No hit, stays in the inbox. ')) + steps;
  });
};
/* ---------- saved searches with alerts for new matches */
BE.saved = null;
var sv0 = BE.poolCard;
BE.poolCard = function () {
  var html = sv0.apply(this, arguments); if (!BE.token) return html;
  if (!BE.saved && !BE.savedLoading) { BE.savedLoading = true; BE.api('GET', '/api/saved-searches').then(function (r) { BE.saved = r; BE.savedLoading = false; RM.render(); }).catch(function () { BE.savedLoading = false; BE.saved = []; }); }
  var list = (BE.saved || []).map(function (x) {
    return '<tr><td>' + h(x.name) + '</td><td class="small muted">' + x.uses + '×</td><td>' + U.btn(L('Öffnen', 'Open'), 'bSavedUse', { id: x.id }, 'sm') + ' ' + U.btn(x.notify ? L('Benachrichtigung aus', 'Alerts off') : L('Bei neuen Treffern melden', 'Alert on new matches'), 'bSavedNotify', { id: x.id, on: x.notify ? '' : '1' }, 'sm ghost') + ' ' + U.btn(L('Löschen', 'Delete'), 'bSavedDel', { id: x.id }, 'sm ghost') + '</td></tr>'; }).join('');
  var box = '<div class="card" id="saved-searches"><h2>' + L('Gespeicherte Suchen', 'Saved searches') + '</h2><div class="row"><button class="btn sm" data-a="bSavedAdd">' + L('Aktuelle Suche speichern', 'Save the current search') + '</button></div>' +
    (list ? '<table style="margin-top:6px"><tbody>' + list + '</tbody></table>' : '<p class="small muted">' + L('Noch keine.', 'None yet.') + '</p>') + '</div>';
  return html + box;
};
var savedRefresh = function (p, msg) { return p.then(function (r) { if (msg) RM.toast('ok', typeof msg === 'function' ? msg(r) : msg); BE.saved = null; RM.render(); return r; }).catch(function (e) { RM.toast('bad', e.message); }); };
RM.ACT.bSavedAdd = function () {
  var P = BE.pool; if (P.q === '' && !P.parsed) return RM.toast('warn', L('Zuerst eine Suche ausführen', 'Run a search first'));
  var q = { q: P.q }; if (P.parsed) { Object.keys(P.parsed.filters || {}).forEach(function (k) { q[k] = P.parsed.filters[k]; }); if (P.parsed.q) q.q = P.parsed.q; }
  savedRefresh(BE.api('POST', '/api/saved-searches', { query: q }), L('Gespeichert', 'Saved'));
};
RM.ACT.bSavedUse = function (el) {
  BE.api('POST', '/api/saved-searches/' + el.dataset.id + '/use', {}).then(function (r) { var q = r.query || {}, qs = []; Object.keys(q).forEach(function (k) { qs.push(k + '=' + encodeURIComponent(q[k])); }); BE.pool.q = q.q || ''; BE.saved = null; return BE.api('GET', '/api/candidates?' + qs.join('&')); }).then(function (rows) { BE.pool.rows = rows; BE.pool.parsed = null; RM.render(); }).catch(function (e) { RM.toast('bad', e.message); });
};
RM.ACT.bSavedNotify = function (el) { savedRefresh(BE.api('POST', '/api/saved-searches/' + el.dataset.id + '/notify', { on: !!el.dataset.on }), el.dataset.on ? L('Sie werden bei neuen Treffern benachrichtigt', 'You will be alerted on new matches') : L('Benachrichtigung aus', 'Alerts off')); };
RM.ACT.bSavedDel = function (el) { savedRefresh(BE.api('DELETE', '/api/saved-searches/' + el.dataset.id), L('Gelöscht', 'Deleted')); };


/* ---------- unsolicited applications (Replies page): a model reads, a person decides */
BE.apps = null; BE.rki = null;
var appsLoad = function () {
  if (!BE.token || BE.apps || BE.appsLoading) return; BE.appsLoading = true;
  // the saved applications come from our own database; the vendor's status only adds the notice, and is waited for so the notice is current
  var k = BE.api('GET', '/api/recruitingki').then(function (x) { BE.rki = x; }).catch(function () {});
  Promise.all([BE.api('GET', '/api/applications'), k]).then(function (r) { BE.apps = r[0]; BE.appsLoading = false; RM.render(); }).catch(function () { BE.appsLoading = false; BE.apps = []; });
};
var KIND = { application: ['Bewerbung', 'Application'], inquiry: ['Anfrage', 'Inquiry'], agency_or_spam: ['Agentur / Werbung', 'Agency / spam'], other: ['Sonstiges', 'Other'] };
var PROF_FROM = { job: ['Stelle', 'job'], position: ['Position', 'position'], qualification: ['Qualifikation', 'qualification'], ad: ['Anzeige', 'ad'], answer: ['Antwort', 'answer'] };
// the profession for accept: the suggestion is pre-selected, with where it came from; a person confirms or changes it
var profPick = function (x) {
  var e = x.extracted || {}, p = x.prof || '', from = PROF_FROM[e.prof_from];
  var opt = function (v, l) { return '<option value="' + v + '"' + (p === v ? ' selected' : '') + '>' + l + '</option>'; };
  var tip = L('Beruf für die Übernahme. Eine Person bestätigt oder ändert ihn.', 'Profession for accepting. A person confirms or changes it.') +
    (p && from ? ' ' + L('Vorschlag aus ', 'Suggested from ') + L(from[0], from[1]) + ': „' + (e.prof_why || '') + '“' : '');
  return '<select id="ba-prof-' + x.id + '" style="width:auto" aria-label="' + h(L('Beruf', 'Profession')) + '" title="' + h(tip) + '">' + opt('', L('Beruf wählen', 'Choose profession')) + opt('doctor', L('Ärztin/Arzt', 'Doctor')) + opt('mfa', 'MFA') + '</select> ';
};
/* ---------- the name links to a normal Google search for the person in a new tab. Opened by the browser; the server sends nothing to Google.
   The query is the name in quotes plus the profession and town when known. No referrer, so Google does not see the app's address. */
BE.googleQ = function (name, prof, town) {
  var q = ['"' + String(name || '').replace(/"/g, '').trim() + '"'];
  if (prof === 'doctor') q.push(L('Arzt', 'doctor')); else if (prof === 'mfa') q.push('MFA');
  if (town) q.push(String(town).trim());
  return q.join(' ');
};
// the person's name is the link; without a name the fallback text stays plain
BE.googleName = function (name, prof, town, fallback) {
  if (!name || !String(name).trim()) return h(fallback || '');
  var q = BE.googleQ(name, prof, town);
  return '<a class="gname" href="https://www.google.com/search?q=' + encodeURIComponent(q) + '" target="_blank" rel="noopener noreferrer" title="' + h(L('Öffnet eine normale Google-Suche in einem neuen Tab: ', 'Opens a normal Google search in a new tab: ') + q) + '">' + h(name) + '</a>';
};
/* ---------- corrections to an application (INB-10): the pencil opens a form; the server keeps the original and the correction apart.
   The view switch shows the corrected values (default) or both. */
BE.appView = localStorage.getItem('praxis.appView') === 'both' ? 'both' : 'fixed'; BE.appEdit = null;
var FIXF = [['name', 'from_name', ['Name', 'Name']], ['email', 'from_email', ['E-Mail', 'Email']], ['mobile', 'from_mobile', ['Telefon', 'Phone']], ['prof', 'prof', ['Beruf', 'Profession']],
  ['specialty', 'x:specialty', ['Fachgebiet', 'Specialty']], ['town', 'x:town', ['Ort', 'Town']], ['languages', 'x:languages', ['Sprachen', 'Languages']]];
var fixVal = function (x, col) { return col.indexOf('x:') === 0 ? ((x.extracted || {})[col.slice(2)] || '') : (x[col] || ''); };
var profName = function (p) { return p === 'mfa' ? 'MFA' : p === 'doctor' ? L('Ärztin/Arzt', 'Doctor') : p ? p : '–'; };
// the "edited" mark for a field, and in "both" view the original next to it
var fixMark = function (x, f) {
  if (!x.fixed || !x.fixed[f]) return '';
  var o = (x.original || {})[f];
  return ' <span class="tag edited" data-edited="' + f + '">' + L('geändert', 'edited') + '</span>' +
    (BE.appView === 'both' ? ' <span class="small muted orig" data-orig="' + f + '">' + L('Original: ', 'original: ') + h(f === 'prof' ? profName(o) : (o || '–')) + '</span>' : '');
};
var fixForm = function (x) {
  return '<tr class="fixrow" data-fix="' + x.id + '"><td colspan="6"><div class="fixform">' + FIXF.map(function (d) {
    var f = d[0], v = BE.fixDraft && BE.fixDraft[f] != null ? BE.fixDraft[f] : fixVal(x, d[1]), id = 'bf-' + f + '-' + x.id, lab = L(d[2][0], d[2][1]);
    var input = f === 'prof'
      ? '<select id="' + id + '" aria-label="' + h(lab) + '">' + [['', L('unbekannt', 'unknown')], ['doctor', L('Ärztin/Arzt', 'Doctor')], ['mfa', 'MFA']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === v ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>'
      : '<input id="' + id + '" aria-label="' + h(lab) + '" value="' + h(v) + '"' + (f === 'email' ? ' type="email"' : f === 'mobile' ? ' type="tel"' : '') + '>';
    return '<label class="small">' + h(lab) + input + (x.fixed && x.fixed[f] ? ' ' + U.btn('↺', 'bAppFixReset', { id: x.id, f: f }, 'sm ghost') + ' <span class="small muted">' + L('Original: ', 'original: ') + h(f === 'prof' ? profName((x.original || {})[f]) : ((x.original || {})[f] || '–')) + '</span>' : '') + '</label>';
  }).join('') + '<div>' + U.btn(L('Speichern', 'Save'), 'bAppFixSave', { id: x.id }, 'sm') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bAppFixCancel', { id: x.id }, 'sm ghost') + '</div></div></td></tr>';
};
var viewSwitch = function () {
  var b = function (v, t) { return '<button type="button" data-a="bAppView" data-v="' + v + '" class="' + (BE.appView === v ? 'on' : '') + '" aria-pressed="' + (BE.appView === v) + '">' + t + '</button>'; };
  return '<div class="row small" id="app-viewsw" style="justify-content:flex-end;align-items:center;gap:6px">' + L('Ansicht der Angaben:', 'Show details:') + ' <div class="seg" role="group" aria-label="' + h(L('Ansicht der Angaben', 'Show details')) + '">' + b('fixed', L('Korrigiert', 'Corrected')) + b('both', L('Beides', 'Both')) + '</div></div>';
};
/* ---------- decision buttons as icons (inline SVG: the same on every system; colours from the theme, so light and dark both work).
   The words stay as the tooltip and the accessible name. */
var ICON = {
  accept: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><rect x="2" y="5" width="16" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M2.6 6l7.4 5.6L17.4 6" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="17" r="5" fill="var(--ok)"/><path d="M15.6 17.1l1.6 1.6 3.2-3.3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  notsuit: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="var(--bad)" stroke-width="3" stroke-linecap="round"/></svg>',
  spam: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M8.1 2.5h7.8l5.6 5.6v7.8l-5.6 5.6H8.1l-5.6-5.6V8.1z" fill="var(--warn)"/><path d="M12 7v6.5" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="17" r="1.4" fill="#fff"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M9 7L4 12l5 5M4.5 12H14a6 6 0 010 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(0,-3)"/></svg>'
};
ICON.wa = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 3.2a8.8 8.8 0 00-7.6 13.2L3.2 20.8l4.5-1.2A8.8 8.8 0 1012 3.2z" fill="none" stroke="#25a35a" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 8.2c.3-.4.8-.4 1 0l.8 1.7c.1.3 0 .6-.2.8l-.5.5c.5 1.1 1.4 2 2.5 2.5l.5-.5c.2-.2.5-.3.8-.2l1.7.8c.4.2.4.7 0 1-.6.7-1.5 1.1-2.4.8A7.6 7.6 0 018.2 10.6c-.3-.9.1-1.8.8-2.4z" fill="#25a35a"/></svg>';
// pre: a note that comes first in the tooltip and mutes the button; it still works (INB-13)
var iconBtn = function (icon, label, act, data, tipExtra, pre) {
  var d = ''; for (var k in data) d += ' data-' + k + '="' + h(data[k]) + '"';
  return '<button type="button" class="btn sm ghost ibtn' + (pre ? ' muted' : '') + '" data-a="' + act + '"' + d + ' aria-label="' + h(label) + '" title="' + h((pre ? pre + ' – ' : '') + label + (tipExtra ? ' – ' + tipExtra : '')) + '">' + ICON[icon] + '</button>';
};
/* The applicant's status in recruiting.ki (spec INB-13), read from there and kept apart from our own state. Known values in German and
   English, an unknown one as it is (escaped). The filter hides those rejected there; the choice is kept like the other view settings. */
var RKI_ST = { neu: ['Neu', 'New', 'info'], 'new': ['Neu', 'New', 'info'], interview: ['Interview', 'Interview', 'info'], eingestellt: ['Eingestellt', 'Hired', 'ok'], hired: ['Eingestellt', 'Hired', 'ok'],
  abgelehnt: ['Abgelehnt', 'Rejected', 'bad'], rejected: ['Abgelehnt', 'Rejected', 'bad'], 'in prüfung': ['In Prüfung', 'In review', 'info'], review: ['In Prüfung', 'In review', 'info'] };
var rkiKey = function (x) { return String(x && x.rki_status || '').trim().toLowerCase(); };
BE.rkiRejected = function (x) { var k = rkiKey(x); return !!x && x.source === 'recruiting.ki' && (x.rki_status_type === 'rejected' || k === 'abgelehnt' || k === 'rejected'); };
// INB-25: the stage there as words (known names translated, a custom stage as it is) and when it was read; '' without one
BE.rkiInfo = function (x) {
  if (!x || x.source !== 'recruiting.ki' || !x.rki_status) return '';
  var m = RKI_ST[rkiKey(x)], t = m ? L(m[0], m[1]) : String(x.rki_status).trim();
  return 'recruiting.ki: ' + t + ' (' + L('gelesen am ', 'read at ') + (x.rki_status_at ? RM.fmtDT(x.rki_status_at) : '–') + ')';
};
// INB-25: whether the stage there is a decision (rejected or hired): the stage type, or the documented names; the server's rule too
BE.rkiDecType = function (x) {
  if (!x || x.source !== 'recruiting.ki') return '';
  if (x.rki_status_type === 'rejected' || x.rki_status_type === 'hired') return x.rki_status_type;
  var k = rkiKey(x); return k === 'abgelehnt' || k === 'rejected' ? 'rejected' : k === 'eingestellt' || k === 'hired' ? 'hired' : '';
};
// our own state, the one status shown (INB-25); the stage in recruiting.ki only in its tooltip, on hover and on keyboard focus
var OUR_ST = { 'new': ['Offen', 'Open', 'info'], accepted: ['Übernommen', 'Accepted', 'ok'], dismissed: ['Abgelehnt', 'Dismissed', 'bad'] };
var ourLabel = function (k) { var m = OUR_ST[k]; return m ? L(m[0], m[1]) : String(k || ''); };
var rkiStTag = function (x) {
  var k = x.state || 'new', m = OUR_ST[k] || ['', '', ''], info = BE.rkiInfo(x);
  return '<span class="tag ' + m[2] + (info ? ' rkist" tabindex="0" title="' + h(info) : '') + '" aria-label="' + h(L('Status: ', 'Status: ') + ourLabel(k)) + '">' + h(ourLabel(k)) + '</span>';
};
BE.appConfirm = null; BE.acceptProf = {};
var DISMISS = { not_suitable: ['Passt nicht', 'Not suitable'], spam: ['Spam', 'Spam'], duplicate: ['Dublette', 'Duplicate'], other: ['Sonstiges', 'Other'] };
BE.appsGone = null; BE.appsGoneOpen = false;
var goneLoad = function () {
  if (!BE.token || BE.appsGone || BE.appsGoneLoading) return; BE.appsGoneLoading = true;
  BE.api('GET', '/api/applications?state=dismissed').then(function (r) { BE.appsGone = r; BE.appsGoneLoading = false; RM.render(); }).catch(function () { BE.appsGoneLoading = false; BE.appsGone = []; });
};
// the dismissed list (collapsed): reason and date, and "Put back"
/* recruiting.ki as an applicant's source (spec INB-12): its logo as a real link to this applicant's page in recruiting.ki. The logo is
   stored here (48 px PNG), so showing the page contacts nobody. The id goes into the link only when it is a UUID; otherwise the link
   opens the applicant list there. The person must be signed in at recruiting.ki. A click changes nothing here or there. */
BE.RKI_LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAANeklEQVR42u1Za5Bc1XH+us+5d2Yf2hUJKIQycWwQWi1KeKzKghR4dmRwGeM88RXGElpJxqZMHApXOa4QG0bjvHBeZdlxbCjzkFaArVsk5VTFIRg0O4ZK4YQtDJZG0mJkG8ckgBRJ+5y595zu/Lgz+xC7qxXG+RNO1dadqnv3nO7T3V/31w28td5aP9OihV6UoFyLQECM3t5Ia7XsdxxHApD+vAQqocS1aDsBQG8vmucCcYylnVtCiUsl5cW+iaI95s0XXelU+0aRGkBpQQuUSsrlMgkAbCq8cL4yrmEylyiQA/xLrKYy9cozQ3FtQzL7259ZdChR83a3XXXgHOftVUS4jMDLReUYqe5NXX3vQ0/9+rGWsi1r0MnCX1/8/nk56vgcQL9tTVsHEQHILCeSQsQ/67R+14OVnj0lKJezjfSNu4xyGSRRodLZbt9+OyndZEy4AqCmcATRFKL+x6L+K/tPHP/b4eG1aUsJyoQvcblclk3rR65myg0GJv9LqRsHVPxcI4MCk2eoQeonPj9YWflHEfaYGBv8G/X3Msqy8craLwdB+yNh0HF54sag4jyIFKqkBCUFMQfGmnYk6cS3hes3DD7RexRQoijaY+J4g9+4vnappY4qgTq9NhwBBiBqGXlaCVUhkOaCbjOVHP2T3UOr74wiNXFM/vTdZjtt+61PdPixE98Og651DXc8JcDOnDvnPxQKlw9/Iagnxx6fPPPZa3vjyHEcRxJFakjDvzMcdHqppwRqbqKZFVS9QjOfI2KQcsONulzQfcfGwoEPxjH5QqFiTwf9+gtDBihLOnb0/jBYtq7hjjkCBS3hVVWg6qEqBIBARERBPT2W5sMzruo8cvFHyiBhgLTtyAvvCW375c5NeCIOshtXAIQgWGbCoNsYCklVmqYgUhX2mqgxuR0fvuLQO6vVojsVek27TqFiqtWiu7Fw6KOh7boucaOOwHbWZUto2zkXdBtr2lhVZ7uAcTKpAv3Epqu/15EdSPwBJqszggMEUiJ2STq+o5GOfVrF/9SaNlIVaVnC+4YGJneODe0jH77ix2eUy1CgxKeCwnK16DYXa+8NbP6L3tc9oKaFKKTqA9PBzk090UhHb3W+XrUmTwpRQEEE8r5BIFoZJrnV3FT4XEBolpbe2g4S8V8erKy8bbBy/l+RwTUi6VHDIauqAAATc+rGfc52XGyDZDCKwKXSdpyM1bPzRxyT31zcfyEj/5BC86IpA9T0G/Fh0G1SqX8rHD1xzc7Kyi8da7jfFEletJwjBSTTU8HEVm14NjdDlOZPLfK9Ukk5uuyltgceP+/7iSQbCZwwMWg6JtgkbtTlgmXXth0Z2VEuk0QReL4cE8cb/EBh39lE+UfYBL8okngmnhbe2k6T+snnrZ268Z7htWkU7Qv/6d9Wjyn0RaYANO1KCgKTeJ9b3GfVhOUyCc49NykUKvbhodX/mvqpW6zJM5QEaG1INnFjLhcs//1N/SOfjmPypULFzAFgbEfUuy9UDh8ObPsq7yc9EZlWwLLJG+8bL6du4rp7H1vzP5m1LszwXrGgnDwL1uYplGaCp1otukKhYncP9dybuPE/D4MuA8yGTjWpG/ehzX3+xsL+qNz8PnMdcLlclrYV4d35oLs/dWOOiJvCizJbguqk88n1u6trfpDBciu3kNI8NRABMLMVWEoyrVb7fRSpGaz0fKaeHt8d2i6rgGshk6hjUa/Wdtx3w7trl1erRRf17gvjmPxA8dD2fNi9JUMcsq1gYzLCZCj19W2D1Z6nlpJT6PUWaALQrFfzl6mkcQwplUrM8vJHk3SsGppOO4NMTCJOibgzZ9v2bC6OnBfX1iQDhUNbAttRStzYNOI0zxRrO0ySTtw+ONTzjUKhYhcTnuaRi5fy0clKANuxs1qsQ+ofcn7qRcP5aWTK4HXKB7btbQS6d/P6Q7/LJrjbS6IK4eksq+rDoNMkbvwrg9Xeu6JITbVa9Kdb9/PSBZ9ZGdKo2Vld89+i9VuarqCAKjWRKXWjSsQFBv8DSEPRFNTM7qreB0GnSdzEc6+EL3wyQyjIGykKObvTZtoG/Oyn0MIbxjH5KFKzq9L7WOobt1nTZigLapeVABBAHFS9qHekJFDxCk0N54zzjSOi2Pjoo+9v1GoxLU5WqClX89n8I1LNgompIwi6jEINEUPVm9B2IU2ncotpH8eZJXbH9MXNxUPvaA/PvM1LvVmEUBPZdJZtFQxjUmmkzk3eMFi9cH+hULJxvMGdwmu7AttpBGKIDAgKphBTbjTMFBD++8n6K49D0QALQ1i8PxIq48kZOjd/psjeKU2dGX/KHLn0gKp2AuqV5fUeKSTMJu9k6rnB6q893uQgbvF4A9S7L0w1XvtHUZdqM++xkDEkz76plPC0uMASC78lkfoIe8zhvmPc2XnBtB+Oj4/Q8PDLHijL0oTPbqtUqNjaiv4F/fnw4Xt4ePjmtHn2koI2ivaYw4fnl48AYKD4wl3GtPV7qddBYCiJ4SCfusZfDA6t/OZi/Lf1bqBw4FeNyX/VI13GRF719aBGqkpsc+Lddx8YuuDWJptbBH2yi9my/oUdhsJ1okmDWsBDhr3IHRYAROWi9qBrXSNVEDFUPHK2C86/eg4AtFob8x1QLpNufNdIFzHiMFi2NvUTaJY4LccHzUn4glxu2bs2Fw+O7qr0fLZQqNhqtehOAZWX5oOudYkbbe6tMBSgoSdWtFL6VOLGxPt6k0rCp27cgiRdzP2yqlMRHBnZGQZda6eSo2mzRMlqXoAMB+w0daQz9NRpQ3O28zObC7Uf7ar2fu1U5QMBk6mbEO8bDoABQQUpgSjlVvYkEFP20gAwRMyqtGBg9vU9Y+OYfNurB2/PBct/p+FGHREFRMRMREyGQOxF/EHLeatQAsGAyKgKe2moNbkvDBSe74lj8qcIaiYiBrQpX/ZUBfHpZuEWqxoeXptuenftamPaPpu4MU+AmbWPD4MuVuiOQPyV4pNaYNu5mSRBIBZJldl2MLc/NFD44fJymaSE00cmXqhnsFBctcy99YqR3tDmH2TSnMITTZNx8aHtso3k+DdzJ0b/+J5qz5HUywe9T19lDs1MzcTs/ZQPbcclxG6wVKhYlJYCx3Nl46UK3urjxDH5GwoHz0RIjzCbs0QST01LqqoPbadJ3fh/JBPYfM9wn4t694SD31l1IEmTGwCtM1m0OhwgNokfdfmg6wM/4nN2lMskhcKQOZ1LXZQPELHOgbTSdvzB+0ZyOeavB6a9x/lJh2lWJWJN3jif/CRJx69/8N8vGI0Qc1zbkPT13R3sfrJnbyrpzcwBk2aQ3GyX2MSNurxddsvW4sFPZsRJ7euFX8SFFLJoknr11QxxymWS8Qa+mg+63pP4cUdkbJPNieGAVGXce7dh95MX/zCKdLpjNzx8c1ooVOyuyqpdzk/dEdgOQ9NECADEOD/pDef/elv/yHXVKrmP9T0TtKyui0QoL5akSbwCpG1t/2LimPxAf+3OwHZuqbsTc1kVjBIFlOjktp3VC57u67s7OBkWW2zugcqqP03c2AOh7bYKnWFz8KxwRGx2DhRql2WkHlxGWXBScGeWUxA1XxC4PrucVSipOjDR9VFhX+ejj76/sbX4g48FtrOcujHfwvpW68LaDpO6qU8N7r0w7ut7JhgevtktyOagrJL7eOLG94ZmmW31XwlEIqkSUQeb4OubCrU1cUx+a//+dQBd4qWuRGCabqx5NcqTTT5ABwAiUBZcTMROptSa/NWdJv/0R9a/+Dgx7hZNsn7GNKsSHwZdJklHv7xzaNXfFAoVm3WOF3LaFpt7R12TEx9K3cQBY/Imo6SaIZMkYtm+3TLt3VYc+RaRecyQOUPUodnu1Oz+ta6qLxEAbF0/0guYZxXe0qy0oFC1nCcmi9RPzKntVcXngm6TuPEnDvv/fN+KFa/pUqc301BcPHQRk/2uQoI5UAxRQwFZzsP5KQi80iwqGthObrjxocPyX+/lUkn5/r0X1FTSnXnbzarqZkUBOV+X1E34OcxUxVuTN04aR5Tp4zO1zNJGTy02d39l1XNOkz8MbScT2LcoKYNJ1WnqJrzOEl4hSsRQCJHiz6rVojP9VVA/+un428//jqhcnQ+Wv81J3ZGSgpSybjS42d9WAD6wHRaqE2k69Xs7K6uGWy3608mgtVpZo0jNQ/981tNrfuWm9nyw/EqRegaJBMpcGozmoAAgTyCTs91cT45/7v5q731RtMfQ7LJ1oLDvbDZtXwtt+7WiHl7qEPXanG2w4RCW2+CkfjiRyZt27V1deSOzgdl4UioJl8skW4sH7zAc3BmYNuv8JEQdVCFZbWVhTTtSP5V4n9xx/1DPXzbL+Jm0PXtOtaU4so3ZblHxFxkOukAM7xueYF4E6TfGkhNfip+69LU3cvPzaVFCicooy0Chdllo87eqylUgnMVkIZJCFT9lpop36Y77qqufaY2l5mm36JzuwNYrnn+n2NxqMAdQ+ok/On5w9/MXT5w8EHwz1uzL2PYbB87R0Kw0jLO8uNfqOrn/4eraIyd/t0idr+Z0Rp1vphILjVpLJZ13/EunMu3soXM2wPj5DbnnDrsvJCDC/8Vw/a31/3r9L66quBvspm2qAAAAAElFTkSuQmCC';
var RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
BE.rkiUrl = function (extId) { var id = String(extId || '').trim(); return 'https://app.recruiting.ki/bewerber' + (RE_UUID.test(id) ? '/' + id.toLowerCase() : ''); };
BE.rkiLink = function (x) {
  // INB-15: the logo alone stands for the source; its name says the source and where the link leads
  var one = RE_UUID.test(String(x.ext_id || '').trim()), tip = 'recruiting.ki – ' + (one ? L('öffnet diese Person in recruiting.ki', 'opens this applicant in recruiting.ki') : L('öffnet die Bewerberliste in recruiting.ki', 'opens the applicant list in recruiting.ki'));
  return '<a class="btn sm ghost ibtn rkilink" href="' + h(BE.rkiUrl(x.ext_id)) + '" target="_blank" rel="noopener noreferrer" aria-label="' + h(tip) + '" title="' + h(tip) + '">' +
    '<img src="' + BE.RKI_LOGO + '" width="22" height="22" alt=""></a>';
};
// INB-25: the list "Decided in recruiting.ki" (collapsed): the same rows and decisions as the open list, plus "Back to the open list"
BE.appsRkiOpen = false;
var rkiDecCard = function (decd, rowOf) {
  var th = function (t, c) { return '<th scope="col"' + (c ? ' class="' + c + '"' : '') + '>' + t + '</th>'; };
  return '<details id="apps-rki" style="margin-top:8px"' + (BE.appsRkiOpen ? ' open' : '') + '><summary data-a="bRkiDecToggle" id="apps-rki-sum" title="' + h(L('Dort abgelehnt oder eingestellt, hier noch nicht entschieden. Nur eine Ansicht: es wird nichts entschieden, gesendet oder in recruiting.ki geändert.', 'Rejected or hired there, not yet decided here. Only a view: nothing is decided, sent or changed in recruiting.ki.')) + '">' +
    L('In recruiting.ki entschieden', 'Decided in recruiting.ki') + ' (' + decd.length + ')</summary>' +
    '<p class="small muted">' + L('recruiting.ki sammelt, wir entscheiden hier. Diese Personen sind in recruiting.ki abgelehnt oder eingestellt; hier sind sie noch offen und werden nicht erinnert. Ändert sich der Status dort zurück, stehen sie von selbst wieder in der offenen Liste.',
      'recruiting.ki collects, we decide here. These people are rejected or hired in recruiting.ki; here they are still open and nobody is reminded about them. If the status there changes back, they are in the open list again by themselves.') + '</p>' +
    (decd.length ? '<table class="apptab rkitab"><caption class="sr">' + L('In recruiting.ki entschieden', 'Decided in recruiting.ki') + '</caption><thead><tr>' + th(L('Name', 'Name')) + th(L('Quelle', 'Source')) + th(L('Status', 'Status')) + th(L('Eingang', 'Received')) +
      th(L('Angaben', 'Details'), 'cdet') + th(L('Entscheidung', 'Decision')) + '</tr></thead><tbody>' + decd.map(function (x) { return rowOf(x, true); }).join('') + '</tbody></table>'
      : '<p class="small muted">' + L('Niemand.', 'No one.') + '</p>') + '</details>';
};
RM.ACT.bRkiDecToggle = function (el, ev) { if (ev) ev.preventDefault(); BE.appsRkiOpen = !BE.appsRkiOpen; BE.redraw('apps-rki-sum'); };
RM.ACT.bRkiBack = function (el) {
  appsRefresh(BE.api('POST', '/api/applications/' + el.dataset.id + '/rki-back', {}), L('In die offene Liste geholt. Hier und in recruiting.ki ist nichts geändert.', 'Moved to the open list. Nothing changed, here or in recruiting.ki.'));
};
RM.ACT.bRkiBackUndo = function (el) {
  appsRefresh(BE.api('POST', '/api/applications/' + el.dataset.id + '/rki-back/undo', {}), L('Wieder unter „In recruiting.ki entschieden“.', 'Back under "Decided in recruiting.ki".'));
};
var goneCard = function () {
  goneLoad(); var g = BE.appsGone || [];
  return '<details id="apps-gone" style="margin-top:8px"' + (BE.appsGoneOpen ? ' open' : '') + '><summary data-a="bGoneToggle">' + L('Abgelehnt', 'Dismissed') + ' (' + g.length + ')</summary>' +
    (g.length ? '<table class="apptab gonetab"><thead><tr><th scope="col">' + L('Name', 'Name') + '</th><th scope="col">' + L('Quelle', 'Source') + '</th><th scope="col">' + L('Status', 'Status') + '</th><th scope="col">' + L('Grund', 'Reason') + '</th><th scope="col">' + L('Abgelehnt am', 'Dismissed on') + '</th><th scope="col"><span class="sr">' + L('Aktion', 'Action') + '</span></th></tr></thead><tbody>' + g.map(function (x) {
      var why = DISMISS[x.dismiss_reason] || [x.dismiss_reason || '', x.dismiss_reason || ''];
      return '<tr data-gone="' + x.id + '"><td>' + h(x.from_name || x.from_email || L('(ohne Namen)', '(no name)')) + '</td><td class="csrc" data-l="' + h(L('Quelle', 'Source')) + '">' + srcCell(x) + '</td><td class="cst" data-l="' + h(L('Status', 'Status')) + '">' + rkiStTag(x) + '</td><td>' + U.tag(L(why[0], why[1]), x.dismiss_reason === 'spam' ? 'warn' : 'bad') + '</td><td class="small muted">' + h(x.decided_at ? RM.fmtDT(x.decided_at) : '') + '</td><td>' +
        '<button type="button" class="btn sm ghost" data-a="bAppRestore" data-id="' + x.id + '">' + ICON.back + ' ' + L('Zurückholen', 'Put back') + '</button></td></tr>';
    }).join('') + '</tbody></table>' : '<p class="small muted">' + L('Nichts abgelehnt.', 'Nothing dismissed.') + '</p>') +
    '<p class="small muted">' + L('Abgelehnte Bewerbungen (auch Spam) behalten ihre Daten bis zum Ende der Aufbewahrungsfrist; dann werden sie gelöscht.', 'Dismissed applications (spam too) keep their data until the end of the retention period; then they are erased.') + '</p></details>';
};
/* ---------- Source and Status as columns of their own, sortable, with filters (spec INB-14). Sort and filters are view settings, kept in
   localStorage. A filter is the list of values picked, or null for all: a value not picked (also one that turns up later) is hidden, and
   the page always says how many are hidden, with one click to show everyone. A row with an open form, panel or question stays. */
var APP_SRC = { 'recruiting.ki': ['recruiting.ki', 'recruiting.ki'], mailbox: ['Postfach (E-Mail)', 'Mailbox (email)'], 'ch:email': ['E-Mail (eingefügt)', 'Email (pasted)'],
  'ch:whatsapp': ['WhatsApp', 'WhatsApp'], 'ch:web': ['Webformular', 'Web form'], 'ch:post': ['Post', 'Letter'] };
var srcKey = function (x) { return x.source ? String(x.source) : 'ch:' + (x.channel || ''); };
var appSrcLabel = function (k) { var m = APP_SRC[k]; return m ? L(m[0], m[1]) : k.indexOf('ch:') === 0 ? (k.slice(3) || L('unbekannt', 'unknown')) : k; };
// INB-15: recruiting.ki shows only its logo (tooltip and name carry the words); other sources have no logo and keep their text.
// Sorting and the filter go by the source's name (appSrcLabel), not by what the cell shows.
var srcCell = function (x) { var k = srcKey(x); return k === 'recruiting.ki' ? BE.rkiLink(x) : h(appSrcLabel(k)); };
var stKey = function (x) { return x.state || 'new'; };   // INB-25: our own state; sort, filter and click-to-filter go by it
var ST_RANK = { 'new': 0, accepted: 1, dismissed: 2 };
var stRank = function (x) { var r = ST_RANK[stKey(x)]; return r == null ? 3 : r; };
var stLabel = function (x) { return ourLabel(stKey(x)); };
var appName = function (x) { return String(x.from_name || x.from_email || '').trim(); };
var lsJSON = function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
BE.appSort = lsJSON('praxis.appSort');     // {k: name|src|st|recv, d: 1|-1}; null: as received (the order of today)
BE.appFilter = lsJSON('praxis.appFilter') || { src: null, st: null };
BE.afOpen = {};                             // which filter boxes are open
var afSave = function () { localStorage.setItem('praxis.appFilter', JSON.stringify(BE.appFilter)); };
// INB-25: the Status filter now holds our own states. The old switch "Without those rejected in recruiting.ki" (praxis.rkiHide) and a
// saved Status filter of recruiting.ki stages are not needed any more (those people have their own list): both go, everyone shows.
var afMigrate = function () {
  localStorage.removeItem('praxis.rkiHide');
  var f = BE.appFilter.st; if (f && f.some(function (k) { return !OUR_ST[k]; })) { BE.appFilter.st = null; afSave(); }
};
var afId = function (dim, k) { return 'af-' + dim + '-' + String(k).replace(/[^a-z0-9]/gi, function (c) { return '_' + c.charCodeAt(0).toString(16); }); };
var afPass = function (x, dim) { var f = BE.appFilter[dim]; return !f || f.indexOf(dim === 'src' ? srcKey(x) : stKey(x)) >= 0; };
BE.appPinned = function (x) { return BE.appEdit === x.id || BE.appConfirm === x.id || !!(BE.waOpen && BE.waOpen.id === x.id) || !!(BE.mailOpen && BE.mailOpen.id === x.id); };
var CMP = { name: function (a, b) { return appName(a).localeCompare(appName(b), 'de', { sensitivity: 'base' }); },
  src: function (a, b) { return appSrcLabel(srcKey(a)).localeCompare(appSrcLabel(srcKey(b)), 'de', { sensitivity: 'base' }); },
  st: function (a, b) { return stRank(a) - stRank(b) || stLabel(a).localeCompare(stLabel(b), 'de', { sensitivity: 'base' }); },
  recv: function (a, b) { return String(a.created_at || '').localeCompare(String(b.created_at || '')) || a.id - b.id; } };
BE.appsSorted = function (list) {
  var o = BE.appSort, c = o && CMP[o.k]; if (!c) return list.slice();
  return list.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return o.d * c(a[0], b[0]) || a[1] - b[1]; }).map(function (p) { return p[0]; });   // equal rows keep their order
};
// the values of one filter, from the data; a picked value that is gone stays listed with 0, so it never hides anyone without a hint
var afValues = function (all, dim) {
  var m = {}, order = [];
  all.forEach(function (x) { var k = dim === 'src' ? srcKey(x) : stKey(x); if (!m[k]) { m[k] = { k: k, n: 0, label: dim === 'src' ? appSrcLabel(k) : stLabel(x), x: x }; order.push(m[k]); } m[k].n++; });
  (BE.appFilter[dim] || []).forEach(function (k) { if (!m[k]) { m[k] = { k: k, n: 0, label: dim === 'src' ? appSrcLabel(k) : ourLabel(k), gone: true }; order.push(m[k]); } });
  return order.sort(function (a, b) { return dim === 'st' ? (a.x ? stRank(a.x) : 7) - (b.x ? stRank(b.x) : 7) || a.label.localeCompare(b.label, 'de') : a.label.localeCompare(b.label, 'de'); });
};
var afBox = function (all, dim, title) {
  var f = BE.appFilter[dim], vals = afValues(all, dim), on = function (k) { return !f || f.indexOf(k) >= 0; };
  var sum = !f ? L('alle', 'all') : f.length + ' ' + L('von', 'of') + ' ' + vals.length;
  return '<details class="afbox" id="af-' + dim + '"' + (BE.afOpen[dim] ? ' open' : '') + '><summary data-a="bAfToggle" data-dim="' + dim + '" id="af-' + dim + '-sum" title="' + h(L('Filter: ', 'Filter: ') + title) + '">' + h(title) + ': <b>' + h(sum) + '</b></summary>' +
    '<fieldset><legend class="sr">' + h(title) + '</legend><label class="small"><input type="checkbox" id="' + afId(dim, '*all') + '" data-c="bAfAll" data-dim="' + dim + '"' + (!f ? ' checked' : '') + '> <b>' + L('Alle', 'All') + '</b></label>' +
    vals.map(function (v) { return '<label class="small' + (v.gone ? ' muted' : '') + '"><input type="checkbox" id="' + afId(dim, v.k) + '" data-c="bAf" data-dim="' + dim + '" data-k="' + h(v.k) + '"' + (on(v.k) ? ' checked' : '') + '> ' + h(v.label) + ' <span class="muted">(' + v.n + ')</span>' + (v.gone ? ' <span class="muted">' + L('– zur Zeit niemand', '– nobody at the moment') + '</span>' : '') + '</label>'; }).join('') +
    '</fieldset></details>';
};
var afBar = function (all, hidden) {
  return '<div class="row small afbar" id="app-filter" role="group" aria-label="' + h(L('Bewerbungen filtern', 'Filter applications')) + '">' + afBox(all, 'src', L('Quelle', 'Source')) + afBox(all, 'st', L('Status', 'Status')) +
    (hidden ? '<span id="app-hidden" role="status"><b>' + hidden + L(' ausgeblendet', ' hidden') + '</b> ' + U.btn(L('Alle zeigen', 'Show everyone'), 'bAfReset', {}, 'sm ghost') + '</span>' : '') + '</div>';
};
// sort buttons in real table headers; aria-sort on the sorted one
var thSort = function (k, label) {
  var o = BE.appSort, cur = o && o.k === k, dir = cur ? (o.d > 0 ? 'ascending' : 'descending') : 'none';
  return '<th scope="col" aria-sort="' + dir + '"><button type="button" class="thsort" id="as-' + k + '" data-a="bAppSort" data-k="' + k + '" title="' + h(L('Sortieren nach ', 'Sort by ') + label + (cur ? L(' – noch einmal klicken: umgekehrt', ' – click again to reverse') : '')) + '">' + h(label) + ' <span aria-hidden="true">' + (cur ? (o.d > 0 ? '▲' : '▼') : '↕') + '</span></button></th>';
};
// redraw the page but keep what is typed (by id) and the focus where it was
BE.redraw = function (focusId) {
  var snap = {}; document.querySelectorAll('#applications input[id],#applications textarea[id],#applications select[id]').forEach(function (e) { if (e.type !== 'checkbox') snap[e.id] = e.value; });
  RM.render();
  Object.keys(snap).forEach(function (id) { var e = document.getElementById(id); if (e && e.value !== snap[id]) e.value = snap[id]; });
  var f = focusId && document.getElementById(focusId); if (f && f.focus) f.focus();
};
RM.ACT.bAppSort = function (el) {
  var k = el.dataset.k, o = BE.appSort; BE.appSort = { k: k, d: o && o.k === k ? -o.d : 1 };
  localStorage.setItem('praxis.appSort', JSON.stringify(BE.appSort)); BE.redraw('as-' + k);
};
RM.ACT.bAfToggle = function (el, ev) { if (ev) ev.preventDefault(); var d = el.dataset.dim; BE.afOpen[d] = !BE.afOpen[d]; BE.redraw('af-' + d + '-sum'); };
RM.CHG.bAf = function (el) {
  var d = el.dataset.dim, k = el.dataset.k, f = BE.appFilter[d];
  if (!f) f = afValues(BE.apps || [], d).map(function (v) { return v.k; });
  f = f.filter(function (q) { return q !== k; }); if (el.checked) f.push(k);
  var all = afValues(BE.apps || [], d).filter(function (v) { return !v.gone; }).every(function (v) { return f.indexOf(v.k) >= 0; });
  BE.appFilter[d] = all && f.length === afValues(BE.apps || [], d).filter(function (v) { return !v.gone; }).length ? null : f; afSave(); BE.redraw(el.id);
};
RM.CHG.bAfAll = function (el) { var d = el.dataset.dim; BE.appFilter[d] = el.checked ? null : []; afSave(); BE.redraw(el.id); };
RM.ACT.bAfReset = function () { BE.appFilter = { src: null, st: null }; afSave(); BE.redraw('af-src-sum'); };

/* INB-18: a click on a status shows only that status, a second click shows all again. The same state as the Status filter box and
   "n hidden"; a real button (keyboard too) with aria-pressed; it never changes a status. Rows without a status have one too. */
var stOnly = function (k) { var f = BE.appFilter.st; return !!f && f.length === 1 && f[0] === k; };
var stBtn = function (x) {
  var k = stKey(x), on = stOnly(k), lab = stLabel(x), m = OUR_ST[k] || ['', '', ''], info = BE.rkiInfo(x);
  var tip = (info ? info + '. ' : '') + (on ? L('Klick: alle zeigen', 'Click: show all') : L('Klick: nur „' + lab + '“ zeigen', 'Click: show only "' + lab + '"'));
  return '<button type="button" class="tag stbtn ' + m[2] + '" id="stf-' + x.id + '" data-a="bStOnly" data-k="' + h(k) + '"' + (info ? ' data-rki="' + h(rkiKey(x)) + '"' : '') +
    ' aria-pressed="' + on + '" aria-label="' + h(L('Status: ', 'Status: ') + lab) + '" title="' + h(tip) + '">' + h(lab) + '</button>';
};
RM.ACT.bStOnly = function (el) {
  var k = el.dataset.k; BE.appFilter.st = stOnly(k) ? null : [k]; afSave(); BE.redraw(el.id);
  if (!document.getElementById(el.id)) { var f = document.querySelector('#app-filter [data-a="bAfReset"]') || document.getElementById('af-st-sum'); if (f) f.focus(); }
};

/* ---------- INB-19 (fix 33): the line under the name holds the contact only; the Source column says where it came from. Empty parts
   leave no separator. */
BE.contactLine = function (x) {
  var em = (x.from_email ? BE.mailLink(x) : '') + fixMark(x, 'email'), mo = h(x.from_mobile || '') + fixMark(x, 'mobile');
  return [em, mo].filter(function (p) { return p; }).join('<span aria-hidden="true"> · </span>');
};
/* ---------- INB-21 (fix 25): the coloured G beside the pencil, for dark themes the same four colours a little brighter (fix 35; each at least 5:1 against the button, also on hover; both inline, CSS shows one by data-mode,
   like the logo; nothing is loaded from Google). A plain link in a new tab without a referrer: "name" OR "email" OR "phone", the phone
   as +49… and 0…, corrected values, empty parts left out, quotes removed. No request before the click; our server never sees it. */
var G_PATHS = ['M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z',
  'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z',
  'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z',
  'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z'];
var gSvg = function (cls, fills) { return '<svg class="' + cls + '" width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">' + G_PATHS.map(function (d, i) { return '<path fill="' + fills[i] + '" d="' + d + '"/>'; }).join('') + '</svg>'; };
var G_ICON = gSvg('g-l', ['#EA4335', '#4285F4', '#FBBC05', '#34A853']) + gSvg('g-d', ['#FF7369', '#7BAAF7', '#FDD663', '#5BB974']);
var phoneForms = function (p) {
  var d = String(p || '').replace(/[^\d+]/g, ''); if (!d) return [];
  if (d.indexOf('00') === 0) d = '+' + d.slice(2);
  if (d.indexOf('+49') === 0) return [d, '0' + d.slice(3)];
  if (d.charAt(0) === '0') return ['+49' + d.slice(1), d];
  return [d];
};
BE.googleAllQ = function (x) {
  var q = [String(x.from_name || '').trim(), String(x.from_email || '').trim()].concat(phoneForms(x.from_mobile));
  return q.map(function (v) { return String(v).replace(/["“”„]/g, '').trim(); }).filter(function (v) { return v; }).map(function (v) { return '"' + v + '"'; }).join(' OR ');
};
BE.gBtn = function (x) {
  var q = BE.googleAllQ(x); if (!q) return '';
  var tip = L('Bei Google suchen', 'Search in Google') + ' – ' + L('Name, E-Mail und Telefon gehen an Google.', 'the name, email and phone go to Google.');
  return '<a class="btn sm ghost gsearch" href="https://www.google.com/search?q=' + encodeURIComponent(q) + '" target="_blank" rel="noopener noreferrer" aria-label="' + h(L('Bei Google suchen', 'Search in Google')) + '" title="' + h(tip) + '">' + G_ICON + '</a>';
};
/* ---------- INB-20 (fix 26): the address is a link that opens Gmail (or the mail program, a setting) with a draft: greeting, role,
   the sender's signature. Nothing is sent by the app; the click is audited with the application id and the sender only, and the row
   says "Gmail opened on …". On the do-not-contact list there is no link; the tooltip says why. */
var roleOf = function (x) {
  var p = x.suggested_role_id && ((BE.data || {}).positions || []).filter(function (q) { return q.id === x.suggested_role_id; })[0];
  return p ? String(p.title || '').trim() : x.prof === 'mfa' ? 'MFA' : x.prof === 'doctor' ? (x.lang === 'en' ? 'doctor' : 'Ärztin/Arzt') : '';
};
BE.mailText = function (x, practice, sig) {
  var en = x.lang === 'en', n = String(x.from_name || '').trim(), role = roleOf(x);
  var su = en ? 'Your application' + (role ? ' as ' + role : '') : 'Ihre Bewerbung' + (role ? ' als ' + role : '');
  var body = en ? 'Hello' + (n ? ' ' + n : '') + ',\n\nthank you for your application' + (role ? ' as ' + role : '') + '!' + (practice ? ' This is ' + practice + '.' : '') + '\n\n'
    : 'Hallo' + (n ? ' ' + n : '') + ',\n\nvielen Dank für Ihre Bewerbung' + (role ? ' als ' + role : '') + '!' + (practice ? ' Hier schreibt Ihnen ' + practice + '.' : '') + '\n\n';
  body += sig ? sig : (en ? 'Kind regards' : 'Mit freundlichen Grüßen') + (practice ? '\n' + practice : '');
  return { su: su, body: body };
};
var mailHow = function () { return ((BE.data || {}).state || {}).mail_open === 'mailto' ? 'mailto' : 'gmail'; };
var MAIL_MAX = 1900;   // a long address bar is cut by some browsers: the text is shortened, never the address or the subject
BE.mailUrl = function (x, t) {
  var to = String(x.from_email || '').trim(), how = mailHow(), acct = ((BE.data || {}).state || {}).gmail_account || '';
  var mk = function (body) {
    return how === 'mailto' ? 'mailto:' + encodeURIComponent(to).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(t.su) + '&body=' + encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))
      : 'https://mail.google.com/mail/?' + (acct ? 'authuser=' + encodeURIComponent(acct) + '&' : '') + 'view=cm&fs=1&to=' + encodeURIComponent(to) + '&su=' + encodeURIComponent(t.su) + '&body=' + encodeURIComponent(body);
  };
  var b = t.body, u = mk(b);
  while (u.length > MAIL_MAX && b.length > 1) { b = b.slice(0, Math.max(1, b.length - Math.ceil((u.length - MAIL_MAX) / 3) - 1)) + '…'; u = mk(b); if (b.length <= 2) break; }
  return u;
};
var mailLabel = function () { return mailHow() === 'mailto' ? L('Im E-Mail-Programm öffnen', 'Open in the mail program') : L('In Gmail öffnen', 'Open in Gmail'); };
var mailDefaultText = function (x, s) { return BE.mailText(x, s ? s.effective_name : ((BE.practice || {}).name || '').trim(), s ? s.signature : ''); };
BE.mailLink = function (x) {
  if (!x.mail_ok) return '<span class="nomail" tabindex="0" title="' + h(L('Auf der Nicht-kontaktieren-Liste: kein Link zum Schreiben.', 'On the do-not-contact list: no link to write.')) + '">' + h(x.from_email) + '</span>';
  BE.sndLoad();
  var how = mailHow(), url = BE.mailUrl(x, mailDefaultText(x, BE.senderDefault()));
  return '<a class="mailopen" data-id="' + x.id + '" href="' + h(url) + '"' + (how === 'gmail' ? ' target="_blank"' : '') + ' rel="noopener noreferrer" title="' + h(mailLabel() + ' – ' + L('mit einem Entwurf; gesendet wird erst, wenn Sie dort auf Senden drücken', 'with a draft; nothing is sent until you press send there')) + '">' + h(x.from_email) + '</a>';
};
BE.mailMark = function (x) {
  if (!x.mail_opened_at) return '';
  return '<div class="small muted" data-mailmark="' + x.id + '">' + (x.mail_opened_how === 'mailto' ? L('E-Mail-Programm geöffnet am ', 'Mail program opened on ') : L('Gmail geöffnet am ', 'Gmail opened on ')) + h(RM.fmtDT(x.mail_opened_at)) + '</div>';
};
var mailDone = function (x, s) {
  var how = mailHow();
  BE.api('POST', '/api/applications/' + x.id + '/mail-opened', { sender_id: s ? s.id : 0, how: how }).then(function (r) { x.mail_opened_at = r.mail_opened_at; x.mail_opened_how = how; RM.render(); }).catch(function () {});
};
var mailGo = function (url) { if (mailHow() === 'mailto') window.location.href = url; else window.open(url, '_blank', 'noopener,noreferrer'); };
// one sender (or none): the link works as it is; several: a small panel to pick who writes, like WhatsApp
document.addEventListener('click', function (e) {
  var a = e.target && e.target.closest ? e.target.closest('a.mailopen') : null; if (!a) return;
  var x = (BE.apps || []).filter(function (q) { return q.id === +a.dataset.id; })[0]; if (!x) return;
  if ((BE.senders || []).length > 1) { e.preventDefault(); var s = BE.senderDefault(); BE.mailOpen = { id: x.id, sender: s ? s.id : 0 }; RM.render(); var f = document.querySelector('[data-mail="' + x.id + '"] select'); if (f) f.focus(); return; }
  mailDone(x, BE.senderDefault());   // the browser follows the link itself
}, true);
BE.mailOpen = null;
BE.mailPanel = function (x) {
  var w = BE.mailOpen; if (!w || w.id !== x.id) return '';
  return '<tr class="confirmrow" data-mail="' + x.id + '"><td colspan="6"><div class="note" role="group" aria-label="' + h(mailLabel()) + '">' + BE.senderSelect('bMailSender', x.id, w.sender) +
    '<div class="row" style="margin-top:6px">' + U.btn(mailLabel(), 'bMailGo', { id: x.id }, 'sm pri') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bMailNo', { id: x.id }, 'sm ghost') + '</div></div></td></tr>';
};
RM.CHG.bMailSender = function (el) { if (BE.mailOpen) BE.mailOpen.sender = +el.value; };
RM.ACT.bMailGo = function (el) {
  var w = BE.mailOpen, x = (BE.apps || []).filter(function (q) { return q.id === +el.dataset.id; })[0]; if (!w || !x) return;
  var s = BE.senderById(w.sender); mailGo(BE.mailUrl(x, mailDefaultText(x, s))); BE.mailOpen = null; mailDone(x, s); RM.render();
};
RM.ACT.bMailNo = function (el) { BE.mailOpen = null; RM.render(); var b = document.querySelector('#applications a.mailopen[data-id="' + el.dataset.id + '"]'); if (b) b.focus(); };
/* ---------- INB-22 (fix 29): Smart Google search. One click by a person on one applicant: Claude searches the web and suggests points for
   the comment. Only the corrected name, profession and town go to Claude. Nothing is saved until "Save as comment"; the result never
   changes score, status or matching. Every text from the web is escaped; links only http(s), a new tab, no referrer. The button stays
   focusable when it cannot act (aria-disabled) so its tooltip says why; on the do-not-contact list it does nothing. */
BE.smart = null;   // {id, busy, res, err}: one panel at a time
var SMART_WHY = { dnc: ['Auf der Nicht-kontaktieren-Liste: keine Suche.', 'On the do-not-contact list: no search.'], ai_off: ['Nicht verfügbar: die KI ist ausgeschaltet (Einstellungen, KI).', 'Not available: the AI is switched off (Settings, AI).'],
  no_key: ['Nicht verfügbar: kein Claude-Schlüssel hinterlegt.', 'Not available: no Claude key stored.'], limit: ['Nicht verfügbar: das Monatslimit der KI ist erreicht.', "Not available: the AI's monthly limit is reached."] };
var SMART_ERR = { refused: ['Claude hat die Suche abgelehnt.', 'Claude declined the search.'], cut_off: ['Die Antwort wurde abgeschnitten.', 'The answer was cut off.'],
  incomplete: ['Die Suche wurde nicht fertig.', 'The search did not finish.'], unreadable: ['Die Antwort war nicht lesbar.', 'The answer could not be read.'],
  search_failed: ['Die Websuche ist fehlgeschlagen.', 'The web search failed.'], limit_reached: ['Das Monatslimit der KI ist erreicht.', "The AI's monthly limit is reached."],
  ai_off: SMART_WHY.ai_off, no_key: SMART_WHY.no_key };
var smartLabel = function () { return L('Smart-Google-Suche', 'Smart Google search'); };
BE.smartBtn = function (x) {
  var why = x.smart_why || '', busy = BE.smart && BE.smart.id === x.id && BE.smart.busy;
  var tip = smartLabel() + ': ' + L('Claude sucht im Web und schlägt einen Kommentar vor. Name, Beruf und Ort gehen an Claude, nicht E-Mail, Telefon oder Bewerbungstext. Etwa ', 'Claude searches the web and suggests a comment. The name, profession and town go to Claude, not the email, phone or application text. About ') +
    usd(x.smart_est_cents || 0, 2) + L(' je Klick. Gespeichert wird nichts ohne Ihren Klick.', ' per click. Nothing is saved without your click.') + (why ? ' ' + L(SMART_WHY[why][0], SMART_WHY[why][1]) : '');
  return '<button type="button" class="btn sm ghost smartbtn" data-a="bSmartGo" data-id="' + x.id + '" aria-label="' + h(smartLabel()) + '"' + (why || busy ? ' aria-disabled="true"' : '') + (busy ? ' aria-busy="true"' : '') +
    ' title="' + h(tip) + '"><span aria-hidden="true">✦</span> Smart</button>';
};
var smartFind = function (id) { return (BE.apps || []).concat(BE.appsAcc || []).filter(function (q) { return q.id === id; })[0]; };
var smartFocusBtn = function (id) { var b = document.querySelector('#app [data-a="bSmartGo"][data-id="' + id + '"]'); if (b) b.focus(); };
var safeUrl = function (u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; };
BE.smartPanel = function (x, cols) {
  var s = BE.smart; if (!s || s.id !== x.id) return '';
  var r = s.res, body = '';
  if (s.busy) body = '<p role="status" class="small">' + L('Claude sucht im Web …', 'Claude is searching the web …') + '</p>';
  else if (s.err) body = '<p role="status" class="note warn small">' + h(s.err) + '</p>';
  else if (r && r.status === 'ok') {
    var n = r.points.length, prof = r.points.filter(function (p) { return p.prof_seen; }).length, town = r.points.filter(function (p) { return p.town_seen; }).length;
    var neither = r.points.filter(function (p) { return !p.prof_seen && !p.town_seen; }).length;
    body = '<div class="note warn small" data-smart-match>' + '<b>' + L('Gleicher Name heißt nicht gleiche Person.', 'The same name does not mean the same person.') + '</b> ' +
      L('Dafür spricht: Beruf in ', 'For a match: profession in ') + prof + L(' von ', ' of ') + n + L(' Punkten, Ort in ', ' points, town in ') + town + '. ' +
      (neither ? L('Dagegen: ', 'Against: ') + neither + L(' Punkte nennen weder Beruf noch Ort.', ' points name neither profession nor town.') : '') +
      (r.note ? '<div>' + L('Claude: ', 'Claude: ') + h(r.note) + '</div>' : '') + '</div>' +
      '<ol class="smartpts">' + r.points.map(function (p, i) {
        var u = safeUrl(p.url);
        return '<li data-pt="' + i + '"><input type="text" class="smartpt" data-i="' + i + '" value="' + h(p.text) + '" aria-label="' + h(L('Punkt ', 'Point ') + (i + 1)) + '"> ' +
          U.tag(L('nicht bestätigt', 'not confirmed'), 'warn') + ' ' + (u ? '<a href="' + h(u) + '" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="small">' + h(p.title || L('Quelle', 'Source')) + '</a> ' : '') +
          '<button type="button" class="btn sm ghost" data-a="bSmartDel" data-i="' + i + '" aria-label="' + h(L('Punkt ' + (i + 1) + ' entfernen', 'Remove point ' + (i + 1))) + '">✕</button></li>';
      }).join('') + '</ol>';
  } else if (r) {
    body = '<p class="small"><b>' + L('Zu wenig Angaben', 'Not enough information') + '</b> – ' + (r.status === 'too_little' ? L('mit nur einem Namen findet die Suche vor allem Namensvettern; es wurde nichts gesucht und nichts berechnet.', 'with only a name the search finds mostly namesakes; nothing was searched or charged.') : L('nichts Passendes gefunden.', 'nothing fitting was found.')) + '</p>' +
      (r.ask && r.ask.length ? '<p class="small">' + L('Fragen Sie die Person zum Beispiel:', 'You could ask the person, for example:') + '</p><ul class="small">' + r.ask.map(function (q) { return '<li>' + h(q) + '</li>'; }).join('') + '</ul>' : '');
  }
  var cost = r && !s.busy && r.status !== 'too_little' ? '<p class="small muted" data-smart-cost>' + L('Kosten: ', 'Cost: ') + usd(r.cost_cents || 0) + ' · ' + (r.searches || 0) + L(' Suchen', ' searches') +
    (r.dropped ? ' · ' + r.dropped + L(' Punkte ohne passenden Link oder mit Themen, die nie gezeigt werden, weggelassen', ' points left out: no link from the search, or a topic that is never shown') : '') +
    (r.search_errors && r.search_errors.length ? ' · ' + L('Suchfehler: ', 'search errors: ') + h(r.search_errors.join(', ')) : '') + '</p>' : '';
  var can = r && r.status === 'ok' && r.points.length && !s.busy;
  return '<tr class="confirmrow" data-smart="' + x.id + '"><td colspan="' + (cols || 6) + '"><div class="note" role="group" aria-labelledby="smart-t-' + x.id + '"><b id="smart-t-' + x.id + '" tabindex="-1">' + h(smartLabel()) + ': ' + L('Vorschlag für den Kommentar', 'suggestion for the comment') + '</b>' +
    body + cost + '<div class="row" style="margin-top:6px">' + (can ? U.btn(L('Als Kommentar speichern', 'Save as comment'), 'bSmartSave', { id: x.id }, 'sm pri') + ' ' : '') + U.btn(can ? L('Verwerfen', 'Discard') : L('Schließen', 'Close'), 'bSmartNo', { id: x.id }, 'sm ghost') + '</div></div></td></tr>';
};
RM.ACT.bSmartGo = function (el) {
  if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return;   // the tooltip says why; a running search is not started twice
  var id = +el.dataset.id; if (BE.smart && BE.smart.busy) return;
  BE.smart = { id: id, busy: true }; RM.render();
  var t = document.getElementById('smart-t-' + id); if (t) t.focus();
  BE.api('POST', '/api/applications/' + id + '/smart-search', { lang: RM.S && RM.S.lang === 'en' ? 'en' : 'de' }).then(function (r) {
    if (!BE.smart || BE.smart.id !== id) return;
    var e = SMART_ERR[r.status], known = r.status === 'ok' || r.status === 'nothing' || r.status === 'too_little';
    BE.smart = { id: id, busy: false, res: r, err: known ? '' : e ? L(e[0], e[1]) : L('Keine verwertbare Antwort: ', 'No usable answer: ') + r.status };
    RM.render(); var f = document.querySelector('tr[data-smart="' + id + '"] input.smartpt') || document.getElementById('smart-t-' + id); if (f) f.focus();
  }).catch(function (e) { if (BE.smart && BE.smart.id === id) { BE.smart = { id: id, busy: false, err: e.message }; RM.render(); var t2 = document.getElementById('smart-t-' + id); if (t2) t2.focus(); } });
};
var smartReadInputs = function () {
  var s = BE.smart; if (!s || !s.res) return;
  document.querySelectorAll('tr[data-smart="' + s.id + '"] input.smartpt').forEach(function (inp) { var p = s.res.points[+inp.dataset.i]; if (p) p.text = inp.value; });
};
RM.ACT.bSmartDel = function (el) {
  var s = BE.smart; if (!s || !s.res) return; smartReadInputs();
  var i = +el.dataset.i; s.res.points.splice(i, 1); RM.render();
  var f = document.querySelector('tr[data-smart="' + s.id + '"] input.smartpt[data-i="' + Math.min(i, s.res.points.length - 1) + '"]') || document.getElementById('smart-t-' + s.id); if (f) f.focus();
};
RM.ACT.bSmartNo = function () { var s = BE.smart; BE.smart = null; RM.render(); if (s) smartFocusBtn(s.id); };
RM.ACT.bSmartSave = function (el) {
  var s = BE.smart; if (!s || !s.res || s.saving) return; smartReadInputs();
  var x = smartFind(s.id), pts = s.res.points.filter(function (p) { return String(p.text || '').trim(); });
  if (!pts.length) return RM.toast('warn', L('Keine Punkte übrig', 'No points left'));
  var block = L('Smart-Google-Suche, ', 'Smart Google search, ') + RM.fmtDT(new Date().toISOString()) + L(' (nicht bestätigt):', ' (not confirmed):') + '\n' + pts.map(function (p) { return '- ' + String(p.text).trim() + (safeUrl(p.url) ? ' (' + p.url + ')' : ''); }).join('\n');
  var old = x && x.comment ? String(x.comment).trim() : '';
  s.saving = true;
  BE.api('PUT', '/api/applications/' + s.id + '/comment', { comment: (old ? old + '\n\n' : '') + block, from_smart: true }).then(function (r) {
    BE.smart = null; if (x) { x.comment = r.comment; x.comment_at = r.comment_at; } RM.toast('ok', L('Als Kommentar gespeichert', 'Saved as comment')); RM.render(); smartFocusBtn(r.id);
  }).catch(function (e) { s.saving = false; RM.toast('bad', e.message); });
};
// the comment on an application: shown in the row, edited in a small form; saved only by the Save click
BE.cmtEdit = null;
BE.cmtLine = function (x) {
  return (x.comment ? '<div class="small appcmt" data-cmt="' + x.id + '"><b>' + L('Kommentar: ', 'Comment: ') + '</b><span class="cmttext">' + h(x.comment) + '</span></div>' : '') +
    '<button type="button" class="btn sm ghost" data-a="bCmtEdit" data-id="' + x.id + '" title="' + h(L('Einen eigenen Kommentar schreiben oder ändern. Er bleibt bei der Bewerbung, auch nach der Übernahme.', 'Write or change a comment of your own. It stays with the application, also after the accept.')) + '">' + (x.comment ? L('Kommentar ändern', 'Edit comment') : L('Kommentar', 'Comment')) + '</button>';
};
BE.cmtPanel = function (x, cols) {
  if (BE.cmtEdit !== x.id) return '';
  return '<tr class="confirmrow" data-cmt-edit="' + x.id + '"><td colspan="' + (cols || 6) + '"><label for="cmt-' + x.id + '" class="small"><b>' + L('Kommentar', 'Comment') + '</b></label><textarea id="cmt-' + x.id + '" rows="4" style="width:100%" maxlength="4000">' + h(x.comment || '') + '</textarea>' +
    '<div class="row">' + U.btn(L('Speichern', 'Save'), 'bCmtSave', { id: x.id }, 'sm pri') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bCmtNo', { id: x.id }, 'sm ghost') + '</div></td></tr>';
};
RM.ACT.bCmtEdit = function (el) { BE.cmtEdit = +el.dataset.id; RM.render(); var t = document.getElementById('cmt-' + el.dataset.id); if (t) t.focus(); };
RM.ACT.bCmtNo = function (el) { var id = BE.cmtEdit; BE.cmtEdit = null; RM.render(); var b = document.querySelector('#app [data-a="bCmtEdit"][data-id="' + (id != null ? id : el.dataset.id) + '"]'); if (b) b.focus(); };
RM.ACT.bCmtSave = function (el) {
  var id = +el.dataset.id, t = document.getElementById('cmt-' + id), x = smartFind(id);
  BE.api('PUT', '/api/applications/' + id + '/comment', { comment: t ? t.value : '' }).then(function (r) {
    BE.cmtEdit = null; if (x) { x.comment = r.comment; x.comment_at = r.comment_at; } RM.toast('ok', L('Kommentar gespeichert', 'Comment saved')); RM.render();
    var b = document.querySelector('#app [data-a="bCmtEdit"][data-id="' + id + '"]'); if (b) b.focus();
  }).catch(function (e) { RM.toast('bad', e.message); });
};
/* ---------- fix 36: one warning mark beside the name instead of the "Fehlt:" tag. It names everything critical that is missing: the items
   the backend lists (stored in German, translated only here; an unknown item shows as it is), no contact at all, no name. Inline SVG
   (a triangle with "!", so not by colour alone), focusable, the tooltip on hover and keyboard focus, the full text as aria-label. */
var MISS_EN = { Lebenslauf: 'CV', Approbation: 'medical licence', Zeugnisse: 'certificates', Kontakt: 'contact (no email and no phone)', Name: 'name' };
var MISS_DE = { Kontakt: 'Kontakt (keine E-Mail und kein Telefon)' };
BE.missItems = function (x) {
  var m = (x.missing || []).slice();
  if (!String(x.from_email || '').trim() && !String(x.from_mobile || '').trim() && m.indexOf('Kontakt') < 0) m.unshift('Kontakt');
  if (!String(x.from_name || '').trim()) m.unshift('Name');
  return m.map(function (k) { return RM.S.lang === 'en' ? (MISS_EN[k] || k) : (MISS_DE[k] || k); });
};
BE.missMark = function (x) {
  var m = BE.missItems(x); if (!m.length) return '';
  var t = L('Es fehlt: ', 'Missing: ') + m.join(', ');
  return '<span class="missmark" tabindex="0" role="img" aria-label="' + h(t) + '" data-tip="' + h(t) + '"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
    '<path d="M8 1.5 15 14.5H1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 6v4.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="12.3" r="1" fill="currentColor"/></svg></span>';
};
BE.appsCard = function () {
  appsLoad(); var every = BE.apps || []; if (BE.apps) afMigrate();
  // INB-25: those decided in recruiting.ki (and not put back by hand) have their own list below; counts and filters are the open list's
  var all = every.filter(function (x) { return !x.rki_decided; }), decd = BE.appsSorted(every.filter(function (x) { return x.rki_decided; }));
  var list = BE.appsSorted(all.filter(function (x) { return (afPass(x, 'src') && afPass(x, 'st')) || BE.appPinned(x); })), hidden = all.length - list.length;
  var rowOf = function (x, inDec) {
    var e = x.extracted || {}, rej = BE.rkiRejected(x) ? L('Bereits in recruiting.ki abgelehnt', 'Already rejected in recruiting.ki') : '';
    var det = [['specialty', e.specialty], ['town', e.town], ['languages', e.languages]].filter(function (d) { return d[1] || (x.fixed && x.fixed[d[0]]); });
    return '<tr data-app="' + x.id + '"><td><b>' + BE.googleName(x.from_name, x.prof, (x.extracted || {}).town, x.from_email || L('(ohne Namen)', '(no name)')) + '</b>' + fixMark(x, 'name') + ' ' + BE.missMark(x) +
      ' <button class="btn sm ghost pencil" data-a="bAppEdit" data-id="' + x.id + '" aria-label="' + h(L('Angaben korrigieren', 'Correct the details')) + '">✎</button>' + BE.gBtn(x) + ' ' + BE.smartBtn(x) +
      '<div class="small muted contactline">' + BE.contactLine(x) + (x.wa_number ? ' ' + iconBtn('wa', L('In WhatsApp öffnen', 'Open in WhatsApp'), 'bAppWa', { id: x.id }, L('öffnet WhatsApp mit einem Textvorschlag; gesendet wird erst, wenn Sie dort auf Senden drücken', 'opens WhatsApp with a suggested text; nothing is sent until you press send there')) : '') + '</div>' + BE.mailMark(x) + (x.rki_back_at && BE.rkiDecType(x) ? '<div class="small rkiback" data-back="' + x.id + '">' + h(L('Von Hand in die offene Liste geholt; ', 'Put back into the open list by hand; ') + BE.rkiInfo(x)) + ' ' +
        '<button type="button" class="btn sm ghost" data-a="bRkiBackUndo" data-id="' + x.id + '" title="' + h(L('Zeigt die Person wieder in der Liste „In recruiting.ki entschieden“. Es wird nichts entschieden oder gesendet.', 'Shows the person in the list "Decided in recruiting.ki" again. Nothing is decided or sent.')) + '">' + L('Rückgängig', 'Undo') + '</button></div>' : '') +
      (BE.appPinned(x) && !(afPass(x, 'src') && afPass(x, 'st')) ? '<div class="small">' + U.tag(L('Offen, darum trotz Filter sichtbar', 'Open, so shown despite the filter'), 'warn') + '</div>' : '') + '</td>' +
      '<td class="csrc" data-l="' + h(L('Quelle', 'Source')) + '">' + srcCell(x) + '</td><td class="cst" data-l="' + h(L('Status', 'Status')) + '">' + stBtn(x) + '</td>' +
      '<td class="crecv small muted" data-l="' + h(L('Eingang', 'Received')) + '">' + h(x.created_at ? RM.fmtDT(x.created_at) : '') + '</td>' +
      '<td class="cdet">' + U.tag(L(KIND[x.kind][0], KIND[x.kind][1]), x.kind === 'agency_or_spam' ? 'bad' : 'info') + (x.prof || (x.fixed && x.fixed.prof) ? ' ' + U.tag(profName(x.prof), '') + fixMark(x, 'prof') : '') + (x.ai ? ' ' + U.tag(L('KI gelesen', 'read by AI'), 'info') : '') +
      '<div class="small">' + det.map(function (d) { return h(d[1] || '–') + fixMark(x, d[0]); }).join(' · ') + '</div>' + (x.role_reason ? '<div class="small muted">' + L('Passende Stelle: ', 'Fitting role: ') + h(x.role_reason) + '</div>' : '') +
      '<div class="small muted">' + h((x.text || '').slice(0, 160)) + '</div>' + BE.cmtLine(x) + '</td>' +
      '<td>' + (x.kind === 'application' || x.kind === 'inquiry' ? profPick(x) + iconBtn('accept', L('Übernehmen + Dank vorbereiten', 'Accept + draft thanks'), 'bAppAccept', { id: x.id }, L('legt die Person an und bereitet einen Dank als Entwurf vor; nichts wird gesendet', 'creates the candidate and drafts a thank-you; nothing is sent')) : '') +
        iconBtn('notsuit', L('Passt nicht', 'Not suitable'), 'bAppDismiss', { id: x.id, r: 'not_suitable' }, L('nichts wird gesendet; kann zurückgeholt werden', 'nothing is sent; can be put back'), rej) +
        iconBtn('spam', L('Spam', 'Spam'), 'bAppDismiss', { id: x.id, r: 'spam' }, L('nichts wird gesendet; kann zurückgeholt werden', 'nothing is sent; can be put back'), rej) +
        (inDec ? '<div><button type="button" class="btn sm ghost" data-a="bRkiBack" data-id="' + x.id + '" title="' + h(L('Zeigt die Person wieder in der offenen Liste, auch wenn recruiting.ki eine Entscheidung zeigt. Hier und dort wird nichts entschieden oder geändert; rückgängig machbar.', 'Shows the person in the open list again, although recruiting.ki shows a decision. Nothing is decided or changed, here or there; can be undone.')) + '">' + ICON.back + ' ' + L('Zurück in die offene Liste', 'Back to the open list') + '</button></div>' : '') + '</td></tr>' +
        BE.waPanel(x) + BE.mailPanel(x) + BE.smartPanel(x, 6) + BE.cmtPanel(x, 6) + (BE.appConfirm === x.id ? '<tr class="confirmrow" data-confirm="' + x.id + '"><td colspan="6"><div class="note warn" role="alertdialog" aria-labelledby="ac-t-' + x.id + '"><b id="ac-t-' + x.id + '">' + L('Bereits in recruiting.ki abgelehnt. Trotzdem übernehmen?', 'Already rejected in recruiting.ki. Accept anyway?') + '</b> ' +
          L('Unsere Entscheidung bleibt unsere; recruiting.ki wird nicht geändert.', 'Our decision is our own; recruiting.ki is not changed.') + '<div style="margin-top:6px">' + U.btn(L('Ja, übernehmen', 'Yes, accept'), 'bAppAcceptSure', { id: x.id }, 'sm pri') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bAppAcceptNo', { id: x.id }, 'sm ghost') + '</div></div></td></tr>' : '') + (BE.appEdit === x.id ? fixForm(x) : '');
  };
  var rows = list.map(function (x) { return rowOf(x, false); }).join('');
  return viewSwitch() + '<div class="card" id="applications"><h2>' + L('Bewerbungen ohne Aufforderung', 'Unsolicited applications') + ' (' + list.length + (hidden ? ' ' + L('von', 'of') + ' ' + all.length : '') + ')</h2>' +
    '<p class="small muted">' + L('Das Modell liest die Nachricht und macht einen Vorschlag. Nichts wird angelegt oder gesendet, bis Sie entscheiden. Das Modell sieht keinen Namen und keine Kontaktdaten.', 'The model reads the message and proposes. Nothing is created or sent until you decide. The model sees no name and no contact data.') +
      ' ' + L('Nur die Smart-Google-Suche schickt nach Ihrem Klick Name, Beruf und Ort an Claude.', 'Only the Smart Google search sends the name, profession and town to Claude, after your click.') + '</p>' +
    (BE.rki && BE.rki.connected ? (function (k) {
      var when = k.last_sync ? RM.fmtDT(k.last_sync) : L('noch nie', 'never');
      return k.last_error
        ? '<div class="note warn small" id="rki-line" role="status">' + U.tag(L('recruiting.ki nicht erreichbar', 'recruiting.ki cannot be reached'), 'bad') + ' ' +
          L('Angezeigt werden die gespeicherten Bewerbungen aus unserer Datenbank. Zuletzt erfolgreich gelesen: ', 'Showing the applications saved in our own database. Last successful read: ') + h(when) +
          '. <span class="muted">' + h(k.last_error) + '</span> ' + U.btn(L('Erneut versuchen', 'Try again'), 'bRkiSync', {}, 'sm ghost') + '</div>'
        : '<p class="small" id="rki-line">recruiting.ki: ' + U.tag(L('verbunden', 'connected'), 'ok') + ' · ' + L('zuletzt erfolgreich gelesen: ', 'last successful read: ') + h(when) + ' ' + U.btn(L('Jetzt lesen', 'Read now'), 'bRkiSync', {}, 'sm ghost') + '</p>';
    })(BE.rki) : '') +
    (all.length ? afBar(all, hidden) : '') +
    (rows ? '<table class="apptab" id="apps-open"><caption class="sr">' + L('Neue Bewerbungen; die Spaltenköpfe sortieren', 'New applications; the column headers sort') + '</caption><thead><tr>' + thSort('name', L('Name', 'Name')) + thSort('src', L('Quelle', 'Source')) + thSort('st', L('Status', 'Status')) + thSort('recv', L('Eingang', 'Received')) +
      '<th scope="col" class="cdet">' + L('Angaben', 'Details') + '</th><th scope="col">' + L('Entscheidung', 'Decision') + '</th></tr></thead><tbody>' + rows + '</tbody></table>'
      : all.length ? '<p class="small muted" id="app-allhidden">' + L('Alle Bewerbungen sind durch den Filter ausgeblendet.', 'All applications are hidden by the filter.') + '</p>' : '<p class="small muted">' + L('Keine neuen Bewerbungen.', 'No new applications.') + '</p>') +
    rkiDecCard(decd, rowOf) + goneCard() + BE.accCard() +
    '<details style="margin-top:8px" id="ba-paste"><summary title="' + h(L('Für Bewerbungen per E-Mail, WhatsApp, Post oder Website: Text einfügen, die App liest die Angaben heraus. Es wird nichts gesendet.', 'For applications by email, WhatsApp, post or website: paste the text and the app reads out the details. Nothing is sent.')) + '">' + L('Bewerbung von Hand eintragen', 'Add an application by hand') + '</summary><div class="row"><input id="ba-email" aria-label="' + h(L('E-Mail des Absenders', 'Sender email')) + '" placeholder="' + h(L('E-Mail des Absenders', 'Sender email')) + '"><select id="ba-ch" aria-label="' + h(L('Kanal', 'Channel')) + '"><option value="email">email</option><option value="whatsapp">whatsapp</option><option value="web">web</option><option value="post">post</option></select></div>' +
    '<textarea id="ba-text" aria-label="' + h(L('Text der Bewerbung', 'Text of the application')) + '" rows="5" style="width:100%" placeholder="' + h(L('Text der Bewerbung', 'Text of the application')) + '"></textarea><button class="btn sm" data-a="bAppAdd">' + L('Lesen lassen', 'Have it read') + '</button></details></div>';
};
var rp0 = RM.V.replies;
RM.V.replies = function () { var out = rp0.apply(this, arguments); return BE.token && BE.data ? BE.appsCard() + out : out; };
var appsRefresh = function (p, msg) { return p.then(function (r) { if (msg) RM.toast(r && r.ok === false ? 'bad' : 'ok', typeof msg === 'function' ? msg(r) : msg); BE.apps = null; BE.appsGone = null; BE.appsAcc = null; return BE.sync(true); }).catch(function (e) { RM.toast('bad', e.message); }); };
RM.ACT.bAppAdd = function () {
  var t = val('ba-text'); if (!t) return RM.toast('warn', L('Bitte Text einfügen', 'Please paste the text'));
  appsRefresh(BE.api('POST', '/api/applications/inbound', { text: t, from_email: val('ba-email'), channel: val('ba-ch') || 'email' }), function (r) { return r.state === 'suppressed' ? L('Auf der Liste "nicht kontaktieren": nichts gespeichert', 'On the do-not-contact list: nothing stored') : r.state === 'linked' ? L('Bekannte Person: der Text wurde ihrem Verlauf zugefügt', 'Known person: added to their history') : L('Gelesen: ', 'Read: ') + L(KIND[r.kind][0], KIND[r.kind][1]); });
};
RM.ACT.bAppView = function (el) { BE.appView = el.dataset.v === 'both' ? 'both' : 'fixed'; localStorage.setItem('praxis.appView', BE.appView); RM.render(); };
RM.ACT.bAppEdit = function (el) { var id = +el.dataset.id; BE.appEdit = BE.appEdit === id ? null : id; BE.fixDraft = null; RM.render(); var f = document.getElementById('bf-name-' + id); if (f) f.focus(); };
// Cancel and Esc close the form the same way: nothing saved, typing dropped, the focus back on this applicant's pencil (INB-10)
var fixClose = function (id) {
  BE.appEdit = null; BE.fixDraft = null; RM.render();
  var p = document.querySelector('#applications [data-a="bAppEdit"][data-id="' + id + '"]'); if (p) p.focus();
};
RM.ACT.bAppFixCancel = function (el) { if (BE.fixSaving) return; fixClose(+el.dataset.id || BE.appEdit); };
var appFix = function (id, body) {
  BE.fixSaving = id;                                                                                               // Esc and Cancel wait while a save runs
  return BE.api('PUT', '/api/applications/' + id + '/fix', body).finally(function () { BE.fixSaving = null; }).then(function (r) {
    RM.toast(r.state === 'linked' ? 'warn' : 'ok', r.state === 'linked' ? L('Bekannte Person: die Nachricht wurde ihrem Verlauf zugefügt', 'Known person: the message was added to their history') : L('Gespeichert. Das Original bleibt erhalten.', 'Saved. The original is kept.'));
    BE.appEdit = r.state === 'new' ? id : null; BE.apps = null; return BE.sync(true).then(function () { return true; });
  }).catch(function (e) { RM.toast('bad', e.message); return false; });                                     // a refused edit keeps the form and what was typed
};
RM.ACT.bAppFixSave = function (el) {
  var id = +el.dataset.id, x = (BE.apps || []).filter(function (a) { return a.id === id; })[0]; if (!x) return;
  var body = {};
  FIXF.forEach(function (d) { var e = document.getElementById('bf-' + d[0] + '-' + id); if (e && e.value.trim() !== fixVal(x, d[1])) body[d[0]] = e.value.trim(); });
  if (!Object.keys(body).length) { BE.appEdit = null; RM.render(); return; }
  appFix(id, body).then(function (ok) { if (ok && BE.appEdit === id) { BE.appEdit = null; BE.fixDraft = null; RM.render(); } });
};
// a reset re-renders the form: keep what was typed in the other fields (the reset field shows its original)
var fixKeep = function (id, except) { var d = {}; FIXF.forEach(function (x) { var e = document.getElementById('bf-' + x[0] + '-' + id); if (e && x[0] !== except) d[x[0]] = e.value; }); return d; };
RM.ACT.bAppFixReset = function (el) { var id = +el.dataset.id; BE.fixDraft = fixKeep(id, el.dataset.f); appFix(id, { reset: [el.dataset.f] }); };
RM.ACT.bRkiSync = function () {
  appsRefresh(BE.api('POST', '/api/recruitingki/sync', {}), function (r) { return r.ok ? L('recruiting.ki gelesen: ', 'recruiting.ki read: ') + r.imported + L(' neu', ' new') : L('recruiting.ki konnte nicht gelesen werden: ', 'recruiting.ki could not be read: ') + r.error; });
};
RM.ACT.bAppAccept = function (el) {
  var id = +el.dataset.id, sel = document.getElementById('ba-prof-' + id), body = {};
  if (sel) { if (!sel.value) return RM.toast('warn', L('Bitte zuerst den Beruf wählen', 'Please choose the profession first')); body.prof = sel.value; }
  var x = (BE.apps || []).filter(function (a) { return a.id === id; })[0];
  if (x && BE.rkiRejected(x) && !el.dataset.sure) {                                                               // ask in the page first (INB-13)
    BE.appConfirm = id; BE.acceptProf[id] = body.prof; RM.render();
    var y = document.querySelector('[data-a="bAppAcceptSure"][data-id="' + id + '"]'); if (y) y.focus(); return;
  }
  if (el.dataset.sure && BE.acceptProf[id]) body.prof = BE.acceptProf[id];
  BE.appConfirm = null;
  appsRefresh(BE.api('POST', '/api/applications/' + el.dataset.id + '/accept', body), L('Übernommen. Der Dank liegt als Entwurf bereit (Entscheidungen).', 'Accepted. The thank-you waits as a draft (Decisions).'));
};
RM.ACT.bAppAcceptSure = function (el) { RM.ACT.bAppAccept({ dataset: { id: el.dataset.id, sure: '1' } }); };
RM.ACT.bAppAcceptNo = function (el) { var id = el.dataset.id; BE.appConfirm = null; RM.render(); var b = document.querySelector('#applications [data-a="bAppAccept"][data-id="' + id + '"]'); if (b) b.focus(); };
RM.ACT.bAppDismiss = function (el) { appsRefresh(BE.api('POST', '/api/applications/' + el.dataset.id + '/dismiss', { reason: el.dataset.r }), el.dataset.r === 'spam' ? L('Als Spam abgelegt. Unter „Abgelehnt“ zurückholbar.', 'Marked as spam. Can be put back under "Dismissed".') : L('Abgelehnt, es wird nichts gesendet. Unter „Abgelehnt“ zurückholbar.', 'Dismissed, nothing is sent. Can be put back under "Dismissed".')); };
/* WhatsApp from an application (spec INB-11): the server says which number may get a button (mobile, corrected contact, not on the
   do-not-contact list). The text is short: greeting, thanks, who writes (only if the practice name is set), WhatsApp or email.
   No health questions, no details of the application. The click is audited as "WhatsApp opened"; nothing is sent by the app. */
BE.waText = function (x, practice, sig) {
  var en = x.lang === 'en', n = (x.from_name || '').trim();
  return (en ? 'Hello' + (n ? ' ' + n : '') + ', thank you for your application!' + (practice ? ' This is ' + practice + '.' : '') + ' Is WhatsApp fine for you, or would you prefer email?'
    : 'Hallo' + (n ? ' ' + n : '') + ', vielen Dank für Ihre Bewerbung!' + (practice ? ' Hier schreibt Ihnen ' + practice + '.' : '') + ' Ist WhatsApp für Sie in Ordnung, oder schreiben wir Ihnen lieber per E-Mail?') +
    (sig ? '\n\n' + sig : '');
};
/* WhatsApp (INB-11) with the sender (SET-20): one entry, one click as before; several entries, a small panel in the page to pick the
   entry, check or edit the text, then open WhatsApp. Switching the entry keeps the person's own edits: only the old name and signature
   are swapped for the new ones. */
BE.waOpen = null; // {id, sender, text, gen}
var waOpenWith = function (x, s, text) {
  window.open(RM.waLink(x.wa_number, text), '_blank', 'noopener,noreferrer');
  BE.api('POST', '/api/applications/' + x.id + '/whatsapp-opened', { sender_id: s ? s.id : 0 }).catch(function () {});
};
RM.ACT.bAppWa = function (el) {
  var x = (BE.apps || []).filter(function (a) { return a.id === +el.dataset.id; })[0]; if (!x || !x.wa_number) return;
  var list = BE.senders || [], s = BE.senderDefault();
  if (list.length <= 1) return waOpenWith(x, s, BE.waText(x, s ? s.effective_name : ((BE.practice || {}).name || '').trim(), s ? s.signature : ''));
  var t = BE.waText(x, s ? s.effective_name : '', s ? s.signature : '');
  BE.waOpen = { id: x.id, sender: s ? s.id : 0, text: t, gen: t }; RM.render();
  var ta = document.getElementById('wa-text-' + x.id); if (ta) ta.focus();
};
BE.waPanel = function (x) {
  var w = BE.waOpen; if (!w || w.id !== x.id) return '';
  return '<tr class="confirmrow" data-wa="' + x.id + '"><td colspan="6"><div class="note" role="group" aria-label="' + h(L('WhatsApp-Nachricht', 'WhatsApp message')) + '">' +
    BE.senderSelect('bWaSender', x.id, w.sender) + '<textarea id="wa-text-' + x.id + '" data-c="bWaText" data-id="' + x.id + '" rows="5" style="width:100%;margin-top:6px">' + h(w.text) + '</textarea>' +
    '<div class="row" style="margin-top:6px">' + U.btn(L('In WhatsApp öffnen', 'Open in WhatsApp'), 'bWaGo', { id: x.id }, 'sm pri') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bWaNo', { id: x.id }, 'sm ghost') + '</div></div></td></tr>';
};
var swapSender = function (text, from, to) {          // keep the person's edits: replace the old name and signature, nothing else
  if (from.name && to.name && from.name !== to.name) text = text.split(from.name).join(to.name);
  if (from.sig && text.indexOf(from.sig) >= 0) return text.split(from.sig).join(to.sig || '').replace(/\n+$/, '');
  return to.sig ? text.replace(/\s+$/, '') + '\n\n' + to.sig : text;
};
RM.CHG.bWaText = function (el) { if (BE.waOpen) BE.waOpen.text = el.value; };
RM.CHG.bWaSender = function (el) {
  var w = BE.waOpen; if (!w) return;
  var ta = document.getElementById('wa-text-' + w.id); if (ta) w.text = ta.value;
  var a = BE.senderById(w.sender), b = BE.senderById(+el.value), x = (BE.apps || []).filter(function (q) { return q.id === w.id; })[0];
  var nt = BE.waText(x, b ? b.effective_name : '', b ? b.signature : '');
  w.text = w.text === w.gen ? nt : swapSender(w.text, { name: a ? a.effective_name : '', sig: a ? a.signature : '' }, { name: b ? b.effective_name : '', sig: b ? b.signature : '' });
  w.gen = nt; w.sender = +el.value; RM.render();
};
RM.ACT.bWaGo = function (el) {
  var w = BE.waOpen, x = (BE.apps || []).filter(function (q) { return q.id === +el.dataset.id; })[0]; if (!w || !x) return;
  var ta = document.getElementById('wa-text-' + w.id); if (ta) w.text = ta.value;
  waOpenWith(x, BE.senderById(w.sender), w.text); BE.waOpen = null; RM.render();
};
RM.ACT.bWaNo = function (el) { BE.waOpen = null; RM.render(); var b = document.querySelector('#applications [data-a="bAppWa"][data-id="' + el.dataset.id + '"]'); if (b) b.focus(); };
/* ---------- senders (SET-20): the list, a picker, and the preview of a draft */
BE.senders = null;
BE.sndLoad = function (force) {
  if (!BE.token || (BE.senders && !force) || BE.sndLoading) return; BE.sndLoading = true;
  BE.api('GET', '/api/senders').then(function (l) { BE.senders = l; BE.sndLoading = false; RM.render(); }).catch(function () { BE.sndLoading = false; BE.senders = []; });
};
BE.senderDefault = function () { return (BE.senders || []).filter(function (s) { return s.is_default === 1; })[0] || null; };
BE.senderById = function (id) { return (BE.senders || []).filter(function (s) { return s.id === id; })[0] || null; };
BE.senderLabel = function (s) { return (s.effective_name || L('(ohne Namen)', '(no name)')) + (s.is_default === 1 ? L(' – Standard', ' – default') : ''); };
BE.senderSelect = function (act, id, cur) {
  BE.sndLoad(); var list = BE.senders || [];
  return '<label class="small sndpick">' + L('Senden als ', 'Send as ') + '<select data-c="' + act + '" data-id="' + id + '" style="width:auto">' +
    list.map(function (s) { return '<option value="' + s.id + '"' + (s.id === cur ? ' selected' : '') + '>' + h(BE.senderLabel(s)) + '</option>'; }).join('') + '</select></label>';
};
var fillSnd = function (body, name, sig) {
  var t = String(body || '');
  if (name) t = t.replace(/\{\{\s*clinic\s*\}\}/g, function () { return name; });
  if (sig) t = t.replace(/\{\{\s*signature\s*\}\}/g, function () { return sig; });
  return t;
};
var hasSndTok = function (t) { return /\{\{\s*(clinic|signature)\s*\}\}/.test(String(t || '')); };
// below a draft: the picker and what goes out; k 'm' message, 't' follow-up task
BE.senderBox = function (k, o) {
  BE.sndLoad();
  var key = (k === 't' ? 't' : 'm') + o.id, body = BE.drafts[key] != null ? BE.drafts[key] : (k === 't' ? o.draft : o.body);
  var d = BE.senderDefault(), cur = o.sender_id || (d ? d.id : 0);
  var name = o.sender_name != null ? o.sender_name : d ? d.effective_name : '', sig = o.sender_signature != null ? o.sender_signature : d ? d.signature : '';
  return '<div class="sndbox" data-snd="' + key + '">' + BE.senderSelect('bSender', k + o.id, cur) + BE.sndPreview(body, name, sig) + '</div>';
};
BE.sndPreview = function (body, name, sig) {
  if (!hasSndTok(body)) return '<div class="small muted sndprev">' + L('Der Text hat keine Platzhalter {{clinic}} oder {{signature}}: er geht so hinaus, wie er dasteht. Die Auswahl wird mit der Nachricht gespeichert.',
    'The text has no {{clinic}} or {{signature}} placeholder: it goes out as it stands. The choice is stored with the message.') + '</div>';
  var t = fillSnd(body, name, sig), open = /\{\{[^}]*\}\}/.test(t);
  return '<div class="small sndprev"><b>' + L('So geht es hinaus:', 'What goes out:') + '</b><pre class="sndtext">' + h(t) + '</pre>' +
    (open ? U.tag(L('Ein Platzhalter bleibt offen (Name oder Signatur leer): so wird nicht gesendet.', 'A placeholder stays open (name or signature empty): this is not sent.'), 'warn') : '') + '</div>';
};
RM.CHG.bSender = function (el) {
  var k = el.dataset.id.charAt(0), id = el.dataset.id.slice(1), D = BE.data;
  var o = (k === 't' ? D.tasks : D.msgs).filter(function (x) { return String(x.id) === id; })[0];
  BE.api('PUT', '/api/' + (k === 't' ? 'tasks' : 'messages') + '/' + id + '/sender', { sender_id: +el.value }).then(function (s) {
    if (o) { o.sender_id = s.id; o.sender_name = s.name; o.sender_signature = s.signature; }
    RM.render(); RM.toast('ok', L('Senden als: ', 'Send as: ') + (s.name || '–'));
  }).catch(function (e) { RM.toast('bad', e.message); });
};
document.addEventListener('input', function (e) {   // the preview follows the typing at once
  var ta = e.target; if (!ta || ta.dataset == null || ta.dataset.c !== 'bdraft') return;
  var box = ta.parentNode && ta.parentNode.querySelector('.sndbox'); if (!box) return;
  var key = (ta.dataset.id.charAt(0) === 't' ? '' : 'm') + ta.dataset.id; BE.drafts[key] = ta.value;
  var k = key.charAt(0), id = key.slice(1), D = BE.data, o = (k === 't' ? D.tasks : D.msgs).filter(function (x) { return String(x.id) === id; })[0] || {}, d = BE.senderDefault();
  var pv = box.querySelector('.sndprev'); if (!pv) return;
  var tmp = document.createElement('div'); tmp.innerHTML = BE.sndPreview(ta.value, o.sender_name != null ? o.sender_name : d ? d.effective_name : '', o.sender_signature != null ? o.sender_signature : d ? d.signature : '');
  pv.replaceWith(tmp.firstChild);
});
RM.ACT.bAppRestore = function (el) { appsRefresh(BE.api('POST', '/api/applications/' + el.dataset.id + '/restore', {}), L('Zurückgeholt: wieder unter den offenen Bewerbungen.', 'Put back: undecided again.')); };
RM.ACT.bGoneToggle = function (el, ev) { if (ev) ev.preventDefault(); BE.appsGoneOpen = !BE.appsGoneOpen; RM.render(); };


/* ---------- recruiting.ki connection (Settings page, its own tab #/settings/set-rki, spec SET-16): key, test, webhook, interval. Owner changes, everyone sees the status. */
BE.rkiSet = null;
var rkiLoad = function () {
  if (!BE.token || BE.rkiSet || BE.rkiLoading) return; BE.rkiLoading = true;
  BE.api('GET', '/api/recruitingki').then(function (k) { BE.rkiSet = k; BE.rki = k; BE.rkiLoading = false; RM.render(); }).catch(function () { BE.rkiLoading = false; BE.rkiSet = {}; });
};
BE.rkiCard = function () {
  rkiLoad(); var k = BE.rkiSet || {}, own = BE.data && BE.data.state.user.role === 'owner';
  var dis = own ? '' : ' disabled title="' + h(L('Nur der Inhaber', 'Owner only')) + '"';
  var ob = function (label, act, cls) { return '<button class="btn sm ' + (cls || '') + '" data-a="' + act + '"' + dis + '>' + label + '</button>'; };
  var hook = k.webhook_status ? U.tag(k.webhook_status === 'verified' ? L('Webhook aktiv', 'Webhook active') : L('Webhook: ', 'Webhook: ') + k.webhook_status, k.webhook_status === 'verified' ? 'ok' : 'warn') : U.tag(L('kein Webhook (Abruf alle ', 'no webhook (read every ') + (k.sync_minutes == null ? 15 : k.sync_minutes) + ' min)', '');
  var status = !BE.rkiSet ? '<span class="muted">…</span>' : k.connected
    ? U.tag(k.last_error ? L('Fehler beim Lesen', 'Could not be read') : L('verbunden', 'connected'), k.last_error ? 'bad' : 'ok') + ' ' + L('Schlüssel ', 'Key ') + '<code>' + h(k.key_hint || '') + '</code> · ' + L('zuletzt gelesen: ', 'last read: ') + h(k.last_sync ? RM.fmtDT(k.last_sync) : '–') + ' · ' + L('übernommen: ', 'imported: ') + (k.imported || 0) + ' · ' + hook + (k.last_error ? '<div class="small">' + h(k.last_error) + '</div>' : '') + (k.jobs_error ? '<div class="small">' + U.tag(L('Stellen nicht lesbar', 'Jobs not readable'), 'warn') + ' ' + h(k.jobs_error) + L(' – der Beruf wird aus den anderen Feldern geraten.', ' – the profession is guessed from the other fields.') + '</div>' : '')
    : U.tag(L('nicht verbunden', 'not connected'), 'warn');
  return '<div class="card" id="set-rki"><h2>recruiting.ki</h2>' +
    '<p id="rki-rule"><b>' + L('recruiting.ki sammelt, wir entscheiden hier.', 'recruiting.ki collects, we decide here.') + '</b> ' + L('Die App liest dort nur und schreibt nichts zurück. Wer dort abgelehnt oder eingestellt ist, steht unter „Antworten“ in einer eigenen Liste, bis Sie hier entscheiden.', 'The app only reads there and writes nothing back. Anyone rejected or hired there is shown in a list of its own on Replies until you decide here.') + '</p>' +
    '<p class="small muted">' + L('Bewerber aus recruiting.ki kommen als Vorschläge in „Antworten“. Nichts wird angelegt oder gesendet, bis eine Person entscheidet. Schlüssel anlegen: recruiting.ki → Einstellungen → Integrationen → Neuer API Key, nur mit der Berechtigung candidates:read (für den Webhook zusätzlich webhooks:manage). Der Schlüssel wird verschlüsselt auf dem Server gespeichert und nie wieder angezeigt.', 'Applicants from recruiting.ki arrive as proposals under "Replies". Nothing is created or sent until a person decides. Create a key: recruiting.ki → Settings → Integrations → New API key, with the permission candidates:read only (for the webhook also webhooks:manage). The key is stored encrypted on the server and never shown again.') + '</p>' +
    '<div id="rki-status" style="margin:8px 0">' + status + '</div>' +
    '<div class="row"><input type="password" id="rki-key" aria-label="' + h(L('API-Schlüssel von recruiting.ki', 'recruiting.ki API key')) + '" autocomplete="off" placeholder="rki_live_…" style="flex:1"' + dis + '>' + ob(k.connected ? L('Schlüssel ersetzen', 'Replace key') : L('Speichern und testen', 'Save and test'), 'bRkiKey', 'pri') + '</div>' +
    '<div class="row" style="margin-top:8px">' + (k.connected ? U.btn(L('Jetzt lesen', 'Read now'), 'bRkiSync', {}, 'sm') + ' ' + ob(L('Webhook einrichten', 'Set up webhook'), 'bRkiHook') + ' ' + ob(L('Schlüssel entfernen', 'Remove key'), 'bRkiDel', 'danger') : '') +
    '<label class="small" style="margin-left:auto">' + L('Abruf alle (Minuten, 0 = aus)', 'Read every (minutes, 0 = off)') + ' <input type="number" id="rki-mins" min="0" max="1440" style="width:70px" value="' + h(String(k.sync_minutes == null ? 15 : k.sync_minutes)) + '"' + dis + '></label>' + ob(L('Übernehmen', 'Apply'), 'bRkiMins', 'ghost') + '</div></div>';
};
var rkiRefresh = function (p, msg) { return p.then(function (r) { if (msg) RM.toast(r && r.ok === false ? 'bad' : 'ok', typeof msg === 'function' ? msg(r) : msg); BE.rkiSet = null; BE.apps = null; return BE.sync(true); }).catch(function (e) { RM.toast('bad', e.message); BE.rkiSet = null; RM.render(); }); };
RM.ACT.bRkiKey = function () {
  var v = val('rki-key'); if (!v) return RM.toast('warn', L('Bitte den Schlüssel einfügen', 'Please paste the key'));
  var el = document.getElementById('rki-key'); if (el) el.value = '';
  rkiRefresh(BE.api('PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: v }).then(function () { return BE.api('POST', '/api/recruitingki/sync', {}); }),
    function (r) { return r.ok ? L('Gespeichert. recruiting.ki gelesen: ', 'Saved. recruiting.ki read: ') + r.imported + L(' neu', ' new') : L('Gespeichert, aber recruiting.ki konnte nicht gelesen werden: ', 'Saved, but recruiting.ki could not be read: ') + r.error; });
};
RM.ACT.bRkiHook = function () { rkiRefresh(BE.api('POST', '/api/recruitingki/webhook', {}), function (r) { return L('Webhook eingerichtet: ', 'Webhook set up: ') + r.verification_status; }); };
RM.ACT.bRkiDel = function () { rkiRefresh(BE.api('DELETE', '/api/secrets/RECRUITINGKI_TOKEN'), L('Schlüssel entfernt. recruiting.ki wird nicht mehr gelesen.', 'Key removed. recruiting.ki is no longer read.')); };
RM.ACT.bRkiMins = function () { var m = parseInt(val('rki-mins'), 10); if (isNaN(m) || m < 0) return; rkiRefresh(BE.api('POST', '/api/settings', { rki_sync_minutes: m }), L('Gespeichert', 'Saved')); };
/* ---------- web search provider (Settings page, its own tab #/settings/set-search, spec SRC-34): provider, key, test, daily limit, monthly
   budget. The owner changes them; everyone sees the state. Keys are stored encrypted on the server and never shown again. */
BE.wsSet = null; BE.wsTest = {};
var wsLoad = function () {
  if (!BE.token || BE.wsSet || BE.wsLoading) return; BE.wsLoading = true;
  BE.api('GET', '/api/websearch').then(function (w) { BE.wsSet = w; BE.wsLoading = false; RM.render(); }).catch(function () { BE.wsLoading = false; BE.wsSet = { providers: [] }; });
};
var WS_INFO = {
  brave: function () { return L('Brave Search API: 5 $ je 1.000 Suchen, 5 $ Guthaben im Monat frei. Schlüssel: api-dashboard.search.brave.com → API Keys (Plan „Search“). Die Nutzungsbedingungen verbieten, Ergebnisse zu speichern: sie werden nur angezeigt.', 'Brave Search API: $5 per 1,000 searches, $5 free credit a month. Key: api-dashboard.search.brave.com → API keys (plan "Search"). Its terms forbid storing results: they are only shown.'); },
  staan: function () { return L('Staan (europäisch, Qwant und Ecosia): 2 € je 1.000 Suchen, 1.000 Suchen im Monat frei. Schlüssel: Konsole auf staan.ai. Die Nutzungsbedingungen gibt es erst bei der Anmeldung: bis sie gelesen sind, werden Ergebnisse wie bei Brave nur angezeigt.', 'Staan (European, Qwant and Ecosia): €2 per 1,000 searches, 1,000 searches a month free. Key: the console at staan.ai. Its terms are given only at sign-up: until they are read, results are only shown, as with Brave.'); },
  google: function () { return L('Google Custom Search: braucht Schlüssel und Suchmaschinen-ID (cx). Google nimmt keine neuen Kunden mehr an und stellt die Schnittstelle am 1. Januar 2027 ein.', 'Google Custom Search: needs a key and a search engine id (cx). Google takes no new customers and shuts the API down on 1 January 2027.'); }
};
var wsKeyName = { brave: 'BRAVE_API_KEY', staan: 'STAAN_API_KEY', google: 'GOOGLE_KEY' };
BE.wsCard = function () {
  wsLoad(); var w = BE.wsSet || { providers: [] }, own = isOwner(BE.data);
  var dis = own ? '' : ' disabled title="' + h(L('Nur der Inhaber', 'Owner only')) + '"';
  var ob = function (label, act, data, cls) { return '<button class="btn sm ' + (cls || '') + '" data-a="' + act + '"' + Object.keys(data || {}).map(function (k) { return ' data-' + k + '="' + h(String(data[k])) + '"'; }).join('') + dis + '>' + label + '</button>'; };
  var cur = w.provider || 'off';
  var opt = function (v, t) { return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + t + '</option>'; };
  var rows = w.providers.map(function (p) {
    var t = BE.wsTest[p.id], key = p.key_set ? U.tag(L('Schlüssel gespeichert ', 'Key stored ') + (p.key_hint || (p.key_in_env ? L('(aus der Server-Konfiguration)', '(from the server configuration)') : '')), 'ok') : U.tag(L('kein Schlüssel', 'no key'), 'warn');
    return '<div class="card" style="background:var(--panel2)" id="ws-' + p.id + '"><div class="row" style="justify-content:space-between"><b>' + h(p.name) + (cur === p.id ? ' ' + U.tag(L('in Gebrauch', 'in use'), 'ok') : '') + '</b><a class="small" href="' + h(p.docs) + '" target="_blank" rel="noopener noreferrer">' + L('API-Dokumentation', 'API documentation') + '</a></div>' +
      '<p class="small muted">' + h(WS_INFO[p.id]()) + '</p>' +
      '<div class="small" style="margin:4px 0">' + key + ' · ' + L('diesen Monat: ', 'this month: ') + p.calls_month + L(' Suchen, ', ' searches, ') + (p.spent_cents / 100).toFixed(2) + ' € · ' + L('heute: ', 'today: ') + p.calls_today +
      (p.last_call_at ? ' · ' + (p.last_ok ? U.tag(L('letzte Suche ok', 'last search ok'), 'ok') : U.tag(L('letzte Suche fehlgeschlagen', 'last search failed'), 'bad')) : '') + '</div>' +
      (t ? '<div class="note ' + (t.ok ? 'ok' : 'warn') + ' small" role="status" id="ws-test-' + p.id + '">' + h(t.ok ? L('Test erfolgreich: ', 'Test passed: ') + t.count + L(' Treffer', ' results') : BE.searchMsg(t.error)) + '</div>' : '') +
      '<div class="row"><input type="password" id="ws-key-' + p.id + '" autocomplete="off" aria-label="' + h(p.name + ' ' + L('Schlüssel', 'key')) + '" placeholder="' + h(p.key_set ? L('neuer Schlüssel', 'new key') : L('Schlüssel einfügen', 'paste the key')) + '" style="flex:1"' + dis + '>' +
      (p.id === 'google' ? '<input id="ws-cx" autocomplete="off" aria-label="Google cx" placeholder="cx" style="width:9em"' + dis + '>' : '') +
      ob(L('Speichern', 'Save'), 'bWsKey', { p: p.id }, 'pri') + ' ' + ob(L('Testen', 'Test'), 'bWsTest', { p: p.id }) + (p.key_set && !p.key_in_env ? ' ' + ob(L('Schlüssel entfernen', 'Remove key'), 'bWsDel', { p: p.id }, 'danger') : '') + '</div>' +
      '<div class="row" style="margin-top:6px;align-items:center;gap:8px"><label class="small">' + L('Suchen pro Tag (leer = ohne Limit)', 'Searches a day (empty = no limit)') + ' <input type="number" min="0" max="100000" step="1" id="ws-day-' + p.id + '" style="width:7em" value="' + (p.daily_limit != null ? h(String(p.daily_limit)) : '') + '"' + dis + '></label>' +
      '<label class="small">' + L('Budget pro Monat in € (leer = ohne)', 'Budget a month in € (empty = none)') + ' <input type="text" inputmode="decimal" id="ws-bud-' + p.id + '" style="width:7em" value="' + (p.budget_cents != null ? (p.budget_cents / 100).toFixed(2).replace('.', L(',', '.')) : '') + '"' + dis + '></label>' +
      ob(L('Übernehmen', 'Apply'), 'bWsLimits', { p: p.id }, 'ghost') + '</div></div>';
  }).join('');
  return '<div class="card" id="set-search"><h2>' + L('Websuche', 'Web search') + '</h2>' +
    '<p class="small muted">' + L('Für „Auch außerhalb suchen“, „Kandidaten finden“ (Stellen) und die allgemeine Websuche. Eine Suche läuft nur, wenn eine Person sie startet – nie automatisch nach Bewerbern oder Kandidaten. Suchbegriffe und Schlüssel kommen nicht in die Protokolle. Der Name einer Person öffnet weiterhin Google im Browser.',
      'For "Search outside too", "Find candidates" (Roles) and the general web search. A search runs only when a person starts it – never automatically for applicants or candidates. Queries and keys do not go into the logs. A person\'s name still opens Google in the browser.') + '</p>' +
    '<div class="row" style="align-items:center;gap:8px"><label for="ws-prov">' + L('Anbieter', 'Provider') + '</label><select id="ws-prov" style="width:auto"' + dis + '>' + opt('off', L('Aus', 'Off')) + opt('brave', 'Brave Search') + opt('staan', 'Staan') + opt('google', 'Google Custom Search') + '</select>' + ob(L('Speichern', 'Save'), 'bWsProv', {}, 'pri') +
    (own ? '' : '<span class="small muted">' + L('Nur der Inhaber kann das ändern.', 'Only the owner can change this.') + '</span>') + '</div>' + rows + '</div>';
};
var wsRefresh = function (p, msg) { return p.then(function (r) { if (msg) RM.toast('ok', typeof msg === 'function' ? msg(r) : msg); BE.wsSet = null; return BE.sync(true); }).catch(function (e) { RM.toast('bad', BE.SEARCH_MSG[e.message] ? BE.searchMsg(e.message) : e.message + (e.issues ? ': ' + e.issues.join(', ') : '')); BE.wsSet = null; RM.render(); }); };
RM.ACT.bWsProv = function () { var v = val('ws-prov'); wsRefresh(BE.api('POST', '/api/settings', { search_provider: v }), v === 'off' ? L('Websuche ausgeschaltet', 'Web search switched off') : L('Suchanbieter gespeichert', 'Search provider saved')); };
RM.ACT.bWsKey = function (el) {
  var p = el.dataset.p, v = val('ws-key-' + p), cx = p === 'google' ? val('ws-cx') : ''; if (!v && !cx) return RM.toast('warn', L('Bitte den Schlüssel einfügen', 'Please paste the key'));
  var e = document.getElementById('ws-key-' + p); if (e) e.value = '';
  var ps = []; if (v) ps.push(BE.api('PUT', '/api/secrets/' + wsKeyName[p], { value: v })); if (cx) ps.push(BE.api('PUT', '/api/secrets/GOOGLE_CX', { value: cx }));
  BE.wsTest[p] = null;
  wsRefresh(Promise.all(ps), L('Schlüssel gespeichert. Er wird nicht wieder angezeigt.', 'Key saved. It is not shown again.'));
};
RM.ACT.bWsDel = function (el) { var p = el.dataset.p; BE.wsTest[p] = null; wsRefresh(BE.api('DELETE', '/api/secrets/' + wsKeyName[p]), L('Schlüssel entfernt', 'Key removed')); };
RM.ACT.bWsTest = function (el) {
  var p = el.dataset.p; RM.toast('info', L('Test läuft …', 'Testing …'));
  BE.api('POST', '/api/websearch/test', { provider: p }).then(function (r) { BE.wsTest[p] = r; BE.wsSet = null; RM.render(); }).catch(function (e) { BE.wsTest[p] = { ok: false, error: e.message }; RM.render(); });
};
RM.ACT.bWsLimits = function (el) {
  var p = el.dataset.p, d = String(val('ws-day-' + p)).trim(), b = String(val('ws-bud-' + p)).trim(), body = {};
  if (d !== '') { if (!/^\d+$/.test(d)) return RM.toast('warn', L('Suchen pro Tag: eine ganze Zahl', 'Searches a day: a whole number')); body['daily_calls_' + p] = +d; }
  if (b !== '') { var c = Math.round(parseFloat(b.replace(',', '.')) * 100); if (!/^\d+([.,]\d{1,2})?$/.test(b) || isNaN(c) || c < 0) return RM.toast('warn', L('Budget: ein Betrag in €', 'Budget: an amount in €')); body['budget_cents_' + p] = c; }
  if (!Object.keys(body).length) return RM.toast('warn', L('Bitte ein Limit oder ein Budget eintragen', 'Please enter a limit or a budget'));
  wsRefresh(BE.api('POST', '/api/settings', body), L('Gespeichert', 'Saved'));
};
/* ---------- publication sources (Settings, replaces the mock's list; spec SRC-35): the server's real state of PubMed and OpenAlex, a
   switch that turns a source on or off on the server (owner), a test with a well-known public name, and the optional OpenAlex key
   (stored encrypted, never shown again). Sources that are not built say so and have no working switch. */
BE.pubSrc = null; BE.pubTest = {};
var pubLoad = function () {
  if (!BE.token || BE.pubSrc || BE.pubLoading) return; BE.pubLoading = true;
  BE.api('GET', '/api/pubsources').then(function (r) { BE.pubSrc = r; BE.pubLoading = false; RM.render(); }).catch(function () { BE.pubLoading = false; BE.pubSrc = []; });
};
BE.PUB_MSG = { off: ['In den Einstellungen ausgeschaltet.', 'Switched off in Settings.'], limit_reached: ['Limit des Dienstes erreicht. Später erneut versuchen; bei OpenAlex hilft ein eigener kostenloser Schlüssel.', 'The service\'s limit is reached. Try again later; for OpenAlex a free key of your own helps.'],
  budget: ['Das eigene Budget für Publikationen ist aufgebraucht.', 'The own budget for publications is used up.'], timeout: ['Keine Antwort in der Zeit.', 'No answer in time.'], unreachable: ['Dienst nicht erreichbar.', 'The service cannot be reached.'],
  http_error: ['Der Dienst hat einen Fehler gemeldet.', 'The service reported an error.'], bad_answer: ['Unerwartete Antwort des Dienstes.', 'Unexpected answer from the service.'], error: ['Fehler.', 'Error.'] };
BE.pubMsg = function (code, detail) { var m = BE.PUB_MSG[code] || BE.PUB_MSG.error; return L(m[0], m[1]) + (detail && code !== 'off' ? ' (' + detail + ')' : ''); };
var PUB_INFO = {
  pubmed: function () { return L('Artikel einer Ärztin oder eines Arztes, für eine persönliche erste Nachricht. Kein Schlüssel nötig; höchstens 3 Anfragen pro Sekunde (NCBI-Regel), die Engine hält Abstand. Titel wie „Dr. med.“ werden vor der Suche entfernt.', 'A doctor\'s articles, for a personal first message. No key needed; at most 3 requests a second (NCBI rule), the engine keeps a gap. Titles such as "Dr. med." are removed before the search.'); },
  openalex: function () { return L('Autorinnen und Autoren mit ihrer aktuellen Einrichtung, für „Auch außerhalb suchen“. Ohne Schlüssel teilen sich alle Nutzer einer IP-Adresse ein kleines Tagesbudget (0,10 $, etwa 100 Suchen); ein kostenloser eigener Schlüssel gibt 1 $ am Tag. Schlüssel: openalex.org → Konto → API-Schlüssel.', 'Authors with their current institution, for "Search outside too". Without a key all users of one IP address share a small daily budget ($0.10, about 100 searches); a free key of your own gives $1 a day. Key: openalex.org → account → API key.'); }
};
BE.pubCard = function () {
  pubLoad(); var own = isOwner(BE.data), dis = own ? '' : ' disabled';
  var rows = (BE.pubSrc || []).map(function (p) {
    if (!p.built) return '<tr data-pub="' + h(p.id) + '"><td><input type="checkbox" class="switch" disabled aria-label="' + h(p.name) + '"></td><td>' + h(p.name) + '</td><td colspan="2">' + U.tag(L('noch nicht verfügbar', 'not available yet'), '') + '</td></tr>';
    var s = p.state, t = BE.pubTest[p.id];
    var st = !p.on ? U.tag(L('aus', 'off'), '') : !s ? U.tag(L('an, noch nicht benutzt', 'on, not used yet'), 'info')
      : s.ok ? U.tag(L('zuletzt erfolgreich: ', 'last success: ') + RM.fmtDT(s.at), 'ok') : U.tag(L('Fehler am ', 'error at ') + RM.fmtDT(s.at), 'bad') + ' <span class="small">' + h(BE.pubMsg(s.code, s.error)) + '</span>';
    return '<tr data-pub="' + h(p.id) + '"><td><input type="checkbox" class="switch" id="pub-on-' + h(p.id) + '" data-c="bPubOn" data-id="' + h(p.id) + '"' + (p.on ? ' checked' : '') + dis + ' aria-label="' + h(p.name + ' ' + L('an', 'on')) + '"' + (own ? '' : ' title="' + h(L('Nur der Inhaber', 'Owner only')) + '"') + '></td>' +
      '<td><b>' + h(p.name) + '</b> <a class="small" href="' + h(p.docs) + '" target="_blank" rel="noopener noreferrer">' + L('Dokumentation', 'Documentation') + '</a><div class="small muted">' + h(PUB_INFO[p.id] ? PUB_INFO[p.id]() : '') + '</div>' +
      (p.id === 'openalex' ? '<div class="row" style="margin-top:4px;align-items:center">' + (p.key_set ? U.tag(L('Schlüssel gespeichert', 'Key stored') + (p.key_in_env ? ' ' + L('(aus der Server-Konfiguration)', '(from the server configuration)') : ''), 'ok') : U.tag(L('ohne Schlüssel', 'no key'), '')) +
        '<input type="password" id="pub-key-openalex" autocomplete="off" aria-label="' + h(L('OpenAlex-Schlüssel (optional)', 'OpenAlex key (optional)')) + '" placeholder="' + h(L('Schlüssel (optional)', 'key (optional)')) + '" style="flex:1;min-width:10em"' + dis + '>' +
        (own ? U.btn(L('Speichern', 'Save'), 'bPubKey', {}, 'sm') + (p.key_set && !p.key_in_env ? ' ' + U.btn(L('Schlüssel entfernen', 'Remove key'), 'bPubKeyDel', {}, 'sm danger') : '') : '') + '</div>' : '') +
      (t ? '<div class="note ' + (t.ok ? 'ok' : 'warn') + ' small" role="status" id="pub-test-' + h(p.id) + '">' + h(t.ok ? L('Test erfolgreich: ', 'Test passed: ') + t.count + L(' Treffer für „Robert Koch“', ' results for "Robert Koch"') : BE.pubMsg(t.code, t.error)) + '</div>' : '') + '</td>' +
      '<td>' + st + '</td><td>' + (own ? U.btn(L('Testen', 'Test'), 'bPubTest', { id: p.id }, 'sm') : '') + '</td></tr>';
  }).join('');
  return '<div class="card" id="set-pub"><h2>' + L('Publikationsquellen', 'Publication sources') + '</h2>' +
    '<p class="small muted">' + L('Eine Suche läuft nur, wenn eine Person sie startet. Die Anfrage enthält nur den Namen (ohne Titel) und einen allgemeinen Programmnamen, keine Daten der Praxis. Ein Treffer heißt nur: gleicher Name. Er bleibt unsicher, bis eine Person ihn bestätigt.',
      'A search runs only when a person starts it. The request holds only the name (without titles) and a generic client name, nothing about the practice. A hit only means: the same name. It stays uncertain until a person confirms it.') + '</p>' +
    (BE.pubSrc ? '<table><tbody>' + rows + '</tbody></table>' : '<p class="small muted">' + L('Lädt …', 'Loading …') + '</p>') + (own ? '' : '<p class="small muted">' + L('Nur der Inhaber kann das ändern.', 'Only the owner can change this.') + '</p>') + '</div>';
};
var pubRefresh = function (p, msg) { return p.then(function () { if (msg) RM.toast('ok', msg); BE.pubSrc = null; RM.render(); }).catch(function (e) { RM.toast('bad', e.message); BE.pubSrc = null; RM.render(); }); };
RM.CHG.bPubOn = function (el) { var b = {}; b['pub_' + el.dataset.id] = el.checked ? 1 : 0; BE.pubTest[el.dataset.id] = null; pubRefresh(BE.api('POST', '/api/settings', b), el.checked ? L('Quelle eingeschaltet', 'Source switched on') : L('Quelle ausgeschaltet', 'Source switched off')); };
RM.ACT.bPubKey = function () {
  var e = document.getElementById('pub-key-openalex'), v = e ? e.value.trim() : ''; if (!v) return RM.toast('warn', L('Bitte den Schlüssel einfügen', 'Please paste the key'));
  e.value = ''; BE.pubTest.openalex = null; pubRefresh(BE.api('PUT', '/api/secrets/OPENALEX_API_KEY', { value: v }), L('Schlüssel gespeichert. Er wird nicht wieder angezeigt.', 'Key saved. It is not shown again.'));
};
RM.ACT.bPubKeyDel = function () { BE.pubTest.openalex = null; pubRefresh(BE.api('DELETE', '/api/secrets/OPENALEX_API_KEY'), L('Schlüssel entfernt', 'Key removed')); };
RM.ACT.bPubTest = function (el) {
  var id = el.dataset.id; RM.toast('info', L('Test läuft …', 'Testing …'));
  BE.api('POST', '/api/pubsources/' + id + '/test', {}).then(function (r) { BE.pubTest[id] = r; BE.pubSrc = null; RM.render(); }).catch(function (e) { BE.pubTest[id] = { ok: false, code: 'error', error: e.message }; RM.render(); });
};
/* ---------- Inner works (side panel, spec UI-8): what is really connected, read from the server. States only: no key, no host name,
   no applicant data. Loaded when the tab is shown, again after a minute. */
BE.conn = null; BE.connAt = 0;
RM.innerStatus = function () {
  if (BE.token && Date.now() - BE.connAt > 60000) {
    BE.connAt = Date.now();
    Promise.all([BE.api('GET', '/api/connections'), BE.api('GET', '/api/recruitingki').catch(function () { return null; }), BE.api('GET', '/api/websearch').catch(function () { return null; }), BE.api('GET', '/api/pubsources').catch(function () { return null; })])
      .then(function (r) { BE.conn = { c: r[0], rki: r[1], ws: r[2], pub: r[3] }; RM.render(); }).catch(function () { BE.conn = { err: true }; RM.render(); });
  }
  var x = BE.conn; if (!x) return '<p class="small muted">' + L('Lädt …', 'Loading …') + '</p>';
  if (x.err) return '<p class="small muted">' + L('Der Stand konnte nicht gelesen werden.', 'The state could not be read.') + '</p>';
  var c = x.c, row = function (k, name, tone, txt) { return '<tr data-conn="' + k + '"><td>' + name + '</td><td>' + U.tag(txt, tone) + '</td></tr>'; };
  var mail = function (st, ok, no, un) { return st === 'set_up' ? ['ok', ok] : st === 'unreachable' ? ['bad', un] : ['warn', no]; };
  var es = mail(c.email_send, L('Mailserver eingerichtet: freigegebene E-Mails gehen wirklich hinaus', 'mail server set up: approved emails really go out'), L('kein Mailserver eingerichtet: freigegebene E-Mails können nicht zugestellt werden', 'no mail server set up: approved emails cannot be delivered'), L('Mailserver eingetragen, aber nicht erreichbar: E-Mails werden nicht zugestellt', 'mail server set but not reachable: emails are not delivered'));
  var ei = mail(c.email_inbox, L('Postfach eingerichtet: Bewerbungen per E-Mail werden gelesen', 'mailbox set up: applications by email are read'), L('kein Postfach eingerichtet', 'no mailbox set up'), L('Postfach eingetragen, aber nicht erreichbar', 'mailbox set but not reachable'));
  var rk = x.rki || {}, ws = x.ws || {}, pubs = (x.pub || []).filter(function (p) { return p.built; });
  var pubTxt = function (p) { return !p.on ? ['', L('aus', 'off')] : !p.state ? ['info', L('an, noch nicht benutzt', 'on, not used yet')] : p.state.ok ? ['ok', L('an, zuletzt erfolgreich ', 'on, last success ') + RM.fmtDT(p.state.at)] : ['bad', L('an, letzter Aufruf fehlgeschlagen ', 'on, last call failed ') + RM.fmtDT(p.state.at)]; };
  var prov = { brave: 'Brave Search', staan: 'Staan', google: 'Google Custom Search' };
  return '<table class="small" id="inner-conn"><tbody>' +
    row('recruitingki', 'recruiting.ki', rk.connected ? (rk.last_error ? 'bad' : 'ok') : 'warn', rk.connected ? (rk.last_error ? L('verbunden, zuletzt nicht erreichbar', 'connected, last read failed') : L('verbunden', 'connected') + (rk.last_sync ? ', ' + L('zuletzt gelesen ', 'last read ') + RM.fmtDT(rk.last_sync) : '')) : L('nicht verbunden', 'not connected')) +
    row('email_send', L('E-Mail senden', 'Sending email'), es[0], es[1]) + row('email_inbox', L('E-Mail-Postfach', 'Email mailbox'), ei[0], ei[1]) +
    row('whatsapp', 'WhatsApp', c.whatsapp_api ? 'ok' : '', c.whatsapp_api ? L('Business-API verbunden', 'Business API connected') : L('Business-API nicht verbunden; der WhatsApp-Knopf öffnet WhatsApp, gesendet wird dort von einer Person', 'Business API not connected; the WhatsApp button opens WhatsApp, a person sends there')) +
    row('websearch', L('Websuche', 'Web search'), ws.provider && ws.provider !== 'off' ? 'ok' : '', ws.provider && ws.provider !== 'off' ? (prov[ws.provider] || ws.provider) : L('aus', 'off')) +
    pubs.map(function (p) { var t = pubTxt(p); return row('pub-' + p.id, h(p.name), t[0], t[1]); }).join('') +
    row('ai', L('KI (Claude)', 'AI (Claude)'), c.ai_available && c.ai_on ? 'ok' : '', (c.ai_available ? (c.ai_on ? L('Schlüssel da, eingeschaltet', 'key stored, switched on') : L('Schlüssel da, ausgeschaltet: feste Regeln', 'key stored, switched off: fixed rules')) : L('kein Schlüssel: feste Regeln statt KI', 'no key: fixed rules instead of AI')) +
      (c.ai ? ' · ' + h(c.ai.model) + ' · ' + L('diesen Monat ', 'this month ') + c.ai.requests_month + L(' Anfragen, ', ' requests, ') + (c.ai.used_cents / 100).toFixed(2) + ' $ ' + L('von ', 'of ') + (c.ai.limit_cents / 100).toFixed(2) + ' $' +
        (c.ai.last_at ? ' · ' + (c.ai.last_ok ? L('letzte Anfrage ok', 'last request ok') : L('letzte Anfrage fehlgeschlagen', 'last request failed')) : '') : '')) +
    row('data', L('Daten', 'Data'), 'ok', L('in der Datenbank auf dem Server; simulierte Teile nur in diesem Browser', 'in the database on the server; simulated parts only in this browser')) +
    '</tbody></table>';
};
// the top bar's Autopilot button shows the server's state and opens the card where the owner switches it; it changes nothing
RM.apTop = function () { return !!(BE.data && BE.data.state && BE.data.state.autopilot); };
RM.ACT.apToggle = function () { var S = RM.S; S.view = 'decisions'; S.ui.vt = S.ui.vt || {}; S.ui.vt.decisions = 'kill'; RM.render(); var a = document.getElementById('autopilot'); if (a) { try { a.scrollIntoView({ block: 'center' }); } catch (e) {} var i = a.querySelector('input,button'); if (i) i.focus(); } };
/* ---------- retention period (spec SET-18): the owner sets it; shortening it first shows what the next clean-up would delete */
BE.ret = null; // {months, applications, candidates} while a shorter period waits for confirmation
BE.retCard = function () {
  var D = BE.data, cur = D.state.retention_months || 6, own = isOwner(D), p = BE.ret;
  return '<div class="card" id="set-retention"><h2>' + L('Aufbewahrung', 'Data retention') + '</h2>' +
    '<label class="small" for="ret-months">' + L('Daten abgelehnter Bewerber löschen nach (Monaten)', 'Delete data of rejected applicants after (months)') + '</label>' +
    '<div class="row" style="align-items:center;gap:8px"><input id="ret-months" type="number" min="1" max="24" step="1" style="width:6em" value="' + cur + '"' + (own ? '' : ' readonly aria-readonly="true"') + '>' +
    (own ? U.btn(L('Speichern', 'Save'), 'bRetSave', {}, 'sm') : '<span class="small muted">' + L('Nur der Inhaber kann das ändern.', 'Only the owner can change this.') + '</span>') + '</div>' +
    '<p class="small muted">' + L('Gilt für abgelehnte Bewerbungen und Spam sowie für Kandidaten, die später abgelehnt wurden oder abgesagt haben – nicht für Personen im Talentpool. 1 bis 24 Monate, Standard 6.',
      'Covers dismissed applications and spam, and candidates rejected or who declined later – not people in the talent pool. 1 to 24 months, default 6.') + '</p>' +
    (p ? '<div class="note bad" id="ret-confirm" role="alertdialog" aria-labelledby="ret-confirm-t"><b id="ret-confirm-t">' + L('Kürzere Frist: ', 'Shorter period: ') + cur + ' → ' + p.months + L(' Monate', ' months') + '</b><br>' +
      L('Bei der nächsten Bereinigung werden gelöscht: ', 'The next clean-up will delete: ') + '<b>' + p.applications + '</b> ' + L('abgelehnte Bewerbungen', 'dismissed applications') + ', <b>' + p.candidates + '</b> ' + L('abgelehnte Kandidaten', 'rejected candidates') + '. ' +
      L('Das kann nicht rückgängig gemacht werden.', 'This cannot be undone.') + '<div style="margin-top:6px">' + U.btn(L('Ja, Frist verkürzen', 'Yes, shorten the period'), 'bRetConfirm', {}, 'sm danger') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bRetCancel', {}, 'sm ghost') + '</div></div>' : '') +
    '</div>';
};
var retSave = function (m) {
  return BE.api('POST', '/api/settings', { retention_months: m }).then(function () { BE.ret = null; RM.toast('ok', L('Aufbewahrung: ', 'Retention: ') + m + L(' Monate', ' months')); return BE.sync(true); }).catch(function (e) { RM.toast('bad', e.message); });
};
RM.ACT.bRetSave = function () {
  var v = val('ret-months'), m = Number(v), cur = BE.data.state.retention_months || 6;
  if (!/^\d+$/.test(String(v).trim()) || m < 1 || m > 24) return RM.toast('warn', L('Bitte eine ganze Zahl von 1 bis 24', 'Please enter a whole number from 1 to 24'));
  if (m === cur) return RM.toast('ok', L('Unverändert', 'Unchanged'));
  if (m > cur) return retSave(m);
  BE.api('GET', '/api/retention/preview?months=' + m).then(function (p) { BE.ret = p; RM.render(); var b = document.querySelector('#ret-confirm [data-a="bRetCancel"]'); if (b) b.focus(); }).catch(function (e) { RM.toast('bad', e.message); });
};
RM.ACT.bRetConfirm = function () { if (BE.ret) retSave(BE.ret.months); };
RM.ACT.bRetCancel = function () { BE.ret = null; RM.render(); };
/* ---------- the practice's name and logo (spec SET-19): top left in the header of every page and on the login page. A real link to the
   home page (Übersicht); on the home page it reloads the page. Tooltip: the name. Without a logo the name as text; without either, the
   app's own name as before. Read without signing in (GET /api/practice gives only these two). */
BE.practice = null;
BE.loadPractice = function () {
  return fetch(BE.base + '/api/practice').then(function (r) { return r.ok ? r.json() : {}; }).then(function (p) { BE.practice = { name: p.name || '', logo: p.logo || '', logo_dark: p.logo_dark || '' }; RM.render(); }).catch(function () {});
};
RM.brand = function () {
  var p = BE.practice || {}, name = p.name || '';
  // SET-21: both logos are in the page and CSS shows the one for the theme's mode (html[data-mode]); no dark logo: the light one on a light chip
  var inner = p.logo ? (p.logo_dark ? '<img class="lg-l" src="' + h(BE.base + p.logo) + '" alt=""><img class="lg-d" src="' + h(BE.base + p.logo_dark) + '" alt="">' : '<img class="lg-l lg-both" src="' + h(BE.base + p.logo) + '" alt="">') : name ? '<span class="pname">' + h(name) + '</span>' :
    L('Recruiting-Engine', 'Recruiting engine') + '<small>' + (BE.token ? L('Mit Backend verbunden', 'Connected to the backend') : '') + '</small>';
  var label = (name || L('Recruiting-Engine', 'Recruiting engine')) + ' – ' + L('zur Startseite', 'to the home page');
  return '<a class="brand brandlink" id="brand" href="#/overview" aria-label="' + h(label) + '" title="' + h(name || L('Startseite', 'Home page')) + '">' + inner + '</a>';
};
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a.brandlink'); if (!a) return;
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;      // new tab, new window: the browser does it
  e.preventDefault();
  if (!BE.token || !RM.S || RM.S.view === 'overview') { location.reload(); return; }   // already home (or the login page): reload
  U.go('overview');
});
/* Settings → "Praxis" tab: the owner sets the name and uploads, replaces or removes the logo. Remove goes back to the server's default. */
BE.prSet = null;
var prLoad = function () {
  if (!BE.token || BE.prSet || BE.prLoading) return; BE.prLoading = true;
  BE.api('GET', '/api/practice/settings').then(function (p) { BE.prSet = p; BE.prLoading = false; RM.render(); }).catch(function () { BE.prLoading = false; BE.prSet = {}; });
};
var prDone = function (pr, msg) { return pr.then(function () { RM.toast('ok', msg); BE.prSet = null; BE.sndLoad(true); return BE.loadPractice(); }).catch(function (e) { RM.toast('bad', BE.prErr(e.message)); }); };
BE.prErr = function (m) {
  var t = { 'logo: not a PNG, JPEG or WebP image': L('Nur PNG, JPEG oder WebP.', 'PNG, JPEG or WebP only.'), 'logo: too large: at most 2 MB': L('Zu groß: höchstens 2 MB.', 'Too large: at most 2 MB.'),
    'logo: width and height must be 16 to 2048 pixels': L('Breite und Höhe: 16 bis 2048 Pixel.', 'Width and height: 16 to 2048 pixels.'), 'logo: the image is damaged': L('Das Bild ist beschädigt.', 'The image is damaged.'),
    'owner only': L('Nur der Inhaber kann das ändern.', 'Only the owner can change this.'), 'too large': L('Zu groß: höchstens 2 MB.', 'Too large: at most 2 MB.') };
  return t[m] || m;
};
/* previews of every logo: only the active one is public, so the others come with the token, as blob addresses */
BE.prBlobs = {};
var prBlob = function (id) {
  if (BE.prBlobs[id] !== undefined) return BE.prBlobs[id]; BE.prBlobs[id] = '';
  fetch(BE.base + '/api/practice/logos/' + id, { headers: { authorization: 'Bearer ' + BE.token } }).then(function (r) { return r.ok ? r.blob() : null; })
    .then(function (b) { if (b) { BE.prBlobs[id] = URL.createObjectURL(b); RM.render(); } }).catch(function () {});
  return '';
};
BE.prAsk = null; // the id whose removal waits for a yes
var prNext = function (logos, id) { var rest = logos.filter(function (x) { return x.id !== id; }); return rest.length ? rest[0] : null; };
var prName = function (x) { return L('Logo ', 'Logo ') + x.id + ' (' + RM.fmtDT(x.created_at) + ')'; };
// what each slot shows once logo x is removed (as the server does it: the newest left takes the light slot; a removed dark one leaves it empty)
BE.prAfter = function (logos, x) {
  var light = logos.filter(function (y) { return y.active === 1; })[0] || null, dark = logos.filter(function (y) { return y.active_dark === 1; })[0] || null;
  var nl = light && light.id === x.id ? prNext(logos, x.id) : light, nd = dark && dark.id === x.id ? null : dark;
  if (nd && nl && nd.id === nl.id) nd = nl;
  return { light: nl ? (nl.id === (light || {}).id ? L('bleibt ', 'stays ') + prName(nl) : prName(nl)) : L('der Name als Text', 'the name as text'),
    dark: nd ? (nd.id === (dark || {}).id ? L('bleibt ', 'stays ') + prName(nd) : prName(nd)) : nl ? L('das helle Logo (', 'the light logo (') + prName(nl) + L(') auf heller Fläche', ') on a light chip') : L('der Name als Text', 'the name as text') };
};
var kb = function (n) { return n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', L(',', '.')) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; };
BE.prCard = function () {
  prLoad(); var p = BE.prSet || {}, own = isOwner(BE.data), dis = own ? '' : ' disabled', logos = p.logos || [];
  var rows = logos.map(function (x) {
    var src = prBlob(x.id), act = x.active === 1, actD = x.active_dark === 1, af = BE.prAsk === x.id ? BE.prAfter(logos, x) : null;
    var img = src ? '<img src="' + h(src) + '" alt="">' : '';
    return '<div class="prrow' + (act || actD ? ' on' : '') + '" data-logo="' + x.id + '"><div class="prprevs" role="group" aria-label="' + h(prName(x) + L(': Vorschau auf hell und dunkel', ': preview on light and dark')) + '"><div class="prprev prlight" title="' + h(L('Vorschau auf hellem Hintergrund', 'Preview on a light background')) + '">' + img + '</div><div class="prprev prdark" title="' + h(L('Vorschau auf dunklem Hintergrund', 'Preview on a dark background')) + '">' + img + '</div></div>' +
      '<div class="small">' + (act ? U.tag(L('aktiv für hell', 'active for light'), 'ok') + ' ' : '') + (actD ? U.tag(L('aktiv für dunkel', 'active for dark'), 'ok') + ' ' : '') + (x.origin === 'default' ? U.tag(L('aus der Server-Konfiguration', 'from the server configuration'), 'info') + ' ' : '') +
      h(String(x.type).replace('image/', '').toUpperCase()) + ' · ' + x.w + '×' + x.h + ' · ' + kb(x.bytes) + ' · ' + L('hochgeladen ', 'uploaded ') + h(RM.fmtDT(x.created_at)) + '</div>' +
      '<div class="row prslots" style="gap:14px;align-items:center">' +
        '<label class="row small" style="gap:4px"><input type="checkbox" data-c="bPrSlot" data-slot="light" data-id="' + x.id + '"' + (act ? ' checked' : '') + (own && !act ? '' : ' disabled') + (act && own ? ' aria-describedby="pr-l-hint-' + x.id + '"' : '') + '>' + L('Für hell verwenden', 'Use for light') + '</label>' +
        '<label class="row small" style="gap:4px"><input type="checkbox" data-c="bPrSlot" data-slot="dark" data-id="' + x.id + '"' + (actD ? ' checked' : '') + (own ? '' : ' disabled') + '>' + L('Für dunkel verwenden', 'Use for dark') + '</label>' +
        (own ? U.btn(L('Entfernen', 'Remove'), 'bPrDel', { id: x.id }, 'sm danger') : '') + '</div>' +
      (act && own ? '<div class="small muted" id="pr-l-hint-' + x.id + '">' + L('Für hell ist immer ein Logo gewählt: zum Wechseln bei einem anderen Logo „Für hell verwenden“ anhaken.', 'One logo is always chosen for light: to change it, tick "Use for light" on another logo.') + '</div>' : '') +
      (af ? '<div class="note warn small" role="alertdialog" aria-labelledby="pr-ask-t" aria-describedby="pr-ask-d" id="pr-ask"><b id="pr-ask-t">' + L('Dieses Logo entfernen?', 'Remove this logo?') + '</b> ' +
        '<span id="pr-ask-d">' + L('Danach zeigt helles Farbschema: ', 'Then light themes show: ') + '<span id="pr-ask-light">' + h(af.light) + '</span>. ' + L('Dunkles Farbschema: ', 'Dark themes: ') + '<span id="pr-ask-dark">' + h(af.dark) + '</span>.</span>' +
        ' ' + L('Das kann nicht rückgängig gemacht werden.', 'This cannot be undone.') + '<div style="margin-top:6px">' + U.btn(L('Ja, entfernen', 'Yes, remove'), 'bPrDelSure', { id: x.id }, 'sm danger') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bPrDelNo', { id: x.id }, 'sm ghost') + '</div></div>' : '') + '</div>';
  }).join('');
  return '<div class="card" id="set-practice"><h2>' + L('Praxis', 'Practice') + '</h2>' +
    '<p class="small muted">' + L('Name und aktive Logos erscheinen oben links auf jeder Seite und auf der Anmeldeseite, auch ohne Anmeldung: ein Logo für helle, eines für dunkle Farbschemata (es kann dasselbe sein). Ist für dunkel keines gewählt, steht das helle auf einer hellen Fläche. Der Name steht auch im WhatsApp-Text an Bewerber.',
      'Name and active logos appear top left on every page and on the sign-in page, also without signing in: one logo for light themes, one for dark themes (it may be the same). With none chosen for dark, the light one stands on a light chip. The name is also used in the WhatsApp text to applicants.') + '</p>' +
    '<label class="small" for="pr-name">' + L('Name der Praxis', 'Name of the practice') + '</label>' +
    '<div class="row" style="align-items:center;gap:8px"><input id="pr-name" maxlength="80" autocomplete="off" style="max-width:24em" value="' + h(p.name_saved ? p.name : '') + '" placeholder="' + h(p.name_default || '') + '"' + dis + '>' +
    (own ? U.btn(L('Speichern', 'Save'), 'bPrName', {}, 'sm pri') : '') + '</div>' +
    (p.name_default ? '<p class="small muted" id="pr-name-def">' + L('Leer lassen = Standard des Servers: ', 'Leave empty = the server\'s default: ') + h(p.name_default) + '</p>' : '') +
    '<h3 style="margin-top:12px">' + L('Logos', 'Logos') + '</h3>' +
    (logos.length ? '<div id="pr-logos">' + rows + '</div>' : '<p class="small muted" id="pr-nologo">' + L('Kein Logo – der Name wird als Text gezeigt.', 'No logo – the name is shown as text.') + '</p>') +
    (own ? '<div class="row" style="align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap"><input type="file" id="pr-file" accept="image/png,image/jpeg,image/webp" aria-label="' + h(L('Logo-Datei', 'Logo file')) + '">' +
      '<label class="small" for="pr-slots">' + L('Verwenden für', 'Use for') + '</label><select id="pr-slots"><option value="both" selected>' + L('hell und dunkel', 'light and dark') + '</option><option value="light">' + L('nur hell', 'light only') + '</option><option value="dark">' + L('nur dunkel', 'dark only') + '</option></select>' +
      U.btn(L('Hochladen und verwenden', 'Upload and use'), 'bPrLogo', {}, 'sm') + '</div>' +
      '<p class="small muted">' + L('PNG, JPEG oder WebP, höchstens 2 MB, 16 bis 2048 Pixel je Seite. Kein SVG. Ein neues Logo kommt dazu und wird für die gewählten Farbschemata aktiv; die anderen bleiben.', 'PNG, JPEG or WebP, at most 2 MB, 16 to 2048 pixels a side. No SVG. A new logo is added and becomes active for the chosen themes; the others stay.') + '</p>'
      : '<p class="small muted">' + L('Nur der Inhaber kann das ändern.', 'Only the owner can change this.') + '</p>') + BE.sndCard() + BE.mailSet() + '</div>';
};
// INB-20: how a click on an applicant's address opens the mail (owner): Gmail (default) or the default mail program, and which Gmail account
BE.mailSet = function () {
  var D = BE.data, st = D.state || {}, own = isOwner(D), dis = own ? '' : ' disabled', how = st.mail_open === 'mailto' ? 'mailto' : 'gmail';
  return '<h3 style="margin-top:12px" id="mail-set-h">' + L('E-Mail-Adressen von Bewerbern', 'Applicants\' email addresses') + '</h3><div id="mail-set" role="group" aria-labelledby="mail-set-h">' +
    '<label class="small" for="mail-how">' + L('Ein Klick auf die Adresse öffnet', 'A click on the address opens') + '</label>' +
    '<div class="row" style="align-items:center;gap:8px;flex-wrap:wrap"><select id="mail-how" style="width:auto"' + dis + '><option value="gmail"' + (how === 'gmail' ? ' selected' : '') + '>Gmail</option><option value="mailto"' + (how === 'mailto' ? ' selected' : '') + '>' + L('Standard-Mailprogramm', 'Default mail program') + '</option></select></div>' +
    '<label class="small" for="mail-acct" style="margin-top:6px;display:block">' + L('Gmail-Konto (freiwillig)', 'Gmail account (optional)') + '</label>' +
    '<div class="row" style="align-items:center;gap:8px;flex-wrap:wrap"><input id="mail-acct" type="email" maxlength="254" autocomplete="off" style="max-width:24em" value="' + h(st.gmail_account || '') + '" placeholder="' + h(L('leer = das Konto, das im Browser angemeldet ist', 'empty = the account signed in in the browser')) + '"' + dis + '>' +
    (own ? U.btn(L('Speichern', 'Save'), 'bMailSet', {}, 'sm pri') : '') + '</div>' +
    '<p class="small muted">' + L('Es öffnet sich ein Entwurf mit Anrede, Stelle und Signatur. Gesendet wird erst dort, von Ihnen. Die App merkt sich nur, dass er geöffnet wurde.', 'A draft opens with greeting, role and signature. It is sent only there, by you. The app only notes that it was opened.') + '</p></div>';
};
var RE_MAIL = /^[A-Za-z0-9._%+\-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,24}$/;
RM.ACT.bMailSet = function () {
  var how = val('mail-how'), acct = String(val('mail-acct') || '').trim();
  if (acct && (!RE_MAIL.test(acct) || acct.indexOf('..') >= 0)) { RM.toast('warn', L('Bitte eine gültige E-Mail-Adresse eingeben oder das Feld leeren.', 'Please enter a valid email address or leave the field empty.')); var f = document.getElementById('mail-acct'); if (f) f.focus(); return; }
  BE.api('POST', '/api/settings', { mail_open: how, gmail_account: acct }).then(function () { RM.toast('ok', L('Gespeichert', 'Saved')); return BE.sync(true); }).catch(function (e) { RM.toast('bad', e.message); });
};
/* the list of clinic names and signatures to send as (SET-20); the header keeps the practice name above */
BE.sndAsk = null;
BE.sndCard = function () {
  BE.sndLoad(); var list = BE.senders || [], own = isOwner(BE.data), dis = own ? '' : ' disabled', pn = (BE.practice || {}).name || '';
  var rows = list.map(function (s) {
    var d = s.is_default === 1;
    return '<div class="sndrow' + (d ? ' on' : '') + '" data-snd-entry="' + s.id + '">' + (d ? U.tag(L('Standard', 'default'), 'ok') + ' ' : '') +
      '<label class="small" for="snd-name-' + s.id + '">' + L('Name', 'Name') + '</label><input id="snd-name-' + s.id + '" maxlength="80" value="' + h(s.name) + '" placeholder="' + h(pn ? L('leer = Name der Praxis: ', 'empty = practice name: ') + pn : L('leer = Name der Praxis', 'empty = practice name')) + '"' + dis + '>' +
      '<label class="small" for="snd-sig-' + s.id + '">' + L('Signatur (mehrere Zeilen)', 'Signature (several lines)') + '</label><textarea id="snd-sig-' + s.id + '" rows="4" maxlength="400"' + dis + '>' + h(s.signature) + '</textarea>' +
      (own ? '<div class="row" style="gap:6px;margin-top:4px">' + U.btn(L('Speichern', 'Save'), 'bSndSave', { id: s.id }, 'sm pri') + (d ? '' : ' ' + U.btn(L('Als Standard', 'Make default'), 'bSndDefault', { id: s.id }, 'sm')) + ' ' + U.btn(L('Entfernen', 'Remove'), 'bSndDel', { id: s.id }, 'sm danger') + '</div>' : '') +
      (BE.sndAsk === s.id ? '<div class="note warn small" role="alertdialog" aria-labelledby="snd-ask-t" id="snd-ask"><b id="snd-ask-t">' + L('Diesen Eintrag entfernen?', 'Remove this entry?') + '</b> ' +
        L('Gesendete und vorbereitete Nachrichten behalten ihren Namen und ihre Signatur.', 'Sent and drafted messages keep their name and signature.') + (d ? ' ' + L('Der erste verbleibende Eintrag wird Standard.', 'The first entry left becomes the default.') : '') +
        '<div style="margin-top:6px">' + U.btn(L('Ja, entfernen', 'Yes, remove'), 'bSndDelSure', { id: s.id }, 'sm danger') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bSndDelNo', { id: s.id }, 'sm ghost') + '</div></div>' : '') + '</div>';
  }).join('');
  return '<h3 style="margin-top:14px" id="set-senders">' + L('Absender: Name und Signatur', 'Senders: name and signature') + '</h3>' +
    '<p class="small muted">' + L('Beim Vorbereiten einer E-Mail oder WhatsApp-Nachricht wählt man, als wer sie hinausgeht. In Vorlagen: {{clinic}} und {{signature}}. Automatische Nachrichten nutzen den Standard. Der Name oben links bleibt der Name der Praxis.',
      'When preparing an email or WhatsApp message you pick who it goes out as. In templates: {{clinic}} and {{signature}}. Automatic messages use the default. The name top left stays the practice name.') + '</p>' + rows +
    (own ? '<details style="margin-top:8px" id="snd-new"><summary>' + L('Neuer Eintrag', 'New entry') + '</summary><label class="small" for="snd-new-name">' + L('Name', 'Name') + '</label><input id="snd-new-name" maxlength="80" style="max-width:32em">' +
      '<label class="small" for="snd-new-sig">' + L('Signatur', 'Signature') + '</label><textarea id="snd-new-sig" rows="4" maxlength="400" style="width:100%;max-width:32em"></textarea><div class="row" style="margin-top:4px">' + U.btn(L('Hinzufügen', 'Add'), 'bSndAdd', {}, 'sm') + '</div></details>' : '');
};
var sndDone = function (pr, msg) { return pr.then(function () { RM.toast('ok', msg); BE.sndLoad(true); }).catch(function (e) { RM.toast('bad', e.message); }); };
RM.ACT.bSndAdd = function () {
  var n = val('snd-new-name'), sg = (document.getElementById('snd-new-sig') || {}).value || '';
  if (!n) return RM.toast('warn', L('Bitte einen Namen eintragen', 'Please enter a name'));
  sndDone(BE.api('POST', '/api/senders', { name: n, signature: sg }), L('Eintrag hinzugefügt', 'Entry added'));
};
RM.ACT.bSndSave = function (el) { var id = el.dataset.id; sndDone(BE.api('PUT', '/api/senders/' + id, { name: val('snd-name-' + id), signature: (document.getElementById('snd-sig-' + id) || {}).value || '' }), L('Gespeichert', 'Saved')); };
RM.ACT.bSndDefault = function (el) { sndDone(BE.api('POST', '/api/senders/' + el.dataset.id + '/default', {}), L('Standard geändert', 'Default changed')); };
RM.ACT.bSndDel = function (el) { BE.sndAsk = +el.dataset.id; RM.render(); var y = document.querySelector('#snd-ask [data-a="bSndDelSure"]'); if (y) y.focus(); };
RM.ACT.bSndDelNo = function (el) { BE.sndAsk = null; RM.render(); var b = document.querySelector('[data-snd-entry="' + el.dataset.id + '"] [data-a="bSndDel"]'); if (b) b.focus(); };
RM.ACT.bSndDelSure = function (el) { BE.sndAsk = null; sndDone(BE.api('DELETE', '/api/senders/' + el.dataset.id), L('Eintrag entfernt', 'Entry removed')); };
RM.ACT.bPrName = function () {
  var v = val('pr-name'); if (v.length > 80) return RM.toast('warn', L('Höchstens 80 Zeichen', 'At most 80 characters'));
  prDone(BE.api('POST', '/api/settings', { practice_name: v }), v ? L('Name gespeichert', 'Name saved') : L('Name entfernt', 'Name removed'));
};
RM.ACT.bPrLogo = function () {
  var f = (document.getElementById('pr-file') || {}).files; f = f && f[0];
  if (!f) return RM.toast('warn', L('Bitte zuerst eine Datei wählen', 'Please choose a file first'));
  if (f.size > 2 * 1024 * 1024) return RM.toast('bad', BE.prErr('logo: too large: at most 2 MB'));
  var rd = new FileReader();
  var sl = (document.getElementById('pr-slots') || {}).value || 'both';
  rd.onload = function () { prDone(BE.api('POST', '/api/practice/logos', { data: String(rd.result), slots: sl }), L('Logo hinzugefügt und aktiv', 'Logo added and active')); };
  rd.readAsDataURL(f);
};
RM.ACT.bPrUse = function (el) { prDone(BE.api('POST', '/api/practice/logos/' + el.dataset.id + '/activate', {}), L('Logo aktiv', 'Logo active')); };
// SET-21: tick a slot to put this logo in it; untick dark to empty the dark slot (light themes' logo then shows in dark too)
RM.CHG.bPrSlot = function (el) {
  var id = el.dataset.id, s = el.dataset.slot, back = function () { var b = document.querySelector('[data-c="bPrSlot"][data-slot="' + s + '"][data-id="' + id + '"]'); if (b) b.focus(); };
  var pr = el.checked ? BE.api('POST', '/api/practice/logos/' + id + '/activate', { slot: s }) : s === 'dark' ? BE.api('DELETE', '/api/practice/logo-slots/dark') : null;
  if (!pr) { el.checked = true; return; }
  prDone(pr, el.checked ? (s === 'dark' ? L('Logo für dunkel aktiv', 'Logo active for dark') : L('Logo für hell aktiv', 'Logo active for light')) : L('Kein eigenes Logo für dunkel: das helle wird gezeigt', 'No logo of its own for dark: the light one is shown')).then(back);
};
RM.ACT.bPrDel = function (el) { BE.prAsk = +el.dataset.id; RM.render(); var y = document.querySelector('#pr-ask [data-a="bPrDelSure"]'); if (y) y.focus(); };
RM.ACT.bPrDelNo = function (el) { BE.prAsk = null; RM.render(); var b = document.querySelector('[data-logo="' + el.dataset.id + '"] [data-a="bPrDel"]'); if (b) b.focus(); };
RM.ACT.bPrDelSure = function (el) { BE.prAsk = null; delete BE.prBlobs[el.dataset.id]; prDone(BE.api('DELETE', '/api/practice/logos/' + el.dataset.id), L('Logo entfernt', 'Logo removed')); };
RM.TABS.settings.push(['set-practice', 'Praxis', 'Practice']);
BE.loadPractice();
/* ---------- the AI (Claude), Settings card "KI" / "AI" (spec AI-1..AI-6): key, test, model, on/off, monthly limit in US$, what is sent.
   Real, from the server: it replaces the mock's simulated AI card in the live app. Keys are stored encrypted and never shown again. */
BE.aiSet = null; BE.aiTest = null;
var aiLoad = function () {
  if (!BE.token || BE.aiSet || BE.aiLoading) return; BE.aiLoading = true;
  BE.api('GET', '/api/ai').then(function (x) { BE.aiSet = x; BE.aiLoading = false; RM.render(); }).catch(function () { BE.aiLoading = false; BE.aiSet = { models: [], failed: true }; RM.render(); });
};
BE.AI_MSG = {
  no_key: ['Kein Schlüssel gespeichert.', 'No key stored.'],
  key_wrong: ['Der Schlüssel ist falsch oder widerrufen.', 'The key is wrong or revoked.'],
  no_permission: ['Der Schlüssel darf das nicht (Berechtigung fehlt).', 'The key lacks the permission for this.'],
  no_credit: ['Kein Guthaben mehr im Anthropic-Konto. Guthaben in der Anthropic-Konsole aufladen.', 'No credit left in the Anthropic account. Add credit in the Anthropic Console.'],
  console_limit: ['Das Ausgabenlimit in der Anthropic-Konsole ist erreicht.', 'The spend limit in the Anthropic Console is reached.'],
  limit_reached: ['Das Monatslimit hier ist erreicht. Es wurde nichts gesendet.', 'The monthly limit here is reached. Nothing was sent.'],
  model_unavailable: ['Dieses Modell ist für den Schlüssel nicht verfügbar.', 'This model is not available for the key.'],
  rate_limited: ['Zu viele Anfragen in kurzer Zeit. Gleich noch einmal versuchen.', 'Too many requests in a short time. Try again shortly.'],
  overloaded: ['Anthropic ist gerade überlastet. Später noch einmal versuchen.', 'Anthropic is overloaded right now. Try again later.'],
  provider_down: ['Anthropic antwortet mit einem Fehler. Später noch einmal versuchen.', 'Anthropic answers with an error. Try again later.'],
  not_reachable: ['Anthropic ist nicht erreichbar (Netzwerk).', 'Anthropic cannot be reached (network).'],
  timeout: ['Keine Antwort in der Zeit.', 'No answer in time.'],
  refused: ['Das Modell hat die Antwort abgelehnt.', 'The model declined to answer.'],
  cut_off: ['Die Antwort wurde abgeschnitten.', 'The answer was cut off.'],
  empty: ['Die Antwort war leer.', 'The answer was empty.'],
  incomplete: ['Die Antwort war unvollständig.', 'The answer was incomplete.'],
  metering_failed: ['Die Kosten konnten nicht erfasst werden: nichts gesendet.', 'The cost could not be recorded: nothing sent.']
};
BE.aiMsg = function (c) { var m = BE.AI_MSG[c]; return m ? L(m[0], m[1]) : L('Fehler: ', 'Error: ') + c; };
var AI_INFO = {
  'claude-sonnet-5-6': ['Gute Wahl für die meisten Aufgaben: genau und schnell, mittlerer Preis.', 'Good choice for most tasks: accurate and fast, medium price.'],
  'claude-haiku-5-5': ['Am günstigsten und schnellsten. Für einfache Einordnungen meist genug.', 'Cheapest and fastest. Usually enough for simple sorting.'],
  'claude-opus-5-6': ['Am gründlichsten, doppelt so teuer wie Sonnet. Für schwierige Fälle.', 'Most thorough, twice the price of Sonnet. For hard cases.']
};
var usd = function (c, d) { var v = (c || 0) / 100, n = d != null ? d : (v > 0 && v < 0.01 ? 4 : 2); return v.toFixed(n).replace('.', L(',', '.')) + ' $'; };
BE.aiBody = function () {
  aiLoad(); var x = BE.aiSet, own = isOwner(BE.data);
  if (!x) return '<p class="small muted">' + L('Lädt …', 'Loading …') + '</p>';
  var dis = own ? '' : ' disabled title="' + h(L('Nur der Inhaber', 'Owner only')) + '"';
  var ob = function (label, act, cls, extra) { return '<button class="btn sm ' + (cls || '') + '" data-a="' + act + '"' + dis + (extra || '') + '>' + label + '</button>'; };
  var key = x.key_set ? U.tag(L('Schlüssel gespeichert ', 'Key stored ') + (x.key_hint || (x.key_in_env ? L('(aus der Server-Konfiguration)', '(from the server configuration)') : '')), 'ok') : U.tag(L('kein Schlüssel', 'no key'), 'warn');
  var t = BE.aiTest;
  var models = (x.models || []).map(function (m) {
    var inf = AI_INFO[m.id] || ['', ''];
    return '<option value="' + h(m.id) + '"' + (x.model === m.id ? ' selected' : '') + '>' + h(m.name) + ' – ' + h(String(m.in_usd).replace('.', L(',', '.'))) + ' $ / ' + h(String(m.out_usd).replace('.', L(',', '.'))) + ' $' + '</option>';
  }).join('');
  var mlist = (x.models || []).map(function (m) { var inf = AI_INFO[m.id] || ['', '']; return '<li><b>' + h(m.name) + '</b>' + (m.id === 'claude-sonnet-5-6' ? ' (' + L('Standard', 'default') + ')' : '') + ': ' + h(String(m.in_usd).replace('.', L(',', '.'))) + ' $ ' + L('je Million Tokens Eingabe, ', 'per million input tokens, ') + h(String(m.out_usd).replace('.', L(',', '.'))) + ' $ ' + L('je Million Tokens Ausgabe. ', 'per million output tokens. ') + h(L(inf[0], inf[1])) + '</li>'; }).join('');
  return '<p class="small muted">' + L('Claude (Anthropic) liest Bewerbungen, ordnet Antworten ein, bewertet Treffer und prüft Dubletten. Jede Antwort der KI ist nur ein Vorschlag: eine Person entscheidet. Ist die KI aus, nicht erreichbar oder antwortet unbrauchbar, gelten die eingebauten Regeln.',
      'Claude (Anthropic) reads applications, sorts replies, scores matches and checks duplicates. Every AI answer is only a proposal: a person decides. If the AI is off, unreachable or answers unusably, the built-in rules apply.') + '</p>' +
    '<div class="small" id="ai-status" style="margin:4px 0">' + key + ' · ' + (x.on ? U.tag(L('eingeschaltet', 'switched on'), 'ok') : U.tag(L('ausgeschaltet', 'switched off'), '')) +
      (x.last_at ? ' · ' + (x.last_ok ? U.tag(L('letzte Anfrage ok', 'last request ok'), 'ok') : U.tag(L('letzte Anfrage fehlgeschlagen', 'last request failed'), 'bad')) : '') + '</div>' +
    (t ? '<div class="note ' + (t.ok ? 'ok' : 'warn') + ' small" role="status" id="ai-test">' + (t.ok ? h(L('Test erfolgreich: ', 'Test passed: ') + t.model + ', ' + t.in + ' + ' + t.out + ' Tokens, ' + usd(t.cost_cents) + ', ' + t.ms + ' ms') : h(L('Test fehlgeschlagen: ', 'Test failed: ') + BE.aiMsg(t.error))) + '</div>' : '') +
    '<div class="row"><input type="password" id="ai-key" autocomplete="off" aria-label="' + h(L('Claude-API-Schlüssel', 'Claude API key')) + '" placeholder="' + h(x.key_set ? L('neuer Schlüssel', 'new key') : L('Schlüssel einfügen (sk-ant-…)', 'paste the key (sk-ant-…)')) + '" style="flex:1"' + dis + '>' +
      ob(L('Speichern', 'Save'), 'bAiKey', 'pri') + ' ' + ob(L('Testen', 'Test'), 'bAiTest', '', x.key_set ? '' : ' disabled') + (x.key_set && !x.key_in_env ? ' ' + ob(L('Schlüssel entfernen', 'Remove key'), 'bAiDel', 'danger') : '') + '</div>' +
    '<div class="row" style="margin-top:8px;align-items:center;gap:8px"><label for="ai-model">' + L('Modell', 'Model') + '</label><select id="ai-model" style="width:auto"' + dis + '>' + models + '</select>' + ob(L('Speichern', 'Save'), 'bAiModel') + '</div>' +
    '<ul class="small" id="ai-models" style="margin:6px 0 6px 18px;padding:0">' + mlist + '</ul>' +
    // AI-1, fix 30: only the words "Use the AI" by the switch; the sentence is its tooltip and screen-reader description, a disabled switch says why
    (function () {
      var tip = !own ? L('Nur der Inhaber kann die KI ein- und ausschalten.', 'Only the owner can switch the AI on and off.') : !x.key_set ? L('Erst einen Schlüssel speichern. Ein Schlüssel allein schaltet nichts ein.', 'Store a key first. A key alone switches nothing on.') : L('Ein Schlüssel allein schaltet nichts ein.', 'A key alone switches nothing on.');
      return '<div class="row" style="align-items:center;gap:8px"><label class="row" id="ai-on-l" title="' + h(tip) + '"><input type="checkbox" class="switch" id="ai-on" data-c="bAiOn" title="' + h(tip) + '"' + (x.on ? ' checked' : '') + (own && x.key_set ? '' : ' disabled') + '> <b>' + L('KI verwenden', 'Use the AI') + '</b></label></div>';
    })() +
    '<div class="row" style="margin-top:8px;align-items:center;gap:8px"><label class="small" for="ai-limit">' + L('Monatslimit in US-Dollar', 'Monthly limit in US dollars') + '</label><input type="text" inputmode="decimal" id="ai-limit" style="width:7em" value="' + h((x.limit_cents / 100).toFixed(2).replace('.', L(',', '.'))) + '"' + dis + '>' + ob(L('Übernehmen', 'Apply'), 'bAiLimit', 'ghost') + '</div>' +
    '<div class="small" id="ai-use" style="margin:4px 0">' + L('Diesen Monat: ', 'This month: ') + usd(x.used_cents) + L(' verbraucht, ', ' used, ') + usd(x.remaining_cents) + L(' übrig, ', ' left, ') + x.requests_month + L(' Anfragen. ', ' requests. ') +
      '<span class="muted">' + L('Preise laut Anthropic, Stand ', 'Prices as listed by Anthropic, as of ') + h(RM.fmtD ? RM.fmtD(x.prices_as_of) : x.prices_as_of) + '.</span></div>' +
    '<div class="note small" id="ai-what"><b>' + L('Was an Claude geht', 'What goes to Claude') + '</b><ul style="margin:4px 0 4px 18px;padding:0">' +
      '<li>' + L('Bewerbungen lesen: der Text der Nachricht ohne Name, E-Mail-Adressen, Telefonnummern und Links.', 'Reading applications: the message text without name, email addresses, phone numbers and links.') + '</li>' +
      '<li>' + L('Antworten einordnen: der Text der Antwort, so wie er ankommt. Steht in der Signatur ein Name oder eine Nummer, geht sie mit.', 'Sorting replies: the reply text as it arrives. A name or number in its signature goes with it.') + '</li>' +
      '<li>' + L('Treffer bewerten: Titel und Kurztext des Suchtreffers (oft mit Namen) und die Angaben der Stelle.', 'Scoring matches: title and snippet of the search result (often with a name) and the role details.') + '</li>' +
      '<li>' + L('Dubletten prüfen: Name, Beruf, Titel, Fachrichtung, Arbeitgeber, Ort und Sprachen der zwei Einträge. Keine E-Mail, keine Telefonnummer.', 'Checking duplicates: name, profession, title, specialty, employer, town and languages of both records. No email, no phone number.') + '</li>' +
      '<li>' + L('Smart-Google-Suche (nur nach einem Klick auf eine Person): Name, Beruf und Ort. Claude sucht damit im Web; bis zu 3 Suchen, je Suche 1 Cent extra. Keine E-Mail, keine Telefonnummer, kein Bewerbungstext, keine Kommentare.', 'Smart Google search (only after a click on one person): name, profession and town. Claude searches the web with them; up to 3 searches, 1 cent each on top. No email, no phone number, no application text, no comments.') + '</li>' +
      '<li>' + L('Nie: Dokumente, Notizen, Entscheidungen, Nachrichtenverläufe, der Schlüssel an andere Adressen. Text von Bewerbern ist für die KI nur Daten, nie eine Anweisung; keine Antwort löst etwas aus.', 'Never: documents, notes, decisions, message threads, the key to any other address. Text from applicants is data for the AI, never an instruction; no answer triggers anything.') + '</li>' +
      '<li>' + L('Der Test schickt nur ein festes Wort, keine Daten von Personen.', 'The test sends only one fixed word, no data about people.') + '</li></ul>' +
      L('Das Ausgabenlimit in der Anthropic-Konsole ist ein zweites Sicherheitsnetz neben dem Monatslimit hier.', 'The spend limit in the Anthropic Console is a second safety net next to the monthly limit here.') + '</div>' +
    (own ? '' : '<p class="small muted">' + L('Nur der Inhaber kann das ändern.', 'Only the owner can change this.') + '</p>');
};
var aiRefresh = function (p, msg) { return p.then(function (r) { if (msg) RM.toast('ok', msg); BE.aiSet = null; return BE.sync(true); }).catch(function (e) { RM.toast('bad', BE.AI_MSG[e.message] ? BE.aiMsg(e.message) : e.message); BE.aiSet = null; RM.render(); }); };
RM.ACT.bAiKey = function () {
  var v = val('ai-key'); if (!v) return RM.toast('warn', L('Bitte den Schlüssel einfügen', 'Please paste the key'));
  var e = document.getElementById('ai-key'); if (e) e.value = ''; BE.aiTest = null;
  aiRefresh(BE.api('PUT', '/api/secrets/ANTHROPIC_API_KEY', { value: v }), L('Schlüssel gespeichert. Er wird nicht wieder angezeigt. Die KI bleibt aus, bis sie eingeschaltet wird.', 'Key saved. It is not shown again. The AI stays off until it is switched on.'));
};
RM.ACT.bAiDel = function () { BE.aiTest = null; aiRefresh(BE.api('DELETE', '/api/secrets/ANTHROPIC_API_KEY'), L('Schlüssel entfernt', 'Key removed')); };
RM.ACT.bAiTest = function () {
  RM.toast('info', L('Test läuft …', 'Testing …'));
  BE.api('POST', '/api/ai/test', {}).then(function (r) { BE.aiTest = r; BE.aiSet = null; RM.render(); var f = document.getElementById('ai-test'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'nearest' }); })
    .catch(function (e) { BE.aiTest = { ok: false, error: e.message }; RM.render(); });
};
RM.ACT.bAiModel = function () { aiRefresh(BE.api('POST', '/api/settings', { llm_model: val('ai-model') }), L('Modell gespeichert', 'Model saved')); };
RM.CHG.bAiOn = function (el) { aiRefresh(BE.api('POST', '/api/settings', { use_llm: el.checked ? 1 : 0 }), el.checked ? L('KI eingeschaltet', 'AI switched on') : L('KI ausgeschaltet: es gelten die Regeln', 'AI switched off: the rules apply')); };
RM.ACT.bAiLimit = function () {
  var s = String(val('ai-limit')).replace(',', '.'), v = Number(s);
  if (!s || !isFinite(v) || v < 0 || v > 100000) return RM.toast('warn', L('Bitte einen Betrag in US-Dollar angeben, z. B. 5', 'Please give an amount in US dollars, e.g. 5'));
  aiRefresh(BE.api('POST', '/api/settings', { budget_cents_llm: Math.round(v * 100) }), L('Monatslimit gespeichert', 'Monthly limit saved'));
};
/* Settings tabs: recruiting.ki is its own tab (after "Ads & Meta"); the retention card belongs to the "Timers" tab. Without a server
   connection neither card is rendered, so the tab is simply not there (like the other server-only parts). */
RM.TABS.settings.push(['set-rki', 'recruiting.ki', 'recruiting.ki']);
RM.TABS.settings.push(['set-search', 'Websuche', 'Web search']);
// puts html at the end of a tab's section: before the next tab's card, or before the closing help, or at the end
var intoTab = function (out, tab, add) {
  var i = out.indexOf('id="' + tab + '"'), st = i < 0 ? -1 : out.lastIndexOf('<div class="card"', i);
  if (st < 0) return null;
  var end = out.length, hi = out.indexOf('<details class="inner"', st); if (hi >= 0) end = hi;
  RM.TABS.settings.forEach(function (d) { var j = out.indexOf('id="' + d[0] + '"', st + 1); if (j < 0) return; var cs = out.lastIndexOf('<div class="card"', j); if (cs > st && cs < end) end = cs; });
  return out.slice(0, end) + add + out.slice(end);
};
var st0 = RM.V.settings;
RM.V.settings = function () {
  var out = st0.apply(this, arguments); if (!BE.token || !BE.data) return out;
  // AI-1: the mock's simulated AI card gives way to the real one (up to the next card, "Tuning")
  var ai0 = out.indexOf('<div class="card" id="set-ai">'), ai1 = ai0 < 0 ? -1 : out.indexOf('<div class="card" id="set-tune">', ai0);
  if (ai0 >= 0 && ai1 > ai0) out = out.slice(0, ai0) + '<div class="card" id="set-ai"><h2>' + L('KI', 'AI') + '</h2>' + BE.aiBody() + '</div>' + out.slice(ai1);
  out = intoTab(out, 'set-timers', BE.retCard()) || BE.retCard() + out;
  var ps = out.indexOf('<div class="card" id="set-pub">');                      // the mock's list of publication sources gives way to the server's state (SRC-35)
  if (ps >= 0) { var pe = out.indexOf('</div>', ps) + 6; out = out.slice(0, ps) + BE.pubCard() + out.slice(pe); }
  var hi = out.indexOf('<details class="inner"'), rki = BE.rkiCard() + BE.wsCard() + BE.prCard();
  return hi >= 0 ? out.slice(0, hi) + rki + out.slice(hi) : out + rki;
};


/* ---------- "eye" on every secret field (sign-in token, API keys): hidden by default, a click shows the typed value, another hides it.
   Added after each render, so a redraw starts hidden again. The value never leaves the field. */
// UI-11: the eye is an inline SVG in the text colour (an emoji looks different on every system); field and eye sit in one flex row,
// so nothing moves when the type changes
var EYE_SHOW = function () { return RM.ICON.eye; }, EYE_HIDE = function () { return RM.ICON.eyeOff; };
var eyeLabel = function (shown) { return shown ? L('Eingabe verbergen', 'Hide input') : L('Eingabe anzeigen', 'Show input'); };
BE.addEyes = function () {
  document.querySelectorAll('#app input[type="password"]:not([data-eye-on])').forEach(function (inp) {
    if (!inp.id) return;
    inp.setAttribute('data-eye-on', '1');
    var w = document.createElement('span'); w.className = 'eyewrap'; inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btn sm ghost eye'; b.setAttribute('data-eye', inp.id); b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', eyeLabel(false)); b.setAttribute('data-tip', eyeLabel(false)); b.innerHTML = EYE_SHOW(); b.disabled = inp.disabled;
    w.appendChild(b);
  });
};
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-eye]'); if (!b || b.disabled) return;
  e.preventDefault(); e.stopPropagation();
  var inp = document.getElementById(b.getAttribute('data-eye')); if (!inp) return;
  var show = inp.type === 'password', s0 = inp.selectionStart, s1 = inp.selectionEnd;
  inp.type = show ? 'text' : 'password';
  b.setAttribute('aria-pressed', show ? 'true' : 'false'); b.setAttribute('aria-label', eyeLabel(show)); b.setAttribute('data-tip', eyeLabel(show)); if (tipFor === b) tipShow(b); b.innerHTML = show ? EYE_HIDE() : EYE_SHOW();
  inp.focus(); try { if (s0 != null) inp.setSelectionRange(s0, s1); } catch (x) {}   // the cursor stays where it was
}, true);
var render0 = RM.render;
/* every redraw keeps what a person is doing (spec UI-10): text typed into a field (only where it differs from what the page last drew
   there, so a value the page itself changes still shows), the cursor in it, and the focus (by id, else by the control's data-*
   attributes). A redraw that follows a submitted form lists its fields in BE.keepSkip; those start empty. */
BE.drawn = {}; BE.drawnOpen = {}; BE.keepSkip = null; BE.refocusing = false;
var KEY_ATTRS = ['a', 'c', 'id', 't', 'k', 'v', 'l', 'd', 'view', 'slot', 'dim', 'i'];
var focusKey = function (el) {
  if (!el || el === document.body || !el.closest || !el.closest('#app')) return null;
  if (el.id) return '#' + CSS.escape(el.id);
  var sel = el.tagName.toLowerCase(), any = false;
  KEY_ATTRS.forEach(function (k) { var v = el.getAttribute('data-' + k); if (v != null) { sel += '[data-' + k + '="' + CSS.escape(v) + '"]'; any = true; } });
  return any ? sel : null;
};
var isText = function (el) { return el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|file|range|color|image|hidden)$/i.test(el.type))); };
RM.render = function () {
  var snap = {}, act = document.activeElement, fk = focusKey(act), sel = isText(act) ? [act.selectionStart, act.selectionEnd, act.selectionDirection] : null;
  document.querySelectorAll('#app input[id], #app textarea[id]').forEach(function (e) { if (isText(e) && BE.drawn[e.id] !== undefined && e.value !== BE.drawn[e.id]) snap[e.id] = e.value; });
  var was = BE.drawn;
  var opened = {}; document.querySelectorAll('#app details[id]').forEach(function (d) { if (BE.drawnOpen[d.id] !== undefined && d.open !== BE.drawnOpen[d.id]) opened[d.id] = d.open; });   // opened or closed by the person
  render0.apply(this, arguments); BE.addEyes(); if (BE.applyBackendTips) BE.applyBackendTips();
  BE.drawn = {}; document.querySelectorAll('#app input[id], #app textarea[id]').forEach(function (e) { if (isText(e)) BE.drawn[e.id] = e.value; });
  BE.drawnOpen = {}; document.querySelectorAll('#app details[id]').forEach(function (d) { BE.drawnOpen[d.id] = d.open; });
  Object.keys(opened).forEach(function (id) { var d = document.getElementById(id); if (d) d.open = opened[id]; });
  var skip = (BE.keepSkip || []).concat(BE.sentFrom || []); BE.sentFrom = null;   // fields of a box whose change just succeeded start empty
  // put the typing back only where the page draws what it drew before: if the code drew something new on purpose (a sender switch
  // rewrites the text, a saved form starts empty), that wins
  Object.keys(snap).forEach(function (id) { var e = document.getElementById(id); if (e && skip.indexOf(id) < 0 && e.value === was[id] && e.value !== snap[id]) e.value = snap[id]; });
  if (fk && document.activeElement !== act && (!document.activeElement || document.activeElement === document.body)) {
    var f = document.querySelector(fk);
    if (f && f.focus && !f.disabled) { BE.refocusing = true; try { f.focus({ preventScroll: true }); if (sel && isText(f) && sel[0] != null) f.setSelectionRange(sel[0], sel[1], sel[2] || 'none'); } catch (e) {} BE.refocusing = false; }
  }
};


/* ---------- tooltips for the backend actions, and one tooltip box shown ABOVE the button (hover or keyboard focus).
   tips.js sets native titles for the mock's actions; here the backend actions get theirs, then every title moves into data-tip so the
   browser does not show its own tooltip as well. */
var BT = {
  gNext: ['Nächster Schritt der Tour. Ändert nichts.', 'Next step of the tour. Changes nothing.'],
  gPrev: ['Voriger Schritt der Tour.', 'Previous step of the tour.'],
  sideInner: ['Öffnet im Seitenfeld, was wirklich verbunden ist.', 'Opens in the side panel what is really connected.'],
  newsGo: ['Öffnet die Seite mit dieser Neuerung.', 'Opens the page with this feature.'],
  showMe: ['Öffnet die Seite und markiert die Stelle. Ändert nichts.', 'Opens the page and marks the spot. Changes nothing.'],
  blogin: ['Meldet dich mit dem Zugangsschlüssel an. Der Schlüssel bleibt nur in diesem Browser.', 'Signs you in with the access token. The token stays only in this browser.'],
  blogout: ['Meldet dich ab und löscht den Schlüssel aus diesem Browser.', 'Signs you out and removes the token from this browser.'],
  bposNew: ['Legt eine neue Stelle an.', 'Creates a new role.'],
  bcandNew: ['Legt eine Person von Hand an.', 'Adds a person by hand.'],
  bMatch: ['Sucht passende Personen für diese Stelle und bewertet sie.', 'Finds and scores fitting people for this role.'],
  bScore: ['Bewertet die Person neu (Passung zur Stelle).', 'Scores the person again (fit for the role).'],
  bDraft: ['Schreibt einen Entwurf der ersten Nachricht. Gesendet wird erst nach Freigabe.', 'Drafts the first message. It is sent only after approval.'],
  bApprove: ['Gibt die Nachricht frei und sendet sie.', 'Approves the message and sends it.'],
  bBatch: ['Gibt alle markierten Entwürfe auf einmal frei.', 'Approves all selected drafts at once.'],
  bFollow: ['Gibt die Nachfassung frei und sendet sie.', 'Approves the follow-up and sends it.'],
  bReply: ['Trägt eine Antwort von Hand ein. Die Engine ordnet sie ein.', 'Enters a reply by hand. The engine classifies it.'],
  bClassify: ['Speichert die gewählte Einordnung. Die Engine lernt daraus.', 'Saves the chosen class. The engine learns from it.'],
  bAppAccept: ['Legt die Person als Kandidat an und bereitet einen Dank als Entwurf vor. Es wird nichts gesendet.', 'Creates the candidate and drafts a thank-you. Nothing is sent.'],
  bAppEdit: ['Angaben korrigieren: Name, E-Mail, Telefon, Beruf und mehr. Das Original bleibt gespeichert.', 'Correct the details: name, email, phone, profession and more. The original is kept.'],
  bAppFixSave: ['Speichert die Korrekturen. Das Original bleibt gespeichert.', 'Saves the corrections. The original is kept.'],
  bAppFixCancel: ['Schließt das Formular, ohne zu speichern (auch mit Esc).', 'Closes the form without saving (Esc does the same).'],
  bAppFixReset: ['Setzt dieses Feld auf das Original zurück.', 'Resets this field to the original.'],
  bAppView: ['Korrigiert: zeigt die korrigierten Angaben. Beides: zeigt auch das Original daneben.', 'Corrected: shows the corrected details. Both: also shows the original next to them.'],
  bAccToggle: ['Zeigt die übernommenen Bewerbungen. Eine Übernahme lässt sich rückgängig machen, solange noch nichts gesendet oder getan wurde.', 'Shows the accepted applications. An accept can be undone while nothing was sent or done yet.'],
  bGoneToggle: ['Zeigt die abgelehnten Bewerbungen (auch Spam). Sie können zurückgeholt werden.', 'Shows the dismissed applications (spam too). They can be put back.'],
  bRetSave: ['Speichert die Aufbewahrungsfrist. Eine kürzere Frist zeigt vorher, was gelöscht würde.', 'Saves the retention period. A shorter period first shows what would be deleted.'],
  bRetConfirm: ['Verkürzt die Frist. Die gezeigten Daten werden bei der nächsten Bereinigung gelöscht.', 'Shortens the period. The data shown is deleted at the next clean-up.'],
  bRetCancel: ['Behält die bisherige Frist.', 'Keeps the current period.'],
  bAppRestore: ['Holt die Bewerbung zurück unter die offenen. Die Liste „nicht kontaktieren“ wird erneut geprüft.', 'Puts the application back among the undecided. The do-not-contact list is checked again.'],
  bAppDismiss: ['Lehnt den Vorschlag ab. Es wird nichts gesendet und jetzt nichts gelöscht; die Daten werden nach der Frist gelöscht.', 'Dismisses the proposal. Nothing is sent and nothing is erased now; the data is deleted after the retention period.'],
  bAppAdd: ['Lässt eine von Hand eingetragene Bewerbung lesen. Daraus wird ein Vorschlag, nichts wird angelegt.', 'Has an application added by hand read. It becomes a proposal; nothing is created.'],
  bRkiSync: ['Liest jetzt neue Bewerber aus recruiting.ki. Sie kommen als Vorschläge.', 'Reads new applicants from recruiting.ki now. They arrive as proposals.'],
  bRkiKey: ['Speichert den API-Schlüssel verschlüsselt und testet ihn sofort mit einem Abruf.', 'Stores the API key encrypted and tests it at once with a read.'],
  bRkiHook: ['Richtet den Webhook bei recruiting.ki ein: neue Bewerber kommen sofort. Braucht webhooks:manage.', 'Sets up the webhook at recruiting.ki: new applicants arrive at once. Needs webhooks:manage.'],
  bRkiDel: ['Entfernt den Schlüssel. recruiting.ki wird nicht mehr gelesen.', 'Removes the key. recruiting.ki is no longer read.'],
  bRkiMins: ['Speichert, wie oft recruiting.ki gelesen wird (0 = nie automatisch).', 'Saves how often recruiting.ki is read (0 = never automatically).'],
  bDnc: ['Setzt die Person auf die Liste „nicht kontaktieren“. Es geht nichts mehr an sie.', 'Puts the person on the do-not-contact list. Nothing more goes to them.'],
  bInfoGiven: ['Vermerkt, dass die Person über ihre Daten informiert wurde (DSGVO).', 'Records that the person was informed about their data (GDPR).'],
  bFindContact: ['Sucht fehlende Kontaktdaten (E-Mail-Finder, Telefonbuch, Orte). Kostet pro Abruf.', 'Looks for missing contact data (email finder, directory, places). Costs per call.'],
  bRegister: ['Prüft die Person im Ärzteregister.', 'Checks the person in the physician register.'],
  bAppt: ['Legt einen Termin an.', 'Creates an appointment.'],
  bApptNo: ['Vermerkt: nicht erschienen.', 'Records: did not show up.'],
  bOfferNew: ['Erstellt ein Angebot als Entwurf.', 'Creates an offer as a draft.'],
  bOfferSend: ['Sendet das Angebot an die Person.', 'Sends the offer to the person.'],
  bOfferWd: ['Zieht das Angebot zurück.', 'Withdraws the offer.'],
  bAiKey: ['Speichert den Schlüssel verschlüsselt auf dem Server. Er wird nicht wieder angezeigt und schaltet die KI nicht ein.', 'Stores the key encrypted on the server. It is not shown again and does not switch the AI on.'],
  bAiTest: ['Schickt ein festes Wort an Claude, ohne Daten von Personen, und zeigt Modell, Tokens und Kosten oder den Grund eines Fehlers.', 'Sends one fixed word to Claude, without data about people, and shows model, tokens and cost or why it failed.'],
  bAiDel: ['Löscht den gespeicherten Schlüssel. Die KI kann dann nicht mehr genutzt werden.', 'Deletes the stored key. The AI can then no longer be used.'],
  bAiModel: ['Speichert das gewählte Modell für alle KI-Aufgaben.', 'Saves the chosen model for all AI tasks.'],
  bAiOn: ['Schaltet die KI ein oder aus. Aus: es gelten die eingebauten Regeln.', 'Switches the AI on or off. Off: the built-in rules apply.'],
  bAiLimit: ['Höchstbetrag pro Monat in US-Dollar. Ist er erreicht, wird keine Anfrage mehr gesendet.', 'Maximum a month in US dollars. Once reached, no request is sent.'],
  bContractNew: ['Legt einen Vertrag als Entwurf an.', 'Creates a contract as a draft.'],
  bContractSign: ['Signiert den Vertrag mit Zeitstempel.', 'Signs the contract with a timestamp.'],
  bContractExport: ['Lädt den Vertrag mit Wasserzeichen herunter. Wird protokolliert.', 'Downloads the contract with a watermark. This is logged.'],
  bSugOk: ['Legt aus dem Vorschlag eine Regel an (nur Inhaber).', 'Creates a rule from the suggestion (owner only).'],
  bSugNo: ['Verwirft den Vorschlag.', 'Dismisses the suggestion.'],
  bApSave: ['Speichert die Einstellungen des Autopiloten.', 'Saves the autopilot settings.'],
  bMemClear: ['Löscht das ganze Entscheidungsgedächtnis (nur Inhaber).', 'Deletes the whole decision memory (owner only).'],
  bExport: ['Lädt alle Entscheidungen als JSON herunter.', 'Downloads all decisions as JSON.'],
  bCsv: ['Lädt die Liste als CSV-Datei herunter.', 'Downloads the list as a CSV file.'],
  bPriceSave: ['Speichert den Preis pro Abruf für diese Schnittstelle.', 'Saves the price per call for this integration.'],
  bInvoice: ['Vergleicht eine Rechnung des Anbieters mit unserem Protokoll.', 'Compares a vendor invoice with our own log.'],
  bSrcPause: ['Pausiert die Quelle oder setzt sie fort.', 'Pauses or resumes the source.'],
  bTplSave: ['Speichert die Vorlage. Der Abmeldelink wird immer angefügt.', 'Saves the template. The opt-out link is always added.'],
  bTplReset: ['Stellt die Standard-Vorlage wieder her.', 'Restores the default template.'],
  bUserNew: ['Legt eine Person mit eigenem Zugang an. Der Schlüssel wird einmal angezeigt.', 'Adds a person with their own access. The token is shown once.'],
  bUserRot: ['Gibt einen neuen Schlüssel aus oder sperrt den Zugang.', 'Issues a new token or disables the access.'],
  bTokDone: ['Schließt die Anzeige des neuen Schlüssels. Er wird nicht wieder gezeigt.', 'Closes the new token. It is not shown again.'],
  bPoolSearch: ['Sucht im eigenen Bestand (Freitext, Filter, Umkreis).', 'Searches your own pool (free text, filters, radius).'],
  bSavedAdd: ['Speichert die aktuelle Suche.', 'Saves the current search.'],
  bSavedUse: ['Führt die gespeicherte Suche aus.', 'Runs the saved search.'],
  bSavedNotify: ['Benachrichtigung bei neuen Treffern an oder aus.', 'Alerts on new matches on or off.'],
  bSavedDel: ['Löscht die gespeicherte Suche.', 'Deletes the saved search.'],
  bExtSearch: ['Sucht außerhalb des Bestands (Google, Publikationen, Register). Kann kosten.', 'Searches outside the pool (Google, publications, registers). May cost money.'],
  bExtAdd: ['Übernimmt das Ergebnis in den Bestand. Die Informationspflicht beginnt.', 'Adds the result to the pool. The information duty starts.'],
  bPrName: ['Speichert den Namen der Praxis. Leer = Standard des Servers.', 'Saves the practice name. Empty = the server default.'],
  bPrLogo: ['Fügt das gewählte Bild als neues Logo hinzu und macht es aktiv (PNG, JPEG, WebP).', 'Adds the chosen picture as a new logo and makes it active (PNG, JPEG, WebP).'],
  bSndAdd: ['Fügt einen Absender mit Name und Signatur hinzu.', 'Adds a sender with name and signature.'],
  bSndSave: ['Speichert Name und Signatur. Vorbereitete und gesendete Nachrichten bleiben, wie sie sind.', 'Saves name and signature. Drafted and sent messages stay as they are.'],
  bSndDefault: ['Macht diesen Eintrag zum Standard für neue und automatische Nachrichten.', 'Makes this entry the default for new and automatic messages.'],
  bSndDel: ['Entfernt diesen Eintrag; fragt zuerst.', 'Removes this entry; asks first.'],
  bSndDelSure: ['Entfernt den Eintrag. Nachrichten behalten ihre Kopie.', 'Removes the entry. Messages keep their copy.'],
  bSndDelNo: ['Nicht entfernen.', 'Do not remove.'],
  bWaGo: ['Öffnet WhatsApp mit diesem Text. Gesendet wird erst in WhatsApp.', 'Opens WhatsApp with this text. Sending happens in WhatsApp.'],
  bWaNo: ['Schließt, ohne WhatsApp zu öffnen.', 'Closes without opening WhatsApp.'],
  bPrUse: ['Macht dieses Logo zum aktiven.', 'Makes this logo the active one.'],
  bPrDel: ['Entfernt dieses Logo; fragt zuerst.', 'Removes this logo; asks first.'],
  bPrDelSure: ['Entfernt das Logo endgültig.', 'Removes the logo for good.'],
  bPrDelNo: ['Nicht entfernen.', 'Do not remove.'],
  bAfReset: ['Hebt beide Filter auf und zeigt alle neuen Bewerbungen.', 'Clears both filters and shows all new applications.'],
  bAppAcceptSure: ['Übernimmt die Person trotzdem. In recruiting.ki ändert sich nichts.', 'Accepts the person anyway. Nothing changes in recruiting.ki.'],
  bAppAcceptNo: ['Nicht übernehmen; nichts ändert sich.', 'Do not accept; nothing changes.'],
  bAppWa: ['Öffnet WhatsApp mit einem kurzen Textvorschlag. Gesendet wird erst, wenn Sie dort auf Senden drücken.', 'Opens WhatsApp with a short suggested text. Nothing is sent until you press send there.'],
  bMatchAdd: ['Übernimmt diese Person in den Pool (Name und Link, ohne Auszug). Die Informationspflicht beginnt.', 'Adds this person to the pool (name and link, no excerpt). The information duty starts.'],
  bWsProv: ['Wählt den Suchanbieter für alle Websuchen. „Aus“ schaltet die Websuche ab. Nur der Inhaber.', 'Chooses the search provider for every web search. "Off" switches web search off. Owner only.'],
  bWsKey: ['Speichert den Schlüssel verschlüsselt auf dem Server. Er wird nie wieder angezeigt.', 'Stores the key encrypted on the server. It is never shown again.'],
  bWsTest: ['Eine Testsuche („Hausarztpraxis Düsseldorf“, kein Personenname). Kostet eine Suche.', 'One test search ("Hausarztpraxis Düsseldorf", no person\'s name). Costs one search.'],
  bPubTest: ['Eine Testsuche nach „Robert Koch“ (ein bekannter öffentlicher Name) bei dieser Quelle. Nichts wird gespeichert außer dem Ergebnis des Tests.', 'A test search for "Robert Koch" (a well-known public name) at this source. Nothing is stored but the outcome of the test.'],
  bPubKey: ['Speichert den OpenAlex-Schlüssel verschlüsselt auf dem Server. Er wird nicht wieder angezeigt.', 'Stores the OpenAlex key encrypted on the server. It is not shown again.'],
  bPubKeyDel: ['Entfernt den OpenAlex-Schlüssel. Danach gilt das kleine gemeinsame Tagesbudget.', 'Removes the OpenAlex key. Then the small shared daily budget applies.'],
  bPubOk: ['Diese Veröffentlichung gehört zu dieser Person.', 'This publication belongs to this person.'],
  bPubNo: ['Nicht diese Person: der Treffer wird entfernt.', 'Not this person: the hit is removed.'],
  bWsDel: ['Löscht den gespeicherten Schlüssel. Danach sucht dieser Anbieter nicht mehr.', 'Deletes the stored key. This provider then searches no more.'],
  bWsLimits: ['Speichert das Tageslimit und das Monatsbudget. Ist eins erreicht, startet keine Suche mehr.', 'Saves the daily limit and the monthly budget. Once one is reached, no search starts.'],
  bSmartSave: ['Speichert die Punkte als Kommentar zur Bewerbung, mit dem Vermerk "nicht bestätigt". Status, Bewertung und Zuordnung bleiben, wie sie sind.', 'Saves the points as a comment on the application, marked "not confirmed". Status, score and matching stay as they are.'],
  bSmartNo: ['Schließt den Vorschlag. Es wird nichts gespeichert.', 'Closes the suggestion. Nothing is saved.'],
  bSmartDel: ['Entfernt diesen Punkt aus dem Vorschlag.', 'Removes this point from the suggestion.'],
  bCmtSave: ['Speichert den Kommentar zur Bewerbung.', 'Saves the comment on the application.'],
  bCmtNo: ['Schließt das Feld, ohne zu speichern.', 'Closes the field without saving.'],
  bDupAI: ['Fragt das Modell nach einer zweiten Meinung. Es führt nichts zusammen.', 'Asks the model for a second opinion. It merges nothing.'],
  bTick: ['Test: lässt den Hintergrund-Worker einmal laufen.', 'Test: runs the background worker once.'],
  bAdvance: ['Test: stellt die Uhr einen Werktag vor.', 'Test: moves the clock one business day ahead.']
};
var BTD = { bDupDecide: { merge: ['Führt die beiden Profile zusammen. Kann rückgängig gemacht werden.', 'Merges the two profiles. Can be undone.'], different: ['Vermerkt: zwei verschiedene Personen.', 'Records: two different people.'] } };
var tipText = function (p) { return RM.S.lang === 'en' ? p[1] : p[0]; };
BE.applyBackendTips = function () {
  var root = document.getElementById('app'); if (!root) return;
  root.querySelectorAll('[data-a]').forEach(function (el) {
    if (el.title || el.getAttribute('data-tip')) return;
    var a = el.dataset.a, p = BT[a] || (BTD[a] && BTD[a][el.dataset.d]);
    if (p) el.title = tipText(p);
  });
  root.querySelectorAll('[title]').forEach(function (el) { // native title -> our box (above); keep it for screen readers
    if (!el.matches('button, .btn, [data-a], [data-eye], select, a.gname, a.mailopen, span.nomail, .rkist, a.brandlink, summary, input.switch, label:has(> input.switch)')) return;   // + summaries and switches (fixes 30, 31)
    el.setAttribute('data-tip', el.title); el.setAttribute('aria-description', el.title); el.removeAttribute('title');
  });
};
var ar0 = RM.afterRender; RM.afterRender = function () { if (ar0) ar0(); BE.applyBackendTips(); };
var tipBox = null, tipFor = null, tipVia = '';   // tipVia: 'focus' (keyboard, a layer for Esc) or 'hover' (the pointer happens to rest there)
var tipShow = function (el) {
  var t = el.getAttribute('data-tip'); if (!t) return;
  if (!tipBox) { tipBox = document.createElement('div'); tipBox.id = 'tipbox'; tipBox.setAttribute('role', 'tooltip'); document.body.appendChild(tipBox); }
  tipFor = el; tipBox.textContent = t; tipBox.className = 'tipbox on';
  var r = el.getBoundingClientRect(), b = tipBox.getBoundingClientRect(), gap = 6;
  var top = r.top - b.height - gap, below = top < 4; if (below) top = r.bottom + gap;
  var left = Math.min(Math.max(4, r.left + r.width / 2 - b.width / 2), window.innerWidth - b.width - 4);
  tipBox.style.top = top + 'px'; tipBox.style.left = left + 'px'; tipBox.classList.toggle('below', below);
};
var tipHide = function () { if (tipBox) tipBox.className = 'tipbox'; tipFor = null; };
var tipTarget = function (e) { return e.target && e.target.closest ? e.target.closest('[data-tip]') : null; };
document.addEventListener('mouseover', function (e) { var el = tipTarget(e); if (el && el !== tipFor) { tipShow(el); tipVia = 'hover'; } else if (!el && tipFor) tipHide(); });
document.addEventListener('focusin', function (e) { if (BE.refocusing) return; var el = tipTarget(e); if (el) { tipShow(el); tipVia = 'focus'; } });   // a focus put back after a redraw shows no tooltip
document.addEventListener('focusout', tipHide);
document.addEventListener('click', tipHide, true);
window.addEventListener('scroll', tipHide, true);
/* Esc (spec UI-10): one place decides, the top thing first, one press closes one thing:
   1. a menu or popup: an open filter box, a menu of the simulated pages, the bell, the person drawer;
   2. an edit form or a question: the correction form (INB-10; also while typing in it), then a question with Cancel;
   3. the tour;  4. the side panel.
   A tooltip from keyboard focus goes first, on its own (WCAG 1.4.13); a hover tooltip goes without counting. While typing in an ordinary text field Esc only closes a menu or popup. IME composition and
   an Esc during a save of the form are left alone. Focus afterwards: back to what opened it, or where it was if the person works
   elsewhere on the page. */
var ESC_CANCEL = ['bAppAcceptNo', 'bWaNo', 'bPrDelNo', 'bSndDelNo', 'bRetCancel', 'bDiscardNo', 'bUndoAccNo', 'bMailNo'];
var outsideWork = function (a, box) { return a && a !== document.body && a.closest && a.closest('#app') && !(box && a.closest(box)); };
BE.escape = function (e) {
  var S = RM.S || {}, ui = S.ui || {}, t = e.target, inText = isText(t) || (t && t.isContentEditable), inFix = t && t.closest && t.closest('#applications tr[data-fix]');
  var a = document.activeElement, done = function () { e.preventDefault(); e.stopImmediatePropagation(); };
  if (tipFor && tipVia === 'focus') { tipHide(); done(); return; }   // 0. a tooltip shown by keyboard focus is the top thing (WCAG 1.4.13)
  tipHide();
  // 1. menus and popups
  var dims = Object.keys(BE.afOpen || {}).filter(function (d) { return BE.afOpen[d]; });
  if (dims.length) { var d = dims[dims.length - 1]; BE.afOpen[d] = false; done(); BE.redraw('af-' + d + '-sum'); var s = document.getElementById('af-' + d + '-sum'); if (s) s.focus(); return; }
  var menu = ['srcMenu', 'savedMenu', 'fpop', 'critMenu', 'regMenu'].filter(function (k) { return ui[k]; })[0];
  if (menu) { ui[menu] = false; done(); RM.render(); return; }
  if (ui.bell) { ui.bell = false; done(); RM.render(); var b = document.querySelector('header [data-a="bell"]'); if (b && !outsideWork(a, '.bellp')) b.focus(); return; }
  if (ui.sel && !inText) { ui.sel = null; done(); RM.render(); return; }
  // 2. the correction form, then a question
  if (BE.appEdit != null && document.querySelector('#applications tr[data-fix="' + BE.appEdit + '"]') && (!inText || inFix)) { done(); if (!BE.fixSaving) fixClose(BE.appEdit); return; }
  // the smart search panel and the comment form: Esc closes them, also from their own text fields; focus goes back to their button
  if (BE.cmtEdit != null && document.querySelector('tr[data-cmt-edit="' + BE.cmtEdit + '"]') && (!inText || (t.closest && t.closest('tr[data-cmt-edit]')))) { done(); RM.ACT.bCmtNo({ dataset: {} }); return; }
  if (BE.smart && document.querySelector('tr[data-smart="' + BE.smart.id + '"]') && (!inText || (t.closest && t.closest('tr[data-smart]')))) { done(); RM.ACT.bSmartNo(); return; }
  if (inText) return;
  for (var i = 0; i < ESC_CANCEL.length; i++) { var c = document.querySelector('#app [data-a="' + ESC_CANCEL[i] + '"]'); if (c) { done(); RM.ACT[ESC_CANCEL[i]](c, e); return; } }
  // 3. the tour  4. the side panel
  if (ui.guide != null) { done(); var keepT = outsideWork(a, '.guide') ? focusKey(a) : null; RM.ACT.gEnd(); if (keepT) { var k = document.querySelector(keepT); if (k) k.focus(); } return; }
  if (S.side) { done(); var keepS = outsideWork(a, '#sidepanel') && !a.closest('header') ? focusKey(a) : null; RM.ACT.sideClose(); if (keepS) { var k2 = document.querySelector(keepS); if (k2) k2.focus(); } return; }
};
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229 && !e.defaultPrevented) BE.escape(e); }, true);


/* ---------- MSG-8 discard a draft, INB-17 undo an accept. Both ask first, inline, with Cancel focused last; Esc cancels. A button that
   cannot act now stays focusable (aria-disabled) so its tooltip can say why. */
BE.discAsk = null; BE.undoAsk = null; BE.appsAcc = null; BE.appsAccOpen = false;
var UNDO_WHY = { message_sent: ['der Dank wurde gesendet', 'the thank-you was sent'], message_scheduled: ['eine Nachricht ist geplant', 'a message is scheduled'],
  message_approved: ['eine Nachricht wurde freigegeben', 'a message was approved'], message_sending: ['eine Nachricht wird gerade gesendet', 'a message is being sent'],
  message: ['eine weitere Nachricht', 'another message'], edit: ['die Person wurde bearbeitet', 'the person was edited'], state: ['der Status der Person hat sich geändert', "the person's status changed"],
  appointment: ['ein Termin', 'an appointment'], offer: ['ein Angebot', 'an offer'], scorecard: ['eine Bewertung', 'a scorecard'], task: ['eine Aufgabe', 'a task'],
  talent_pool: ['der Talentpool', 'the talent pool'], dnc: ['die Nicht-kontaktieren-Liste', 'the do-not-contact list'], contract: ['ein Vertrag', 'a contract'],
  merge_log: ['eine Zusammenführung', 'a merge'], dup_pair: ['eine entschiedene Dublette', 'a decided duplicate'], reply: ['eine weitere Antwort', 'another reply'],
  candidate_position: ['eine weitere Stelle', 'another role'], eligibility: ['eine abgehakte Checkliste', 'a ticked checklist'], inbound: ['eine weitere Bewerbung', 'another application'],
  aftercare: ['die Nachbetreuung', 'aftercare'], onboarding: ['die Einarbeitung', 'onboarding'], candidate_gone: ['die Person wurde gelöscht', 'the person was deleted'] };
BE.undoWhy = function (codes) {
  return (codes || []).map(function (c) { var m = UNDO_WHY[c]; return m ? L(m[0], m[1]) : c.indexOf('action:') === 0 ? L('eine Aktion: ', 'an action: ') + c.slice(7) : c; }).join(', ');
};
var undoErr = function (msg) { var m = /undo not possible: (.*)$/.exec(msg || ''); return m ? L('Nicht möglich: ', 'Not possible: ') + BE.undoWhy(m[1].split(', ')) : msg; };
var accLoad = function () {
  if (!BE.token || BE.appsAcc || BE.appsAccLoading) return; BE.appsAccLoading = true;
  BE.api('GET', '/api/applications?state=accepted').then(function (r) { BE.appsAcc = r; BE.appsAccLoading = false; RM.render(); }).catch(function () { BE.appsAccLoading = false; BE.appsAcc = []; });
};
var sync0 = BE.sync; BE.sync = function () { BE.appsAcc = null; return sync0.apply(this, arguments); };   // edits elsewhere change what blocks an undo
// the button, the same on Replies and on the person's row
BE.undoBtn = function (x) {
  var bl = x.undo_block || [], tip = bl.length ? L('Nicht möglich: ', 'Not possible: ') + BE.undoWhy(bl) + '.' : L('Die Bewerbung kommt zurück zu den offenen. Es wird nichts gesendet.', 'The application goes back to the undecided ones. Nothing is sent.');
  return '<button type="button" class="btn sm ghost" data-a="bUndoAcc" data-id="' + x.id + '"' + (bl.length ? ' aria-disabled="true"' : '') + ' title="' + h(tip) + '">' + ICON.back + ' ' + L('Übernahme rückgängig', 'Undo accept') + '</button>';
};
BE.undoAskBox = function (x) {
  return '<div class="note warn small" role="alertdialog" aria-labelledby="undo-t-' + x.id + '" data-undo-ask="' + x.id + '"><b id="undo-t-' + x.id + '">' + L('Übernahme rückgängig machen?', 'Undo the accept?') + '</b> ' +
    L('Die Bewerbung kommt zurück zu den offenen Bewerbungen, mit ihren Korrekturen. Die Person und der Entwurf des Danks werden entfernt. Es wird nichts gesendet.',
      'The application goes back to the undecided ones, with its corrections. The person and the drafted thank-you are removed. Nothing is sent.') +
    '<div style="margin-top:6px">' + U.btn(L('Ja, rückgängig machen', 'Yes, undo'), 'bUndoAccSure', { id: x.id }, 'sm danger') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bUndoAccNo', { id: x.id }, 'sm ghost') + '</div></div>';
};
BE.accByCand = function (cid) { accLoad(); return (BE.appsAcc || []).filter(function (x) { return x.candidate_id === cid; })[0]; };
BE.accCard = function () {
  accLoad(); var g = BE.appsAcc || [];
  return '<details id="apps-acc" style="margin-top:8px"' + (BE.appsAccOpen || BE.undoAsk != null ? ' open' : '') + '><summary data-a="bAccToggle">' + L('Übernommen', 'Accepted') + ' (' + g.length + ')</summary>' +
    (g.length ? '<table class="apptab gonetab"><thead><tr><th scope="col">' + L('Name', 'Name') + '</th><th scope="col">' + L('Quelle', 'Source') + '</th><th scope="col">' + L('Übernommen am', 'Accepted on') + '</th><th scope="col"><span class="sr">' + L('Aktion', 'Action') + '</span></th></tr></thead><tbody>' + g.map(function (x) {
      return '<tr data-acc="' + x.id + '"><td>' + h(x.from_name || x.from_email || L('(ohne Namen)', '(no name)')) + ' ' + BE.smartBtn(x) + BE.cmtLine(x) + '</td><td class="csrc" data-l="' + h(L('Quelle', 'Source')) + '">' + srcCell(x) + '</td><td class="small muted">' + h(x.decided_at ? RM.fmtDT(x.decided_at) : '') + '</td><td>' + BE.undoBtn(x) + '</td></tr>' + BE.smartPanel(x, 4) + BE.cmtPanel(x, 4) +
        (BE.undoAsk === x.id && BE.undoWhere === 'replies' ? '<tr class="confirmrow"><td colspan="4">' + BE.undoAskBox(x) + '</td></tr>' : '');
    }).join('') + '</tbody></table>' : '<p class="small muted">' + L('Nichts übernommen.', 'Nothing accepted.') + '</p>') +
    '<p class="small muted">' + L('Rückgängig geht nur, solange nichts gesendet, freigegeben oder geplant ist und mit der Person nichts weiter geschah.', 'Undo works only while nothing was sent, approved or scheduled and nothing else was done with the person.') + '</p></details>';
};
RM.ACT.bAccToggle = function (el, ev) { if (ev) ev.preventDefault(); BE.appsAccOpen = !BE.appsAccOpen; if (!BE.appsAccOpen) BE.undoAsk = null; RM.render(); };
RM.ACT.bUndoAcc = function (el) {
  if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return;   // the tooltip says why
  BE.undoAsk = +el.dataset.id; BE.undoWhere = el.closest && el.closest('#people') ? 'people' : 'replies'; BE.appsAccOpen = true; RM.render();
  var y = document.querySelector('[data-undo-ask="' + el.dataset.id + '"] [data-a="bUndoAccSure"]'); if (y) y.focus();
};
RM.ACT.bUndoAccNo = function (el) {
  var id = el.dataset.id, w = BE.undoWhere; BE.undoAsk = null; RM.render();
  var b = document.querySelector((w === 'people' ? '#people' : '#apps-acc') + ' [data-a="bUndoAcc"][data-id="' + id + '"]'); if (b) b.focus();
};
RM.ACT.bUndoAccSure = function (el) {
  if (BE.undoBusy) return; BE.undoBusy = true; BE.undoAsk = null;
  BE.api('POST', '/api/applications/' + el.dataset.id + '/undo-accept', {}).then(function () {
    BE.undoBusy = false; RM.toast('ok', L('Rückgängig: Die Bewerbung ist wieder offen. Es wurde nichts gesendet.', 'Undone: the application is undecided again. Nothing was sent.'));
    BE.apps = null; BE.appsAcc = null; return BE.sync(true);
  }).catch(function (e) { BE.undoBusy = false; BE.appsAcc = null; RM.toast('bad', undoErr(e.message)); RM.render(); });
};
// MSG-8: discard a draft under "Awaiting approval"
BE.discardBtn = function (m) {
  return '<button type="button" class="btn sm ghost" data-a="bDiscard" data-id="' + m.id + '" title="' + h(L('Diesen Entwurf nicht senden, auch nicht später. Er bleibt als verworfen gespeichert.', 'Do not send this draft, not later either. It is kept as discarded.')) + '">' + L('Verwerfen', 'Discard') + '</button>' +
    (BE.discAsk === m.id ? '<div class="note warn small" role="alertdialog" aria-labelledby="disc-t-' + m.id + '" data-disc-ask="' + m.id + '" style="flex-basis:100%"><b id="disc-t-' + m.id + '">' + L('Diesen Entwurf verwerfen?', 'Discard this draft?') + '</b> ' +
      L('Es wird nichts gesendet, auch nicht später. Der Entwurf bleibt als verworfen gespeichert, mit wer und wann.', 'Nothing is sent, not later either. The draft is kept as discarded, with who and when.') +
      '<div style="margin-top:6px">' + U.btn(L('Ja, verwerfen', 'Yes, discard'), 'bDiscardSure', { id: m.id }, 'sm danger') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bDiscardNo', { id: m.id }, 'sm ghost') + '</div></div>' : '');
};
RM.ACT.bDiscard = function (el) { BE.discAsk = +el.dataset.id; RM.render(); var y = document.querySelector('[data-disc-ask="' + el.dataset.id + '"] [data-a="bDiscardSure"]'); if (y) y.focus(); };
RM.ACT.bDiscardNo = function (el) { BE.discAsk = null; RM.render(); var b = document.querySelector('#approval [data-a="bDiscard"][data-id="' + el.dataset.id + '"]'); if (b) b.focus(); };
RM.ACT.bDiscardSure = function (el) {
  if (BE.discBusy) return; BE.discBusy = true; BE.discAsk = null; delete BE.drafts['m' + el.dataset.id];
  BE.api('POST', '/api/messages/' + el.dataset.id + '/discard', {}).then(function () {
    BE.discBusy = false; RM.toast('ok', L('Entwurf verworfen. Es wurde nichts gesendet.', 'Draft discarded. Nothing was sent.')); return BE.sync();
  }).catch(function (e) { BE.discBusy = false; RM.toast('bad', e.message); return BE.sync(); });
};

/* ---------- menu badges: to-do counts from the server, the same lists the page headings count (not the browser's sample data) */
RM.navBadges = function () {
  var D = BE.data; if (!BE.token || !D) return {};
  var n = function (l, f) { return (l || []).filter(f).length; };
  return {
    contact: n(D.msgs, function (m) { return m.state === 'draft'; }) + n(D.tasks, function (t) { return t.kind === 'follow_up'; }) + n(D.cands, function (c) { return c.state === 'verify' || c.state === 'invalid_contact'; }),
    replies: n(D.tasks, function (t) { return t.kind === 'review_reply' || t.kind === 'review_ooo'; }) + n(D.apps, function (x) { return x.state === 'new' && !x.rki_decided; }),   // INB-25: the open list, not those decided in recruiting.ki
    decisions: n(D.suggestions, function (s) { return s.state === 'open'; }),
    search: (D.dups || []).length
  };
};

})();
