/* Tooltips: short explanations for controls. Applied after every render to elements without their own title. Native tooltips need a pointer; on touch devices long-press shows them on some browsers. */
(function () {
var A = { /* data-a actions */
  nav:['Wechselt die Ansicht. Das graue Wort rechts zeigt die Tiefe im Mock.', 'Switches the view. The grey word on the right shows how deep the mock goes there.'],
  lang:['Sprache der Oberfläche und der Beispieldaten.', 'Language of the interface and of the sample data.'],
  theme:['Wechselt zum hellen oder dunklen Farbschema; das Zeichen zeigt, wohin (Sonne: hell, Mond: dunkel). Danach folgt die Seite nicht mehr automatisch dem Computer; „Automatisch“ steht unter Einstellungen, Farbschema.', 'Switches to the light or dark theme; the icon shows where to (sun: light, moon: dark). After that the page no longer follows your computer; "Automatic" is under Settings, Theme.'],
  guide:['Führt in 12 Schritten durch die echten Seiten, in der Reihenfolge der täglichen Arbeit. Ändert nichts und sendet nichts.', 'Walks through the real pages in 12 steps, in the order of daily work. Changes nothing and sends nothing.'],
  toggleSide:['Show me: blendet das Seitenfeld ein oder aus (Neu, Show me, Innenleben). Der Punkt zeigt Neues, das du noch nicht gesehen hast.', "Show me: shows or hides the side panel (What\'s new, Show me, Inner works). The dot means news you have not seen yet."],
  sideTab:['Wechselt den Bereich des Seitenfelds.', 'Switches the section of the side panel.'],
  scn:['Spielt dieses Szenario mit Beispieldaten ab. Es wird nichts wirklich gesendet.', 'Plays this scenario with sample data. Nothing is really sent.'],
  bell:['Hinweise und fällige Aufgaben (zum Beispiel Nachfassen).', 'Alerts and due tasks (for example follow-ups).'],
  openAlert:['Öffnet den Hinweis und springt zur passenden Stelle.', 'Opens the alert and jumps to the matching place.'],
  readAll:['Markiert alle Hinweise als gelesen.', 'Marks all alerts as read.'],
  vtab:['Wechselt den Reiter dieser Ansicht. So bleibt die Seite kurz.', 'Switches the tab of this view. This keeps the page short.'],
  stab:['Wechselt zwischen Pool, externen Ergebnissen und Duplikaten.', 'Switches between the pool, external results and duplicates.'],
  run:['Startet die Suche in den gewählten Quellen. Ein Kostenvoranschlag erscheint vorher.', 'Starts the search in the selected sources. A cost preview appears first.'],
  ex:['Beispielsuche: füllt das Suchfeld und startet die Suche.', 'Example search: fills the search box and runs it.'],
  scope:['Wo gesucht wird: nur im eigenen Pool oder in allen Quellen.', 'Where to search: only your own pool or all sources.'],
  srcMenu:['Öffnet die Liste der Quellen. Du kannst einzelne Quellen an- oder abwählen.', 'Opens the list of sources. You can select or deselect single sources.'],
  srcAll:['Wählt alle Quellen aus.', 'Selects all sources.'], srcNone:['Wählt keine Quelle aus.', 'Selects no source.'],
  regMenu:['Öffnet die Liste der Register. Nur gewählte Register werden geprüft.', 'Opens the list of registers. Only selected registers are checked.'],
  regAdd:['Fügt ein eigenes Register oder Verzeichnis hinzu.', 'Adds your own register or directory.'],
  qclear:['Leert das Suchfeld mit einem Klick.', 'Clears the search box in one click.'],
  dens:['Ansicht der Liste: Zeile, kompakt, voll oder nur Kontaktdaten.', 'List view: line, compact, full or contact details only.'],
  fish:['Fischauge: Zeilen werden klein, die Zeile unter dem Zeiger wird groß und zeigt den Brief. Nur mit Maus.', 'Fisheye: rows get small, the row under the pointer grows and shows the brief. Mouse only.'],
  open:['Öffnet den Brief: Passung, Register, Kontaktdaten, Genehmigungen.', 'Opens the brief: fit, registers, contact data, permits.'],
  closeDrawer:['Schließt den Brief.', 'Closes the brief.'],
  fpop:['Öffnet die Auswahl für diesen Filter.', 'Opens the choices for this filter.'],
  fset:['Setzt diesen Wert.', 'Sets this value.'],
  fclr:['Entfernt diesen Filter.', 'Removes this filter.'],
  roleCands:['Zeigt die Personen dieser Stelle in der Suche.', 'Shows the people for this role in Search.'],
  adNewToggle:['Öffnet oder schließt das Formular für eine neue Kampagne.', 'Opens or closes the form for a new campaign.'],
  adDraft:['Die KI entwirft Kampagne: 3 Textvarianten, Zielgruppe, Budget, Zeitraum. Veröffentlicht wird erst nach Freigabe.', 'The AI drafts the campaign: 3 text variants, audience, budget, period. Nothing is published before approval.'],
  adApprove:['Gibt die Kampagne frei und plant sie zum Startdatum.', 'Approves the campaign and schedules it for the start date.'],
  adDel:['Verwirft den Entwurf.', 'Discards the draft.'],
  adPause:['Pausiert, setzt fort oder zieht eine geplante Kampagne zurück. Pausenzeit zählt nicht als Laufzeit.', 'Pauses, resumes or withdraws a scheduled campaign. Paused days do not count as run time.'],
  adCopy:['Kopiert die Kampagne als Entwurf, z. B. für einen neuen Ort.', 'Copies the campaign as a draft, e.g. for a new location.'],
  adWeek:['Simulation: stellt die Zeit 7 Tage vor, damit Zahlen wachsen und Kampagnen starten oder enden.', 'Simulation: advances time 7 days so numbers grow and campaigns start or end.'],
  adSug:['Übernimmt den KI-Vorschlag (Budget, Variante). Wird gemerkt.', 'Accepts the AI suggestion (budget, variant). It is remembered.'],
  adSugNo:['Lehnt den Vorschlag ab. Wird gemerkt.', 'Dismisses the suggestion. It is remembered.'],
  adConnect:['Simuliert die Verbindung zu Meta. Im Produkt: Meta-App, Systemnutzer-Token, App-Prüfung.', 'Simulates the connection to Meta. In the product: Meta app, system-user token, app review.'],
  adLeadNew:['Simuliert eine neue Anfrage aus einer Anzeige (im Produkt per Webhook).', 'Simulates a new inquiry from an ad (by webhook in the product).'],
  adLead:['Übernimmt die Person in den Pool mit Quelle „Meta-Anzeigen“.', 'Moves the person into the pool with source "Meta ads".'],
  apToggle:['Schaltet den Autopilot ein oder aus. Ein: die gewählten Schritte laufen von selbst, jede Aktion lässt sich rückgängig machen.', 'Switches the autopilot on or off. On: the chosen steps run by themselves and every action can be undone.'],
  demoStart:['Spielt einen Tag in etwa 60 Sekunden ab. Setzt die Beispieldaten zurück.', 'Plays a day in about 60 seconds. Resets the sample data.'],
  demoPause:['Hält die Demo an oder setzt sie fort.', 'Pauses or resumes the demo.'],
  demoNext:['Springt zum nächsten Schritt.', 'Jumps to the next step.'],
  demoSpeed:['Wechselt zwischen normaler und doppelter Geschwindigkeit.', 'Switches between normal and double speed.'],
  demoStop:['Beendet die Demo. Die Daten bleiben, wie sie sind.', 'Stops the demo. The data stays as it is.'],
  savedMenu:['Öffnet die gespeicherten Suchen.', 'Opens the saved searches.'],
  sdef:['Welche gespeicherte Suche beim Öffnen der Suche im Feld steht.', 'Which saved search fills the box when Search opens.'],
  saveOpen:['Speichert die aktuelle Suche (Text, Filter, Quellen) unter einem Namen.', 'Saves the current search (text, filters, sources) under a name.'],
  saveDo:['Speichert die Suche.', 'Saves the search.'],
  saveApply:['Lädt die gespeicherte Suche und startet sie.', 'Loads the saved search and runs it.'],
  saveDel:['Löscht diese gespeicherte Suche.', 'Deletes this saved search.'],
  chipRm:['Entfernt diesen Filter.', 'Removes this filter.'],
  more:['Zeigt mehr oder weniger Zeilen.', 'Shows more or fewer rows.'],
  addAll:['Übernimmt alle neuen externen Treffer in den Pool.', 'Adds all new external results to the pool.'],
  addExt:['Übernimmt diesen externen Treffer. Erst dann wird er gespeichert.', 'Adds this external result. Only then is it stored.'],
  merge:['Führt zwei Einträge zu einer Person zusammen. Das lässt sich rückgängig machen.', 'Merges two entries into one person. This can be undone.'],
  notSame:['Merkt: Es ist nicht dieselbe Person. Der Hinweis kommt nicht wieder.', 'Remembers: not the same person. The warning does not come back.'],
  dupLater:['Entscheidet das Duplikat später.', 'Decides the duplicate later.'],
  unmerge:['Macht die Zusammenführung rückgängig.', 'Undoes the merge.'],
  lookup:['Sucht den Namen live in PubMed und OpenAlex. Nur öffentliche Daten. Das Ergebnis bleibt in diesem Browser.', 'Looks the name up live in PubMed and OpenAlex. Public data only. The result stays in this browser.'],
  pubConfirm:['Bestätigt, dass diese Veröffentlichung zur Person gehört. Gleiche Namen sind ein Risiko.', 'Confirms that this publication belongs to the person. Same names are a risk.'],
  findContact:['Sucht neue Kontaktdaten bei den Quellen. Kostet nur bei Treffern.', 'Looks for new contact data at the sources. Costs only on a hit.'],
  setState:['Setzt den Status der Person. Eine Person bestätigt jeden Schritt.', 'Sets the status of the person. A person confirms every step.'],
  bulk:['Wirkt auf alle angehakten Personen.', 'Applies to all ticked people.'],
  send1:['Sendet die erste Nachricht (im Mock simuliert). Zuvor kannst du den Text ändern.', 'Sends the first message (simulated in the mock). You can edit the text first.'],
  aiAdjust:['Die KI passt den Entwurf an die Person an. Du prüfst das Ergebnis.', 'The AI adapts the draft to the person. You review the result.'],
  doFollow:['Sendet diese Nachfassung (simuliert).', 'Sends this follow-up (simulated).'],
  batchFollow:['Gibt alle fälligen Nachfassungen dieser Gruppe auf einmal frei.', 'Approves all due follow-ups of this group at once.'],
  confirmBatch:['Bestätigt die Sammelfreigabe.', 'Confirms the batch approval.'],
  snooze:['Verschiebt die Erinnerung.', 'Postpones the reminder.'],
  dismiss:['Schließt diesen Vorschlag oder Hinweis, ohne etwas zu ändern.', 'Closes this suggestion or alert without changing anything.'],
  confirmCls:['Bestätigt den Vorschlag der KI für diese Antwort.', 'Confirms the AI proposal for this reply.'],
  accept:['Macht aus dem Muster eine Regel. Erst der Inhaber gibt sie frei.', 'Turns the pattern into a rule. Only the owner approves it.'],
  ruleOff:['Schaltet die Regel aus. Alles ist wieder manuell.', 'Switches the rule off. Everything is manual again.'],
  ruleDel:['Löscht die Regel.', 'Deletes the rule.'],
  undoAuto:['Macht die letzte automatische Aktion rückgängig.', 'Undoes the last automatic action.'],
  memClear:['Löscht das ganze Entscheidungsgedächtnis. Gespeicherte Eingaben der Menschen gehen verloren.', 'Deletes the whole decision memory. Stored human inputs are lost.'],
  memDel:['Löscht diesen einen Eintrag im Gedächtnis.', 'Deletes this one memory entry.'],
  approveCost:['Gibt die geschätzten Kosten dieser Suche frei.', 'Approves the estimated cost of this search.'],
  budgetOk:['Erhöht das Budget um 50 % für diese Quelle.', 'Raises the budget by 50 % for this source.'],
  loadInvoice:['Lädt eine Beispielrechnung zum Vergleich mit dem Verbrauch.', 'Loads a sample invoice to compare with usage.'],
  dispute:['Entwirft einen Einspruch zu einer abweichenden Rechnungszeile.', 'Drafts a dispute for a differing invoice line.'],
  disputeSent:['Markiert den Einspruch als gesendet. Eine Person sendet ihn selbst.', 'Marks the dispute as sent. A person sends it themselves.'],
  csv:['Exportiert die Tabelle als CSV-Datei.', 'Exports the table as a CSV file.'],
  export:['Speichert den ganzen Zustand des Mocks als JSON-Datei, zum Beispiel für einen anderen Browser.', 'Saves the whole mock state as a JSON file, for example for another browser.'],
  reset:['Setzt alle Beispieldaten auf den Anfang zurück.', 'Resets all sample data to the start.'],
  roleNew:['Legt eine neue Stelle mit sinnvollen Vorgaben an.', 'Creates a new role with sensible defaults.'],
  roleSel:['Wählt diese Stelle zum Bearbeiten.', 'Selects this role for editing.'],
  roleAI:['Die KI entwirft den Text der Stelle. Du prüfst und änderst ihn.', 'The AI drafts the role text. You review and edit it.'],
  roleSearch:['Startet eine Suche mit den Anforderungen dieser Stelle.', 'Starts a search with the requirements of this role.'],
  fillRole:['Markiert die Stelle als besetzt und beendet die Ansprache.', 'Marks the role as filled and stops outreach.'],
  critMenu:['Öffnet die Liste mit Häkchen. Du kannst mehrere Punkte wählen.', 'Opens the list with check boxes. You can pick several items.'],
  crit:['Wählt diesen Punkt an oder ab.', 'Selects or deselects this item.'],
  critAdd:['Fügt einen eigenen Punkt zur Liste hinzu.', 'Adds your own item to the list.'],
  comboAdd:['Fügt den eigenen Wert hinzu.', 'Adds your own value.'], comboCancel:['Bricht ab.', 'Cancels.'],
  specAdd:['Fügt die neue Fachrichtung zur Liste hinzu.', 'Adds the new specialty to the list.'], specDel:['Löscht diese Fachrichtung aus der Liste.', 'Deletes this specialty from the list.'], specCancel:['Bricht ab.', 'Cancels.'],
  titleAdd:['Fügt den neuen Titel zur Liste hinzu.', 'Adds the new title to the list.'], titleCancel:['Bricht ab.', 'Cancels.'],
  pstate:['Bringt die Person zur nächsten Stufe. Eine Person bestätigt jeden Schritt.', 'Moves the person to the next stage. A person confirms every step.'],
  pipeSel:['Wählt diese Person für die Stufen von Gespräch bis Start.', 'Selects this person for the stages from interview to start.'],
  slot:['Wählt diesen Termin. Der Kalenderlink wird vorbereitet, eine Person speichert ihn.', 'Picks this slot. The calendar link is prepared and a person saves it.'],
  offerSend:['Sendet das Angebot (simuliert). Du prüfst vorher den Entwurf.', 'Sends the offer (simulated). You review the draft first.'],
  offerRes:['Hält die Antwort der Person auf das Angebot fest.', 'Records the person\'s answer to the offer.'],
  test:['Testet die Verbindung mit diesem Dienst (simuliert).', 'Tests the connection to this service (simulated).'],
  gAuto:['Spielt diesen Schritt der Anleitung automatisch vor.', 'Plays this guide step automatically.'], gNext:['Nächster Schritt.', 'Next step.'], gPrev:['Vorheriger Schritt.', 'Previous step.'], gEnd:['Beendet die Anleitung.', 'Ends the guide.'],
  setTheme:['Wählt dieses Farbschema.', 'Picks this colour theme.'], themeReset:['Stellt die Farben dieses Schemas wieder her.', 'Restores the colours of this theme.'],
  vkind:['Filtert die Dokumente nach Art.', 'Filters the documents by kind.'],
  vopen:['Zeigt die Eigenschaften aus dem Vertragsspeicher. Das Ansehen wird protokolliert.', 'Shows the properties from the vault. Viewing is logged.'],
  vexport:['Exportiert das Dokument als PDF mit Wasserzeichen. Zweck ist Pflicht. Der Export wird protokolliert.', 'Exports the document as a PDF with a watermark. A purpose is required. The export is logged.'],
  vnew:['Legt ein Dokument aus der gewählten Vorlage für die gewählte Person an.', 'Creates a document from the chosen template for the chosen person.'],
  vsend:['Sendet das Dokument zur Unterschrift oder als Mitteilung (simuliert).', 'Sends the document for signature or as a notice (simulated).'],
  vsign:['Simuliert, dass der Speicher-Dienst die Unterschrift meldet.', 'Simulates the vault service reporting the signature.'],
  vmod:['Legt eine Änderung zu diesem unterzeichneten Vertrag an.', 'Creates a modification of this signed contract.'],
  vresign:['Simuliert den Eingang eines Kündigungsschreibens im Speicher.', 'Simulates a resignation letter arriving in the vault.'],
  vverify:['Gleicht das Protokoll der Praxis mit dem unabhängigen Protokoll des Dienstes ab.', 'Compares the practice log with the independent log of the service.'],
  vtamper:['Löscht zur Vorführung einen Eintrag im Praxis-Protokoll. Danach zeigt der Abgleich eine Abweichung.', 'Deletes one practice log entry for demonstration. The comparison then shows a mismatch.'],
  ord:['Verschiebt die Quelle in der Reihenfolge nach oben oder unten. Die Engine fragt von oben nach unten.', 'Moves the source up or down. The engine asks from top to bottom.'],
  vclose:['Schließt die Vorschau.', 'Closes the preview.']
};
var NAVT = {overview:['Stand aller Personen in der Pipeline.', 'Where all people stand in the pipeline.'], roles:['Stellen anlegen und Anforderungen festlegen.', 'Create roles and set requirements.'], search:['Suchen, bewerten und den Pool durchsehen.', 'Search, score and browse the pool.'], contact:['Erste Nachricht und Nachfassen. Eine Person gibt frei.', 'First message and follow-up. A person approves.'], replies:['Antworten lesen. Die KI schlägt eine Einordnung vor.', 'Read replies. The AI proposes a class.'], pipeline:['Erstgespräch, Termin, Genehmigungen, Angebot bis Start.', 'Screening, scheduling, permits, offer through start.'], decisions:['Was die Engine aus Entscheidungen lernt, und Regeln für Automatik.', 'What the engine learns from decisions, and rules for automation.'], contracts:['Vertragsspeicher: nur Verweise, Export mit Wasserzeichen, Prüfprotokoll.', 'Contract vault: references only, watermarked export, audit log.'], usage:['Kosten je Dienst, Budgets und Rechnungsprüfung.', 'Cost per service, budgets and invoice checking.'], metrics:['Antwortquote, Genauigkeit der Quellen und der KI.', 'Response rate, accuracy of sources and of the AI.'], settings:['Quellen, Schlüssel, KI-Modell, Fristen, Farbschema.', 'Sources, keys, AI model, timers, colour theme.']};
var DEPTH = {'hoch':['Hoch: am weitesten ausgebaut. Fast alle Funktionen laufen im Mock mit Beispieldaten.', 'Deep: most complete. Nearly all functions work in the mock with sample data.'], 'deep':null, 'mittel':['Mittel: die wichtigsten Funktionen laufen, Randfälle fehlen.', 'Medium: the main functions work, edge cases are missing.'], 'medium':null, 'leicht':['Leicht: eine einfache Ansicht, die nur die Idee zeigt.', 'Light: a simple view that only shows the idea.'], 'light':null};
DEPTH.deep = DEPTH.hoch; DEPTH.medium = DEPTH.mittel; DEPTH.light = DEPTH.leicht;
var C = { /* data-c change controls */
  adAi:['Stufe der KI in diesem Schritt: aus, schlägt vor, automatisch. Ausgaben bleiben immer bei einer Person.', 'AI level for this step: off, suggests, automatic. Spending always stays with a person.'],
  adCap:['Obergrenze für die Summe aller Tagesbudgets. Darüber startet nichts ohne Freigabe.', 'Cap on the sum of all daily budgets. Above it nothing starts without approval.'],
  adDate:['Start oder Ende der Kampagne. Meta führt das als start_time und stop_time.', 'Start or end of the campaign. Meta handles this as start_time and stop_time.'],

  flt:['Filtert die Liste. „Passung ab“ zeigt nur Personen ab dieser Punktzahl.', 'Filters the list. "Score from" shows only people at or above that score.'],
  sort:['Sortierung der Liste.', 'Sort order of the list.'],
  pick:['Haken für Sammelaktionen (freigeben, parken, ablehnen).', 'Tick for bulk actions (approve, park, reject).'],
  cfg:['Einstellung. Die Änderung gilt sofort.', 'Setting. The change applies at once.'], cfg2:['Einstellung. Die Änderung gilt sofort.', 'Setting. The change applies at once.'], cfg3:['Einstellung. Die Änderung gilt sofort.', 'Setting. The change applies at once.'],
  sw:['Schalter: Quelle, Register oder Netzwerk an oder aus.', 'Switch: turns the source, register or network on or off.'],
  th:['Schwelle: ab wie vielen gleichen Entscheidungen die Engine eine Regel vorschlägt.', 'Threshold: after how many equal decisions the engine suggests a rule.'],
  tol:['Toleranz für die Abweichung zwischen Rechnung und Verbrauch.', 'Tolerance for the difference between invoice and usage.'],
  budget:['Budget je Dienst und Monat. Bei Erreichen stoppt die Quelle.', 'Budget per service and month. The source stops when it is reached.'],
  payer:['Praxisart. Sie bestimmt, ob die Genehmigung der Kassenärztlichen Vereinigung gebraucht wird.', 'Type of practice. It decides whether the statutory insurance association approval is needed.'],
  aiProv:['Anbieter des KI-Modells: gehostet, offene Modelle bei einem Anbieter oder auf eigener Hardware.', 'Provider of the AI model: hosted, open-weight at a provider, or on your own hardware.'],
  aiModel:['Standardmodell dieses Anbieters.', 'Default model of this provider.'], aiTask:['Optional: ein anderes Modell für diese Aufgabe.', 'Optional: a different model for this task.'],
  elig:['Status dieses Genehmigungspunkts.', 'Status of this permit item.'], eligd:['Datum, an dem der Punkt angefordert oder erhalten wurde.', 'Date the item was requested or received.'],
  tpl:['Vorlage für die Nachricht.', 'Template for the message.'], draft:['Entwurf. Dein Text wird gespeichert und als „geändert“ gezählt.', 'Draft. Your text is saved and counted as "edited".'], fdraft:['Entwurf der Nachfassung.', 'Follow-up draft.'],
  changeCls:['Ändert die Einordnung der Antwort. Die Änderung wird gespeichert und gelernt.', 'Changes the class of the reply. The change is stored and learned from.'],
  ruleLvl:['Stufe der Regel: Vorschlag, mit Bestätigung oder automatisch.', 'Level of the rule: suggest, confirm or automatic.'], ruleOn:['Schaltet die Regel an oder aus.', 'Switches the rule on or off.'],
  kill:['Notschalter: setzt alles auf manuell.', 'Kill switch: returns everything to manual.'],
  import:['Lädt einen gespeicherten Zustand (JSON) in diesen Browser.', 'Loads a saved state (JSON) into this browser.'],
  rf:['Feld der Stelle. Die Änderung wird gespeichert.', 'Role field. The change is saved.'], rfb:['Feld der Stelle. Die Änderung wird gespeichert.', 'Role field. The change is saved.'], rtitle:['Titel der Stelle (Liste, oder „+ Neuer Titel“).', 'Role title (list, or "+ New title").'], rspec:['Fachrichtung (Liste, oder neu hinzufügen).', 'Specialty (list, or add a new one).'],
  combo:['Wert aus der Liste oder „+ Anderer Wert“.', 'Value from the list or "+ Other value".'], sroleSel:['Wählt die Stelle für die Suche.', 'Picks the role for the search.'], scopeId:['Wählt Quelle oder Gruppe.', 'Picks the source or group.'], cfd:['Einstellung für Fristen und Zeitpläne.', 'Setting for timers and schedules.'], notes:['Notizen. Sie bleiben in diesem Browser.', 'Notes. They stay in this browser.'], offer:['Angebotsfeld. Der Text wird als Entwurf gespeichert.', 'Offer field. The text is saved as a draft.'], score:['Mindestpunktzahl.', 'Minimum score.'], invInt:['Dienst, zu dem die Rechnungszeile gehört.', 'Service the invoice line belongs to.'], disputeText:['Text des Einspruchs.', 'Text of the dispute.'], chk:['Haken: Punkt erledigt.', 'Tick: item done.'], chk2:['Haken: Punkt erledigt.', 'Tick: item done.'], critChk:['Haken: Punkt in der Liste an oder aus.', 'Tick: item in the list on or off.']
};
var ST = { /* candidate state explanations, keyed by state id; matched by label text */
  found:['Von einer Quelle gefunden, noch nicht bewertet.', 'Found by a source, not scored yet.'], matched:['Bewertet: Passung steht fest.', 'Scored: the fit is known.'], approved:['Von einer Person zur Ansprache freigegeben.', 'Approved for contact by a person.'],
  sent:['Erste Nachricht gesendet. Wartet auf Antwort.', 'First message sent. Waiting for a reply.'], second:['Zweiter Versuch gesendet.', 'Second attempt sent.'], verify:['Kontaktdaten sind unklar und müssen geprüft werden.', 'Contact data is unclear and must be checked.'],
  interested:['Die Person hat Interesse gezeigt.', 'The person showed interest.'], notrel:['Die Person sagt: Die Stelle passt nicht.', 'The person says the role does not fit.'], notlooking:['Die Person sucht nicht.', 'The person is not looking.'], later:['Die Person bittet, später zu melden.', 'The person asks to be contacted later.'], invalid:['Der Kontakt funktioniert nicht.', 'The contact does not work.'],
  screen:['Kurzes Erstgespräch.', 'Short screening call.'], interview:['Vorstellungsgespräch.', 'Interview.'], shortlist:['In der engeren Auswahl.', 'On the shortlist.'], offer:['Angebot gesendet.', 'Offer sent.'], accepted:['Die Person hat angenommen.', 'The person accepted.'], declined:['Die Person hat abgelehnt.', 'The person declined.'], rejected:['Wir haben abgesagt.', 'We declined.'],
  notice:['Die Person ist in der Kündigungsfrist beim alten Arbeitgeber.', 'The person is serving notice at the current employer.'], started:['Hat die Stelle angetreten.', 'Has started the job.'], pool:['Im Talentpool für später.', 'In the talent pool for later.'], dnc:['Nicht kontaktieren. Die Sperre gilt sofort.', 'Do not contact. The block applies at once.']
};
function T(p) { return RM.S.lang === 'en' ? p[1] : p[0]; }
RM.applyTips = function () {
  var root = document.getElementById('app'); if (!root) return;
  var stMap = {}; Object.keys(RM.STATE_LBL).forEach(function (k) { if (ST[k]) { stMap[RM.STATE_LBL[k][0]] = ST[k]; stMap[RM.STATE_LBL[k][1]] = ST[k]; } });
  root.querySelectorAll('[data-a]').forEach(function (el) {
    if (el.title) return; var a = el.dataset.a, p;
    if (a === 'nav') p = NAVT[el.dataset.v] || A.nav; else p = A[a];
    if (a === 'vtab' && TABT[el.dataset.k]) p = TABT[el.dataset.k];
    if (a === 'lang') p = el.dataset.l === 'de' ? ['Oberfläche auf Deutsch.', 'Interface in German.'] : ['Oberfläche auf Englisch.', 'Interface in English.'];
    if (p) el.title = T(p);
  });
  root.querySelectorAll('[data-c],[data-i]').forEach(function (el) { if (el.title) return; var p = C[el.dataset.c]; if (el.dataset.c === 'cfg' && CF[el.dataset.f]) p = CF[el.dataset.f]; if (el.dataset.c === 'cfg2') p = ['Vorlaufzeit in Wochen (Anerkennung, Erlaubnis, Kündigungsfrist). Daraus wird der früheste Start berechnet.', 'Lead time in weeks (recognition, permit, notice). The earliest start is computed from it.']; if (el.dataset.c === 'cfg3') p = ['Beispielwert für den Gehaltsrahmen. Kein echter Tarifwert.', 'Example value for the pay range. Not a real tariff value.']; if (el.dataset.i === 'lk') p = ['Vor- und Nachname für die Live-Suche in PubMed und OpenAlex.', 'First and last name for the live lookup in PubMed and OpenAlex.']; if (el.dataset.i === 'q') p = ['Suchtext in normaler Sprache, zum Beispiel „MFA mit Erfahrung in der Kardiologie in Düsseldorf“.', 'Search text in plain language, for example "MFA with cardiology experience in Düsseldorf".']; if (el.dataset.i === 'vpurpose') p = ['Pflicht vor jedem Export. Der Zweck steht im Protokoll.', 'Required before every export. The purpose is written to the log.']; if (el.dataset.i === 'vtpl') p = ['Vorlage für das neue Dokument.', 'Template for the new document.']; if (el.dataset.i === 'vcand') p = ['Person, für die das Dokument gilt.', 'Person the document is for.']; if (p) el.title = T(p); });
  root.querySelectorAll('.depth').forEach(function (el) { if (el.title && el.title.indexOf('Tiefe im Mock') < 0 && el.title.indexOf('Depth in the mock') < 0) return; var p = DEPTH[el.textContent.trim().toLowerCase()]; if (p) el.title = T(p); });
  root.querySelectorAll('.tag').forEach(function (el) { if (el.title) return; var p = stMap[el.textContent.trim()]; if (p) el.title = T(p); });
  root.querySelectorAll('.kpi').forEach(function (el) { if (!el.title) el.title = T(['Kennzahl aus den Beispieldaten.', 'Key figure computed from the sample data.']); });
  root.querySelectorAll('.pbar').forEach(function (el) { if (!el.title) el.title = T(['Balken: Anteil in Prozent.', 'Bar: share in percent.']); });
  root.querySelectorAll('.cr input[type=checkbox]').forEach(function (el) { if (!el.title) el.title = T(['Zum Auswählen für Sammelaktionen.', 'Select for bulk actions.']); });
  root.querySelectorAll('input[type=color]').forEach(function (el) { if (!el.title) el.title = T(['Farbe wählen. Die Änderung gilt sofort.', 'Pick a colour. The change applies at once.']); });
  root.querySelectorAll('input[placeholder]:not([title])').forEach(function (el) { el.title = el.placeholder; });
  root.querySelectorAll('select:not([title])').forEach(function (el) { if (el.getAttribute('aria-label')) el.title = el.getAttribute('aria-label'); });
};
var CF = {followDays:['Tage bis zur Nachfassung nach der ersten Nachricht (Werktage).', 'Days until the follow-up after the first message (business days).'], stuckDays:['Nach so vielen Tagen ohne Bewegung gilt eine Person als festgefahren und erzeugt einen Hinweis.', 'After this many days without movement a person counts as stuck and raises an alert.'], offerDays:['Tage, nach denen ein offenes Angebot nachgefasst wird.', 'Days after which an open offer is chased.'], openDays:['Tage, nach denen eine offene Stelle ohne Treffer einen Hinweis auslöst.', 'Days after which an open role without hits raises an alert.'], poolMonths:['Monate, die jemand im Talentpool bleibt, bevor die Engine nachfragt oder löscht.', 'Months someone stays in the talent pool before the engine asks or deletes.'], state:['Bundesland für Feiertage und Werktage.', 'Federal state for public holidays and business days.'], minq:['Mindestqualität der Kontaktdaten in Prozent, damit eine Quelle weiter zahlt.', 'Minimum quality of contact data in percent for a source to keep being paid.'], stopHit:['Stoppt die Kette der Quellen, sobald eine Quelle einen Treffer hat.', 'Stops the chain of sources as soon as one source has a hit.'], aiEndpoint:['Adresse deines eigenen Modell-Servers (Ollama, vLLM und so weiter).', 'Address of your own model server (Ollama, vLLM and so on).']};
var TABT = {};
[['approval', 'Freigabe offener Erstnachrichten.', 'Approval of open first messages.'], ['followups', 'Fällige Nachfassungen.', 'Due follow-ups.'], ['waiting', 'Gesendet, wartet auf Antwort.', 'Sent, waiting for a reply.'], ['verifyinbox', 'Kontakte, die geprüft werden müssen.', 'Contacts that must be checked.'], ['templates', 'Nachrichtenvorlagen je Berufsgruppe und Sprache.', 'Message templates per profession and language.'], ['replylist', 'Antworten, die eine Person prüfen muss.', 'Replies a person must review.'], ['replydone', 'Bereits eingeordnete Antworten.', 'Replies already classified.'], ['screening', 'Checkliste für das Erstgespräch.', 'Checklist for the screening call.'], ['scheduling', 'Termin wählen und Kalenderlink.', 'Pick a slot and calendar link.'], ['eligibility', 'Genehmigungen, Nachweise und früheste Startzeit.', 'Permits, documents and the earliest start.'], ['offer', 'Angebot mit Gehaltshinweis.', 'Offer with a salary hint.'], ['after', 'Nach der Zusage: Kündigungsfrist und Checkliste.', 'After acceptance: notice period and checklist.'], ['suggestions', 'Muster, aus denen die Engine eine Regel vorschlägt.', 'Patterns from which the engine suggests a rule.'], ['rules', 'Aktive Regeln und ihre Stufe.', 'Active rules and their level.'], ['memory', 'Alles, was Menschen entschieden haben. Wird gespeichert und später berücksichtigt.', 'Everything people decided. Stored and taken into account later.'], ['kill', 'Notschalter und Stufen der Automatik.', 'Kill switch and automation levels.'], ['weekday', 'Antworten nach Wochentag.', 'Replies by weekday.'], ['srcacc', 'Wie oft Kontaktdaten je Quelle stimmen.', 'How often contact data is correct per source.'], ['aiacc', 'Was Menschen mit KI-Vorschlägen tun: übernommen, geändert oder abgelehnt.', 'What people do with AI suggestions: accepted, changed or rejected.'], ['usage-table', 'Verbrauch und Kosten je Dienst.', 'Usage and cost per service.'], ['invoice', 'Rechnung gegen Verbrauch prüfen.', 'Check an invoice against usage.'], ['usagelog', 'Jeder einzelne Aufruf bei Dritten.', 'Every single third-party call.'], ['funnel', 'Wo stehen die Personen?', 'Where do the people stand?'], ['depth', 'Wie tief jede Ansicht im Mock ausgebaut ist.', 'How deep each view is in the mock.'], ['storage', 'Was im Browser gespeichert ist.', 'What is stored in the browser.'], ['set-reg', 'Register und Publikationsquellen.', 'Registers and publication sources.'], ['set-nets', 'Jobbörsen und Netzwerke.', 'Job boards and networks.'], ['set-google', 'Google-Verbindung und MCP-Server.', 'Google connection and MCP servers.'], ['set-ai', 'KI-Anbieter und Modell.', 'AI provider and model.'], ['set-theme', 'Farbschema und Feinabstimmung.', 'Colour theme and fine-tuning.'], ['set-timers', 'Fristen, Kalender und Grenzen.', 'Timers, calendar and limits.'], ['vault-docs', 'Dokumente im Vertragsspeicher (nur Verweise).', 'Documents in the vault (references only).'], ['vault-audit', 'Prüfprotokolle: Praxis und unabhängiger Dienst.', 'Audit logs: practice and independent service.'], ['pool', 'Alle Personen in deinem Pool.', 'All people in your pool.']].forEach(function (t) { TABT[t[0]] = [t[1], t[2]]; });
var prev = RM.afterRender; RM.afterRender = function () { prev(); RM.applyTips(); };
})();
