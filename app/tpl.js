/* Message templates (spec SET-22): their own Settings tab #/settings/set-tpl, the email and WhatsApp panel on Replies, and
   "Turn message into template". Ready-made templates: the three the app uses for automatic messages (first, follow, ack) and three
   for Replies (docs, call, reject); the owner's own ones are never sent automatically. Nothing here sends anything: the panel on
   Replies only opens the mail program or WhatsApp with the text. A pasted message is kept in memory only, never stored. */
(function () {
var BE = RM.BE, h = RM.esc, L = function (a, b) { return RM.L(a, b); }, U = RM.U;
var isOwner = function () { var D = BE.data; return D && D.state && D.state.user.role === 'owner'; };
var ownerOnly = function () { return isOwner() ? '' : ' disabled title="' + h(L('Nur der Inhaber', 'Owner only')) + '"'; };

/* ---------- data */
BE.mtpl = null;
BE.mtplLoad = function (force) {
  if (!BE.token || (BE.mtpl && !force) || BE.mtplLoading) return; BE.mtplLoading = true;
  return BE.api('GET', '/api/msg-templates').then(function (r) { BE.mtpl = r; BE.mtplLoading = false; RM.render(); return r; })
    .catch(function () { BE.mtplLoading = false; });
};
var PH = { name: ['Name der Person', "Person's name"], clinic: ['Praxisname', 'Practice name'], signature: ['Signatur', 'Signature'],
  role: ['Stelle', 'Role'], missing: ['Fehlende Unterlagen', 'Missing documents'] };
var AUTO_PH = ['name', 'clinic', 'signature'], ALL_PH = ['name', 'clinic', 'signature', 'role', 'missing'];
var phOf = function (id) { var r = readyOf(id); return r && r.auto ? AUTO_PH : ALL_PH; };
var readyOf = function (id) { var k = /^r:(\w+)$/.exec(id || ''); return k && BE.mtpl ? BE.mtpl.ready.filter(function (r) { return r.kind === k[1]; })[0] : null; };
var ownOf = function (id) { var k = /^o:(\d+)$/.exec(id || ''); return k && BE.mtpl ? BE.mtpl.own.filter(function (r) { return r.id === +k[1]; })[0] : null; };
var nameOf = function (id) { var r = readyOf(id); if (r) return L(r.name_de, r.name_en); var o = ownOf(id); return o ? o.name : ''; };
var bodyOf = function (id, lang) {
  var r = readyOf(id); if (r) return r[lang].body;
  var o = ownOf(id); if (!o) return ''; var b = o['body_' + lang]; return b || o['body_' + (lang === 'en' ? 'de' : 'en')] || '';
};

/* ---------- filling: the rules for empty values (SET-22). An empty name drops the placeholder with its space ("Guten Tag,");
   an empty role drops "als"/"as" with it; an empty practice reads "unserer Praxis" / "our practice"; an empty signature is the
   practice name, else "Ihr Praxisteam" / "Your practice team"; empty missing documents read "weitere Unterlagen" / "further
   documents". Then spaces before punctuation and double spaces go. */
var FALL = { clinic: ['unserer Praxis', 'our practice'], signature: ['Ihr Praxisteam', 'Your practice team'], missing: ['weitere Unterlagen', 'further documents'] };
BE.tplParts = function (body, v, lang) {
  var en = lang === 'en', b = String(body || '');
  var val = { name: String(v.name || '').trim(), role: String(v.role || '').trim(), clinic: String(v.clinic || '').trim(),
    signature: String(v.signature || '').trim(), missing: String(v.missing || '').trim() };
  if (!val.role) b = b.replace(/[ \t]+(als|as)[ \t]+\{\{role\}\}/g, '').replace(/\{\{role\}\}/g, '');
  if (!val.name) b = b.replace(/[ \t]*\{\{name\}\}/g, '');
  if (!val.signature) val.signature = val.clinic || FALL.signature[en ? 1 : 0];
  if (!val.clinic) val.clinic = FALL.clinic[en ? 1 : 0];
  if (!val.missing) val.missing = FALL.missing[en ? 1 : 0];
  var out = [], re = /\{\{(\w+)\}\}/g, m, last = 0;
  while ((m = re.exec(b))) { out.push([b.slice(last, m.index), null]); out.push([val[m[1]] != null ? val[m[1]] : m[0], val[m[1]] != null ? m[1] : null]); last = re.lastIndex; }
  out.push([b.slice(last), null]);
  return out.map(function (p) { return p[1] ? p : [p[0].replace(/[ \t]+([,.!?;:])/g, '$1').replace(/[ \t]{2,}/g, ' '), null]; });
};
BE.tplFill = function (body, v, lang) { return BE.tplParts(body, v, lang).map(function (p) { return p[0]; }).join('').replace(/[ \t]+([,.!?;:])/g, '$1').replace(/^[ \t]+|[ \t]+$/gm, ''); };
var prevHtml = function (body, v, lang) {
  return BE.tplParts(body, v, lang).map(function (p) {
    return p[1] ? '<mark class="ph" title="' + h(L('Platzhalter: ', 'Placeholder: ') + L(PH[p[1]][0], PH[p[1]][1])) + '">' + h(p[0]) + '</mark>' : h(p[0]);
  }).join('');
};
// the browser's own check, the same rules as the server's (which decides)
BE.tplProblem = function (body, allowed, emptyOK) {
  var b = String(body || '').trim(), n = Array.from(b).length;
  if (!b) return emptyOK ? '' : L('Der Text darf nicht leer sein.', 'The text must not be empty.');
  if (n < 20 || n > 2000) return L('Der Text braucht 20 bis 2000 Zeichen (jetzt ' + n + ').', 'The text needs 20 to 2000 characters (now ' + n + ').');
  if (/(https?:\/\/|www\.)/i.test(b)) return L('Keine Links: den Abmelde-Link fügt die App selbst an.', 'No links: the app adds the opt-out link itself.');
  if (/<\s*\/?\s*[a-zA-Z!]/.test(b)) return L('Kein HTML im Text.', 'No HTML in the text.');
  var bad = (b.match(/\{\{([^}]*)\}\}/g) || []).map(function (p) { return p.slice(2, -2).trim(); }).filter(function (p) { return allowed.indexOf(p) < 0; });
  if (bad.length) return L('Unbekannter Platzhalter {{' + bad[0] + '}}. Erlaubt: ', 'Unknown placeholder {{' + bad[0] + '}}. Allowed: ') + allowed.map(function (p) { return '{{' + p + '}}'; }).join(', ');
  return '';
};
// the made-up person of the preview
var SAMPLE = function (lang) {
  var s = BE.senderDefault ? BE.senderDefault() : null, en = lang === 'en';
  return { name: 'Erika Beispiel', role: en ? 'medical assistant (MFA)' : 'MFA', missing: en ? 'CV, certificates' : 'Lebenslauf, Zeugnisse',
    clinic: s ? s.effective_name : ((BE.practice || {}).name || ''), signature: s ? s.signature : '' };
};

/* ---------- the Settings tab */
BE.te = null;          // the editor: {sel, name, de, en, sugg, replaced, del, last}
BE.tePaste = '';       // the pasted message: memory only, never saved, never in the address or the browser's storage
var teLoad = function (id) {
  if (id === 'new') { BE.te = { sel: 'new', name: '', de: '', en: '', sugg: false, last: 'de' }; return; }
  var o = ownOf(id), r = readyOf(id);
  BE.te = { sel: id, name: o ? o.name : '', de: r ? r.de.body : o ? o.body_de : '', en: r ? r.en.body : o ? o.body_en : '', sugg: false, last: 'de' };
};
var teDirty = function () {
  var t = BE.te; if (!t) return false; if (t.sel === 'new') return !!(t.de || t.en || t.name);
  var o = ownOf(t.sel), r = readyOf(t.sel);
  return r ? (t.de !== r.de.body || t.en !== r.en.body) : o ? (t.de !== o.body_de || t.en !== o.body_en || t.name !== o.name) : false;
};
var AI_WHY = { ai_off: ['Die KI ist ausgeschaltet (Einstellungen, KI).', 'The AI is switched off (Settings, AI).'], no_key: ['Kein Claude-Schlüssel hinterlegt.', 'No Claude key stored.'],
  limit: ['Das Monatslimit der KI ist erreicht.', "The AI's monthly limit is reached."], failed: ['Die Antwort der KI war nicht brauchbar.', "The AI's answer could not be used."] };
var REPL = { name: ['Name', 'name'], practice: ['Praxis', 'practice'], signature: ['Signatur', 'signature'], email: ['E-Mail', 'email'], phone: ['Telefon', 'phone'], link: ['Link', 'link'] };
var usdOf = function (c) { var v = (c || 0) / 100; return v.toFixed(v > 0 && v < 0.01 ? 4 : 2).replace('.', L(',', '.')) + ' $'; };

BE.tplTab = function () {
  BE.mtplLoad(); BE.sndLoad && BE.sndLoad();
  var M = BE.mtpl, own = isOwner();
  if (!M) return '<div class="card" id="set-tpl"><h2>' + L('Vorlagen', 'Templates') + '</h2><p class="muted">' + L('Lädt …', 'Loading …') + '</p></div>';
  if (!BE.te || (BE.te.sel !== 'new' && !readyOf(BE.te.sel) && !ownOf(BE.te.sel))) teLoad('r:first');
  var t = BE.te, r = readyOf(t.sel), o = ownOf(t.sel), ph = phOf(t.sel);
  var item = function (id, label, tag) {
    return '<li><button type="button" class="tplitem' + (t.sel === id ? ' on' : '') + '" data-a="bTplPick" data-id="' + id + '" aria-current="' + (t.sel === id) + '">' + h(label) + (tag || '') + '</button></li>';
  };
  var list = '<div class="tpllist"><h3 class="small">' + L('Fertige Vorlagen', 'Ready-made templates') + '</h3><ul>' +
    M.ready.map(function (x) {
      return item('r:' + x.kind, L(x.name_de, x.name_en), (x.auto ? ' ' + U.tag(L('automatisch', 'automatic'), 'info') : '') + (x.de.overridden || x.en.overridden ? ' ' + U.tag(L('angepasst', 'customised'), '') : ''));
    }).join('') + '</ul><h3 class="small">' + L('Eigene Vorlagen', 'Own templates') + ' (' + M.own.length + ')</h3><ul>' +
    M.own.map(function (x) { return item('o:' + x.id, x.name, (!x.body_de || !x.body_en) ? ' ' + U.tag(x.body_de ? 'DE' : 'EN', '') : ''); }).join('') +
    (t.sel === 'new' ? item('new', t.name || L('Neue Vorlage', 'New template'), ' ' + U.tag(t.sugg ? L('Vorschlag', 'Suggestion') : L('neu', 'new'), 'warn')) : '') + '</ul>' +
    '<button type="button" class="btn sm" data-a="bTplNew" title="' + h(L('Eine eigene Vorlage anlegen. Sie wird nie automatisch gesendet.', 'Create an own template. It is never sent automatically.')) + '"' + ownerOnly() + '>+ ' + L('Neue Vorlage', 'New template') + '</button></div>';
  var phBtns = '<div class="row tplph" role="group" aria-label="' + h(L('Platzhalter einfügen', 'Insert a placeholder')) + '">' + ph.map(function (p) {
    return '<button type="button" class="btn sm ghost" data-a="bTplPh" data-ph="' + p + '" title="' + h(L('Fügt {{' + p + '}} an der Schreibmarke ein: ', 'Inserts {{' + p + '}} at the cursor: ') + L(PH[p][0], PH[p][1])) + '"' + ownerOnly() + '>+ ' + L(PH[p][0], PH[p][1]) + '</button>';
  }).join('') + '</div>';
  var col = function (lang) {
    var lab = lang === 'de' ? L('Deutsch', 'German') : L('Englisch', 'English');
    return '<div class="tplcol"><label for="tpl-' + lang + '"><b>' + lab + '</b>' + (r ? '' : ' <span class="small muted">' + L('(darf leer bleiben, wenn die andere Sprache da ist)', '(may stay empty when the other language is there)') + '</span>') + '</label>' +
      '<textarea id="tpl-' + lang + '" class="tpltext" data-lang="' + lang + '" rows="9" spellcheck="true"' + ownerOnly() + '>' + h(t[lang]) + '</textarea>' +
      '<div class="small muted">' + L('Vorschau mit einer erfundenen Person', 'Preview with a made-up person') + '</div><div class="tplprev" id="tpl-prev-' + lang + '" aria-live="polite">' + prevHtml(t[lang], SAMPLE(lang), lang) + '</div></div>';
  };
  var head = r ? '<h3>' + h(L(r.name_de, r.name_en)) + '</h3><p class="small muted">' + (r.auto ? L('Die App nutzt diese Vorlage für Nachrichten, die sie selbst vorbereitet. Sie fügt den Abmelde-Link selbst an.', 'The app uses this template for messages it prepares itself. It adds the opt-out link itself.') :
      L('Zum Auswählen in Antworten beim E-Mail- und WhatsApp-Knopf. Nie automatisch gesendet.', 'To choose on Replies with the email and WhatsApp buttons. Never sent automatically.')) + '</p>'
    : '<label for="tpl-name"><b>' + L('Name der Vorlage', 'Template name') + '</b></label><input id="tpl-name" maxlength="80" value="' + h(t.name) + '"' + ownerOnly() + '>' +
      (t.sugg ? '<p class="note small" id="tpl-sugg">' + U.tag(L('Vorschlag', 'Suggestion'), 'warn') + ' ' + L('Noch nicht gespeichert. Bitte prüfen: markiert sind die Platzhalter. ', 'Not saved yet. Please check: the placeholders are marked. ') +
        (t.replaced && t.replaced.length ? L('Ersetzt wurden: ', 'Replaced: ') + t.replaced.map(function (k) { return L(REPL[k][0], REPL[k][1]); }).join(', ') + '. ' : '') + (t.why ? h(L('Nach Regeln umgewandelt: ', 'Converted by rules: ') + L(AI_WHY[t.why][0], AI_WHY[t.why][1])) : '') + '</p>' : '');
  var btns = '<div class="row" style="margin-top:8px">' +
    '<button type="button" class="btn pri sm" data-a="bTplSave"' + ownerOnly() + '>' + L('Speichern', 'Save') + '</button>' +
    (r && (r.de.overridden || r.en.overridden) ? '<button type="button" class="btn sm" data-a="bTplRestore" title="' + h(L('Den Text der App wiederherstellen (beide Sprachen).', "Restore the app's text (both languages).")) + '"' + ownerOnly() + '>' + L('Standard wiederherstellen', 'Restore default') + '</button>' : '') +
    (t.sel !== 'new' ? '<button type="button" class="btn sm" data-a="bTplDup" title="' + h(L('Als eigene Vorlage kopieren.', 'Copy as an own template.')) + '"' + ownerOnly() + '>' + L('Duplizieren', 'Duplicate') + '</button>' : '') +
    (o ? '<button type="button" class="btn sm ghost" data-a="bTplDel"' + ownerOnly() + '>' + L('Löschen', 'Delete') + '</button>' : '') +
    (t.sel === 'new' ? '<button type="button" class="btn sm ghost" data-a="bTplDrop">' + L('Verwerfen', 'Discard') + '</button>' : '') + '</div>' +
    (o && t.del ? '<div class="note" role="group" id="tpl-delq" aria-label="' + h(L('Löschen bestätigen', 'Confirm delete')) + '">' + L('Vorlage „' + h(o.name) + '“ löschen? Das lässt sich nicht rückgängig machen.', 'Delete template "' + h(o.name) + '"? This cannot be undone.') +
      ' <button type="button" class="btn sm" data-a="bTplDelYes">' + L('Ja, löschen', 'Yes, delete') + '</button> <button type="button" class="btn sm ghost" data-a="bTplDelNo">' + L('Abbrechen', 'Cancel') + '</button></div>' : '');
  var err = '<div class="small" id="tpl-err" role="status" aria-live="polite"></div>';
  var ai = own ? BE.tplAiBox() : '';
  return '<div class="card" id="set-tpl"><h2>' + L('Vorlagen', 'Templates') + '</h2><p class="small muted" id="tpl-rule">' +
    L('Texte für Nachrichten an Bewerber, Deutsch und Englisch nebeneinander. Die drei mit „automatisch“ nutzt die App für Nachrichten, die sie selbst vorbereitet; alle anderen wählen Sie in Antworten beim E-Mail- oder WhatsApp-Knopf. Eigene Vorlagen werden nie automatisch gesendet. Keine Links: den Abmelde-Link fügt die App selbst an.',
      'Texts for messages to applicants, German and English side by side. The app uses the three marked "automatic" for messages it prepares itself; you choose all others on Replies with the email or WhatsApp button. Own templates are never sent automatically. No links: the app adds the opt-out link itself.') +
    (own ? '' : ' ' + L('Nur der Inhaber ändert Vorlagen; Sie können sie ansehen und in Antworten nutzen.', 'Only the owner changes templates; you can view them and use them on Replies.')) + '</p>' +
    '<div class="tplgrid">' + list + '<div class="tpled" role="group" aria-label="' + h(L('Vorlage bearbeiten', 'Edit template')) + '">' + head + phBtns + '<div class="tpl2">' + col('de') + col('en') + '</div>' + err + btns + '</div></div>' + ai + '</div>';
};
BE.tplAiBox = function () {
  var M = BE.mtpl || {}, ai = M.ai || {}, busy = BE.teBusy;
  return '<div class="card" id="tpl-ai" style="background:var(--panel2)"><h3>' + L('Aus Nachricht Vorlage machen', 'Turn message into template') + '</h3>' +
    '<label for="tpl-paste" class="small">' + L('Eine Nachricht einfügen, die Sie schon einmal geschrieben haben', 'Paste a message you wrote before') + '</label>' +
    '<textarea id="tpl-paste" rows="5" autocomplete="off"></textarea>' +
    '<p class="small muted" id="tpl-paste-note">' + L('Vor dem Senden an die KI entfernt die App E-Mail-Adressen, Telefonnummern, Links, den Namen in der Anrede, bekannte Namen von Bewerbern, Praxis- und Absendernamen und die Signatur. Unbekannte Namen können bleiben: bitte prüfen. Der eingefügte Text wird nicht gespeichert.',
      'Before anything goes to the AI the app removes email addresses, phone numbers, links, the name in the greeting, known applicant names, practice and sender names and the signature. Names it does not know may stay: please check. The pasted text is not stored.') + '</p>' +
    '<p class="small" id="tpl-ai-price">' + (ai.why ? h(L(AI_WHY[ai.why][0], AI_WHY[ai.why][1])) + ' ' + L('Die einfache Umwandlung nach Regeln geht trotzdem, ohne Kosten.', 'The simple conversion by rules still works, at no cost.')
      : L('Claude macht den Vorschlag: etwa ', 'Claude makes the suggestion: about ') + usdOf(ai.est_cents) + L(' je Klick.', ' per click.')) + '</p>' +
    '<button type="button" class="btn sm" data-a="bTplAi"' + (busy ? ' aria-disabled="true" aria-busy="true"' : '') + ' title="' + h(L('Erst nach Ihrem Klick; gespeichert wird nur, was Sie danach speichern.', 'Only on your click; only what you save afterwards is stored.')) + '">' +
    (busy ? L('Wird umgewandelt …', 'Converting …') : L('Aus Nachricht Vorlage machen', 'Turn message into template')) + '</button></div>';
};
var teFromDom = function () {
  var t = BE.te; if (!t) return; ['de', 'en'].forEach(function (l) { var e = document.getElementById('tpl-' + l); if (e) t[l] = e.value; });
  var n = document.getElementById('tpl-name'); if (n) t.name = n.value;
  var p = document.getElementById('tpl-paste'); if (p) BE.tePaste = p.value;
};
var teCheck = function () {
  var t = BE.te; if (!t) return ''; var r = readyOf(t.sel), ph = phOf(t.sel);
  var e = BE.tplProblem(t.de, ph, !r) || BE.tplProblem(t.en, ph, !r);
  if (!e && !r && !t.de.trim() && !t.en.trim()) e = L('Bitte mindestens eine Sprache ausfüllen.', 'Please fill in at least one language.');
  if (!e && !r && !String(t.name || '').trim()) e = L('Bitte einen Namen geben.', 'Please give a name.');
  return e;
};
var teErr = function (msg) { var e = document.getElementById('tpl-err'); if (e) { e.textContent = msg || ''; e.className = 'small' + (msg ? ' bad' : ''); } };
// typing: the preview and the check follow at once, without redrawing the page (the cursor stays)
document.addEventListener('input', function (e) {
  var el = e.target; if (!el || !el.id) return;
  if (el.id === 'tpl-paste') { BE.tePaste = el.value; return; }
  if (el.id === 'tpl-name' && BE.te) { BE.te.name = el.value; return; }
  var m = /^tpl-(de|en)$/.exec(el.id); if (!m || !BE.te) return;
  BE.te[m[1]] = el.value; BE.te.last = m[1];
  var p = document.getElementById('tpl-prev-' + m[1]); if (p) p.innerHTML = prevHtml(el.value, SAMPLE(m[1]), m[1]);
  var t = BE.te, er = BE.tplProblem(el.value, phOf(t.sel), !readyOf(t.sel)); teErr(er);
});
document.addEventListener('focusin', function (e) { var m = e.target && /^tpl-(de|en)$/.exec(e.target.id || ''); if (m && BE.te) BE.te.last = m[1]; });
var teRedraw = function (focus) { var p = document.getElementById('tpl-paste'); if (p) BE.tePaste = p.value; RM.render(); var q = document.getElementById('tpl-paste'); if (q) q.value = BE.tePaste; if (focus) { var f = document.querySelector(focus); if (f) f.focus(); } };
RM.ACT.bTplPick = function (el) { teFromDom(); if (teDirty() && BE.te.sel !== el.dataset.id && !BE.te.warned) { BE.te.warned = true; teErr(L('Nicht gespeichert. Noch einmal klicken, um ohne Speichern zu wechseln.', 'Not saved. Click again to switch without saving.')); return; } teLoad(el.dataset.id); teRedraw('[data-a="bTplPick"][data-id="' + el.dataset.id + '"]'); };
RM.ACT.bTplNew = function () { if (!isOwner()) return; teFromDom(); teLoad('new'); teRedraw('#tpl-name'); };
RM.ACT.bTplDrop = function () { teLoad('r:first'); teRedraw('[data-a="bTplPick"][data-id="r:first"]'); };
RM.ACT.bTplPh = function (el) {
  if (!isOwner() || !BE.te) return; teFromDom();
  var ta = document.getElementById('tpl-' + (BE.te.last || 'de')); if (!ta) return;
  var tok = '{{' + el.dataset.ph + '}}', s = ta.selectionStart != null ? ta.selectionStart : ta.value.length, e = ta.selectionEnd != null ? ta.selectionEnd : s;
  ta.value = ta.value.slice(0, s) + tok + ta.value.slice(e); ta.focus(); ta.setSelectionRange(s + tok.length, s + tok.length);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
};
var afterSave = function (msg, sel) {
  return function () { RM.toast('ok', msg); return BE.mtplLoad(true).then(function () { if (sel) teLoad(typeof sel === 'function' ? sel() : sel); else teLoad(BE.te.sel); teRedraw(); }); };
};
var fail = function (e) { var m = (e && e.message) || String(e); teErr(m); RM.toast('warn', m); };
RM.ACT.bTplSave = function () {
  if (!isOwner() || !BE.te) return; teFromDom(); var t = BE.te, er = teCheck(); if (er) { teErr(er); var f = document.getElementById('tpl-err'); if (f) f.focus(); return; }
  var r = readyOf(t.sel), o = ownOf(t.sel);
  if (r) {
    var calls = ['de', 'en'].filter(function (l) { return t[l].trim() !== r[l].body; }).map(function (l) {
      return t[l].trim() === r[l]['default'] ? (r[l].overridden ? BE.api('DELETE', '/api/templates/' + r.kind + '/' + l) : Promise.resolve()) : BE.api('PUT', '/api/templates/' + r.kind + '/' + l, { body: t[l] });
    });
    return Promise.all(calls).then(afterSave(L('Vorlage gespeichert', 'Template saved'))).catch(fail);
  }
  var body = { name: t.name, body_de: t.de, body_en: t.en };
  (o ? BE.api('PUT', '/api/own-templates/' + o.id, body) : BE.api('POST', '/api/own-templates', body)).then(function (x) { return afterSave(L('Vorlage gespeichert', 'Template saved'), 'o:' + x.id)(); }).catch(fail);
};
RM.ACT.bTplRestore = function () {
  var r = readyOf(BE.te && BE.te.sel); if (!isOwner() || !r) return;
  Promise.all(['de', 'en'].filter(function (l) { return r[l].overridden; }).map(function (l) { return BE.api('DELETE', '/api/templates/' + r.kind + '/' + l); }))
    .then(afterSave(L('Standard wiederhergestellt', 'Default restored'))).catch(fail);
};
RM.ACT.bTplDup = function () {
  if (!isOwner() || !BE.te) return; teFromDom(); var t = BE.te, n = nameOf(t.sel);
  BE.api('POST', '/api/own-templates', { name: (L('Kopie von ', 'Copy of ') + n).slice(0, 80), body_de: t.de, body_en: t.en })
    .then(function (x) { return afterSave(L('Als eigene Vorlage kopiert', 'Copied as an own template'), 'o:' + x.id)(); }).catch(fail);
};
RM.ACT.bTplDel = function () { if (!isOwner() || !BE.te) return; teFromDom(); BE.te.del = true; teRedraw('[data-a="bTplDelNo"]'); };
RM.ACT.bTplDelNo = function () { if (BE.te) BE.te.del = false; teRedraw('[data-a="bTplDel"]'); };
RM.ACT.bTplDelYes = function () {
  var o = ownOf(BE.te && BE.te.sel); if (!isOwner() || !o) return;
  BE.api('DELETE', '/api/own-templates/' + o.id).then(afterSave(L('Vorlage gelöscht', 'Template deleted'), 'r:first')).catch(fail);
};
// "Turn message into template": one request at a time; the result opens in the editor as an unsaved suggestion
RM.ACT.bTplAi = function () {
  if (!isOwner() || BE.teBusy) return; teFromDom();
  var text = String(BE.tePaste || '').trim();
  if (text.length < 10) { RM.toast('warn', L('Bitte zuerst eine Nachricht einfügen.', 'Please paste a message first.')); var p = document.getElementById('tpl-paste'); if (p) p.focus(); return; }
  BE.teBusy = true; teRedraw();
  BE.api('POST', '/api/templates/from-message', { text: text }).then(function (r) {
    BE.teBusy = false;
    BE.te = { sel: 'new', name: r.name, de: r.lang === 'en' ? '' : r.body, en: r.lang === 'en' ? r.body : '', sugg: true, replaced: r.replaced, why: r.why || '', last: r.lang === 'en' ? 'en' : 'de' };
    RM.toast(r.ai ? 'ok' : 'warn', r.ai ? L('Vorschlag fertig. Kosten: ', 'Suggestion ready. Cost: ') + usdOf(r.cost_cents) : L('Nach Regeln umgewandelt: ', 'Converted by rules: ') + L(AI_WHY[r.why][0], AI_WHY[r.why][1]) + (r.cost_cents ? L(' Kosten: ', ' Cost: ') + usdOf(r.cost_cents) : ''));
    BE.mtplLoad(true); teRedraw('#tpl-name');
  }).catch(function (e) { BE.teBusy = false; teRedraw(); RM.toast('warn', (e && e.message) || String(e)); });
};

/* ---------- Replies: one panel for email and WhatsApp. Choose the template and who writes, see and change the finished text, then
   open the mail program or WhatsApp. Changes are for this message only. Nothing is sent; only "opened" is noted. */
BE.cmp = null;   // {id, ch: 'mail'|'wa', tpl, sender, su, text}
var DOC_EN = { Lebenslauf: 'CV', Approbation: 'medical licence', Zeugnisse: 'certificates' };
var docsOf = function (x) { return (x.missing || []).filter(function (m) { return DOC_EN[m]; }); };
BE.cmpDefault = function (x) { return docsOf(x).length ? 'r:docs' : 'r:ack'; };
BE.cmpValues = function (x, s) {
  var en = x.lang === 'en';
  return { name: x.from_name || '', role: BE.roleOf(x), missing: docsOf(x).map(function (m) { return en ? DOC_EN[m] : m; }).join(', '),
    clinic: s ? s.effective_name : ((BE.practice || {}).name || '').trim(), signature: s ? s.signature : '' };
};
// the finished text: a template without {{signature}} gets the signature at the end, as the earlier fixed text did
BE.cmpText = function (x, tpl, s) {
  var lang = x.lang === 'en' ? 'en' : 'de', body = bodyOf(tpl, lang);
  if (!/\{\{signature\}\}/.test(body)) body = body.replace(/\s+$/, '') + '\n\n{{signature}}';
  return BE.tplFill(body, BE.cmpValues(x, s), lang);
};
BE.cmpOpen = function (x, ch) {
  BE.mtplLoad(); BE.sndLoad();
  var s = BE.senderDefault(), tpl = BE.cmpDefault(x);
  BE.cmp = { id: x.id, ch: ch, tpl: tpl, sender: s ? s.id : 0, su: BE.mailText(x, '', '').su, text: BE.mtpl ? BE.cmpText(x, tpl, s) : null };
  RM.render(); var ta = document.getElementById('cmp-text-' + x.id); if (ta) ta.focus();
};
var cmpX = function () { var c = BE.cmp; return c ? (BE.apps || []).filter(function (q) { return q.id === c.id; })[0] : null; };
var mailFits = function (x, su, text) { var full = BE.mailUrl(x, { su: su, body: text }, true); return full.length <= BE.MAIL_MAX; };
BE.cmpPanel = function (x) {
  var c = BE.cmp; if (!c || c.id !== x.id) return '';
  if (!BE.mtpl) return '<tr class="confirmrow" data-cmp="' + x.id + '"><td colspan="6"><div class="note">' + L('Lädt …', 'Loading …') + '</div></td></tr>';
  if (c.text == null) c.text = BE.cmpText(x, c.tpl, BE.senderById(c.sender));
  var M = BE.mtpl, mail = c.ch === 'mail', lab = mail ? BE.mailLabel() : L('In WhatsApp öffnen', 'Open in WhatsApp');
  var opt = function (id, n) { return '<option value="' + id + '"' + (c.tpl === id ? ' selected' : '') + '>' + h(n) + '</option>'; };
  var sel = '<label class="small">' + L('Vorlage ', 'Template ') + '<select id="cmp-tpl-' + x.id + '" data-c="bCmpTpl" style="width:auto">' +
    '<optgroup label="' + h(L('Fertige Vorlagen', 'Ready-made templates')) + '">' + M.ready.map(function (r) { return opt('r:' + r.kind, L(r.name_de, r.name_en)); }).join('') + '</optgroup>' +
    (M.own.length ? '<optgroup label="' + h(L('Eigene Vorlagen', 'Own templates')) + '">' + M.own.map(function (o) { return opt('o:' + o.id, o.name); }).join('') + '</optgroup>' : '') + '</select></label>';
  var snd = (BE.senders || []).length > 1 ? ' ' + BE.senderSelect('bCmpSender', x.id, c.sender) : '';
  var long = mail && !mailFits(x, c.su, c.text);
  return '<tr class="confirmrow" data-cmp="' + x.id + '" data-ch="' + c.ch + '"><td colspan="6"><div class="note" role="group" aria-label="' + h(mail ? L('E-Mail vorbereiten', 'Prepare an email') : L('WhatsApp-Nachricht', 'WhatsApp message')) + '">' +
    '<div class="row">' + sel + snd + '</div>' +
    (mail ? '<label class="small" style="display:block;margin-top:6px">' + L('Betreff', 'Subject') + ' <input id="cmp-su-' + x.id + '" data-c="bCmpSu" value="' + h(c.su) + '"></label>' : '') +
    '<label class="small" for="cmp-text-' + x.id + '" style="display:block;margin-top:6px">' + L('Text (nur für diese Nachricht änderbar)', 'Text (changes apply to this message only)') + '</label>' +
    '<textarea id="cmp-text-' + x.id + '" data-c="bCmpText" rows="8" style="width:100%">' + h(c.text) + '</textarea>' +
    '<div class="small warn" id="cmp-long-' + x.id + '" role="status"' + (long ? '' : ' hidden') + '>' + L('Der Text ist zu lang für den Link und würde gekürzt. Bitte „Text kopieren“ und in der E-Mail einfügen.', 'The text is too long for the link and would be cut. Please use "Copy text" and paste it into the email.') + '</div>' +
    '<p class="small muted">' + (c.tpl === 'r:reject' ? L('Nur ein Text: der Status bleibt, wie er ist. ', 'Only a text: the status stays as it is. ') : '') +
      L('Gesendet wird nichts: ', 'Nothing is sent: ') + (mail ? L('Ihr E-Mail-Programm öffnet sich mit diesem Text; gesendet wird erst, wenn Sie dort auf Senden drücken.', 'your mail program opens with this text; nothing is sent until you press send there.') :
      L('WhatsApp öffnet sich mit diesem Text; gesendet wird erst, wenn Sie dort auf Senden drücken.', 'WhatsApp opens with this text; nothing is sent until you press send there.')) + '</p>' +
    '<div class="row">' + U.btn(lab, 'bCmpGo', { id: x.id }, 'sm pri') + ' ' + U.btn(L('Text kopieren', 'Copy text'), 'bCmpCopy', { id: x.id }, 'sm') + ' ' + U.btn(L('Abbrechen', 'Cancel'), 'bCmpNo', { id: x.id }, 'sm ghost') + '</div></div></td></tr>';
};
var cmpFromDom = function () {
  var c = BE.cmp; if (!c) return; var t = document.getElementById('cmp-text-' + c.id), s = document.getElementById('cmp-su-' + c.id);
  if (t) c.text = t.value; if (s) c.su = s.value;
};
document.addEventListener('input', function (e) {
  var c = BE.cmp, el = e.target; if (!c || !el || (el.id !== 'cmp-text-' + c.id && el.id !== 'cmp-su-' + c.id)) return;
  cmpFromDom(); var x = cmpX(), w = document.getElementById('cmp-long-' + c.id); if (x && w && c.ch === 'mail') w.hidden = mailFits(x, c.su, c.text);
});
RM.CHG.bCmpText = function () { cmpFromDom(); };
RM.CHG.bCmpSu = function () { cmpFromDom(); };
RM.CHG.bCmpTpl = function (el) { var c = BE.cmp, x = cmpX(); if (!c || !x) return; c.tpl = el.value; c.text = BE.cmpText(x, c.tpl, BE.senderById(c.sender)); RM.render(); var f = document.getElementById('cmp-tpl-' + c.id); if (f) f.focus(); };
RM.CHG.bCmpSender = function (el) {
  var c = BE.cmp, x = cmpX(); if (!c || !x) return; cmpFromDom();
  var a = BE.senderById(c.sender), b = BE.senderById(+el.value), gen = BE.cmpText(x, c.tpl, a);
  c.text = c.text === gen ? BE.cmpText(x, c.tpl, b) : BE.swapSender(c.text, { name: a ? a.effective_name : '', sig: a ? a.signature : '' }, { name: b ? b.effective_name : '', sig: b ? b.signature : '' });
  c.sender = +el.value; RM.render();
};
var cmpBack = function (id, ch) {
  var b = ch === 'mail' ? document.querySelector('#applications a.mailopen[data-id="' + id + '"]') : document.querySelector('#applications [data-a="bAppWa"][data-id="' + id + '"]'); if (b) b.focus();
};
RM.ACT.bCmpNo = function () { var c = BE.cmp; BE.cmp = null; RM.render(); if (c) cmpBack(c.id, c.ch); };
RM.ACT.bCmpCopy = function () {
  cmpFromDom(); var c = BE.cmp; if (!c) return;
  var done = function () { RM.toast('ok', L('Text kopiert', 'Text copied')); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(c.text).then(done, function () { RM.toast('warn', L('Kopieren ging nicht. Bitte den Text markieren und kopieren.', 'Copying failed. Please select the text and copy it.')); });
};
RM.ACT.bCmpGo = function () {
  cmpFromDom(); var c = BE.cmp, x = cmpX(); if (!c || !x) return; var s = BE.senderById(c.sender);
  if (c.ch === 'mail') { BE.mailGo(BE.mailUrl(x, { su: c.su, body: c.text })); BE.mailDone(x, s); }
  else BE.waOpenWith(x, s, c.text);
  BE.cmp = null; RM.render(); cmpBack(x.id, c.ch);
};

/* ---------- the tab in Settings; the old address #/contact/templates leads here */
RM.TABS.settings.push(['set-tpl', 'Vorlagen', 'Templates']);
var st0 = RM.V.settings;
RM.V.settings = function () {
  var out = st0.apply(this, arguments); if (!BE.token || !BE.data) return out;
  var card = BE.tplTab(), hi = out.lastIndexOf('<details class="inner"');
  return hi >= 0 ? out.slice(0, hi) + card + out.slice(hi) : out + card;
};
var ah0 = RM.applyHash;
RM.applyHash = function () {
  if (/^#\/contact\/templates(\?.*)?$/.test(location.hash)) { try { history.replaceState(null, '', '#/settings/set-tpl'); } catch (e) { location.hash = '#/settings/set-tpl'; } }
  return ah0.apply(this, arguments);
};
})();
