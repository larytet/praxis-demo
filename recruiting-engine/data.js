/* Recruiting engine mock: constants and fictional seed data. All people, practices and numbers are invented. */
var RM = window.RM = window.RM || {};

RM.STATE_LBL = {
  found:['Gefunden','Found'], matched:['Bewertet','Matched'], approved:['Zur Ansprache freigegeben','Approved for contact'],
  sent:['Wartet auf Antwort','Awaiting reply'], second:['Zweiter Versuch','Second attempt'], verify:['Kontakt prüfen','Verify contact'],
  interested:['Interessiert','Interested'], notrel:['Stelle nicht relevant','Role not relevant'], notlooking:['Sucht nicht','Not looking'],
  later:['Später melden','Call later'], applied:['Bewerbung eingegangen','Applied'], invalid:['Kontakt ungültig','Invalid contact'],
  screen:['Erstgespräch','Screening call'], interview:['Vorstellungsgespräch','Interview'],
  shortlist:['Engere Auswahl','Shortlisted'], offer:['Angebot gesendet','Offer sent'], accepted:['Angenommen','Accepted'],
  declined:['Abgelehnt (von Kandidat)','Declined'], rejected:['Absage (von uns)','Rejected'],
  notice:['In Kündigungsfrist','In notice period'], started:['Gestartet','Started'], pool:['Talentpool','Talent pool'], dnc:['Nicht kontaktieren','Do not contact']
};
RM.STATE_TONE = {found:'',matched:'info',approved:'acc',sent:'warn',second:'warn',verify:'bad',interested:'ok',notrel:'',notlooking:'',later:'info',applied:'info',invalid:'bad',screen:'acc',interview:'acc',shortlist:'acc',offer:'acc',accepted:'ok',declined:'',rejected:'',notice:'ok',started:'ok',pool:'info',dnc:'bad'};
RM.STAGES = [
  ['search',['Suche & Bewertung','Search & match'],['found','matched']],
  ['contact',['Ansprache','Contact'],['approved']],
  ['follow',['Nachfassen','Follow-up'],['sent','second','verify']],
  ['reply',['Antworten','Replies'],['interested','notrel','notlooking','later','invalid']],
  ['screen',['Erstgespräch','Screening'],['screen']],
  ['interview',['Gespräch','Interview'],['interview']],
  ['decision',['Entscheidung','Decision'],['shortlist','offer','accepted','declined','rejected']],
  ['after',['Danach','After'],['notice','started']],
  ['parked',['Geparkt','Parked'],['pool','dnc']]
];
RM.ROLE_STATE = {draft:['Entwurf','Draft'],open:['Offen','Open'],hold:['Pausiert','On hold'],filled:['Besetzt','Filled'],closed:['Geschlossen','Closed']};

RM.INT = { /* metered integrations: [de,en, unit, price EUR per unit, charged on miss?] */
  email_finder:['E-Mail-Finder','Email finder','Treffer','hit',0.05,false],
  email_verify:['E-Mail-Prüfung','Email verification','Prüfung','check',0.01,true],
  phone_dir:['Telefonverzeichnis','Phone directory','Abfrage','query',0.02,true],
  places:['Google Places','Google Places','Abfrage','query',0.017,true],
  ai:['KI-Aufrufe (Claude)','AI calls (Claude)','Aufruf','call',0.004,true],
  whatsapp:['WhatsApp-Nachrichten','WhatsApp messages','Nachricht','message',0.07,true],
  board_a:['Ärzte-Stellenbörse (Beispiel)','Doctors job board (example)','Suche','search',0.02,true],
  board_mfa:['MFA-Jobbörse (Beispiel)','MFA job board (example)','Suche','search',0.02,true],
  net_xing:['XING (Beispiel)','XING (example)','Suche','search',0.04,true],
  net_linkedin:['LinkedIn (Beispiel)','LinkedIn (example)','Suche','search',0.04,true],
  pubmed:['PubMed','PubMed','Abfrage','query',0,true],
  openalex:['OpenAlex','OpenAlex','Abfrage','query',0,true]
};
RM.BUDGET = {email_finder:2.5, ai:0.8, whatsapp:1.0, _total:6.0};

/* sources used by search and settings */
RM.REGISTERS = [
  {id:'reg_kv',n:['KV-Arztsuche (Beispiel, Region Nordrhein)','Statutory insurance doctor search (example, Nordrhein)'],cov:['Ärzte, Praxen','Doctors, practices'],acc:['Öffentliche Suchseite','Public search page'],on:true,st:'ok'},
  {id:'reg_aek',n:['Ärztekammer-Verzeichnis (Beispiel)','Medical chamber directory (example)'],cov:['Ärzte (Kammermitglieder)','Doctors (chamber members)'],acc:['Öffentliche Suchseite','Public search page'],on:true,st:'ok'},
  {id:'reg_116',n:['Bundesweite Arztsuche (Beispiel)','National doctor search (example)'],cov:['Ärzte, bundesweit','Doctors, nationwide'],acc:['API (zu prüfen)','API (to be checked)'],on:false,st:'ok'}
];
RM.PUBS = [
  {id:'pubmed',n:'PubMed (NCBI E-utilities)',wired:true,on:true},
  {id:'openalex',n:'OpenAlex',wired:true,on:true},
  {id:'europepmc',n:'Europe PMC',wired:false,on:false},
  {id:'crossref',n:'Crossref',wired:false,on:false},
  {id:'orcid',n:'ORCID (public API)',wired:false,on:false},
  {id:'semantic',n:'Semantic Scholar',wired:false,on:false}
];
RM.NETS = [
  {id:'board_a',n:['Ärzte-Stellenbörse (Beispiel)','Doctors job board (example)'],kind:['Börse','Board'],on:true,note:['Kandidatendatenbank nötig, zu prüfen','Needs a candidate database, to be checked']},
  {id:'board_mfa',n:['MFA-Jobbörse (Beispiel)','MFA job board (example)'],kind:['Börse','Board'],on:true,note:['Nur Anzeigen, simuliert','Ads only, simulated']},
  {id:'net_xing',n:['XING','XING'],kind:['Netzwerk','Network'],on:true,note:['Nur Link, keine API im Mock','Link-out only, no API in the mock']},
  {id:'net_linkedin',n:['LinkedIn','LinkedIn'],kind:['Netzwerk','Network'],on:true,note:['Nur Link, keine API im Mock','Link-out only, no API in the mock']}
];
/* where a job ad can be published (posting), different from where people are searched (RM.NETS) */
RM.POST = [
  {id:'post_indeed', n:['Indeed','Indeed'], how:['Anzeige über die Partner-Schnittstelle, bezahlt pro Klick oder Anzeige','Posting via the partner interface, paid per click or ad'], tone:'warn', cost:['bezahlt','paid']},
  {id:'post_stepstone', n:['StepStone','StepStone'], how:['Anzeige über die Partner-Schnittstelle, bezahlt pro Anzeige','Posting via the partner interface, paid per ad'], tone:'warn', cost:['bezahlt','paid']},
  {id:'post_gjobs', n:['Google Jobs','Google Jobs'], how:['Kostenlos über strukturierte Daten (JobPosting) auf der eigenen Karriereseite. Das sind keine Google Ads.','Free via structured data (JobPosting) on your own career page. This is not Google Ads.'], tone:'ok', cost:['kostenlos','free']},
  {id:'post_multi', n:['Weitere Börsen (Multiposting)','More boards (multiposting)'], how:['recruiting.ki nennt 200+ Börsen, die Liste ist nicht öffentlich. Bei recruiting.ki erfragen.','recruiting.ki names 200+ boards, the list is not public. Ask recruiting.ki.'], tone:'', cost:['über recruiting.ki','via recruiting.ki']}
];
/* examples of the kind of boards a multiposting service reaches. Not a confirmed list. */
RM.POST_MORE = ['Jooble', 'Kimeta', 'Jobware', 'stellenanzeigen.de', 'meinestadt.de', 'kleinanzeigen.de', 'Jobbörse der Bundesagentur für Arbeit', 'Ärzteblatt Stellenmarkt', 'praktischArzt', 'Medi-Jobs', 'Glassdoor', 'Adzuna', 'Talent.com', 'Jobrapido'];
/* applicants that recruiting.ki would deliver (fictional): they come from Meta ads and a short mobile funnel */
RM.RKI_APPLICANTS = [
  {name:'Aylin Kara', email:'aylin.kara@mail.example', text:'Bewerbung über Meta-Anzeige (Funnel). Beruf: MFA. Erfahrung: 3 Jahre, Labor und Impfungen. Ort: Düsseldorf. Verfügbar ab: 01.03. Sprachen: Deutsch C1, Türkisch. Lebenslauf: nicht hochgeladen.', files:[]},
  {name:'Dr. med. Peter Lindgren', email:'p.lindgren@mail.example', text:'Bewerbung über Meta-Anzeige (Funnel). Facharzt für Allgemeinmedizin, Approbation vorhanden. Ort: Neuss. Verfügbar ab: 01.04. Sprachen: Deutsch C2, Englisch C1. Lebenslauf: hochgeladen.', files:['Lebenslauf.pdf']},
  {name:'Nora Weiß', email:'nora.weiss@mail.example', text:'Bewerbung über Meta-Anzeige (Funnel). Beruf: MFA, Ausbildung abgeschlossen, 5 Jahre Praxismanagement. Ort: Köln. Verfügbar ab: sofort. Sprachen: Deutsch C2. Zeugnisse hochgeladen.', files:['Zeugnisse.pdf']},
  {name:'Dr. med. Hanna Reuter', email:'h.reuter@mail.example', text:'Bewerbung über Meta-Anzeige (Funnel). Fachärztin für Kardiologie, Approbation vorhanden. Ort: Düsseldorf. Verfügbar ab: 01.05. Sprachen: Deutsch C1, Englisch C2. Lebenslauf: hochgeladen.', files:['Lebenslauf.pdf']}
];
RM.MCPS = [
  {id:'mcp_cal',n:'calendar-mcp',tools:['list_events','create_event'],on:false},
  {id:'mcp_verify',n:'email-verify-mcp',tools:['verify_email'],on:false},
  {id:'mcp_reg',n:'register-lookup-mcp',tools:['search_register'],on:false}
];
RM.GOOGLE = [
  {id:'g_search',n:['Websuche (Programmable Search)','Web search (Programmable Search)'],on:false,real:false},
  {id:'g_places',n:['Places (Adresse, Telefon der Praxis)','Places (practice address, phone)'],on:false,real:false},
  {id:'g_cal',n:['Kalender und Meet','Calendar and Meet'],on:true,real:true,note:['Mock: Link zu vorbefülltem Termin','Mock: link to a prefilled event']},
  {id:'g_mail',n:['Gmail','Gmail'],on:false,real:false},
  {id:'g_sso',n:['Anmeldung mit Google','Sign in with Google'],on:false,real:false}
];

RM.SPECS = [ /* synonym groups for free-text search */
  {k:'allg',w:['allgemeinmedizin','allgemeinmediziner','allgemeinmedizinerin','hausarzt','hausärztin','hausaerztin','allgemeinarzt','general practitioner','gp','family doctor','general medicine','general practice']},
  {k:'kardio',w:['kardiologie','kardiologe','kardiologin','herz','cardiology','cardiologist']},
  {k:'inn',w:['innere medizin','internist','internistin','internal medicine']}
];
RM.PROFS = {doctor:['arzt','ärztin','aerztin','ärzte','aerzte','facharzt','fachärztin','doctor','doctors','physician','specialist','specialists','md'],mfa:['mfa','zfa','arzthelferin','fachangestellte','medizinische fachangestellte','medical assistant','medical assistants']};
RM.GEO = {'düsseldorf':[51.2277,6.7735],'neuss':[51.2042,6.6879],'köln':[50.9375,6.9603],'krefeld':[51.3388,6.5853],'duisburg':[51.4344,6.7623],'essen':[51.4556,7.0116],'ratingen':[51.2975,6.8489],'meerbusch':[51.2603,6.6867],'mettmann':[51.2500,6.9772],'mönchengladbach':[51.1805,6.4428],'viersen':[51.2562,6.3905],'willich':[51.2639,6.5493],'korschenbroich':[51.1917,6.5133],'grevenbroich':[51.0883,6.5876],'hamburg':[53.5511,9.9937],'berlin':[52.52,13.405],'münchen':[48.1351,11.582]};
RM.CITIES = ['mönchengladbach','moenchengladbach','viersen','willich','korschenbroich','grevenbroich','düsseldorf','duesseldorf','neuss','köln','koeln','krefeld','duisburg','essen','ratingen','meerbusch','mettmann','hamburg','berlin','münchen'];

var _now = Date.now();
RM.daysAgo = function (n) { return new Date(_now - n * 864e5).toISOString(); };

function C(o) {
  var d = { id:'', name:'', title:'', prof:'doctor', spec:'', employer:'', city:'', langs:'Deutsch', roles:[], state:'matched', score:70, reason:'',
    src:[], regs:[], pubs:[], email:'', ev:false, phone:'', pt:'', pv:false, acc:50, notes:'', sentAt:null, dueAt:null, attempts:0, laterDate:null,
    invalidWhy:'', own:null, elig:null, merged:[], dnc:false, ext:false, notice:'', offer:null, checklist:{}, lastReply:null };
  for (var k in o) d[k] = o[k];
  return d;
}
function R(id, st, f, c, ago) { return {id:id, st:st, fields:f||[], conf:c||0, date:RM.daysAgo(ago||2)}; }
function P(t, y, j) { return {t:t, y:y, j:j || 'Beispiel-Journal Allgemeinmedizin'}; }

RM.seedCands = function () {
  return [
    C({id:'c1',own:false,name:'Dr. med. Katharina Brandt',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Dr. Becker',city:'Düsseldorf',roles:['r1'],state:'matched',score:92,reason:'Facharzt Allgemeinmedizin, Düsseldorf, 9 Jahre Erfahrung, Teilzeit gewünscht.',src:['reg_kv','net_xing'],regs:[R('reg_kv','found',['name','specialty','address'],96,1),R('reg_aek','found',['name','specialty'],91,1)],pubs:[P('Hypertonie in der hausärztlichen Versorgung',2024),P('Telemedizin im Praxisalltag',2022)],email:'k.brandt@praxis-becker.example',ev:true,phone:'+49 211 5550101',pt:'landline',pv:true,acc:94}),
    C({id:'c2',own:false,name:'Dr. med. Jörg Fehling',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Dr. Becker',city:'Neuss',roles:['r1'],state:'matched',score:84,reason:'Facharzt Allgemeinmedizin, Neuss, Weiterbildungsermächtigung.',src:['reg_aek'],regs:[R('reg_aek','found',['name','specialty','address'],93,1),R('reg_kv','notfound',[],0,1)],pubs:[P('Diabetes-Versorgung in Hausarztpraxen',2023)],email:'j.fehling@praxis-becker.example',ev:false,phone:'+49 2131 5550102',pt:'landline',pv:false,acc:72}),
    C({id:'c3',own:false,name:'Dr. med. Aylin Demir',prof:'doctor',spec:'Kardiologie',employer:'Herzzentrum Rheinbogen',city:'Köln',roles:['r3'],state:'matched',score:88,reason:'Kardiologin, Echokardiographie, sucht Wechsel in die Niederlassung.',src:['reg_aek','pubmed'],regs:[R('reg_aek','found',['name','specialty'],94,3)],pubs:[P('Strain-Echokardiographie in der Praxis',2025,'Beispiel-Journal Kardiologie'),P('Vorhofflimmern: Screening im ambulanten Bereich',2023,'Beispiel-Journal Kardiologie')],email:'a.demir@herzzentrum.example',ev:true,phone:'+49 221 5550103',pt:'mobile',pv:true,acc:90}),
    C({id:'c4',own:false,name:'Dr. med. Thomas Lindner',prof:'doctor',spec:'Allgemeinmedizin',employer:'MVZ Rheinufer',city:'Krefeld',roles:['r1'],state:'found',score:0,reason:'',src:['reg_kv'],regs:[R('reg_kv','found',['name','specialty'],88,4)],email:'',phone:'+49 2151 5550104',pt:'fax',pv:false,acc:35}),
    C({id:'c5',own:true,name:'Dr. med. Sabine Kowalczyk',prof:'doctor',spec:'Kardiologie',employer:'Gemeinschaftspraxis am Markt',city:'Düsseldorf',roles:['r3'],state:'sent',score:79,reason:'Kardiologin mit Praxiserfahrung, Düsseldorf.',src:['reg_kv','reg_aek'],regs:[R('reg_kv','found',['name','specialty','address'],95,5),R('reg_aek','found',['name'],90,5)],pubs:[P('Ambulante Herzinsuffizienz-Versorgung',2024,'Beispiel-Journal Kardiologie')],email:'s.kowalczyk@gp-markt.example',ev:true,phone:'+49 211 5550105',pt:'landline',pv:true,acc:90,sentAt:RM.daysAgo(5),attempts:1}),
    C({id:'c6',own:true,name:'Dr. med. Markus Albers',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Albers & Kollegen',city:'Duisburg',roles:['r1'],state:'sent',score:74,reason:'Hausarzt, Duisburg, möchte Pendelzeit verkürzen.',src:['reg_kv'],regs:[R('reg_kv','found',['name','specialty','address'],92,6)],email:'m.albers@praxis-albers.example',ev:true,phone:'+49 203 5550106',pt:'landline',pv:true,acc:86,sentAt:RM.daysAgo(5),attempts:1}),
    C({id:'c7',own:false,name:'Dr. med. Nadine Voss',prof:'doctor',spec:'Allgemeinmedizin',employer:'Hausarztzentrum Ruhr',city:'Essen',roles:['r1'],state:'later',score:71,reason:'Hausärztin, Essen.',src:['reg_aek'],regs:[R('reg_aek','found',['name','specialty'],90,7)],email:'n.voss@hz-ruhr.example',ev:true,phone:'+49 201 5550107',pt:'mobile',pv:true,acc:88,sentAt:RM.daysAgo(8),attempts:1,laterDate:'2027-03-01'}),
    C({id:'c8',elig:{licence:{st:'received'},title:{st:'received'},language:{st:'received'},permit:{st:'requested',date:RM.daysAgo(10)},docs:{st:'open'}},own:false,name:'Dr. med. Ivan Petrov',prof:'doctor',spec:'Allgemeinmedizin',employer:'Klinikum Niederrhein',city:'Düsseldorf',langs:'Deutsch C1, Russisch, Englisch',roles:['r1'],state:'screen',score:81,reason:'Approbation anerkannt, Sprachniveau C1, Hausarzt-Weiterbildung abgeschlossen.',src:['reg_aek','net_linkedin'],regs:[R('reg_aek','found',['name','specialty'],89,2)],pubs:[P('Versorgung chronisch Kranker im ländlichen Raum',2021)],email:'i.petrov@klinikum-nr.example',ev:true,phone:'+49 211 5550108',pt:'mobile',pv:true,acc:91,sentAt:RM.daysAgo(12),attempts:1}),
    C({id:'c9',name:'Jana Hartmann',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Winter',city:'Düsseldorf',roles:['r2'],state:'matched',score:90,reason:'MFA, 6 Jahre, Abrechnung und Labor, Vollzeit.',src:['board_mfa','net_xing'],regs:[],email:'j.hartmann@mail.example',ev:true,phone:'+49 151 5550109',pt:'mobile',pv:true,acc:92}),
    C({id:'c10',name:'Selin Yilmaz',prof:'mfa',spec:'MFA',employer:'Praxis am Stadtpark',city:'Neuss',roles:['r2'],state:'approved',score:77,reason:'MFA, 3 Jahre, Impfmanagement, Teilzeit.',src:['board_mfa'],regs:[],email:'s.yilmaz@mail.example',ev:false,phone:'+49 152 5550110',pt:'mobile',pv:false,acc:68}),
    C({id:'c11',name:'Anna Schütz',prof:'mfa',spec:'MFA (Kardiologie)',employer:'Kardiologie Mitte',city:'Düsseldorf',roles:['r2','r3'],state:'sent',score:86,reason:'MFA mit Kardiologie-Erfahrung (EKG, Langzeit-RR).',src:['board_mfa','net_xing'],regs:[],email:'a.schuetz@mail.example',ev:true,phone:'+49 160 5550111',pt:'mobile',pv:true,acc:89,sentAt:RM.daysAgo(5),attempts:1}),
    C({id:'c12',name:'Lena Krämer',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Lorenz',city:'Ratingen',roles:['r2'],state:'sent',score:72,reason:'MFA, 4 Jahre, Praxisorganisation.',src:['board_mfa'],regs:[],email:'l.kraemer@mail.example',ev:true,phone:'',pt:'',pv:false,acc:78,sentAt:RM.daysAgo(5),attempts:1}),
    C({id:'c13',name:'Marie Dorn',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Winter',city:'Düsseldorf',roles:['r2'],state:'sent',score:75,reason:'MFA, 5 Jahre.',src:['board_mfa'],regs:[],email:'m.dorn@mail.example',ev:true,phone:'+49 170 5550113',pt:'mobile',pv:true,acc:84,sentAt:RM.daysAgo(5),attempts:1}),
    C({id:'c14',name:'Tamara Weiß',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Haas',city:'Meerbusch',roles:['r2'],state:'sent',score:70,reason:'MFA, 2 Jahre.',src:['board_mfa'],regs:[],email:'t.weiss@mail.example',ev:true,phone:'+49 171 5550114',pt:'mobile',pv:true,acc:80,sentAt:RM.daysAgo(5),attempts:1}),
    C({id:'c15',name:'Olga Sidorova',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Haas',city:'Düsseldorf',roles:['r2'],state:'interview',score:83,reason:'MFA, 7 Jahre, Russisch und Deutsch, Empfang und Abrechnung.',src:['net_xing'],regs:[],email:'o.sidorova@mail.example',ev:true,phone:'+49 172 5550115',pt:'mobile',pv:true,acc:90,sentAt:RM.daysAgo(14),attempts:1}),
    C({id:'c16',elig:{docs:{st:'requested',date:RM.daysAgo(3)}},name:'Franziska Nolte',prof:'mfa',spec:'MFA',employer:'MVZ Rheinufer',city:'Mettmann',roles:['r2'],state:'offer',score:88,reason:'MFA, 8 Jahre, Praxismanagement-Weiterbildung.',src:['board_mfa'],regs:[],email:'f.nolte@mail.example',ev:true,phone:'+49 173 5550116',pt:'mobile',pv:true,acc:93,sentAt:RM.daysAgo(25),attempts:1,offer:{salary:'3.250 € brutto',hours:'39 h',start:'2027-04-01',expires:RM.daysAgo(-5).slice(0,10),status:'sent'}}),
    C({id:'c18',name:'Pia Brandl',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Haas',city:'Düsseldorf',roles:['r2'],state:'sent',score:73,reason:'MFA, 3 Jahre, Empfang.',src:['board_mfa'],regs:[],email:'p.brandl@mail.example',ev:true,phone:'+49 174 5550118',pt:'mobile',pv:true,acc:82,sentAt:RM.daysAgo(5),attempts:1}),
    C({id:'c19',name:'Sofie Wendt',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Lorenz',city:'Neuss',roles:['r2'],state:'sent',score:71,reason:'MFA, 4 Jahre, Labor.',src:['board_mfa'],regs:[],email:'s.wendt@mail.example',ev:true,phone:'',pt:'',pv:false,acc:77,sentAt:RM.daysAgo(5),attempts:1}),
    C({id:'c20',own:false,name:'Dr. med. Stefan Wolters',prof:'doctor',spec:'Innere Medizin',employer:'Klinikum Gladbach-Süd',city:'Mönchengladbach',roles:['r4'],state:'matched',score:91,reason:'Facharzt Innere Medizin, Oberarzt im Klinikum, möchte in die ambulante Versorgung wechseln.',src:['reg_kv','net_xing'],regs:[R('reg_kv','found',['name','specialty'],95,1),R('reg_aek','found',['name'],90,1)],pubs:[P('Herzinsuffizienz im ambulanten Alltag',2024,'Beispiel-Journal Innere Medizin')],email:'s.wolters@klinikum-gl.example',ev:true,phone:'+49 2161 5550120',pt:'landline',pv:true,acc:90}),
    C({id:'c21',own:false,name:'Dr. med. Birgit Hövel',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Dr. Kamps',city:'Viersen',roles:['r4'],state:'matched',score:86,reason:'Fachärztin Allgemeinmedizin, angestellt in einer Praxis in Viersen.',src:['reg_aek'],regs:[R('reg_aek','found',['name','specialty'],92,1),R('reg_kv','found',['name','specialty'],93,1)],email:'b.hoevel@praxis-kamps.example',ev:true,phone:'+49 2162 5550121',pt:'landline',pv:true,acc:88}),
    C({id:'c22',own:true,name:'Dr. med. Ahmet Kaya',prof:'doctor',spec:'Innere Medizin',employer:'Hausarztpraxis Kaya',city:'Willich',roles:['r4'],state:'matched',score:60,reason:'Internist mit eigener Praxis in Willich.',src:['reg_kv'],regs:[R('reg_kv','found',['name','specialty','address'],96,1)],email:'info@praxis-kaya.example',ev:false,phone:'+49 2156 5550122',pt:'landline',pv:false,acc:70}),
    C({id:'c23',own:false,name:'Dr. med. Judith Reuss',prof:'doctor',spec:'Innere Medizin',employer:'Klinikum Neuwerk',city:'Korschenbroich',roles:['r4'],state:'matched',score:84,reason:'Internistin, Assistenzärztin im Klinikum, Wohnort Korschenbroich.',src:['net_linkedin','reg_aek'],regs:[R('reg_aek','found',['name','specialty'],91,1)],email:'j.reuss@klinikum-nw.example',ev:true,phone:'',pt:'',pv:false,acc:76}),
    C({id:'c24',own:false,name:'Dr. med. Frank Lenz',prof:'doctor',spec:'Allgemeinmedizin',employer:'MVZ Niederrhein',city:'Grevenbroich',roles:['r4'],state:'matched',score:79,reason:'Facharzt Allgemeinmedizin, angestellt im MVZ.',src:['reg_kv'],regs:[R('reg_kv','found',['name','specialty'],94,1)],email:'f.lenz@mvz-niederrhein.example',ev:true,phone:'+49 2181 5550124',pt:'landline',pv:true,acc:84}),
    C({id:'c25',own:false,name:'Dr. med. Petra Sommer',prof:'doctor',spec:'Innere Medizin',employer:'Klinikum Südstadt',city:'Köln',roles:['r4'],state:'matched',score:72,reason:'Internistin im Klinikum, Köln. Liegt außerhalb des Umkreises.',src:['reg_aek'],regs:[R('reg_aek','found',['name','specialty'],90,1)],email:'p.sommer@klinikum-sued.example',ev:true,phone:'+49 221 5550125',pt:'landline',pv:true,acc:82}),
    C({id:'c27',name:'Elif Kaya',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Brandt',city:'Düsseldorf',roles:['r2'],state:'approved',score:84,reason:'MFA, 5 Jahre, Empfang und Abrechnung, Vollzeit. Nur Handynummer bekannt.',src:['board_mfa'],regs:[],email:'',ev:false,phone:'+49 157 5550127',pt:'mobile',pv:true,acc:80}),
    C({id:'c28',name:'Mehmet Arslan',prof:'mfa',spec:'MFA',employer:'Praxis am Markt',city:'Neuss',roles:['r2'],state:'approved',score:78,reason:'MFA, 4 Jahre, Labor und Impfungen, Teilzeit. Handynummer noch nicht geprüft.',src:['net_xing'],regs:[],email:'',ev:false,phone:'+49 162 5550128',pt:'mobile',pv:false,acc:66}),
    C({id:'c29',name:'Leyla Öztürk',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Lorenz',city:'Düsseldorf',roles:['r2'],state:'sent',score:82,reason:'MFA, 6 Jahre, Praxismanagement. Per WhatsApp angeschrieben.',src:['board_mfa'],regs:[],email:'',ev:false,phone:'+49 171 5550129',pt:'mobile',pv:true,acc:83,sentAt:RM.daysAgo(1),attempts:1,wa:'read',lastMsg:'Hallo Leyla, hier die Praxisleitung aus Düsseldorf. Wir suchen eine MFA für unsere Praxis. Ihre Erfahrung passt sehr gut. Haben Sie Lust auf ein kurzes Gespräch? Antworten Sie einfach hier. „STOP“ beendet die Nachrichten.'}),
    C({id:'c17',elig:{licence:{st:'received'},title:{st:'received'},language:{st:'received'},sidejob:{st:'requested',date:RM.daysAgo(20)},docs:{st:'received'},cert:{st:'received'}},own:false,name:'Dr. med. Henrik Maas',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Dr. Berg',city:'Meerbusch',roles:['r1'],state:'notice',score:90,reason:'Zusage, Kündigungsfrist 3 Monate.',src:['reg_aek'],regs:[R('reg_aek','found',['name','specialty'],92,30)],email:'h.maas@praxis-berg.example',ev:true,phone:'+49 2132 5550117',pt:'landline',pv:true,acc:91,sentAt:RM.daysAgo(40),attempts:1,notice:'2027-03-31'})
  ];
};

/* people that the external sources find (fictional). Some are the same person as a pool candidate. */
RM.EXT = [
  C({id:'e1',name:'Joerg Fehling',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Dr. Becker',city:'Neuss',src:['board_a'],email:'j.fehling@praxis-becker.example',phone:'+49 2131 5550102',pt:'landline',acc:60,ext:true}),
  C({id:'e2',name:'J. Fehling',prof:'doctor',spec:'Hausarzt',employer:'Gemeinschaftspraxis am Rhein',city:'Neuss',src:['net_xing'],email:'',phone:'',acc:40,ext:true}),
  C({id:'e3',name:'Katharina Brandt-Meier',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Dr. Becker',city:'Düsseldorf',src:['net_linkedin'],email:'k.brandt@praxis-becker.example',phone:'',acc:55,ext:true}),
  C({id:'e4',name:'Thomas Lindner',prof:'doctor',spec:'Orthopädie',employer:'Orthopädie Hafen',city:'Hamburg',src:['board_a'],email:'t.lindner@ortho-hafen.example',phone:'+49 40 5550104',pt:'landline',acc:70,ext:true}),
  C({id:'e5',name:'Dr. med. Clara Reuter',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Reuter',city:'Düsseldorf',src:['reg_kv','reg_aek'],regs:[R('reg_kv','found',['name','specialty','address'],95,0),R('reg_aek','found',['name'],90,0)],email:'c.reuter@praxis-reuter.example',phone:'+49 211 5550201',pt:'landline',acc:88,ext:true,pubs:[P('Impfquoten in der Hausarztpraxis',2025)]}),
  C({id:'e6',name:'Dr. med. Paul Henning',prof:'doctor',spec:'Allgemeinmedizin',employer:'Hausarztpraxis Henning',city:'Neuss',src:['reg_kv','net_xing'],regs:[R('reg_kv','found',['name','specialty'],93,0)],email:'p.henning@hausarzt-henning.example',phone:'+49 2131 5550202',pt:'landline',acc:85,ext:true}),
  C({id:'e7',name:'Dr. med. Mira Okafor',prof:'doctor',spec:'Kardiologie',employer:'Klinikum Rheinbogen',city:'Düsseldorf',src:['pubmed','net_linkedin','reg_aek'],regs:[R('reg_aek','found',['name','specialty'],90,0)],email:'m.okafor@klinikum-rb.example',phone:'',acc:66,ext:true,pubs:[P('Herzrhythmusstörungen bei jungen Erwachsenen',2025,'Beispiel-Journal Kardiologie')]}),
  C({id:'e8',name:'Dr. med. Lukas Brenner',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Brenner',city:'Ratingen',src:['board_a'],email:'l.brenner@praxis-brenner.example',phone:'+49 2102 5550204',pt:'landline',acc:74,ext:true}),
  C({id:'e9',name:'Kerstin Vogt',prof:'mfa',spec:'MFA',employer:'Praxis Dr. Lorenz',city:'Düsseldorf',src:['board_mfa','net_xing'],email:'k.vogt@mail.example',phone:'+49 176 5550205',pt:'mobile',acc:81,ext:true}),
  C({id:'e10',name:'Hatice Arslan',prof:'mfa',spec:'MFA',employer:'Praxis am Stadtpark',city:'Düsseldorf',src:['board_mfa'],email:'h.arslan@mail.example',phone:'',acc:62,ext:true}),
  C({id:'e11',name:'Nina Lehmann',prof:'mfa',spec:'MFA (Kardiologie)',employer:'Kardiologie Mitte',city:'Neuss',src:['net_xing','net_linkedin'],email:'n.lehmann@mail.example',phone:'+49 177 5550207',pt:'mobile',acc:79,ext:true}),
  C({id:'e14',name:'Dr. med. Anja Brandes',prof:'doctor',spec:'Innere Medizin',employer:'Klinikum Gladbach-Süd',city:'Mönchengladbach',src:['reg_kv','board_a'],regs:[R('reg_kv','found',['name','specialty'],93,0)],own:false,email:'a.brandes@klinikum-gl.example',phone:'+49 2161 5550301',pt:'landline',acc:83,ext:true}),
  C({id:'e15',name:'Dr. med. Kai Zimmer',prof:'doctor',spec:'Allgemeinmedizin',employer:'Praxis Zimmer',city:'Viersen',src:['reg_kv'],regs:[R('reg_kv','found',['name','specialty','address'],95,0)],own:true,email:'k.zimmer@praxis-zimmer.example',phone:'+49 2162 5550302',pt:'landline',acc:86,ext:true}),
  C({id:'e16',name:'Dr. med. Sonja Ehlert',prof:'doctor',spec:'Innere Medizin',employer:'Praxis Dr. Voigt',city:'Willich',src:['board_a','net_linkedin'],email:'s.ehlert@praxis-voigt.example',phone:'',acc:58,ext:true}),
  C({id:'e12',name:'Dr. med. Tobias Kern',prof:'doctor',spec:'Innere Medizin',employer:'Praxis Kern',city:'Krefeld',src:['reg_kv','board_a'],regs:[R('reg_kv','found',['name','specialty','address'],94,0)],email:'t.kern@praxis-kern.example',phone:'+49 2151 5550208',pt:'landline',acc:87,ext:true})
];
RM.EXT_DUP_LATER = C({id:'e13',name:'Dr. Aylin Demir',prof:'doctor',spec:'Kardiologie',employer:'Herzzentrum Rheinbogen',city:'Köln',src:['net_linkedin'],email:'',phone:'+49 221 5550103',pt:'mobile',acc:58,ext:true});

RM.in2m = function () { var x = new Date(); x.setMonth(x.getMonth() + 2); return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2); };

/* messages to the practice that nobody asked for (fictional). Seeded as unread so the page shows the flow at once. */
RM.APP_EXAMPLES = [
  {ch:'email', email:'lena.beispielfrau@mail.example', files:['Lebenslauf.pdf', 'Approbation.pdf'], text:'Sehr geehrte Damen und Herren,\n\nich bewerbe mich als Fachärztin für Kardiologie. Ich habe die Approbation und arbeite derzeit in Düsseldorf. Sprachen: Deutsch C2, Englisch C1. Lebenslauf und Approbation im Anhang.\n\nMit freundlichen Grüßen\nDr. med. Lena Beispielfrau'},
  {ch:'whatsapp', phone:'+49 171 5550199', files:[], text:'Hallo, ich bin MFA mit 4 Jahren Erfahrung in Neuss (Labor, Impfungen) und suche eine neue Stelle. Kann ich mich bei Ihnen bewerben? Ich spreche Deutsch und Türkisch.\nGrüße\nSara Muster'},
  {ch:'email', email:'info@personal-schnell.example', files:[], text:'Unser Angebot für Sie: Personalvermittlung ohne Risiko. Wir haben passende Ärzte in unserer Datenbank. Newsletter abmelden unter dem Link unten.'},
  {ch:'email', email:'praktikum@mail.example', files:[], text:'Guten Tag, gibt es bei Ihnen offene Stellen für ein Praktikum oder eine Famulatur? Viele Grüße\nJonas Studie'},
  {ch:'web', email:'jana.hartmann@mail.example', files:['Zeugnisse.pdf'], text:'Guten Tag, ich bewerbe mich als MFA in Düsseldorf, ich habe 6 Jahre Erfahrung in Abrechnung und Labor. Mein Lebenslauf ist beigefügt.\nBeste Grüße\nJana Hartmann'}
];
RM.seedRoles = function () {
  return [
    {id:'r1',radius:20,noOwn:true,title:'Fachärztin/Facharzt Allgemeinmedizin (m/w/d)',practice:'Praxis Düsseldorf-Mitte',spec:'Allgemeinmedizin',kind:'employed',hours:'Zweimal pro Woche, 8:00 bis 12:00 Uhr',start:RM.in2m(),salary:'ab 9.000 € brutto (Vollzeit)',state:'open',
      must:['Facharzt Allgemeinmedizin','Approbation','Deutsch C1'],nice:['Weiterbildungsermächtigung','Sonografie','Erfahrung mit Telemedizin'],why:'Kleines Team, moderne Ausstattung, 4-Tage-Woche möglich, Fortbildungsbudget.',created:RM.daysAgo(20)},
    {id:'r2',radius:20,noOwn:false,title:'Medizinische Fachangestellte (m/w/d)',practice:'Praxis Düsseldorf-Mitte',spec:'MFA',kind:'employed',hours:'Jeden Werktag, 6 Stunden pro Tag',start:RM.in2m(),salary:'3.000 bis 3.400 € brutto',state:'open',
      must:['Abgeschlossene MFA-Ausbildung','Erfahrung mit Abrechnung'],nice:['Impfmanagement','Laborerfahrung','EKG'],why:'Feste Teams, planbare Zeiten, Praxismanagement-Weiterbildung wird bezahlt.',created:RM.daysAgo(18)},
    {id:'r4',radius:20,noOwn:true,title:'Fachärztin/Facharzt Innere Medizin (m/w/d)',practice:'Praxis Mönchengladbach',spec:'Innere Medizin',kind:'employed',hours:'Zweimal pro Woche, 8:00 bis 12:00 Uhr',start:RM.in2m(),salary:'9.000 bis 11.000 € brutto (Vollzeit)',state:'open',
      must:['Facharzt Innere Medizin','Approbation','Deutsch C1'],nice:['Sonografie','Notfallmedizin'],why:'Kleines Team, moderne Ausstattung, planbare Zeiten, Fortbildung wird bezahlt.',created:RM.daysAgo(3)},
    {id:'r3',radius:30,noOwn:true,title:'Fachärztin/Facharzt Kardiologie (m/w/d)',practice:'Praxis Köln',spec:'Kardiologie',kind:'partner',hours:'Einmal pro Woche, 6 Stunden',start:RM.in2m(),salary:'nach Vereinbarung',state:'hold',
      must:['Facharzt Kardiologie','Echokardiographie'],nice:['Interesse an Partnerschaft'],why:'Einstieg als angestellter Arzt mit Perspektive zur Partnerschaft.',created:RM.daysAgo(10)}
  ];
};

RM.ROLE_EN = {
  r1:{title:'Specialist in General Medicine (m/f/d)',practice:'Practice Düsseldorf-Mitte',spec:'General medicine',salary:'from €9,000 gross (full-time)',
      must:['Specialist in general medicine','Medical licence (Approbation)','German C1'],nice:['Authorisation to train residents','Ultrasound','Telemedicine experience'],why:'Small team, modern equipment, 4-day week possible, training budget.'},
  r2:{title:'Medical Assistant (MFA) (m/f/d)',practice:'Practice Düsseldorf-Mitte',spec:'MFA',salary:'€3,000 to €3,400 gross',
      must:['Completed MFA training','Billing experience'],nice:['Vaccination management','Lab experience','ECG'],why:'Stable teams, predictable hours, practice management course is paid for.'},
  r4:{title:'Specialist in Internal Medicine (m/f/d)',practice:'Practice Mönchengladbach',spec:'Internal medicine',salary:'€9,000 to €11,000 gross (full-time)',
      must:['Specialist in internal medicine','Medical licence (Approbation)','German C1'],nice:['Ultrasound','Emergency medicine'],why:'Small team, modern equipment, predictable hours, training budget.'},
  r3:{title:'Specialist in Cardiology (m/f/d)',practice:'Practice Köln',spec:'Cardiology',salary:'by agreement',
      must:['Specialist in cardiology','Echocardiography'],nice:['Interest in partnership'],why:'Start as an employed doctor with a path to partnership.'}
};

/* English display text for German sample data (display only; matching still uses the German originals) */
RM.DICT = {
  'Allgemeinmedizin':'General medicine','Kardiologie':'Cardiology','MFA (Kardiologie)':'MFA (cardiology)','Hausarzt':'Family doctor','Orthopädie':'Orthopaedics','Innere Medizin':'Internal medicine','ab 9.000 € brutto (Vollzeit)':'from €9,000 gross (full-time)','9.000 bis 11.000 € brutto (Vollzeit)':'€9,000 to €11,000 gross (full-time)','11.000 bis 13.000 € brutto (Vollzeit)':'€11,000 to €13,000 gross (full-time)','3.000 bis 3.400 € brutto':'€3,000 to €3,400 gross','3.400 bis 3.800 € brutto':'€3,400 to €3,800 gross','nach Vereinbarung':'by agreement','3.000 € brutto':'€3,000 gross','3.500 € brutto':'€3,500 gross','9.000 € brutto':'€9,000 gross','10.000 € brutto':'€10,000 gross','12.000 € brutto':'€12,000 gross','Facharzt Allgemeinmedizin':'Specialist in general medicine','Facharzt Kardiologie':'Specialist in cardiology','Facharzt':'Specialist qualification','Approbation':'Medical licence (Approbation)','Deutsch B2':'German B2','Deutsch C1':'German C1','Weiterbildungsermächtigung':'Authorisation to train residents','Sonografie':'Ultrasound','Echokardiographie':'Echocardiography','Notfallmedizin':'Emergency medicine','Palliativmedizin':'Palliative care','Erfahrung mit Telemedizin':'Telemedicine experience','Interesse an Partnerschaft':'Interest in partnership','Abgeschlossene MFA-Ausbildung':'Completed MFA training','Erfahrung in der Abrechnung':'Billing experience','Impfmanagement':'Vaccination management','Laborerfahrung':'Lab experience','EKG':'ECG','Praxis-EDV-Kenntnisse':'Practice software skills','Teamfähigkeit':'Team player','Führerschein':'Driving licence','Fachärztin/Facharzt Allgemeinmedizin (m/w/d)':'Specialist in General Medicine (m/f/d)','Fachärztin/Facharzt Kardiologie (m/w/d)':'Specialist in Cardiology (m/f/d)','Fachärztin/Facharzt Innere Medizin (m/w/d)':'Specialist in Internal Medicine (m/f/d)','Ärztin/Arzt in Weiterbildung Allgemeinmedizin (m/w/d)':'Resident Doctor in General Medicine (m/f/d)','Oberärztin/Oberarzt (m/w/d)':'Senior Physician (m/f/d)','Medizinische Fachangestellte (m/w/d)':'Medical Assistant (MFA) (m/f/d)','Praxismanagerin/Praxismanager (m/w/d)':'Practice Manager (m/f/d)','Jeden Werktag, 6 Stunden pro Tag':'Every weekday, 6 hours a day','Zweimal pro Woche, 8:00 bis 12:00 Uhr':'Twice a week, 8:00 am to 12:00 noon','Einmal pro Woche, 6 Stunden':'Once a week, 6 hours','Pädiatrie':'Paediatrics','Gynäkologie':'Gynaecology','Neurologie':'Neurology','Dermatologie':'Dermatology','Psychiatrie':'Psychiatry',
  'Deutsch':'German','Deutsch C1, Russisch, Englisch':'German C1, Russian, English',
  'Facharzt Allgemeinmedizin, Düsseldorf, 9 Jahre Erfahrung, Teilzeit gewünscht.':'Specialist in general medicine, Düsseldorf, 9 years of experience, wants part-time.',
  'Facharzt Allgemeinmedizin, Neuss, Weiterbildungsermächtigung.':'Specialist in general medicine, Neuss, authorised to train residents.',
  'Kardiologin, Echokardiographie, sucht Wechsel in die Niederlassung.':'Cardiologist, echocardiography, looking to move into private practice.',
  'Kardiologin mit Praxiserfahrung, Düsseldorf.':'Cardiologist with practice experience, Düsseldorf.',
  'Hausarzt, Duisburg, möchte Pendelzeit verkürzen.':'Family doctor, Duisburg, wants a shorter commute.',
  'Hausärztin, Essen.':'Family doctor, Essen.',
  'Approbation anerkannt, Sprachniveau C1, Hausarzt-Weiterbildung abgeschlossen.':'Licence recognised, language level C1, family-medicine training completed.',
  'MFA, 6 Jahre, Abrechnung und Labor, Vollzeit.':'MFA, 6 years, billing and lab, full-time.',
  'MFA, 3 Jahre, Impfmanagement, Teilzeit.':'MFA, 3 years, vaccination management, part-time.',
  'MFA mit Kardiologie-Erfahrung (EKG, Langzeit-RR).':'MFA with cardiology experience (ECG, 24-hour blood pressure).',
  'MFA, 4 Jahre, Praxisorganisation.':'MFA, 4 years, practice organisation.',
  'MFA, 5 Jahre.':'MFA, 5 years.','MFA, 2 Jahre.':'MFA, 2 years.',
  'MFA, 7 Jahre, Russisch und Deutsch, Empfang und Abrechnung.':'MFA, 7 years, Russian and German, front desk and billing.',
  'MFA, 8 Jahre, Praxismanagement-Weiterbildung.':'MFA, 8 years, practice management course.',
  'MFA, 3 Jahre, Empfang.':'MFA, 3 years, front desk.','MFA, 4 Jahre, Labor.':'MFA, 4 years, lab.',
  'Zusage, Kündigungsfrist 3 Monate.':'Accepted, 3 months notice period.',
  'Beispiel-Journal Allgemeinmedizin':'Sample Journal of General Medicine','Beispiel-Journal Kardiologie':'Sample Journal of Cardiology','Beispiel-Journal Innere Medizin':'Sample Journal of Internal Medicine','Herzinsuffizienz im ambulanten Alltag':'Heart failure in everyday outpatient care',
  'Facharzt Innere Medizin, Oberarzt im Klinikum, möchte in die ambulante Versorgung wechseln.':'Specialist in internal medicine, senior physician at a hospital, wants to move into outpatient care.',
  'Fachärztin Allgemeinmedizin, angestellt in einer Praxis in Viersen.':'Specialist in general medicine, employed at a practice in Viersen.',
  'Internist mit eigener Praxis in Willich.':'Internist with own practice in Willich.',
  'Internistin, Assistenzärztin im Klinikum, Wohnort Korschenbroich.':'Internist, resident doctor at a hospital, lives in Korschenbroich.',
  'Facharzt Allgemeinmedizin, angestellt im MVZ.':'Specialist in general medicine, employed at the medical care centre.',
  'Internistin im Klinikum, Köln. Liegt außerhalb des Umkreises.':'Internist at a hospital, Cologne. Outside the radius.',
  'Hypertonie in der hausärztlichen Versorgung':'Hypertension in primary care','Telemedizin im Praxisalltag':'Telemedicine in everyday practice',
  'Diabetes-Versorgung in Hausarztpraxen':'Diabetes care in family practices','Strain-Echokardiographie in der Praxis':'Strain echocardiography in practice',
  'Vorhofflimmern: Screening im ambulanten Bereich':'Atrial fibrillation: screening in outpatient care','Ambulante Herzinsuffizienz-Versorgung':'Outpatient heart failure care',
  'Versorgung chronisch Kranker im ländlichen Raum':'Care for chronically ill patients in rural areas','Impfquoten in der Hausarztpraxis':'Vaccination rates in the family practice',
  'Herzrhythmusstörungen bei jungen Erwachsenen':'Heart rhythm disorders in young adults',
  '3.250 € brutto':'€3,250 gross','39 h':'39 h',
  'Vielen Dank für Ihre Nachricht, das klingt interessant. Können wir nächste Woche kurz telefonieren?':'Thank you for your message, that sounds interesting. Can we have a short call next week?',
  'Ich suche aktuell keine neue Stelle, danke für die Anfrage.':'I am not looking for a new job at the moment, thank you for asking.',
  'Die Stelle passt leider nicht zu meinem Profil, ich möchte nicht in Vollzeit arbeiten.':'Unfortunately the role does not fit my profile, I do not want to work full-time.',
  'Bitte melden Sie sich im März noch einmal bei mir.':'Please get back to me again in March.',
  'Unter dieser Nummer erreichen Sie nur unser Fax.':'This number only reaches our fax.',
  'Mailer-Daemon: Die E-Mail-Adresse existiert nicht (550 user unknown).':'Mailer-Daemon: The email address does not exist (550 user unknown).',
  'Vielen Dank, das klingt sehr interessant. Ich rufe Sie gerne zurück.':'Thank you, that sounds very interesting. I would be happy to call you back.',
  'Diese Person arbeitet nicht mehr bei uns.':'This person no longer works with us.',
  'Beispieldaten aus dem Szenario.':'Sample data from the scenario.','MFA, Beispieldaten.':'MFA, sample data.',
  'Praxis Beispiel':'Sample practice','Teilzeit oder Vollzeit':'Part-time or full-time','Vollzeit':'Full-time','Teilzeit':'Part-time','Medizinische Fachangestellte (m/w/d) Vollzeit':'Medical Assistant (MFA) (m/f/d) full-time','Kardiologische Schwerpunktpraxis Neuss':'Cardiology practice Neuss','Facharzt Innere Medizin':'Specialist in internal medicine'
};
RM.TITLES = ['Fachärztin/Facharzt Allgemeinmedizin (m/w/d)', 'Fachärztin/Facharzt Kardiologie (m/w/d)', 'Fachärztin/Facharzt Innere Medizin (m/w/d)', 'Ärztin/Arzt in Weiterbildung Allgemeinmedizin (m/w/d)', 'Oberärztin/Oberarzt (m/w/d)', 'Medizinische Fachangestellte (m/w/d)', 'Praxismanagerin/Praxismanager (m/w/d)'];
RM.SALARIES = ['ab 9.000 € brutto (Vollzeit)', '9.000 bis 11.000 € brutto (Vollzeit)', '11.000 bis 13.000 € brutto (Vollzeit)', '3.000 bis 3.400 € brutto', '3.400 bis 3.800 € brutto', 'nach Vereinbarung'];
RM.OFFER_SAL = ['3.000 € brutto', '3.250 € brutto', '3.500 € brutto', '9.000 € brutto', '10.000 € brutto', '12.000 € brutto'];
RM.CRIT = ['Facharzt Allgemeinmedizin', 'Facharzt Kardiologie', 'Facharzt', 'Approbation', 'Deutsch B2', 'Deutsch C1', 'Weiterbildungsermächtigung', 'Sonografie', 'Echokardiographie', 'Notfallmedizin', 'Palliativmedizin', 'Erfahrung mit Telemedizin', 'Interesse an Partnerschaft', 'Abgeschlossene MFA-Ausbildung', 'Erfahrung mit Abrechnung', 'Erfahrung in der Abrechnung', 'Impfmanagement', 'Laborerfahrung', 'EKG', 'Praxis-EDV-Kenntnisse', 'Teamfähigkeit', 'Führerschein'];
RM.seedAiLog = function () {
  var spec = {draft:{same:14, minor:9, major:4, rejected:2}, candidate:{same:22, minor:0, major:5, rejected:6}, reply:{same:27, minor:0, major:3, rejected:0}}, out = [], i = 0;
  Object.keys(spec).forEach(function (k) { Object.keys(spec[k]).forEach(function (o) { for (var n = 0; n < spec[k][o]; n++) { out.push({t:RM.daysAgo(2 + (i++ % 40)), kind:k, out:o, sample:true, model:'claude-sonnet-5-5'}); } }); });
  return out;
};
/* AI providers and models: examples. Availability, regions, prices and terms must be checked before use. */
RM.AI_GROUPS = {api:['Gehostete Modelle (API)', 'Hosted models (API)'], open:['Offene Modelle über einen Hosting-Anbieter', 'Open-weight models through a hosting provider'], onprem:['Auf eigener Hardware (On-Premises)', 'On your own hardware (on-premises)']};
var OPEN_FAM = [['llama', 'Llama (Meta)'], ['mistral-open', 'Mistral (open models)'], ['qwen', 'Qwen (Alibaba)'], ['gpt-oss', 'gpt-oss (OpenAI, open weights)'], ['gemma', 'Gemma (Google)'], ['deepseek', 'DeepSeek']];
var LS = [['large', 'Large model (best quality)'], ['small', 'Small model (fast, cheap)']];
RM.AI_PROVIDERS = [
  {id:'anthropic', g:'api', n:'Anthropic (Claude)', loc:'us_eu', models:[['claude-fable-5-2', 'Claude Fable 5.2 (most capable)'], ['claude-opus-5-5', 'Claude Opus 5.5'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (balanced)'], ['claude-haiku-5-5', 'Claude Haiku 5.5 (fast, cheap)']]},
  {id:'openai', g:'api', n:'OpenAI (GPT)', loc:'us_eu', models:LS},
  {id:'google', g:'api', n:'Google (Gemini)', loc:'us_eu', models:LS},
  {id:'mistral', g:'api', n:'Mistral AI (France)', loc:'eu', models:LS},
  {id:'ionos', g:'open', n:'IONOS AI Model Hub (Germany)', loc:'eu', models:OPEN_FAM},
  {id:'stackit', g:'open', n:'STACKIT AI Model Serving (Germany)', loc:'eu', models:OPEN_FAM},
  {id:'ovh', g:'open', n:'OVHcloud AI Endpoints (EU)', loc:'eu', models:OPEN_FAM},
  {id:'scaleway', g:'open', n:'Scaleway Generative APIs (EU)', loc:'eu', models:OPEN_FAM},
  {id:'bedrock', g:'open', n:'Amazon Bedrock (EU regions)', loc:'eu', models:OPEN_FAM},
  {id:'azure', g:'open', n:'Azure AI Foundry (EU regions)', loc:'eu', models:OPEN_FAM},
  {id:'vertex', g:'open', n:'Google Vertex AI Model Garden', loc:'eu', models:OPEN_FAM},
  {id:'hf', g:'open', n:'Hugging Face Inference Endpoints', loc:'us_eu', models:OPEN_FAM},
  {id:'together', g:'open', n:'Together AI', loc:'us', models:OPEN_FAM},
  {id:'fireworks', g:'open', n:'Fireworks AI', loc:'us', models:OPEN_FAM},
  {id:'groq', g:'open', n:'Groq', loc:'us', models:OPEN_FAM},
  {id:'ollama', g:'onprem', n:'Ollama (local server)', loc:'own', models:OPEN_FAM, ep:'http://localhost:11434'},
  {id:'vllm', g:'onprem', n:'vLLM server', loc:'own', models:OPEN_FAM, ep:'http://gpu-server:8000/v1'},
  {id:'llamacpp', g:'onprem', n:'llama.cpp / LM Studio', loc:'own', models:OPEN_FAM, ep:'http://localhost:1234/v1'},
  {id:'nim', g:'onprem', n:'NVIDIA NIM', loc:'own', models:OPEN_FAM, ep:'http://nim-server:8000/v1'},
  {id:'custom', g:'onprem', n:'Other OpenAI-compatible endpoint', loc:'own', models:OPEN_FAM, ep:'https://'}
];
RM.AI_TASKS = [['parse', 'Suchanfrage verstehen', 'Understand a search query'], ['match', 'Passung und Brief', 'Matching and brief'], ['draft', 'E-Mail-Entwurf', 'Email draft'], ['classify', 'Antworten einordnen', 'Classify replies']];
/* themes: id, mode, [de, en], preview colours (bg, panel, accent) */
RM.THEMES = [
  ['light', 'light', 'Hell (Standard)', 'Light (default)', '#f6f7f9', '#ffffff', '#1f6feb'],
  ['paper', 'light', 'Papier', 'Paper', '#f7f2e7', '#fffdf7', '#9a5b13'],
  ['mint', 'light', 'Minze', 'Mint', '#eef6f2', '#ffffff', '#0f8a6a'],
  ['sky', 'light', 'Himmel', 'Sky', '#edf3fb', '#ffffff', '#2f5fd0'],
  ['dark', 'dark', 'Dunkel (Standard)', 'Dark (default)', '#0f1217', '#171b22', '#5b9cff'],
  ['midnight', 'dark', 'Mitternacht', 'Midnight', '#0a0f1f', '#111a30', '#7aa2ff'],
  ['graphite', 'dark', 'Graphit', 'Graphite', '#1b1b1d', '#252528', '#e0a458'],
  ['forest', 'dark', 'Wald', 'Forest', '#0e1512', '#16211c', '#5fd0a0']
];
RM.themeMode = function (id) { var t = RM.THEMES.filter(function (x) { return x[0] === id; })[0]; return t ? t[1] : 'light'; };
/* contract vault: the practice system keeps only references. The documents live in a third-party vault service (timestamped, signed, encrypted, with its own independent audit). Sample data only. */
RM.hash = function (str) { var h = 0x811c9dc5; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return ('00000000' + h.toString(16)).slice(-8); };
RM.OWNER = 'Praxisinhaber (Inhaber / owner)';
RM.seedVault = function () {
  var docs = [
    {id:'v1', kind:'template', title:['Arbeitsvertrag MFA (Vorlage)', 'Employment contract, MFA (template)'], ver:3, st:'final', t:RM.daysAgo(120), ref:'vlt-tpl-0a41'},
    {id:'v2', kind:'template', title:['Arbeitsvertrag angestellte Ärztin / angestellter Arzt (Vorlage)', 'Employment contract, employed doctor (template)'], ver:2, st:'final', t:RM.daysAgo(120), ref:'vlt-tpl-0b72'},
    {id:'v3', kind:'template', title:['Änderungsvereinbarung (Vorlage)', 'Contract modification (template)'], ver:1, st:'final', t:RM.daysAgo(90), ref:'vlt-tpl-0c13'},
    {id:'v4', kind:'template', title:['Datenschutz- und Verschwiegenheitserklärung (Vorlage)', 'Data protection and confidentiality statement (template)'], ver:4, st:'final', t:RM.daysAgo(200), ref:'vlt-tpl-0d94'},
    {id:'v8', kind:'template', title:['Mitteilung: Vergütungsanpassung (Vorlage)', 'Notice: compensation adjustment (template)'], ver:2, st:'final', t:RM.daysAgo(100), ref:'vlt-tpl-0e55'},
    {id:'v9', kind:'template', title:['Bestätigung einer Kündigung (Vorlage)', 'Confirmation of a resignation (template)'], ver:1, st:'final', t:RM.daysAgo(100), ref:'vlt-tpl-0f66'},
    {id:'v10', kind:'notice', title:['Mitteilung: Vergütungsanpassung', 'Notice: compensation adjustment'], cand:'c17', from:'v8', parent:'v6', ver:1, st:'sent', t:RM.daysAgo(6), ref:'vlt-doc-5c18-n1', signers:[]},
    {id:'v11', kind:'notice', title:['Kündigungsschreiben (Eingang)', 'Resignation letter (received)'], cand:'c17', ver:1, st:'received', t:RM.daysAgo(1), ref:'vlt-doc-5c18-n2', signers:[]},
    {id:'v5', kind:'contract', title:['Arbeitsvertrag MFA', 'Employment contract, MFA'], cand:'c16', from:'v1', ver:1, st:'out', t:RM.daysAgo(2), ref:'vlt-doc-7e20', signers:[]},
    {id:'v6', kind:'signed', title:['Arbeitsvertrag angestellte Ärztin / angestellter Arzt', 'Employment contract, employed doctor'], cand:'c17', from:'v2', ver:1, st:'signed', t:RM.daysAgo(12), ref:'vlt-doc-5c18', signers:[[RM.OWNER, RM.daysAgo(13)], ['Candidate', RM.daysAgo(12)]]},
    {id:'v7', kind:'amend', title:['Änderungsvereinbarung: Arbeitszeit', 'Modification: working hours'], cand:'c17', from:'v3', parent:'v6', ver:2, st:'signed', t:RM.daysAgo(3), ref:'vlt-doc-5c18-a1', signers:[[RM.OWNER, RM.daysAgo(4)], ['Candidate', RM.daysAgo(3)]]}
  ];
  docs.forEach(function (x) { x.sha = RM.hash(x.ref + x.t); });
  var v = {docs:docs, audit:[], vaudit:[], exp:0, n:12};
  [['create','v6',RM.daysAgo(14),'Practice owner'], ['signed','v6',RM.daysAgo(12),'Vault service'], ['send','v10',RM.daysAgo(6),'Practice owner'], ['modify','v7',RM.daysAgo(5),'Practice owner'], ['signed','v7',RM.daysAgo(3),'Vault service'], ['create','v5',RM.daysAgo(2.1),'Practice owner'], ['send','v5',RM.daysAgo(2),'Practice owner'], ['receive','v11',RM.daysAgo(1.2),'Vault service'], ['export','v6',RM.daysAgo(1),RM.OWNER,'Steuerberater / Tax adviser','EXP-2026-0000']].forEach(function (a) {
    RM.vaultLog(v, a[0], a[1], a[2], a[3], a[4], a[5]);
  });
  return v;
};
RM.vaultLog = function (v, act, doc, t, who, purpose, wm) {
  var prev = v.vaudit.length ? v.vaudit[0].h : '00000000', e = {t:t, who:who, act:act, doc:doc, purpose:purpose || '', wm:wm || ''};
  v.audit.unshift(e); v.vaudit.unshift({t:t, who:who, act:act, doc:doc, purpose:purpose || '', wm:wm || '', h:RM.hash(prev + t + act + doc + who)});
};
RM.HOURS = ['Jeden Werktag, 6 Stunden pro Tag','Zweimal pro Woche, 8:00 bis 12:00 Uhr','Einmal pro Woche, 6 Stunden'];
RM.LOCATIONS = [{v:'Praxis Düsseldorf-Mitte',city:'Düsseldorf'},{v:'Praxis Köln',city:'Köln'},{v:'Praxis Mönchengladbach',city:'Mönchengladbach'}];
RM.ELIG = [
  {k:'licence', de:'Approbation', en:'Medical licence (Approbation)', who:'doctor', crit:true, lead:'recog'},
  {k:'title', de:'Facharzttitel anerkannt', en:'Specialist title recognised', who:'doctor', crit:true},
  {k:'language', de:'Sprachniveau / Fachsprachprüfung', en:'Language level / medical language exam', who:'doctor', crit:true},
  {k:'permit', de:'Aufenthalts- und Arbeitserlaubnis (Nicht-EU)', en:'Residence and work permit (non-EU)', who:'all', lead:'permit'},
  {k:'kv', de:'Genehmigung der Kassenärztlichen Vereinigung (nur bei Kassenpatienten)', en:'Statutory insurance association approval (only for statutory patients)', who:'doctor', lead:'kv'},
  {k:'sidejob', de:'Nebentätigkeit oder Arbeitszeit beim jetzigen Arbeitgeber', en:'Side job or working hours at the current employer', who:'doctor'},
  {k:'docs', de:'Masernschutz und Hepatitis-B-Nachweis', en:'Measles and hepatitis B proof', who:'all'},
  {k:'cert', de:'Zertifikate (z. B. Sonografie, Röntgen, Notfallmedizin)', en:'Certificates (e.g. ultrasound, X-ray, emergency medicine)', who:'doctor'},
  {k:'clearance', de:'Führungszeugnis (wenn für die Stelle nötig)', en:'Police clearance (if needed for the role)', who:'all'}
];
RM.ELIG_ST = {open:['offen', 'open', ''], requested:['angefragt', 'requested', 'warn'], received:['erhalten', 'received', 'ok'], na:['nicht nötig', 'not needed', '']};
RM.PAYER = [['private', 'Nur Privatpatienten', 'Private patients only'], ['mainly', 'Überwiegend Privatpatienten', 'Mainly private patients'], ['statutory', 'Auch viele Kassenpatienten', 'Many statutory patients too']];
RM.RADII = [5, 10, 20, 30, 50];
RM.seedSaved = function () { return [
  {id:'ss1', name:'Hausärzte Düsseldorf 30 km', q:'Hausarzt Düsseldorf', filters:{radius:'30', center:'Düsseldorf', own:'no'}, scope:'all', scopeIds:[], roleSel:'', n:7, last:Date.now() - 864e5 * 3},
  {id:'ss2', name:'MFA Kardiologie', q:'MFA mit Erfahrung in der Kardiologie in Düsseldorf', filters:{}, scope:'pool', scopeIds:[], roleSel:'', n:3, last:Date.now() - 864e5},
  {id:'ss3', name:'Gute Treffer ab 80', q:'', filters:{minScore:'80'}, scope:'pool', scopeIds:[], roleSel:''}
]; };
RM.SPEC_BASE = ['Allgemeinmedizin','Innere Medizin','Kardiologie','Orthopädie','Pädiatrie','Gynäkologie','Neurologie','Dermatologie','Psychiatrie','MFA'];
RM.EMP = [[/^Gemeinschaftspraxis /,'Group practice '],[/^Praxis /,'Practice '],[/^Hausarztzentrum /,'Family doctor centre '],[/^Hausarztpraxis /,'Family practice '],[/^Herzzentrum /,'Heart centre '],[/^Klinikum /,'Hospital '],[/^Orthopädie /,'Orthopaedics '],[/^Kardiologie /,'Cardiology ']];
RM.tx = function (s) {
  if (!s || !RM.S || RM.S.lang !== 'en') return s;
  if (RM.DICT[s] !== undefined) return RM.DICT[s];
  for (var i = 0; i < RM.EMP.length; i++) if (RM.EMP[i][0].test(s)) return s.replace(RM.EMP[i][0], RM.EMP[i][1]);
  return s;
};
RM.seedReplies = function () {
  return [
    {id:'m1',cand:'c11',t:RM.daysAgo(1),text:'Vielen Dank für Ihre Nachricht, das klingt interessant. Können wir nächste Woche kurz telefonieren?'},
    {id:'m2',cand:'c13',t:RM.daysAgo(1),text:'Ich suche aktuell keine neue Stelle, danke für die Anfrage.'},
    {id:'m3',cand:'c12',t:RM.daysAgo(0),text:'Die Stelle passt leider nicht zu meinem Profil, ich möchte nicht in Vollzeit arbeiten.'},
    {id:'m4',cand:'c14',t:RM.daysAgo(0),text:'Bitte melden Sie sich im März noch einmal bei mir.'},
    {id:'m5',cand:'c6',t:RM.daysAgo(0),text:'Unter dieser Nummer erreichen Sie nur unser Fax.'},
    {id:'m6',cand:'c5',t:RM.daysAgo(0),text:'Mailer-Daemon: Die E-Mail-Adresse existiert nicht (550 user unknown).'}
  ];
};

RM.TEMPLATES = {
  doctor:{de:'Guten Tag {{anrede}},\n\nich leite eine Gruppe von Hausarztpraxen in Düsseldorf und suche aktuell {{rolle}}. Ihr Profil ({{fach}}, {{ort}}) passt sehr gut dazu.\n\nWas wir bieten: {{warum}}\n\nHätten Sie Lust auf ein kurzes, unverbindliches Gespräch von 15 Minuten?\n\nFreundliche Grüße\nDie Praxisleitung\n\nWenn Sie keine weiteren Nachrichten möchten, antworten Sie einfach mit „Abmelden“.',
          en:'Good day {{anrede}},\n\nI run a group of GP practices in Düsseldorf and I am looking for {{rolle}}. Your profile ({{fach}}, {{ort}}) fits very well.\n\nWhat we offer: {{warum}}\n\nWould you like a short, no-obligation 15-minute call?\n\nBest regards\nThe practice management\n\nIf you do not want further messages, just reply "Unsubscribe".'},
  mfa:{de:'Hallo {{anrede}},\n\nwir suchen für unsere Praxis in Düsseldorf {{rolle}}. Ihre Erfahrung ({{fach}}) klingt genau richtig.\n\nWas wir bieten: {{warum}}\n\nHaben Sie Lust, uns bei einem kurzen Gespräch kennenzulernen?\n\nViele Grüße\nPraxisteam\n\nKeine weiteren Nachrichten? Antworten Sie einfach mit „Abmelden“.',
       en:'Hello {{anrede}},\n\nwe are looking for {{rolle}} for our practice in Düsseldorf. Your experience ({{fach}}) sounds just right.\n\nWhat we offer: {{warum}}\n\nWould you like to meet us for a short call?\n\nBest wishes\nPractice team\n\nNo more messages? Just reply "Unsubscribe".'},
  wa:{de:'Guten Tag {{anrede}}, hier die Praxisleitung aus Düsseldorf. Wir suchen {{rolle}}. Ihr Profil ({{fach}}, {{ort}}) passt gut. Haben Sie Lust auf ein kurzes Gespräch? Antworten Sie einfach hier. „STOP“ beendet die Nachrichten.',
      en:'Good day {{anrede}}, this is the practice management from Düsseldorf. We are looking for {{rolle}}. Your profile ({{fach}}, {{ort}}) fits well. Would you like a short call? Just reply here. "STOP" ends the messages.'},
  follow:{de:'Guten Tag {{anrede}},\n\nich wollte kurz nachfragen, ob Sie meine Nachricht zur Stelle ({{rolle}}) erhalten haben. Ein kurzes Gespräch wäre jederzeit möglich.\n\nFreundliche Grüße\nDie Praxisleitung',
          en:'Good day {{anrede}},\n\nI wanted to check whether you received my message about the position ({{rolle}}). A short call is possible at any time.\n\nBest regards\nThe practice management'}
};

RM.seedUsage = function () {
  var out = [], id = 0, sd = 11;
  function rnd() { sd = (sd * 1103515245 + 12345) & 0x7fffffff; return sd / 0x7fffffff; }
  function add(int, n, outc, op) {
    for (var i = 0; i < n; i++) {
      var days = Math.floor(rnd() * 30), pr = RM.INT[int][4];
      var charged = outc === 'miss' ? (RM.INT[int][5] ? pr : 0) : pr;
      out.push({id:'u' + (++id), t:RM.daysAgo(days), int:int, op:op || 'lookup', units:1, price:pr, cost:charged, out:outc, role:'r' + (1 + Math.floor(rnd() * 3)), cand:null});
    }
  }
  add('email_finder', 30, 'hit', 'find_email'); add('email_finder', 10, 'miss', 'find_email');
  add('email_verify', 36, 'ok', 'verify'); add('phone_dir', 12, 'ok', 'lookup'); add('places', 10, 'ok', 'lookup');
  add('ai', 50, 'ok', 'match'); add('whatsapp', 5, 'ok', 'send');
  out.sort(function (a, b) { return a.t < b.t ? 1 : -1; });
  return out;
};

RM.HOLIDAYS = ['2026-12-25','2026-12-26','2027-01-01','2027-04-02','2027-04-05','2027-05-01','2027-05-06','2027-05-17','2027-05-27','2027-06-07','2027-10-03','2027-11-01','2027-12-25','2027-12-26'];
RM.seedApps = function () { return RM.APP_EXAMPLES.map(function (e, i) { return RM.makeApp(e, RM.daysAgo(i === 0 ? 1 : 0)); }); };
RM.seed = function () {
  return {
    v:1, lang:'de', theme:'light', view:'overview', offsetDays:0, side:true, sideTab:'show',
    roles:RM.seedRoles(), cands:RM.seedCands(), replies:RM.seedReplies(), usage:RM.seedUsage(), invoices:[], disputes:[],
    aiLog:RM.seedAiLog(), vault:RM.seedVault(), saved:RM.seedSaved(), decisions:[], suggestions:[], rules:[], autoLog:[], dups:[], apps:null, merges:[], tasks:[], alerts:[], log:[],
    settings:{
      regs:RM.REGISTERS.map(function (r) { return {id:r.id,on:r.on,st:r.st}; }),
      pubs:RM.PUBS.map(function (r) { return {id:r.id,on:r.on}; }),
      nets:RM.NETS.map(function (r) { return {id:r.id,on:r.on}; }),
      post:RM.POST.map(function (r) { return {id:r.id,on:false}; }),
      rki:{connected:false, keyHint:'', last:null, imported:0, hooks:0},
      mcps:RM.MCPS.map(function (r) { return {id:r.id,on:r.on}; }),
      google:RM.GOOGLE.map(function (r) { return {id:r.id,on:r.on}; }),
      ai:'claude', aiProv:'anthropic', aiModel:'claude-sonnet-5-5', aiEndpoint:'', aiTask:{parse:'', match:'', draft:'', classify:''}, followDays:2, savedDefault:'freq', autopilot:{on:false, minScore:85, limit:20, steps:{approve:true, send1:true, followup:true, verify:true, classify:true}}, state:'NRW', stuckDays:5, openDays:30, offerDays:5, poolMonths:6,
      budgets:JSON.parse(JSON.stringify(RM.BUDGET)), tol:2, order:['email_finder','phone_dir','places'], kill:false,
      thresholds:{n:5, pct:90}, payer:'mainly', lead:{kv:6, permit:8, recog:12}, salaryRef:{mfa:[2800, 3600], doctor:[6500, 9500]}
    },
    ui:{q:'',scope:'all',srcInit:true,scopeIds:[],roleSel:'',filters:{},sort:'score',density:'compact',fish:false,sel:null,tab:'pool',pub:null,thread:null,pipeSel:null,
        slow:null, offline:null, closedBell:true}
  };
};
