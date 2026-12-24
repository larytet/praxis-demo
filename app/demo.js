/* Scripted demo: "a day in 60 seconds". Resets to sample data, then plays a story step by step. */
(function () {
var L = function (a, b) { return RM.L(a, b); }, h = RM.esc;
function go(v, tab) { var S = RM.S; S.view = v; S.ui.sel = null; if (tab) { if (v === 'search') S.ui.tab = tab; else { S.ui.vt = S.ui.vt || {}; S.ui.vt[v] = tab; } } RM.render(); var m = document.getElementById('main'); if (m) m.scrollTop = 0; }
function pend(prof) { return RM.S.cands.filter(function (c) { return (c.state === 'sent' || c.state === 'second') && c.prof === prof && !RM.S.replies.some(function (r) { return r.cand === c.id && !r.done; }); }); }
RM.DEMO = [
  {d:4, de:'Ein Tag in 60 Sekunden. Beispieldaten, nichts wird wirklich gesendet.', en:'A day in 60 seconds. Sample data, nothing is really sent.', run:function () { go('overview'); }},
  {d:6, de:'08:00 Die Engine durchsucht 8 Quellen. Die KI zerlegt die Anfrage in Filter.', en:'08:00 The engine searches 8 sources. The AI turns the query into filters.', run:function () { var u = RM.S.ui; u.q = 'Fachärzte Allgemeinmedizin in Düsseldorf'; u.ign = {}; u.filters = {}; u.scope = 'all'; u.scopeIds = []; u.approved = true; RM.tmp.defDone = true; go('search', 'ext'); RM.ACT.run(); }},
  {d:5, de:'Neue Treffer kommen in den Pool. Jede Person bekommt eine Passung mit Begründung. Doppelte werden erkannt.', en:'New hits go into the pool. Everyone gets a score with a reason. Duplicates are found.', run:function () { if (RM.tmp.ext) RM.ACT.addAll(); RM.S.ui.q = ''; RM.S.ui.filters = {}; go('search', 'pool'); }},
  {d:6, de:'09:00 Der Inhaber schaltet den Autopilot ein: Freigabe ab Passung 85, erste Nachricht, Nachfassen.', en:'09:00 The owner switches the autopilot on: approve from score 85, first message, follow-up.', run:function () { go('overview'); RM.CHG.apCfg({dataset:{f:'on'}, type:'checkbox', checked:true}); }},
  {d:5, de:'Gute Treffer sind freigegeben und angeschrieben. Jede Aktion steht im Protokoll und hat „Rückgängig“.', en:'Good matches are approved and contacted. Every action is logged and has "Undo".', run:function () { go('contact', 'waiting'); }},
  {d:6, de:'Zwei Werktage später: keine Antwort. Der Autopilot fasst nach.', en:'Two business days later: no reply. The autopilot follows up.', run:function () { RM.advance(2); go('contact', 'followups'); }},
  {d:7, de:'Antworten kommen. Die KI ordnet klare Fälle selbst ein. Unklare wartet auf eine Person.', en:'Replies arrive. The AI classifies clear cases itself. An unclear one waits for a person.', run:function () {
    var d = pend('doctor')[0], m = pend('mfa');
    if (d) RM.addReply(d.id, 'Vielen Dank, das klingt sehr interessant. Ich rufe Sie gerne zurück.');
    if (m[0]) RM.addReply(m[0].id, 'Mailer-Daemon: Die E-Mail-Adresse existiert nicht (550 user unknown).');
    if (m[1]) RM.addReply(m[1].id, 'Hmm, ich überlege noch und melde mich vielleicht nächste Woche.');
    go('replies'); }},
  {d:4, de:'Auch WhatsApp: Verlauf mit Zustell- und Lesestatus.', en:'WhatsApp too: thread with delivery and read status.', run:function () { go('search', 'pool'); RM.S.ui.sel = 'c29'; RM.render(); }},
  {d:5, de:'Alles ist im Protokoll und lässt sich rückgängig machen. Der Notausschalter stoppt alles.', en:'Everything is logged and can be undone. The kill switch stops it all.', run:function () { go('decisions'); }},
  {d:5, de:'Hier entscheidet immer ein Mensch: Angebot, Vertrag, Absage. Das macht der Autopilot nie.', en:'A person always decides here: offer, contract, rejection. The autopilot never does this.', run:function () { go('contracts'); }},
  {d:5, de:'Kennzahlen: Antwortquote und wie oft die Person der KI ohne Änderung zustimmt.', en:'Metrics: reply rate and how often a person accepts the AI without change.', run:function () { go('metrics', 'aiacc'); }},
  {d:5, de:'', en:'', run:function () { go('overview'); var n = RM.S.autoLog.filter(function (a) { return a.ap; }).length; RM.demo.endN = n; }, endStep:true}
];
function cap(s) { if (s.endStep) { var n = (RM.demo && RM.demo.endN) || 0; return L('Fertig. ' + n + ' Aktionen ohne einen Klick. Jede ist im Protokoll und lässt sich rückgängig machen.', 'Done. ' + n + ' actions without a single click. Each one is logged and can be undone.'); } return L(s.de, s.en); }
RM.demoBar = function () {
  var d = RM.demo, bar = document.getElementById('demobar');
  if (!d) { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'demobar'; bar.setAttribute('role', 'region'); document.body.appendChild(bar); }
  var s = RM.DEMO[Math.max(0, d.i)], N = RM.DEMO.length;
  bar.setAttribute('aria-label', L('Demo: ein Tag in 60 Sekunden', 'Demo: a day in 60 seconds'));
  bar.innerHTML = '<div class="dcap">' + h(cap(s)) + '</div><div class="dctl"><span class="small muted">' + (d.i + 1) + '/' + N + '</span>' +
    '<button type="button" class="btn sm" data-a="demoPause">' + (d.paused ? '▶ ' + L('Weiter', 'Resume') : '⏸ ' + L('Pause', 'Pause')) + '</button>' +
    '<button type="button" class="btn sm" data-a="demoNext">⏭ ' + L('Weiter-Schritt', 'Next step') + '</button>' +
    '<button type="button" class="btn sm" data-a="demoSpeed">×' + d.speed + '</button>' +
    '<button type="button" class="btn sm" data-a="demoStop">■ ' + L('Beenden', 'Stop') + '</button></div><div class="dprog"><i id="dprog"></i></div>';
  var p = document.getElementById('dprog'); if (p) { p.style.transition = 'none'; p.style.width = '0'; if (!d.paused) { void p.offsetWidth; p.style.transition = 'width ' + (s.d / d.speed) + 's linear'; p.style.width = '100%'; } }
};
function sched() { var d = RM.demo; clearTimeout(d.t); if (d.paused) return; d.t = setTimeout(RM.ACT.demoNext, RM.DEMO[d.i].d * 1000 / d.speed); }
RM.demoStart = function () { RM.reset(); RM.demo = {i: -1, paused: false, speed: 1, t: null}; RM.S.ui.bell = false; RM.ACT.demoNext(); };
RM.ACT.demoStart = function () { RM.demoStart(); };
RM.ACT.demoNext = function () {
  var d = RM.demo; if (!d) return; clearTimeout(d.t); d.i++;
  if (d.i >= RM.DEMO.length) return RM.ACT.demoStop(true);
  try { RM.DEMO[d.i].run(); } catch (e) { console.error('demo step', d.i, e); }
  RM.demoBar(); sched();
};
RM.ACT.demoPause = function () { var d = RM.demo; if (!d) return; d.paused = !d.paused; if (d.paused) clearTimeout(d.t); else sched(); RM.demoBar(); };
RM.ACT.demoSpeed = function () { var d = RM.demo; if (!d) return; d.speed = d.speed === 1 ? 2 : 1; RM.demoBar(); sched(); };
RM.ACT.demoStop = function (done) { var d = RM.demo; if (!d) return; clearTimeout(d.t); RM.demo = null; RM.demoBar(); RM.toast('ok', done === true ? L('Demo zu Ende. Der Autopilot bleibt an, bis du ihn ausschaltest.', 'Demo finished. The autopilot stays on until you switch it off.') : L('Demo beendet.', 'Demo stopped.')); };
var ra = RM.afterRender; RM.afterRender = function () { ra(); RM.demoBar(); };
function auto() { if (/[?&]demo=day\b/.test(location.search)) RM.demoStart(); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto); else setTimeout(auto, 0);
})();
