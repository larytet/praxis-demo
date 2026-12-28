# System requirements: recruiting engine for the practices

Status: draft. Not yet confirmed with the practice owner.
Last update: 24 Dec 2026 (existing system and positioning, unsolicited applications, recruiting.ki and job ad channels, legal notes on channels, open questions).

## 1. Purpose

Help the practice owner and staff find doctors and MFAs (medical assistants),
contact them, follow up, and book interviews. The engine covers the whole
hiring flow.

**A person stays in the loop for every action by default.** The engine
prepares the work (drafts, proposals, reminders). A person confirms. A
background process remembers how the staff decide and, where a pattern is
clear, suggests that a step could run automatically (section 4.5).

The engine is deliberately smaller than Enginy, the reference product, which
has many functions that are not needed here.

### 1.1 Relation to the existing system [added, 24 Dec 2026]

The practice group already has a "Recruiting AI". According to its media
officer (email of 21 Dec 2026) it finds people through targeted Meta ad
campaigns (Facebook and Instagram). A Comment Center steers and automates the
conversation with the people who react. It does **not** search the internet for
people; it reacts to the contacts the campaigns produce. The product is very
likely recruiting.ki (its public site lists the practice group among its
customers; not confirmed by the owner or the media officer).

This engine is therefore an **addition, not a replacement**:

| Existing system (inbound, as described) | This engine |
|---|---|
| Ads and job boards bring people in | Outside search finds people who never answer an ad (SRC-13) |
| Reacts to comments and applications | Reads unsolicited applications and proposes (5.5.1) |
| Contact data comes from the applicant | Registers, publications, duplicate review, contact waterfall |
| Not stated: anonymization, who owns the ad account | Lawful basis, information duty and do-not-contact list per person |

The two systems should exchange people, not duplicate each other: applicants
from the existing system arrive as proposals (INB-8, SET-16). Ad creation, ad
optimisation, funnels and AI phone interviews stay in the existing system
unless the owner decides otherwise (ADS-13).

## 2. Sources of these requirements

- Walkthrough of the public Enginy product tour (AI Finder, Lead Enrichment,
  Campaigns, Smart Inbox, Analytics).
- Feedback from the practice owner (German email, Dec 2026): find doctors and MFAs,
  contact them automatically, select the right ones for a personal contact.
- Product ideas from Arkady (engine design, integrations, follow-up rules,
  metrics, human in the loop by default, learning from staff decisions).
- Email from the media officer of the practice group (21 Dec 2026): the existing recruiting
  AI works through Meta ad campaigns and a Comment Center; Arkady's approach is
  seen as an addition (section 1.1).
- Public pages of recruiting.ki and its public API reference (read 24 Dec 2026;
  no login used): features, security page, nursing and healthcare page
  (section 9.1, SET-16, ADS-13).
- Questions and notes from Arkady (Dec 2026): channels for unsolicited contact,
  access to LinkedIn and XING, vendor contact data, job ad channels, the
  pain points of the practice (guesses, section 10).
- Items marked **[added]** are our own additions and are not confirmed.
- **[P1]** = needed from day one. **[P2]** = later.

## 3. Deliverable for now: an interactive mock

The next step is a mock, like the existing Enginy walkthrough, but for the
hiring pipeline of the clinic.

- **Main focus (deep):** role descriptions, search and match, integrations
  and tuning (settings, sources, AI, verification).
- **All other phases also appear, but with less detail:** contact and
  follow-up, replies, screening call, scheduling, decision and offer, after
  the decision, metrics.
- It uses fictional candidates. Nothing is really sent.
- It includes the decision memory and the suggestions inbox (section 4.5), with
  a simulated learning process.
- It has a **Show me** panel and a **Guide me** tour (section 8).
- German is the default language, English is available.

## 4. Hiring pipeline: stages, states, timers

### 4.1 Position states
Draft, Open, On hold, Filled, Closed.

### 4.2 Candidate states (per position)

| Stage | States | Timer or alert |
|---|---|---|
| Search and match | Found, Matched (scored), Verified (optional), Rejected by filter | Alert when a search finds new matches. |
| Contact | Approved for contact, Queued, Sent, Delivered | Daily sending limit. Quiet hours (no sends at night or on holidays). |
| Follow-up | Awaiting reply, Follow-up due, Second attempt, Needs verification | **Follow-up task after 2 business days** (system default, changeable per candidate). The engine drafts the follow-up and a person approves it. If no reply, the candidate moves to the "second attempt or verify contact" inbox. |
| Reply | Interested, Not relevant for me, Not looking, Asked to call later, Wrong contact | Alert for every positive reply. "Call later" sets its own reminder date. |
| Invalid contact | No such person, Email does not exist, Phone only (no WhatsApp), Fax not phone, Left the practice | Goes to the verification inbox. |
| Screening call | Call proposed, Call booked, Call done, No-show | Reminders to the candidate (24 h and 1 h before). Alert if no-show. |
| Interview | Interview proposed, Booked, Done, Trial day booked, Trial day done | Reminders to candidate and interviewers. Alert if no scorecard 2 business days after the interview. |
| Decision and offer | Shortlisted, Offer prepared, Offer sent, Negotiating, Accepted, Declined, Rejected | **Offer expiry date** with a nudge before it. Alert if no answer. |
| After the decision | Contract signed, In notice period, Pre-boarding, Started | Contact every month during the notice period. Start date countdown. |
| Parked | Talent pool, Do not contact | Re-contact date (default 6 months). Data deletion date. |

### 4.3 Timers (system defaults, all changeable)

A timer never sends anything by itself. It creates a task with a prepared draft
for a person to approve, unless an approved automation rule exists (4.5).

- Reminder after contact: 2 business days. Per candidate override.
- Second attempt: 2 more business days, then "park".
- Business days exclude weekends and public holidays of the chosen German state
  (default NRW).
- Stuck in a stage: alert after N days without any activity (default 5).
- Position open too long: alert after N days (default 30).
- Offer expiry: default 5 business days.
- Talent pool re-contact: default 6 months.
- Data retention: delete rejected candidates after a fixed period. The period
  is to be set with a lawyer (default 6 months; the owner sets it, SET-18).

### 4.4 Alerts

- In-app bell with an unread count, and a "Follow-ups due" list.
- Toast for time-critical items (positive reply, no-show, offer expiring).
- Optional daily digest email to the owner.
- Alert settings per type (on or off, minimum urgency).

### 4.5 Human in the loop and learned automation

**Principle.** By default nothing leaves the system and no candidate changes
state without a person's action. The engine prepares, a person decides.

**Decision memory.** A background process records every human decision:
- what the engine proposed
- what the person did: accepted, edited (with the change), rejected, or
  postponed
- the context: role, candidate type (doctor or MFA), channel, stage, time, who
  decided

**Suggestions.** When the same decision repeats in a similar context, the
engine suggests a rule. Example: "You approved the 2-day follow-up for MFA
candidates 8 times out of 8. Run it automatically?" A suggestion shows the
evidence (the examples), the scope, and what would happen.

**Autonomy levels** per rule:
1. Manual (default).
2. Suggested: the draft is ready, one click to send.
3. Pre-approved batch: many items, one click.
4. Automatic, with a notification and a short undo window before sending.

**Eligible for automation (examples):** follow-up reminders, clear replies such
as out-of-office, moving an invalid contact to the verification inbox, call and
interview reminders, confirming a slot the candidate chose.

**Never automatic by default:** the first message to a new person, offers,
rejections, deletion of data, and anything with legal or financial effect.
Each practice can tighten this list. Loosening it needs the owner.

**Safeguards:** the do-not-contact list, sending limits and quiet hours are
checked in code before every automatic action. Every automatic action is
logged and can be undone where possible. Every rule has a scope, an owner, a
pause switch and a review date. If staff often override an automatic action,
the engine suggests switching that rule off.

## 5. Functional requirements

### 5.1 Roles (job descriptions) [P1]
- ROL-1 Create a role: title, specialty, practice or location, hours (full or
  part time), employed or partner position, start date, salary range.
- ROL-2 Requirements: must-have and nice-to-have lists (Approbation, Facharzt,
  language level, experience, licences). Must-haves become filters. Nice-to-
  haves become score points.
- ROL-3 "Why join" text per practice (team, equipment, hours, training).
- ROL-4 AI helps write the description from a few lines or an old ad. The user
  edits it.
- ROL-5 Several open roles at the same time, in several practices.
- ROL-6 Role states (4.1). Closing a role stops outreach and sends a polite
  note to open conversations.
- ROL-7 One candidate can match several roles. The engine never sends two
  separate first messages to the same person.
- ROL-8 Publish the role to job forums through an integration. [P2]

### 5.2 Settings and integrations [P1]
- SET-1 **Registers:** a drop-down list of registers and directories to scan,
  with a check box per entry, so several can be active. Each entry shows its
  coverage (doctors, MFAs, region), its access type (public search page, API,
  file) and a connection status. The list ships with example entries, such as
  regional doctor directories of the statutory insurance associations and the
  regional medical chambers, plus national doctor search pages. Which registers
  exist, what they publish and the terms of use must be checked before they
  are listed as real. "Add register" accepts a custom entry (name, URL or API,
  fields it provides). In the mock the entries are fictional.
- SET-2 **Job forums and networks:** LinkedIn, XING (the German-language
  alternative), and job boards. Each has an on/off switch, a connection status
  and a test button.
- SET-3 **Source tools:** API keys for third-party data tools (email finders,
  verification services). Keys are stored in Settings, never shown in full.
- SET-4 **MCP servers:** list the available MCP servers, connect or disconnect
  them, and show which tools each provides.
- SET-5 **AI provider and model:** a drop-down list of supported providers,
  in three groups: (a) hosted models through an API (Claude is the default;
  others such as GPT, Gemini, Mistral), (b) open-weight models (for example
  Llama, Mistral open models, Qwen, gpt-oss, Gemma, DeepSeek) through a hosting
  provider, with preference for German and EU hosts, (c) open-weight models on
  the owner's own hardware (on-premises) through a local server such as Ollama,
  vLLM, llama.cpp or NVIDIA NIM, or any OpenAI-compatible endpoint with a
  configurable address. Then a model list for the chosen provider. Optionally a
  different model per task (understand a query, matching and brief, email
  draft, reply classification), because a small cheap model may be enough for
  classifying. The screen shows where the data goes (own hardware, EU, or
  outside the EU) and warns when candidate personal data would leave the EU: a
  data processing agreement and a lawful basis for transfer are needed. The
  provider list is an example. Availability, regions, prices and terms must be
  checked. Optionally sign in through the clinic's Google account (SSO); how
  Google SSO relates to the AI provider must be checked. [added]
- SET-14 **Colour theme:** a choice of several light themes and several dark
  themes (default Light). The top-bar button switches between the chosen light
  and the chosen dark theme. All themes must keep text contrast readable
  (WCAG AA), including the status colours. The choice is stored per user.
  **Easy fine-tuning:** every theme can be adjusted in Settings with colour
  pickers (page background, cards, secondary areas, text, secondary text,
  borders, accent). The change applies live, is stored per theme and per
  user, and can be reset to the original theme in one click. The screen warns
  when a change makes text hard to read (contrast below WCAG AA). Optional:
  a logo and a background image for the practice. Texts of the settings follow
  the i18n rule (NFR-1).
- SET-15 **Search cost approval threshold.** The cost above which a
  multi-source search needs approval is a setting (mock default 0.10 EUR).
- SET-5a **Compare models before switching:** AI accuracy (5.10) is stored per
  model, so a new model, also an open-weight or on-premises one, can be
  compared with the current one on real accept, edit and reject rates. Open
  models differ strongly in quality and German ability. A model switch is
  approved by the owner.
- SET-6 **Calendar and meetings:** Google Calendar with Google Meet, Zoom.
- SET-7 **Messaging:** email (Gmail or SMTP) and WhatsApp Business.
- SET-8 Per integration: price table (USE-2), daily limit, monthly budget,
  last error, health check, and the usage and cost to date (5.12).
- SET-9 **Fine-tuning:** per source, set the order in which sources are tried,
  the minimum data quality accepted, and when to stop (like a waterfall).
- SET-16 **External recruiting software (recruiting.ki), [P1 simulated, P2 real].**
  A connection with: API key (Bearer, created in the vendor's dashboard under
  Settings, Integrations, API keys; stored on the server, encrypted, never shown
  in full, NFR-8), a connection status, a test button and a disconnect button.
  Public facts (24 Dec 2026): base address `connect.recruiting.ki/v1`, 100
  requests per minute, endpoint groups company, applicants (12), positions (7),
  recruiting processes (5), webhooks (5), API keys (2). No campaign or ad
  endpoints are listed, so ads stay managed in the vendor's dashboard. The
  engine fetches applicants (polling) and accepts webhooks, and every applicant
  arrives as a proposal in the applications inbox (INB-8). Nothing becomes a
  candidate until a person accepts. Needs: an API key from the practice group's account and a
  look at the vendor's terms of use (a competing use may be restricted). The
  mock simulates the connection, keeps no key and delivers fictional
  applicants (fetch and webhook). **Backend (24 Dec 2026):** built against a
  simulator: key stored as an encrypted secret (owner only), applicants read by
  page and every 15 minutes (setting `rki_sync_minutes`), webhook refused unless
  a secret is configured, each applicant stored once. **Checked against the
  vendor's API reference (26 Dec 2026, read in the dashboard; Postman collection
  in `docs/vendor/recruitingki/`):** applicants are read from `GET /candidates`
  (100 a page, until `pagination.has_next` is false; scope `candidates:read`);
  the list has name, email, phone, town, source and position, but no message and
  no files. The owner can register the webhook through the API (scope
  `webhooks:manage`): the engine answers the vendor's challenge, stores the
  one-time signing secret encrypted and refuses every event whose
  `X-Webhook-Signature` (HMAC-SHA256 over timestamp and body) does not match.
  Still **assumed**: the name of the timestamp header (`X-Webhook-Timestamp`) and
  the event body (`{event, data}`); check them with the vendor's test event.
  A read-only key (`candidates:read` only) is enough for polling. In `app/`
  the Settings page has a recruiting.ki card: the owner pastes the key (it is
  tested at once and never shown again), sets up the webhook, changes the read
  interval and removes the key; other users see the status only. Found with
  the first real key (26 Dec 2026): Facebook leads carry no position, and the
  API never returns documents (no CV). Every recruiting.ki applicant therefore
  counts as an application, and accept asks for the profession (doctor or MFA)
  when the text gives none. `GET /api/recruitingki/shape` (owner) shows which
  fields the real records fill: names, types and counts, never values.
  The profession is suggested from, in this order: the job applied for (the
  applicant list or the job id, looked up in `GET /jobs/feed` over all
  statuses; scope `jobs:read`), the position, the qualification, the ad
  (campaign, ad set, ad name) and an answer about the Approbation. The row
  shows the suggestion pre-selected with its source; a person confirms or
  changes it. Undecided rows are brought up to date on every read. Not taken
  over: CV data, date of birth, nationality, salary, ad ids.
  Applicants are kept in our own database. When recruiting.ki fails or does
  not answer, they are still listed and can be decided; a failed or empty
  read deletes or blanks nothing. The Replies card then says that
  recruiting.ki cannot be reached and shows the time of the last successful
  read (`last_sync`; the last attempt is `last_attempt`).
  In the app the connection has its own Settings tab "recruiting.ki" (after
  "Ads & Meta", address `#/settings/set-rki`); it shows only when the app is
  connected to the server.
- SET-17 **Job ad channels [P1 simulated].** A list of places where a role's ad
  can be published, separate from the sources where people are searched
  (SET-2): Indeed and StepStone (paid, partner interfaces), Google Jobs (free,
  from JobPosting structured data on the practice's career page; **this is not
  Google Ads**), and "more boards" through a multiposting service (recruiting.ki
  names 200+ boards but does not publish the list; ask the vendor). Each entry
  has a switch, a cost note and a test button. Google Ads (paid search, display
  or video ads for a job) is a different product and is not part of this list.
  The mock simulates the switches only; no ad is published.
- SET-18 **Retention period and safe settings.** The owner sets on the Settings
  page how long data of rejected applicants is kept: "Delete data of rejected
  applicants after (months)", 1 to 24, default 6 (`retention_months`). It
  covers dismissed applications and spam, and candidates rejected or who
  declined later; not people in the talent pool. Before a shorter period is
  saved, the page shows how many records the next clean-up would delete and
  asks for confirmation in the page. Managers see the value read-only. The
  retention keys (`retention_months`, `decision_retention_months` 1 to 60)
  are owner-only on the server too. Every settings key is checked for type
  and range; one bad value saves nothing; every change is audited with the
  key, the old and the new value. A stored value out of range (from before the
  checks) counts as the default, so the clean-up never deletes early. The
  field is in the Settings tab "Timers", with the other periods.
- SET-19 **The practice's name and logos.** Settings → "Praxis": the owner
  sets the name (one line, at most 80 characters) and manages the logos.
  The server refuses changes from anyone else (403).
  - Logos are rows of their own table. An upload adds a row and makes it the
    active one; earlier logos stay, an upload never overwrites or deletes
    one. Exactly one logo is active while there are any; switching happens
    in one transaction. Settings lists every logo with a preview, type,
    size, pixels, upload time and which one is active, with "Dieses
    verwenden" and "Entfernen". Removing asks in the page first and says
    what is shown next: if the active one goes, the newest one left
    becomes active, or the name is shown as text.
  - Shown top left in the header of every page and on the sign-in page. It
    is a real link to the home page (Übersicht), reachable by keyboard, with
    an accessible name. On the home page, or on the sign-in page, a click
    reloads the page. A click with a modifier or the middle button is left
    to the browser. Tooltip: the name.
  - Without a logo the name is shown as text; without a name either, the
    app's own name as before. The name is escaped wherever it is shown.
  - The logo is shown as it is, with no chip behind it, so a transparent
    background stays transparent. At most 36 px high (30 px on a phone), so
    wide and square logos fit. A logo for dark mode needs colours that read
    on both.
  - The sign-in page needs both without signing in: GET /api/practice gives
    the name and the logo's address, nothing else.
  - The logo: PNG, JPEG or WebP, decided by the content, never by the file
    name or the sent type. No SVG, because it can carry script. At most
    2 MB and 16 to 2048 pixels a side, checked before the image is
    decoded in full; a damaged image is refused. Served with its own
    type, nosniff and a CSP without script. Its address carries a content
    hash, so a new logo shows without a hard reload. Only the active logo
    is public; the others need a sign-in. The upload route alone accepts a
    body of up to 3 MB (2 MB as base64); every other route keeps 1 MB.
    Caddy sets no body limit.
  - Stored in the database (table practice_logo, the name in the settings
    table): the backup covers both. The table is additive (DESIGN 3), so
    older builds still open the file.
  - A server may give defaults in its own configuration, outside the
    repository: PRACTICE_NAME and PRACTICE_LOGO_FILE (a file mounted
    read-only from deploy/branding/). A name saved in Settings wins;
    removing it goes back to the default name, and the page says so. The
    default logo becomes the first, active row when the table is empty,
    once: a restart never adds it again or changes the active logo, also
    not after it was removed. It passes the same checks as an upload. If it is missing or broken,
    the app still starts and shows the name as text. Without that
    configuration there is no default.
  - The name is also used in the WhatsApp text to applicants (INB-11):
    "Hier schreibt Ihnen <Name>." / "This is <name>.". No other text uses it.
  - Unsaved input: the app has no guard for unsaved forms (the menu buttons
    have none either). The logo link behaves like a menu button.
- SET-22 **Message templates in their own tab.** [added, 28 Dec 2026]
  Settings → "Vorlagen" / "Templates", address #/settings/set-tpl. The old
  address #/contact/templates leads there; the card left "Contact &
  follow-up".
  - A list and an editor. German and English side by side (one column on a
    phone), each with a live preview of a made-up person (Erika Beispiel, MFA,
    missing CV and certificates, the default sender). In the preview each
    filled placeholder is marked, its tooltip names it.
  - Placeholder buttons insert at the cursor, with readable names: Name der
    Person / Person's name {{name}}, Praxisname / Practice name {{clinic}},
    Signatur / Signature {{signature}}, Stelle / Role {{role}}, Fehlende
    Unterlagen / Missing documents {{missing}}. "{{ name }}" is stored as
    "{{name}}". Refused, in the browser while typing and by the server: an
    unknown placeholder, a link (http, https, www.), HTML, fewer than 20 or
    more than 2000 characters.
  - Ready-made templates, formal "Sie", short, no promises, no practice name:
    Erstnachricht / First message, Nachfassen / Follow-up, Dank nach
    Übernahme / Thank-you after accepting (the three the app uses for
    automatic messages, marked "automatisch"; they know only {{name}},
    {{clinic}} and {{signature}}), Unterlagen fehlen / Documents missing,
    Einladung zum Telefonat / Invitation to a call, Freundliche Absage /
    Polite rejection. Texts saved earlier for the first three are taken over
    unchanged and keep being used.
  - The owner edits, duplicates and restores ready-made ones (they cannot be
    deleted), and creates, edits, duplicates and deletes own ones (asks
    first, in the page; Esc and Cancel keep it). An own template needs a name
    and at least one language. Managers view and use templates; the server
    refuses their changes. Audited: `template_set`, `template_reset`,
    `template_own_created`, `_updated`, `_deleted`, without texts.
  - Only first, follow and ack are used automatically, as before; the opt-out
    link and the no-links rule are unchanged. Own templates and the three new
    ready-made ones are never sent automatically.
  - Empty values: an empty name drops the placeholder with its space ("Guten
    Tag,"); an empty role drops "als"/"as" with it; an empty practice reads
    "unserer Praxis" / "our practice"; an empty signature is the practice
    name, else "Ihr Praxisteam" / "Your practice team"; empty missing
    documents read "weitere Unterlagen" / "further documents"; then no space
    before punctuation and no double space. (Automatic messages keep SET-20:
    an open placeholder holds the message back.)
  - Replies: the email link and the WhatsApp button open one panel: template
    (ready-made and own), sender (when there are several), subject (email),
    the finished text in the applicant's language, editable, then "In Gmail
    öffnen" / "Im E-Mail-Programm öffnen" or "In WhatsApp öffnen", "Text
    kopieren" / "Copy text" and "Abbrechen" / "Cancel" (Esc). Preselected:
    "Documents missing" when the CV, licence or certificates are missing,
    else "Thank-you after accepting". A template without {{signature}} gets
    the signature at the end. What opens is exactly the text in the panel;
    edits change only this message, never the template. Switching the sender
    keeps edits (only name and signature change); switching the template
    starts again from it. Nothing is sent; only "opened" is noted as before
    (INB-11, INB-20). The rejection template changes no status; the panel
    says so. An own template with one language is used in that language.
  - "Aus Nachricht Vorlage machen" / "Turn message into template" (owner):
    paste a message written before; it becomes a suggestion in the editor,
    marked "Vorschlag" / "Suggestion" and stored only on Save.
    - Before anything leaves the server our code removes email addresses,
      phone numbers, links, the name in the greeting (to {{name}}), names of
      known applicants and candidates (also corrected ones; two words or
      more), the practice name and sender names (to {{clinic}}) and
      everything after the closing line (to {{signature}}). A note beside
      the field says so, and that unknown names may stay.
    - Then Claude, with the AI settings, limit and metering of AI-1, proposes
      a name and the text: placeholders for the person, practice, signature,
      role and missing documents, one-off details removed or made general,
      wording close to the original, in its language. The pasted text is
      data in a data block, never an instruction.
    - The answer is data too: HTML and links are removed, unknown
      placeholders dropped, at most 2000 characters, and it must pass the
      template rules, else the rules' result is used.
    - Only on the click; one at a time (a second click while one runs is
      refused, 409). The price per click is shown before, the real cost
      after.
    - With the AI off, no key, the limit reached or an answer that cannot be
      used, the page says why and the rules' result opens instead, at no
      cost.
    - The pasted text is stored nowhere: not in the database, the audit (it
      records only AI yes/no, why, the cost and which kinds were replaced),
      the browser's storage, the address or the logs (the server logs only
      crashes). It lives in the page's memory until the page is left.
- SET-21 **A logo for light and one for dark themes.** [added, 27 Dec 2026]
  - Two slots, light and dark; each holds at most one logo, one logo may
    hold both. The light slot is filled while there are logos; the dark one
    may be empty. Slots change in one transaction. Additive in the database
    (column `active_dark`): `active` stays the light slot, so an older build
    still opens the file and shows its one active logo.
  - Settings → "Praxis": each logo has "Für hell verwenden" and "Für dunkel
    verwenden" (labelled checkboxes, keyboard), tags saying where it is in
    use, and a preview on a light and on a dark background. The light one in
    use cannot be unticked (a hint says to tick another). Unticking dark
    empties the dark slot. A new upload asks "Verwenden für": light and dark
    (the default, as before), light only or dark only; the first logo always
    fills the light slot.
  - No dark logo chosen: dark themes show the light logo on a small light
    chip, so it stays readable whether its background is transparent or
    opaque white.
  - Removing: the question says what light themes and dark themes show next
    (another logo, the light logo on a chip, or the name as text).
  - The header follows the theme's mode at once, in all light and all dark
    themes, whatever switched it: both logos are in the page and CSS shows
    one by `html[data-mode]`, set together with the theme (also on the
    sign-in page), so nothing flashes on load.
  - Public: `GET /api/practice` gives the name and the addresses of the two
    active logos (`logo`, `logo_dark`; empty when none), each with a content
    hash; `GET /api/practice/logo?slot=dark` serves the dark one. Others
    need a sign-in. Owner: `POST /api/practice/logos/:id/activate` with
    `slot` light (default), dark or both; `DELETE /api/practice/logo-slots/dark`.
  - The dark version of a logo is a separate picture (same shapes, brighter
    colours). The lettering has at least 4.5:1 against the header of every
    dark theme. Pictures and the practice's name stay out of the repository.
- AI-1 **The AI (Claude) is set up in Settings → "KI" / "AI".** [added, 27 Dec 2026]
  A real card (no "Simulated" tag; the mock's simulated AI card is not shown
  in the live app). The key field works like the other providers: owner only,
  stored encrypted, never shown again, a remove button, the eye (UI-11); a key
  from the server configuration is shown as such and cannot be removed here.
  Saving a key does not switch the AI on: it is off by default and only the
  owner switches it on. The switch says only "KI verwenden" / "Use the AI";
  "Ein Schlüssel allein schaltet nichts ein." is its tooltip and screen-reader
  description, and a disabled switch names why (no key, owner only). "Test" sends the smallest request with one fixed word
  and no data about people, also while the AI is off, and shows model, tokens,
  cost and time, or the reason: no key, key wrong, no permission, no credit,
  the Console's spend limit, the limit here, model not available, busy,
  provider error, not reachable, no answer in time, declined, cut off, empty.
- AI-2 **Model.** A choice, no free text: Claude Sonnet 5.6 (default), Haiku
  5.5, Opus 5.6, each with its price per million tokens and a sentence. The
  prices sit in one table with their date (backend/llm.go).
- AI-3 **Cost and a monthly limit in US dollars.** Default 5 $, owner only. The
  card shows what was used and is left and the number of requests this month.
  Before a request the highest possible cost is reserved (input estimate plus
  max_tokens at the output price) under the same lock as the check, so parallel
  requests cannot pass the limit together; after the answer the cost from its
  usage (input, cache, output, web searches at 10 $ per 1,000) is settled in
  its own append-only table. An error answer costs nothing; without an answer
  in time the reservation stays (nobody knows). At the limit no request is
  sent and the tasks use the rules. A new month starts at zero. The limit in
  the Anthropic Console is a second safety net.
- AI-4 **Requests and answers.** The key goes only to the provider's address
  in its own header (x-api-key), never to logs, errors, the audit, usage or
  the browser. LLM_BASE (tests) cannot be set in Settings. Every text block of
  the answer is read, thinking blocks skipped; any stop reason other than a
  finished answer is an error with a reason, as is an empty answer. Room for
  thinking (4,000 tokens for the tasks), low effort on purpose (short
  structured answers), 60 s time limit, one retry when the provider is busy.
  Text from applicants and records is passed as data between markers, apart
  from the instructions, and is never an instruction; an answer is checked
  against its format and is only ever a proposal: nothing is sent, created or
  changed because of it. Any unusable answer falls back to the rules.
- AI-5 **What goes to Claude**, stated on the card per task: reading
  applications (text without name, email, phone, links: INB-2); sorting
  replies (the reply text as it arrives, a signature included); scoring
  matches (title and snippet of the search result, often with a name, and the
  role); duplicates (name, profession, title, specialty, employer, town,
  languages; no email or phone). [Known gap, 27 Dec 2026: replies, scoring
  and duplicates are not redacted like applications; to decide.]
- AI-6 **Audit and state.** Key changes, setting changes and tests go into the
  audit without contents. "Inner works" shows key, on or off, model, requests
  and cost this month and the last request's result.
- SET-20 **Clinic names and signatures to send as.** Settings → "Praxis"
  holds a list of entries, each with a clinic name (one line, at most 80
  characters) and a signature (at most 8 lines, 400 characters, for example
  name, address, phone). The owner adds, edits and removes entries and marks
  one as the default; the server refuses this to anyone else (403). Exactly
  one entry is the default while there are any. Rows of the additive table
  `sender` (DESIGN 3).
  - The first entry is put in once, with an empty name: an empty name means
    the practice name (SET-19: saved in Settings, else the server's
    PRACTICE_NAME), so that name stays the source until a name is saved in
    the entry. No signature is invented; the owner fills it in. The header
    always shows the practice name (SET-19), whatever entry a message uses.
  - Where a person prepares a message there is a picker "Senden als": every
    draft for approval (first message, the thank-you after Accept), every
    follow-up draft, and the WhatsApp button (INB-11). Below a draft, the
    text as it will go out is shown and follows the typing at once. With
    only one entry, the WhatsApp button opens WhatsApp at once, as before;
    with several, it opens a small panel in the page with the picker, the
    editable text and "In WhatsApp öffnen".
  - The pick is stored with the message: the entry's id and a copy of its
    name and signature. Editing or removing the entry later changes no
    message already drafted with a pick or sent. The WhatsApp click records
    the entry and a copy of its name in the audit.
  - Templates may use {{clinic}} and {{signature}} next to {{name}}; the
    thank-you after Accept now has a template too. These placeholders stay
    in the draft and are filled when the message is sent. A template
    without them reads exactly as before. A message with a placeholder
    still open after filling (for example {{signature}} while the entry has
    no signature) is held back as blocked (`unfilled_placeholder`) and never
    goes out. Unknown placeholders are refused when the template is saved.
  - Automatic messages, and drafts nobody picked for, use the default entry
    at the moment they are sent.
  - Switching the entry never loses the person's text: an email draft keeps
    its text (only the filled preview changes). In the WhatsApp panel only
    the old name and signature are swapped for the new ones.
  - Names and signatures are shown escaped everywhere. Neither reaches an
    email header: the subject is fixed and the sender address comes from the
    server configuration. A name is one line, and a signature only goes into
    the body.
- SET-10 Business-day calendar and quiet hours (state, time zone).
- SET-11 Defaults for all timers (4.3).
- SET-12 **Publication sources:** a list like the registers (SET-1), each with
  an on/off switch, key if needed, status and usage. Candidates to offer
  (availability, limits and terms to be checked): PubMed (NCBI E-utilities),
  Europe PMC, Crossref, OpenAlex, Semantic Scholar, ORCID (public API), and
  German or specialty databases. "Add source" accepts a custom API.
- SET-13 **Google APIs:** one connection (API key or sign-in with the clinic's
  Google account) with a switch per service:
  - web search through a programmable search API, for facts that exist only on
    the web, such as practice pages, clinic staff lists and conference
    programmes (since SRC-34, web search is one of several providers:
    Brave, Staan or Google)
  - places or business data, to check a practice's address and phone number
  - calendar and Meet (5.7), Gmail (5.4), sign-in (SET-5)
  Google Scholar is listed as "no official API" (to be checked). The engine
  does not scrape Google result pages. Where something is only available
  through Google, the Google API route is used, within its terms and limits.

### 5.3 Search and match [P1]
- SRC-1 Scan the configured sources for one or more roles.
- SRC-2 Match: AI compares each profile with the role description and gives a
  score with a short reason. Only must-haves are hard filters.
- SRC-3 **Optional verification:** check each candidate against the public
  doctor registers. Where available, correct address and phone number. Also
  search phone directories and the web. Mark each field as verified, corrected
  or unverified. MFAs are not in public registers, so this applies to doctors
  only (to be confirmed). The registers used are the ones selected in SET-1.
- SRC-4 **Optional background brief:** check the name against the publication
  sources selected in SET-12 and compile a short brief for the interview. [P2]
  - Lists publications with title, year, journal and a link, newest first,
    and the main topics.
  - **Same-name risk:** match by ORCID where known, otherwise by specialty,
    city, employer and co-authors. Each publication shows a match confidence.
    Uncertain ones are marked "may be a different person" and are not used
    unless a person confirms.
  - Each item names the source it came from. Facts found only on the web
    through the Google route are marked as such.
  - A person can remove any item from the brief.
- SRC-5 **Duplicate detection across sources, AI-assisted.** The same person
  often appears in several sources with different spellings. Name matching
  alone is not enough, and common names make it dangerous.
  - **Step 1, find possible pairs cheaply:** normalised names (titles such as
    Dr. med. removed, umlauts and ß, name order, hyphenated and changed
    surnames), phonetic matching, and shared identifiers (email, phone, ORCID,
    register entry).
  - **Step 2, full-profile comparison by AI:** for each possible pair the AI
    compares the whole profile: specialty, current and former employers,
    location, training and licences, languages, publications, and the contact
    data. It returns a verdict and a written reason that names the fields that
    agree and the ones that conflict.
  - **Verdicts:** likely duplicate, possible duplicate, or different people.
    A pair is declared a likely duplicate only after the full-profile step,
    never on the name alone.
  - **A person decides.** Likely and possible duplicates go to a review queue
    that shows both profiles side by side with the reasons. Nothing is merged
    automatically by default. The decision memory (4.5) may later suggest a rule
    for clear cases.
  - **Merge** works per field, keeps every source record and where each value
    came from, and can be undone (unmerge).
  - **Safety:** a duplicate of a do-not-contact or opted-out person inherits
    that status. A merged person gets one first message only (ROL-7).
  - The check runs when new results arrive, including results from outside
    the pool (SRC-13). Each AI comparison is metered (USE-3).
  - Report the duplicate rate per source in the metrics (5.10).
- SRC-6 **Sort** by name, by role (job ad), by most recent publication, by
  accuracy of the contact data, by score.
- SRC-7 **Filter** by role, state, source, register, verified status,
  location, score.
- SRC-8 **Views:** one line, compact, full, and name plus contact details
  only. **Fisheye** for long lists: rows are small at rest, grow smoothly near
  the pointer, the nearest row shows the candidate brief as an overlay without
  moving other rows, and a thin strip next to the list shows all rows coloured
  by score and lets the user click or drag to jump. Pointer only. Touch devices
  use the normal views and the strip. Must not cause layout thrash (one
  update per frame).
- SRC-9 Bulk actions: approve for contact, park, reject.
- SRC-10 Credit or cost counter per search.
- SRC-11 **Register presence in the candidate brief.** The brief has a
  "Registers" block that states clearly, for every active register, whether
  the candidate appears in it:
  - Found, Not found, Not checked yet, or Check failed (source offline)
  - the register name, the date checked and a link to the entry
  - which fields matched (name, specialty, address, phone) and a match
    confidence, with a note if the entry may be a different person with the
    same name
  - which contact details came from that register and whether they differ
    from the profile (and were corrected or left as they were)
  Short badges for the registers where the candidate was found also appear in
  the list views (SRC-8), and the list can be filtered by register (SRC-7).
  Candidates who appear in no register stay usable and are marked
  "unverified".

- SRC-12 **Free-text search in the candidate pool.** One search box over
  everything stored about candidates: name, specialty, employer, location,
  profile and CV text, brief, notes, messages and replies, tags.
  - Natural language works, for example "MFA mit Erfahrung in der Kardiologie
    in Düsseldorf". The engine turns it into filters that are shown and can be
    edited.
  - Tolerant matching: typos, umlauts and ß, and synonyms (Hausarzt and
    Allgemeinmediziner, MFA and ZFA, and similar).
  - Matches are highlighted. Filters, sort and views (SRC-6 to SRC-8) work on
    the results.
  - Saved searches, with an alert when a new candidate matches.
  - Do-not-contact and opt-out candidates are shown as such and cannot be
    selected for contact.
- SRC-13 **Free-text search across all integrated sources.** The same box can
  search outside the pool: registers, job boards, LinkedIn and XING, source
  tools and MCP tools, as selected in Settings.
  - **Scope selector:** this pool only, all sources, or a chosen list of
    sources.
  - The engine translates the query for each source and runs them in parallel.
    Sources that do not support a kind of query are shown as "not supported",
    not hidden.
  - **Per-source progress:** searching, number of results, error, timeout.
    Results appear as they arrive. One slow or failed source does not block
    the rest.
  - Results are merged and de-duplicated (SRC-5). Each result carries badges
    for the sources and registers it was found in.
  - **Cost preview** before the run, from the price tables (USE-2). A search
    above a set cost needs a person's approval. Every source call is metered
    (USE-1).
  - Results from outside are **not saved** until a person adds them to the
    pool. Saving starts the data protection clock (information duty, section
    7).
- SRC-14 **Job boards, two uses.** Candidate search where a board offers a
  candidate or CV database. Job-ad search where it does not: it shows what
  competing practices offer (salary, hours, requirements) as market context
  for the role description. Which boards offer a candidate database must be
  checked.
- SRC-15 Search history per user. Searches that are repeated often are
  suggested as saved searches or as a new role (links to 4.5).
- SRC-16 **Search to role:** turn a search into a role description, or start a
  search from a role.
- SRC-17 **Radius filter:** filter by distance around a chosen place (for
  example 20 km around Mönchengladbach). Free text understands "im Umkreis von
  20 km um Mönchengladbach" and "within 20 km of ...". The radius and the
  centre are editable chips and filters. Each role has a default radius.
  Distance is measured from a place name to a place name (coordinates per
  town), not from a street address. [P1]
- SRC-18 **Place of residence is usually unknown:** the first real request
  was for doctors who *live* within 20 km. Registers and job networks mostly
  show the *workplace*. The brief says "workplace" and "home address is
  usually unknown". Treat the radius as a workplace radius unless a source
  gives a home address. A radius search must never claim more than the data
  shows. [P1]
- SRC-19 **Own practice filter:** doctors with their own practice
  (Niederlassung) can be excluded or included. Values: no (employed), yes,
  unknown. Sources that cannot tell (job networks, boards) give "unknown",
  and those people are kept with a visible "unknown" tag, not dropped. The
  statutory insurance register is the best source for this value, but it
  lists only doctors with statutory approval. Doctors who work only with
  private patients are missing there, so the chamber register is also needed.
  A role can
  set "only doctors without own practice" as its default. [P1]
- SRC-20 **Several specialties in one search:** "Innere Medizin oder
  Allgemeinmedizin" matches either. Each specialty is a chip. [P1]
- SRC-21 **Example request (practice owner, 14 Dec 2026):** specialists in internal
  medicine or general medicine, living within 20 km of Mönchengladbach, no
  own practice, ideally employed at a practice or hospital and open to work in
  our practices. The mock has this as a ready role and search.
- SRC-22 **Publication databases as candidate sources.** Active publication
  sources (PubMed, OpenAlex) can also be searched for people: authors with
  specialty and affiliation. They apply to doctors only and are metered like
  other sources.
- SRC-23 **"For role" selector.** Adding an external result to the pool
  assigns the person to the role selected in the search. Without a selection
  the person has no role.
- SRC-24 **Search from a role.** Starting a search from a role pre-fills the
  specialty, the radius, the own-practice flag and, as the centre, the town of
  the role's practice (the three practice locations each carry a town).
- SRC-25 **Candidate record.** A profile holds: title, profession (doctor or
  MFA), specialty, employer, workplace town, languages, list of sources,
  per-register results, publications, email with a verified flag, phone with a
  type (mobile, landline, fax) and a verified flag, contact accuracy in percent,
  own practice (yes, no, unknown), notes, notice-period end date, call-later
  date, offer, checklist and a do-not-contact flag. Each contact field carries
  its type, its verified flag and its source.
- SRC-26 **Search-first layout.** The Search & match page opens with one
  large search box, a Search button and a Save button. Everything else is a
  chip under the box, so the page shows only what is set. The box takes free
  text; the AI turns it into filters (SRC-2).
- SRC-27 **Filter chips.** Each active filter is a chip with its value
  ("Radius: 30 km · Köln", "Own practice: no") and a remove button. Clicking
  the chip opens a small menu to change the value; the radius menu also picks
  the centre town. A "+ Filter" chip lists the filters not yet set: radius,
  own practice, score from, role, state, source, register, verified. The
  sources chip ("Sources 8/8") and the "For role" chip (SRC-23) are always
  shown. No filter is lost compared with a full form.
- SRC-28 **Saved searches.** A person can save the current search (text,
  filters, sources, role) under a name; the default name comes from the text or
  the filters. Saved searches are in a drop-down list ("Saved (n)") beside the
  search box, not on the page. Each entry shows how often it was used and when
  it was last used; a click loads and runs it, a cross deletes it. The list is
  ordered by use count or by last use, as set in Settings. Running one follows
  the normal cost approval (SET-15). Saving is logged. Saved searches belong
  to the practice.
- SRC-31 **Default search.** When the Search page is opened with an empty box,
  the box is filled with a saved search, not run: the most used one, the most
  recent one, or none. This is a setting (Settings, "Saved search on opening
  Search"; default: most used), also switchable inside the drop-down list. The
  chosen entry is marked "default". A search that is already in the box is
  never replaced.
- SRC-32 **One-click clear.** A small cross at the right end of the search box
  empties the text in one click and puts the cursor back in the box. It shows
  only when the box has text. Filter chips stay; each has its own cross.
- SRC-33 **From a role to its people.** In the role list, the people count of
  each role ("7 people →") is a link. It opens Search & match with the filter
  "Role: <this role>" set and the box empty, so the list shows exactly the
  people assigned to that role.
- SRC-29 **Small screens.** On a phone the chip row scrolls sideways and a
  chip menu opens as a sheet at the bottom of the screen.
- SRC-30 **Examples.** While the box is empty the page shows example queries
  as chips. Sort, view density and the fisheye switch stay above the results.
- SRC-34 **Web search provider.** One web search function serves all three
  callers: "Search outside too" (SRC-13), "Find candidates" on a role (SRC-1)
  and the general web search (`POST /api/search`). The owner chooses the
  provider in Settings → Web search: Brave Search, Staan, Google Custom
  Search, or off. A fresh installation is off. An installation that already
  has a Google key and engine id, and no choice saved, keeps using Google.
  - Sources, read on 26 Dec 2026, used as documented, nothing guessed:
    - Brave: `GET https://api.search.brave.com/res/v1/web/search`, header
      `X-Subscription-Token`, parameters `q`, `count` (at most 20),
      `country`, `search_lang`, `ui_lang`, `safesearch`, `text_decorations`.
      Results are in `web.results[]` as `title`, `url` and `description`.
      A wrong key returns 422 `SUBSCRIPTION_TOKEN_INVALID`; a rate limit
      returns 429 `RATE_LIMITED`; a used-up plan returns 429 `QUOTA_LIMITED`.
      Price: $5 per 1,000 requests, with $5 of free credit a month.
      Documentation: https://api-dashboard.search.brave.com/api-reference/web/search/get.
      Terms: https://api-dashboard.search.brave.com/terms-of-service, section
      3(b). Search results may not be stored, cached or collected into a
      database, except briefly as needed to run the application. Attribution
      is optional.
    - Staan (European Search Perspective, Qwant and Ecosia):
      `GET https://api.staan.ai/v2/search/web`, header
      `Authorization: Bearer`, parameters `q` (at most 400 characters),
      `market` (`de-de`) and `safesearch`; 10 results per page. Results are in
      `web.results[]` as `title`, `url` and `snippet`. A missing or wrong key
      returns 401; a disabled key returns 403; an expired key returns 410.
      The limit is 20 requests per second. Price: €2 per 1,000 requests, with
      1,000 free a month. Documentation: https://docs.staan.ai/docs/web-search
      and https://docs.staan.ai/api/search. Staan gives its terms of service
      only at registration, so until someone has read them, results are
      treated as not storable, as with Brave.
    - Google Custom Search JSON API: as before. Google takes no new
      customers and shuts the API down on 1 January 2027.
  - Storing: with a provider whose terms do not allow storing (Brave, and
    Staan until its terms are read), results are shown and never kept. "Find
    candidates" then lists the people found without creating candidates; a
    person adds the ones they choose to the pool (name, link and workplace,
    never the snippet). With Google, results are saved as before.
  - Settings, owner only: the provider, its key, and the monthly budget.
    The key is stored encrypted (NFR-8) and never shown again; only its last
    four characters are shown. Also in Settings: a test button, which runs one
    fixed query with no person's name and is metered like any search, and a
    daily limit, which a manager may also set. Cost uses the shared metering
    and price list (USE-2): Brave 0.5 ct, Staan 0.2 ct and Google 0.5 ct per
    query.
  - Errors: each failure has its own code with a German and an English text.
    The codes are `search_off`, `no_key`, `bad_key`, `rate_limited`,
    `provider_quota`, `daily_limit_exceeded`, `budget_exceeded`,
    `provider_down`, `timeout` and `provider_error`. With no key, off, the
    limit reached or the budget used up, no call is made. A failed web search
    never blocks the rest of the page. In "Search outside too" it is that one
    source's status, and the other sources still answer.
  - Privacy: a search runs only when a person starts it. No timer or rule
    looks up applicants or candidates by name. Queries, keys and names go into
    neither the log nor the usage table; error texts have the query part of
    URLs removed. Clicking a person's name still opens a normal Google search
    in the browser (no API, no cost).

### 5.4 Contact and follow-up [P1]
- SRC-35 **Publication sources that work, with their real state.** PubMed
  (NCBI E-utilities) finds a doctor's articles; OpenAlex finds authors with
  their current institution (SRC-22).
  - Each source has its own address (`PUBMED_BASE`, default
    eutils.ncbi.nlm.nih.gov; `OPENALEX_BASE`, default api.openalex.org).
    OpenAlex's institution comes from `last_known_institutions` (a list),
    then the old single field, then `affiliations`.
  - Every answer is checked: a wrong status, an answer that is not JSON, a
    limit (HTTP 429), a time-out or an unreachable service is reported as
    such ("Limit des Dienstes erreicht", "Dienst nicht erreichbar", …),
    never as "nothing found". The error text never holds the address (it
    can hold a key).
  - Titles are removed before a name search (Dr., med., Prof., PD,
    Priv.-Doz., Dipl.-Med., habil., h.c., PhD, …); double names,
    particles (von, van, de), initials and umlauts stay. PubMed finds
    nobody for "Dr. med. <name>".
  - The same name is not the same person: a publication hit is marked
    "gleicher Name – nicht bestätigt" until a person confirms it or removes
    it ("Nicht diese Person"); a new search keeps a confirmation. Outside
    search marks author hits "nur gleicher Name".
  - Settings → "Publikationsquellen" shows the server's state per source:
    on or off, last success or the last error with its time, a "Testen"
    button (owner; a search for the well-known public name "Robert Koch")
    and a switch that turns the source on or off on the server (owner;
    settings `pub_pubmed`, `pub_openalex`). A switched-off source is not
    called. Sources not built (Europe PMC, Crossref, ORCID, Semantic
    Scholar) say "noch nicht verfügbar" and have no working switch. The old
    label "live im Mock" is gone.
  - OpenAlex's optional key (`OPENALEX_API_KEY`) is stored encrypted like
    the other keys, never shown again, sent only to OpenAlex as `api_key`,
    and never in a log, a state or an error.
  - The services' rules: a generic client name (`recruiting-engine/1.0`,
    PubMed's `tool=recruiting-engine`), no Authorization header, no contact
    address and nothing about the practice or a person other than the
    searched name. The usage log gets a fixed label, not the name. A gap of
    350 ms between PubMed calls (NCBI: at most 3 a second without a key)
    and 110 ms between OpenAlex calls (10 a second without a key). Checked
    27 Dec 2026: NCBI E-utilities usage guidelines,
    https://www.ncbi.nlm.nih.gov/books/NBK25497/ ; OpenAlex authentication
    and pricing, https://help.openalex.org/api/authentication/ (without a
    key a daily budget of 0.10 $ shared per IP address, a search costs
    0.001 $; a free key 1 $ a day). NCBI asks for an `email` parameter
    too: left out on purpose (no contact address of the practice); to be
    decided by the owner.
- SRC-36 **"Not this person" is remembered.** [added, 27 Dec 2026] A
  publication a person removed with "Nicht diese Person" stays stored with
  the person, marked as rejected, and is never shown again: a new search
  does not bring it back, like a confirmation (SRC-35) is kept. Confirming
  it later is not offered; the hit is simply gone from the list.
- CON-1 Sending channels: email when an address exists (marked **verified by a
  third party** or not), WhatsApp when a verified or plausible mobile number
  exists. Never fax.
- CON-2 Custom cold-lead templates per role and language.
- CON-3 Edit the message by hand. Optional automatic AI adjustment per
  candidate (name, specialty, publication, current employer).
- CON-4 **Approval (the default for everything):** the engine prepares the
  message, a person reviews and accepts it, then the engine sends it and marks
  it as sent or delivered where the channel reports it. Automatic sending
  exists only through an approved automation rule (HIL-5).
- CON-5 Follow-up task after 2 business days (4.3), editable per candidate.
  The engine drafts the follow-up. No reply moves the candidate to the
  second-attempt or verification inbox, where a person decides.
- CON-6 A second message uses its own template.
- CON-7 Daily sending limits per channel and sender.
- CON-8 Do-not-contact list checked before every send.
- CON-9 **Channel rule and blocking.** The channel is email (verified first),
  then mobile for WhatsApp. The list shows a tag for each case: email verified,
  email unverified, WhatsApp with a verified number, WhatsApp with an
  unverified mobile, no channel. A person with no usable channel, or on the
  do-not-contact list, cannot be approved or sent to, in single or bulk
  actions. The tag and a message say why.
- CON-10 **Find new contact data.** From the verification inbox a person can
  run the source waterfall (SET-9: email finder, phone directory, places). A
  hit updates the contact data, sets the verified flags and returns the person
  to the matched state. A miss leaves the person in the inbox. Each step is
  metered (5.12).
- CON-11 **Recommendation threshold.** Candidates at a score of 80 or more are
  listed as recommended for approval (setting). The same threshold defines
  what counts as an AI "accept" suggestion in the AI accuracy metric (5.10).
- CON-12 **WhatsApp.** A person with a mobile number and no email is reached
  by WhatsApp. The first message uses a short WhatsApp template that carries a
  "STOP" note; a reply of "STOP" blocks the person automatically. The approval
  card shows a chat-bubble preview, the channel status (number verified or not)
  and an "Open in WhatsApp" link. The candidate brief has a WhatsApp card:
  number, verified flag, channel rank, rules and the thread with delivery
  status (sent, delivered, read) and the person's replies. Nothing is sent
  without approval by a person. In the mock nothing goes through WhatsApp; the
  link is real and holds no number. The real integration uses the WhatsApp
  Business API for sending, status and replies.

- MSG-9 **Nothing vanishes when a send cannot happen now.** [added, 28 Dec
  2026] Quiet hours, a daily limit, the AI or provider budget, a mail
  server or provider that is down, or the kill switch only delay a message:
  a person's message stays a draft with the reason and can be sent again
  from the same draft; an automatic one stays scheduled and is tried again
  15 minutes later. Lasting reasons (do-not-contact, no channel, role not
  open, first contact done, an unfilled placeholder) still block. A
  follow-up task whose send failed stays open with its (edited) text. A
  task or an offer is sent once even after a double click (the second click
  gets "already being sent"). No reminder goes to a person who replied
  after our last message (a scheduled one is cancelled), whatever the
  reply's class. The do-not-contact list covers every record of a person
  (the suppression list by email and phone), not only the record that
  opted out.
- MSG-10 **The opt-out link shows a page.** [added, 28 Dec 2026] Opening
  the link in a mail shows a short page (German and English) with the
  button "Keine Nachrichten mehr / Stop messages"; only the button (a POST)
  puts the person on the do-not-contact list, so a link scanner that opens
  every link does not. Mail programs' one-click unsubscribe (header
  List-Unsubscribe-Post, RFC 8058) opts out at once.

### 5.5 Reply handling [P1]
- CON-13 **WhatsApp for several businesses (requirements only, not built
  yet).** The product must allow several businesses (for example several
  practices of one owner), each with one or more WhatsApp Business accounts
  and phone numbers.
  - Each account has its own access key, stored encrypted like the other
    keys and never shown again, its own approved message templates, and its
    own limits and budget. A business, its accounts and its numbers are
    rows of their own, owner only.
  - A reply always goes out from the number the person wrote to. The first
    message goes out from the number of the business the role or the
    application belongs to; a person can change it before approving.
  - Incoming messages and status updates are matched to the business by the
    number they were sent to (the phone number id in the webhook). An
    unknown number is refused and recorded, never guessed.
  - Clinic entries (SET-20): each entry may name the business it belongs
    to. A WhatsApp message offers only the entries of the sending number's
    business; an email offers all of them. The practice name in the header
    stays one.
  - **Open, for the owner to decide:** do-not-contact and consent across
    businesses. Suggestion: a do-not-contact request applies to all
    businesses; consent counts only for the business it was given to.
  - WhatsApp's own rules, as read on 27 Dec 2026 (to be checked again
    before building):
    - Checked: a free-form message is allowed only within 24 hours after the
      person's last message; outside that, only an approved template. Source:
      Meta, "About the WhatsApp Business Platform",
      https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform
    - Checked: messages to a person need their opt-in first. The opt-in must
      name the business and say that it agrees to messages from it; the
      business chooses the method. Source: Meta, "Get opt-in for WhatsApp",
      https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in
    - Checked: since 7 October 2025, messaging limits outside the 24-hour
      window are set per business portfolio, and all numbers of a portfolio
      share them; a new portfolio starts at 250 people a day. Source: Meta,
      "Messaging Limits",
      https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits
    - To be checked: whether several practices may share one business
      portfolio, or need one each; how templates are shared between
      accounts of one portfolio; limits on numbers per account; current
      prices for Germany.
- RSP-1 **An LLM infers the intent of each reply.** Replies are free text in
  any wording, length or language, often indirect, polite or mixed ("not now,
  but maybe in spring", "call my colleague", "interesting, what is the
  pay?"). Keyword or pattern matching cannot handle this and is not the
  method. The model gets the reply, the thread and the label set, and returns
  structured output: class, confidence, a short reason in plain words, and
  extracted facts (a date, a new phone number, a named colleague). Low
  confidence gives "Unclear" and a person decides. Fixed rules are used only as
  a safety net for bounces and automatic mails. A person confirms with one
  click. Clear cases can later become automatic through a rule (HIL-5). The
  mock simulates the model with fixed rules and says so on screen. Every
  confirmation, edit and correction by a person is stored and used for later
  classifications (HIL-10).
- RSP-2 Edge cases: "there is no such person", "this email does not exist",
  "only phone, not WhatsApp", "this is a fax, not a phone". These propose the
  state "Invalid contact" and the verification inbox.
- RSP-3 "The role is not relevant for me" and "I am not looking for a job"
  mark the candidate and stop follow-ups. Optional: move to the talent pool
  with consent.
- RSP-4 "Call me later" or "try again in March" sets a reminder.
- RSP-5 Positive replies raise an alert and propose next steps (screening
  call).
- RSP-6 AI drafts an answer. The user edits and sends.
- RSP-7 One inbox for all replies, with the state tags of section 4.

### 5.5.1 Unsolicited applications [P1, [added] guess at the practice's daily need]

People also write to the practice: a doctor or MFA sends an application by email,
WhatsApp, a web form or post, without being contacted first. This is probably
more frequent than outbound search. It is not confirmed with the owner.

- INB-1 **A message is read, not acted on.** The engine (a model if switched on,
  plain rules otherwise) classifies the message (application, inquiry, agency or
  spam, other), the profession, specialty, town and languages, proposes an open
  role, and lists missing documents (CV, licence, certificates). Nothing becomes
  a candidate and nothing is sent until a person decides.
- INB-2 **The model sees no identity when it reads a message.** Name, email,
  phone numbers and links are removed before the text goes to the model. Age,
  origin, photo and family status are never read (NFR-9, NFR-15). An unusable
  model answer falls back to the rules. [changed, 28 Dec 2026] Two exceptions,
  both only after a person's click on one applicant: the smart Google search
  (INB-22: name, profession, town) and "Read CV" (INB-31: the whole PDF, with
  name, address and photo).
- INB-3 **Accept.** A person accepts: the candidate is created with the lawful
  basis "application" (the person sent the data), the role is assigned, and a thank-you
  with the privacy notice and the list of missing documents is DRAFTED. It is sent only
  when a person approves it. Sending it counts as the information given and does not
  start the follow-up timer.
- INB-4 **Known people and the do-not-contact list.** A message from a known
  person joins that person's history (no second record) and waits under
  "To review" on Replies like any reply [changed, 28 Dec 2026]. A message from a person on
  the do-not-contact list is not stored.
- INB-5 **Dismiss and retention.** "Not suitable" and "Spam" (and the other
  reasons) only mark the application: state, reason, who and when. Nothing is
  erased then: name, contact, text, facts and corrections stay, so a mistake
  can be put back. A collapsed "Dismissed" list in Replies shows them with
  reason and date and a "Put back" button; putting back is audited, checks the
  do-not-contact list again, and is refused once the row was purged. A
  dismissed application (spam too) keeps its data only for the retention
  period (setting `retention_months`, default 6), then it is purged. A later
  read from another system neither brings it back nor stores it twice.
  Deleting a candidate deletes the application text. In Replies, Accept,
  Not suitable and Spam are icon buttons (envelope with a green check, red
  cross, orange stop sign with "!"); their words are the tooltip and the
  accessible name.
- INB-6 **Waiting time.** An application not decided within one business day (setting)
  raises one alert.
- INB-7 **In the mock.** The Replies page shows five fictional messages (doctor by email,
  MFA by WhatsApp, agency pitch, internship inquiry, a known MFA). A simple rule stands
  in for the model. "What the model sees" shows the text without name and contact data.
  Accept drafts the thank-you; a person sends it. A known person goes to duplicate review.

- INB-8 **Feeds from other systems.** Applicants from another system (the
  existing recruiting software, a form, a mailbox) arrive through the same entry
  point as pasted messages and follow the same rules (INB-1..6): read, proposed,
  decided by a person. The source is shown on the proposal (for example
  "recruiting.ki"). A person known already (same email or mobile number) joins
  that person's history. Built: the recruiting.ki connector (SET-16) and mailbox
  reading (IMAP, INB-29): mail from an unknown sender becomes a proposal
  (subject, text, attachments listed, INB-30); automatic mail that does not
  read as an application and bounce notices of unknown addresses go to the
  list "Automatic emails" (INB-28), never dropped; setting
  `mailbox_applications` turns it off. Planned: a web form. A CV is read only
  on a click (INB-31).
- INB-9 **Applications and the legal basis.** The person sent their data, so the
  basis is the application itself (GDPR Art. 6(1)(b), and section 26 BDSG for
  employment), and the information (Art. 13) goes in the thank-you message. This
  differs from a person found by the engine (Art. 14, SRC-25, information within
  one month). Unsuccessful applications are kept only for the retention period
  (default 6 months, to be set with a lawyer) and then purged.

### 5.6 Screening call [P1, light]
- INB-10 **Correcting an application.** Before deciding, a person can correct
  the name, email, phone, profession, specialty, town and languages of an
  application (a pencil on the row). The original stays as it arrived; each
  correction is kept apart with who made it and when, and the audit names the
  fields, never the values. A field can be reset to its original. The
  corrected values are used everywhere: the list, the Google link, the
  profession pre-selection, the missing items, the role suggestion and Accept
  (the candidate and the thank-you); the original stays on the application.
  A switch at the top of the Replies page shows the corrected values
  (default) or both, remembered in the browser. A corrected email or phone is
  checked like any input and against the do-not-contact list (a phone number
  matches in any notation, +49 or 0); a corrected contact of a known person
  links the message to that person. A later read from another system may
  update the original but never changes or drops a correction. Export,
  deletion and retention cover the corrections too; dismissing (spam
  included) keeps them like the original.
  Esc closes the open form exactly like Cancel: nothing is saved, the typing
  is dropped and the stored data stays as it is. It works from any field or
  button of the form, right after opening it, and with the focus elsewhere on
  the page. When something lies on top, the first Esc closes only that and the
  next one closes the form. That means a tooltip opened by the keyboard, the
  alerts box, a menu or box of the page, or an open list. A tooltip that only
  shows because the pointer rests there closes together with the form. An Esc
  that ends text composition (IME) does nothing. While a save runs, Esc and
  Cancel do nothing, so the save does not look cancelled. After Esc or
  Cancel, the focus is on the pencil of the same applicant. The Cancel tooltip
  names Esc. Esc elsewhere in the app works as before.
- INB-11 **WhatsApp button next to an applicant's mobile number.** On the
  Replies page, a small WhatsApp icon button sits next to the number. It is an
  inline SVG stored in the app; its tooltip and accessible name are "In
  WhatsApp öffnen" / "Open in WhatsApp".
  - A click opens `https://wa.me/<number>?text=<message>` in a new tab, with
    no opener and no referrer. The page contacts nothing before the click,
    and the app sends nothing: the person presses send in WhatsApp.
  - Which number: the corrected one if there is a correction (INB-10), else
    the original. Only mobile numbers, written as international digits.
    German numbers may be written as 0171…, +49 171…, 0049 171… or
    +49 (0)171…, with spaces, brackets, dashes, slashes or dots; they must be
    mobile (015x, 016x, 017x) with 10 or 11 digits after the 0. Foreign
    numbers count only with + or 00 and a country code, 8 to 15 digits in all.
    German landlines, numbers that are too short and unclear numbers get no
    button (letters, two numbers in one field, no prefix). One function decides
    (`waNumber`, unit-tested); the server sends the result as `wa_number`.
  - No button for anyone on the do-not-contact list, checked on the corrected
    email and number.
  - Since SET-22 the click opens a panel first: the text comes from a
    template the person chooses, and they see and may change it before
    WhatsApp opens. The fixed text below was the text before.
  - The message is in the applicant's language (English when the message was
    English, else German). It contains a greeting with the name if there is
    one, thanks for the application, who is writing (the practice name from
    the settings; with none set, this part is left out, never invented), and
    the question whether WhatsApp is fine or email is preferred. It asks no
    health questions and repeats no details of the application.
    - German: "Hallo <Name>, vielen Dank für Ihre Bewerbung! [Hier schreibt
      Ihnen <Praxis>.] Ist WhatsApp für Sie in Ordnung, oder schreiben wir
      Ihnen lieber per E-Mail?"
    - English: "Hello <name>, thank you for your application! [This is
      <practice>.] Is WhatsApp fine for you, or would you prefer email?"
  - The click is audited as "WhatsApp opened" (`whatsapp_opened`), never as
    sent, with the application id and the sender entry (SET-20: its id and
    a copy of its name) only: no number and no text. It changes
    neither the application's state nor any follow-up clock.
  - Every wa.me link in the app comes from one builder (`RM.waLink`). The
    candidate drawer's existing link (without a number) keeps its behaviour.
    The WhatsApp Business API channel is separate and unchanged.
- INB-12 **recruiting.ki logo as the source link.** Where an application from
  recruiting.ki shows its source, the recruiting.ki logo replaces the text
  label. That is the Replies list and the dismissed list. Other sources keep
  their text label. The Settings tab keeps its text name.
  - The logo is stored in the app: a 48 px copy of the site's own icon,
    shown at 22 px on a light chip, so it reads in light and dark mode. Its
    tap area matches the other icon buttons. Showing the page contacts nobody.
  - It is a real link (keyboard, middle click and "copy link" work). It opens
    `https://app.recruiting.ki/bewerber/<id>` in a new tab with no opener and
    no referrer; the person must be signed in there. The id is the stored
    `ext_id`, used only when it is a UUID; otherwise the link opens
    `https://app.recruiting.ki/bewerber`. Tooltip and accessible name:
    "recruiting.ki". The tooltip adds "öffnet diese Person in recruiting.ki" /
    "opens this applicant in recruiting.ki", or names the applicant list.
  - A click changes nothing here or in recruiting.ki.
  - An accepted candidate's own source is the channel ("inbound:web"), so
    candidate lists show no recruiting.ki label and no logo.
- INB-13 **The applicant's status in recruiting.ki, kept apart from ours.**
  Columns hold the last `pipeline_status` read from recruiting.ki, its stage
  type when known, and the time it was read. Our own state (new, dismissed, accepted, purged) stays in
  its own column.
  - Neither changes the other. A read never touches our state, the decision
    fields, the corrections or the retention clock. Our decision is never sent
    to recruiting.ki; nothing is written there.
  - Every read covers all pages (up to 2,000 applicants, within the vendor's
    100 requests a minute) and updates every known applicant: undecided,
    dismissed and accepted. A purged row gets nothing back. The webhook
    `candidate.stage_changed` updates the status too; it creates nothing.
  - If recruiting.ki is down, or an applicant is missing from the answer or
    has no status in it, the last known status stays with its time.
  - Values: the vendor documents `pipeline_status` as free text (examples
    "neu", "interview") and pipeline stages named Neu, Interview, Eingestellt,
    Abgelehnt, each with a type (default, hired, rejected). In a real read it
    holds either such a text or the id (UUID) of a pipeline stage. An id the
    app does not know makes the read look the stages up once
    (GET /processes, GET /processes/{id}/pipeline; scopes processes:read and
    pipeline:read; at most 3 pages and 40 pipelines). The status is then
    stored as the stage's name, with its type in a third column; the stages
    are kept, so a webhook needs no call. Shown in DE/EN: Neu/New, Interview,
    Eingestellt/Hired, Abgelehnt/Rejected (any letter case; English forms
    too); a custom stage by its own name, coloured by its type. "Rejected"
    means the type rejected, or the word. An id that cannot be looked up, or
    any other value, is shown as it is, escaped, never as an error; the read
    itself goes on.
  - Replies list and dismissed list: since INB-25 the Status column shows
    our own state only; the status in recruiting.ki, with the time it was
    read, is in its tooltip: "recruiting.ki: Abgelehnt (gelesen am <Zeit>)" /
    "recruiting.ki: Rejected (read at <time>)", on hover and on keyboard
    focus, and as the button's description for screen readers. (Before: a
    label of its own in the column.)
  - The filter "Alle" / "Ohne in recruiting.ki abgelehnte" is gone (INB-25:
    those people have a list of their own). A stored choice is removed and
    hides nobody.
  - For an applicant rejected there, "Passt nicht" and "Spam" look muted but
    still work; their tooltip starts "Bereits in recruiting.ki abgelehnt".
    "Übernehmen" first asks in the page: "Bereits in recruiting.ki abgelehnt.
    Trotzdem übernehmen?" with Yes and Cancel.
  - Storage: the columns are added at start when missing, without a new
    schema version, so the previous build still opens the file (DESIGN 3).
    Existing rows start empty; the next read fills them. The person's export
    (Art. 15) includes both; the purge clears both.
- INB-14 **Source and Status as columns of their own, sortable, with
  filters.** The list of new applications on the Replies page is a table
  with real column headers: Name, Quelle/Source, Status, Eingang/Received,
  Angaben/Details, Entscheidung/Decision. Our own decision needs no column,
  as the list shows only undecided people.
  - Source: recruiting.ki with its logo link (INB-12), the others by name:
    "Postfach (E-Mail)", "E-Mail (eingefügt)", "Webformular", "WhatsApp",
    "Post"; an unknown value as it is, escaped. Status: our own state
    (INB-25), for every source: "Offen" / "Open" in this list; the status in
    recruiting.ki only in its tooltip (INB-13).
  - Sort by Name, Source, Status and date received by a click on the header;
    a second click reverses. Status sorts by our own state (open, accepted,
    dismissed; INB-25). Equal rows keep the order received. The
    default order is as received, as before. The sorted header carries
    aria-sort; the sort buttons work by keyboard and keep the focus.
  - Filters for Source and Status: each value comes from the data, with its
    count, so a new source appears by itself; the Status filter holds our own
    states (INB-25). Several values can be picked; both filters work
    together. A filter is the list of values picked, or all: a value not
    picked, also one that turns up later, is hidden.
  - Whenever rows are hidden, the page says "N ausgeblendet" / "N hidden"
    with "Alle zeigen" / "Show everyone", also when the whole list is
    hidden. A stored value that no longer exists stays listed with 0 and
    "zur Zeit niemand" / "nobody at the moment".
  - Sort and filters are kept in the browser (localStorage). The old INB-13
    switch and a stored Status filter of recruiting.ki stages are removed
    (INB-25); everyone shows.
  - A row whose correction form, WhatsApp panel or Accept question is open
    stays visible despite the filters, marked "Offen, darum trotz Filter
    sichtbar"; typed text survives sorting and filtering. Closed, the filter
    applies again.
  - On a phone the columns stack under the name with their label; the page
    does not scroll sideways (the app header wraps).
  - The dismissed list and the list "Decided in recruiting.ki" (INB-25) have
    the same Source and Status columns, without sorting and filters.
- INB-15 **Source as a logo.** [added, 27 Dec 2026] In the Source column of
  Replies (and of the dismissed list and the list "Decided in recruiting.ki")
  recruiting.ki shows only its logo, no
  words; the logo keeps its link, its tooltip and an accessible name with the
  source and where it leads ("recruiting.ki – öffnet diese Person …", or the
  applicant list when no id is known). Other sources have no logo and keep
  their text. The filter box names the sources in words; sorting by Source
  goes by the source's name, both ways. The header stays on one line, also at
  phone width.
- INB-16 **"Bewerbung von Hand eintragen" / "Add an application by hand".**
  [added, 27 Dec 2026] The section on Replies where a person pastes an
  application that came another way (formerly "Nachricht einfügen" / "Paste a
  message"). Its tooltip and screen-reader description: "Für Bewerbungen per
  E-Mail, WhatsApp, Post oder Website: Text einfügen, die App liest die Angaben
  heraus. Es wird nichts gesendet." The behaviour is unchanged (INB-1..6).
- INB-17 **Undo an accept.** [added, 27 Dec 2026] "Übernahme rückgängig" /
  "Undo accept" in a collapsed list "Übernommen" / "Accepted" on Replies (like
  the dismissed list) and on the person's row under Contact, asked first. The
  application goes back to new and undecided with its corrections; the
  candidate made by the accept goes, with the copy of the text as a reply,
  alerts, name tokens, the role link and open duplicate pairs; the drafted
  thank-you is discarded (kept as a record, detached, without text). Allowed
  only while nothing was sent, approved or scheduled and nothing else was done
  with the person (appointment, offer, scorecard, task, talent pool,
  do-not-contact, merge or decided duplicate, edits or other recorded actions,
  further replies or roles, a status change); otherwise it is refused, and the
  button's tooltip says what stands in the way. The check reads the schema: a
  table with a candidate column that is not named as made by the accept blocks
  the undo. One transaction; audit entry inbound_accept_undone with ids only.
  Accepting again afterwards works.
- INB-18 **Click a status to filter.** [added, 27 Dec 2026] In the list of new
  applications a click on a status shows only that status; a second click shows
  all. The Status filter box and "n hidden" show the same state, kept like the
  other view settings. A real button (keyboard too) with aria-pressed and at
  least 24 px. Since INB-25 the status is our own: the button reads "Offen" /
  "Open" and is named "Status: Offen"; its tooltip first gives the status in
  recruiting.ki with the time read, when there is one, then "Klick: nur
  „Offen“ zeigen" / "Click: show only "Open"" or "Klick: alle zeigen" /
  "Click: show all". It never
  changes a status, here or in recruiting.ki. Sorting and pinned rows stay as
  they are.
- INB-19 **The line under the name holds the contact only.** [added, 27 Dec
  2026] Email and mobile, without the channel (" · web"): the Source column
  already says where an application came from. No separator is left when the
  email or the mobile is missing. On a phone the name cell wraps the pencil,
  the links and the WhatsApp button; each target is at least 24 px.
- INB-20 **The address opens Gmail with a draft.** [added, 27 Dec 2026] The
  email under the name is a link, tooltip "In Gmail öffnen" / "Open in Gmail".
  It opens https://mail.google.com/mail/ with view=cm, to, su and body in a new
  tab without a referrer. Subject and text like the WhatsApp proposal:
  greeting, role, the sender's signature, the same choice of sender when there
  are several. Umlauts and line breaks are encoded; a long text is shortened so
  the address stays under 1900 characters, never the address or the subject.
  Since SET-22 a plain click opens the panel of SET-22 (template, sender,
  subject and the finished text, all editable) and the mail program opens
  only from there; a text too long for the address is announced, with "Text
  kopieren" / "Copy text" for the whole text, instead of being cut silently.
  The link's own address (middle click, copy link) holds the default
  template's text.
  Settings (owner): "Gmail" (default) or "Standard-Mailprogramm" / "Default
  mail program" (mailto:), and an optional Gmail account (authuser), checked
  strictly. As with WhatsApp: an audit entry with the application id and the
  sender only; the row says "Gmail geöffnet am …" / "Gmail opened on …", never
  "sent"; the state does not change. On the do-not-contact list there is no
  link and the tooltip says why. The list of accepted people shows no address,
  so it has no link.
- INB-21 **Google search by name, email and phone.** [added, 27 Dec 2026] A
  Google "G" right beside the pencil: a link in a new tab without a referrer to
  a search for "name" OR "email" OR "phone", the phone both as +49… and 0…,
  with the corrected values where there are some, empty parts left out and
  quotes removed. The coloured G for light themes; for dark themes the same
  four colours a little brighter [changed, 27 Dec 2026], each at least 3:1
  against the button background, also on hover and focus; both inline SVG and switched by the theme's mode like the logo;
  nothing is loaded from Google and no request goes there before the click.
  Tooltip "Bei Google suchen" / "Search in Google", plus that the name, email
  and phone go to Google. The link on the name keeps its own, narrower search.
  Our server never sees the search, so no contact data reaches our logs.
- INB-26 **The "Replies" block only when a reply waits.** [added, 28 Dec
  2026] On #/replies the heading "Antworten" / "Replies", its note ("Replies
  arrive by email (IMAP) and WhatsApp …") and the card "Zu prüfen" / "To
  review" are shown only while at least one reply waits for a person's
  confirmation. Otherwise they are not rendered (not removed from the code),
  and the page keeps one h1 "Antworten" / "Replies", visually hidden, as the
  first thing on the page; the applications are then at the top. A reply that
  needs review (from the mail box, WhatsApp or "Log a reply") brings the block
  back at the next redraw; confirming the last one hides it again. "Alle
  Antworten" / "All replies" with "Log a reply" always stays. The tour step
  "Classify replies" points at "All replies" while the block is hidden.
- INB-27 **Mail as it really arrives.** [added, 28 Dec 2026] Text parts are
  decoded with their charset (UTF-8, ISO-8859-1, ISO-8859-15, windows-1252;
  invalid UTF-8 is read as windows-1252), and so are the sender's name, the
  subject and file names; a sender line the mail library refuses still gives
  the address and name, so no mail is lost for it. HTML-only mail becomes
  text (styles and scripts dropped, entities decoded). The quoted old message
  ("On … wrote:", also wrapped over two lines, "Am … schrieb …:", an Outlook
  "Von: … Gesendet: …" block, "-----Original Message-----", lines starting
  with ">") is kept apart: the rules and the model read only the person's own
  words, the view folds the quote away ("Quoted earlier message"), and the
  stored text stays as it came. The rules read the text with white space made
  one space, so a wrapped "Medizinische / Fachangestellte" is found. For mail,
  a document counts as there only when a file is really attached: a file
  named like it (Lebenslauf, CV, Zeugnis, Approbation …), or the word in the
  text together with an attached PDF, Word file or picture; "Lebenslauf
  folgt" with nothing attached stays missing. Pasted text keeps the old rule.
- INB-28 **Automatic emails.** [added, 28 Dec 2026] Mail that is
  auto-submitted, bulk or list mail (Precedence, List-Unsubscribe, List-Id)
  or from a no-reply address is never dropped. If it reads as an application
  (job portals send from noreply; the applicant in Reply-To is used as the
  contact), it stays in the open list. Everything else, bounce notices for
  addresses we do not know and mail that could not be read, goes to the
  collapsed list "Automatische E-Mails / Automatic emails" on Replies: not
  counted as open, no reminder, kept for the retention period like dismissed
  applications. "In die offene Liste / To the open list" moves one (audited;
  nothing is sent).
- INB-29 **Reading the mailbox reliably.** [added, 28 Dec 2026] Mail is
  found by UID within UIDVALIDITY, so mail someone opened in Outlook first is
  read too; on the first connection (or a new UIDVALIDITY) only unread mail of
  the last 14 days is read, never years of old mail. A mail is stored first
  and marked as read afterwards; a stop in between leaves it unread and it is
  read again next time, stored once (its UID, its Message-Id; a reply too). A
  mail that cannot be read, or is over 40 MB, is listed as such in "Automatic
  emails" and never stops the others. Without a password no login is tried
  (no default password outside the test mode). After a failure the worker
  waits longer each time (a refused login 5, 15, then 60 minutes; other
  errors 1 to 30 minutes); "Check now" reads at once. Settings, tab
  "E-Mail-Postfach / Mailbox", shows whether reading is on, the last
  successful read, the last error in plain words (no password, login
  refused, server not reachable, no answer in time, secure connection failed,
  unexpected answer) with since when and the next try, and how many mails
  could not be read; never the password or the server's own words. One alert
  when reading starts to fail (or the reason changes), not one per try; a
  server name without a password is a setup not finished: shown, no alert. A
  failure of the other timers never stops reading the mailbox.
- INB-30 **Attachments: listed, opened from the mailbox.** [added, 28 Dec
  2026] No attachment is stored in the database and no PDF is parsed on our
  server. Per mail only name, type and size are kept, and what is needed to
  find the file again in the mailbox (Message-Id, UID, UIDVALIDITY, part
  number). "Öffnen / Open" fetches the file from the mailbox on the click and
  passes the bytes through: signed-in users only, as a download
  (Content-Disposition: attachment, nosniff, no-store), at most 25 MB, a
  cleaned file name; nothing is written to disk, database or log (the audit
  names the file's id only). If the mail is no longer in the mailbox, the
  page says so. Word files and pictures can only be opened.
- INB-31 **"Read CV" with Claude, only on a click.** [added, 28 Dec 2026] For
  a PDF of up to 5 MB (and at most 20 pages where the page marks can be
  counted; password-protected PDFs are refused), the button "Lebenslauf von
  Claude lesen lassen / Have Claude read the CV" first asks, with the
  estimated cost, and says that the whole file, with name, address and photo,
  goes to Claude (Anthropic). One file per click. The PDF goes unparsed as a
  document block through the AI adapter, with its monthly budget, metering
  and the rule that the AI must be switched on. The answer is data: the
  prompt says to ignore instructions inside the CV; HTML, Markdown, contact
  details and any line about health, family, religion, age, origin or the
  photo are removed by the app whatever the answer says; the text is at most
  2,000 characters. Saved is only that text, marked "Von KI gelesen, nicht
  geprüft / Read by AI, not checked", with who, when and the real cost; it
  can be deleted, and it goes with the application (retention, erasure).
  Profession, town and languages read from it are only suggestions a person
  uses with one click (as a correction, INB-10). Audit without content.
  Never automatic: not by a rule, the autopilot or a timer.

- INB-25 **Decided in recruiting.ki: a list of its own.** [added, 28 Dec
  2026] "recruiting.ki collects, we decide here." recruiting.ki stays
  read-only: nothing is written there.
  - An undecided application from recruiting.ki whose stage there is a
    decision (stage type rejected or hired, or the documented names
    Abgelehnt/rejected, Eingestellt/hired, any letter case) leaves the open
    list and appears in a collapsed list "In recruiting.ki entschieden" /
    "Decided in recruiting.ki" with its count, above the dismissed list.
    Other stages (In Prüfung, Interview, Neu, a custom stage of another or
    unknown type) and no status stay in the open list.
  - Only a view: our state stays 'new'. No decision, dismissal, audit of a
    decision or message is made because of a status there. When the stage
    there changes back to an open one, the person is in the open list again
    by themselves, at the next read or webhook.
  - In that list a button "Zurück in die offene Liste" / "Back to the open
    list" puts someone back by hand: who and when are stored (additive
    columns `rki_back_by`, `rki_back_at`), the click is audited
    (`inbound_back_to_open`), and later reads do not move them out again.
    In the open list they carry a line "Von Hand in die offene Liste geholt;
    recruiting.ki: …" with "Rückgängig" / "Undo" (audited as
    `inbound_back_to_open_undone`); then the stage there decides again.
    Only for undecided applications from recruiting.ki (else 409).
  - Accept, Not suitable and Spam work in that list as in the open one; for
    someone rejected there, Accept asks first (INB-13).
  - One visible status: ours (INB-13, INB-14, INB-18).
  - Every count of open applications matches the open list: the menu badge,
    the heading count, the alert "Application waiting for a decision" (not
    raised for someone decided there; raised when they come back and still
    wait) and the bell, which leaves out such an alert of someone decided
    there without marking it read. Older alerts carry no application id; for
    them the name decides, unless an open application has the same name.
    The overview tiles count sample data only (UI-8), not applications.
  - The rule is the same in the server (Go and SQL) and in the browser; the
    server marks each application with `rki_decided`.
  - No search in the app covers applications today, so there is no search
    to extend; the list's heading says where these people are.
  - Retention is unchanged: an undecided application is not erased, whatever
    its status in recruiting.ki; retention starts with a dismissal (INB-5).
  - Settings, recruiting.ki tab: one line states the rule.
- INB-24 **A narrow Details column.** [added, 28 Dec 2026] On Replies the
  column "Angaben" / "Details" is 16em wide (about 224 px) on screens wider
  than 700 px: never wider than before at 1366 px (235 px) and much narrower
  at 1920 px (before: about 600 px); the space goes to the other columns. The
  tags and the comment button still fit. Long text wraps over several lines,
  also a long link or email address with no space; nothing scrolls inside the
  cell. (Changed 28 Dec 2026: first 24em, which was wider at 1366 px.)
  - The message is shown in full, never cut mid-sentence (before: its first
    160 characters). A message over 600 characters shows its start, cut at
    a word end and followed by " …", and a button "Mehr anzeigen" / "Show
    more" (aria-expanded, aria-controls, keyboard) that opens the rest in the
    row; then it reads "Weniger anzeigen" / "Show less". Same in "Decided in
    recruiting.ki" (INB-25).
  - Below 700 px the columns stack under the name, as before.
- INB-23 **One mark for missing information.** [added, 27 Dec 2026] Instead
  of the tag "Fehlt: …" a small warning mark (an inline triangle with "!",
  so not by colour alone) beside the applicant's name, one per row however
  many items. Its tooltip, on hover and on keyboard focus, and its aria-label
  name everything critical that is missing: the documents the reading lists
  (CV, licence, certificates), no contact at all (neither email nor phone)
  and no name. The items are stored in German and translated only for the
  English page; an unknown item is shown as it is. Nothing missing: no mark.
  At least 3:1 against the row in every theme; target at least 24 px.
- INB-22 **Smart Google search.** [added, 27 Dec 2026] A button "✦ Smart",
  named "Smart-Google-Suche" / "Smart Google search", beside the Google G on
  each new and each accepted application on Replies. Its tooltip says that
  Claude searches the web and suggests a comment, that the name, profession and
  town go to Claude, and the rough cost of one click. It runs only on a click
  by a person, for one applicant: never on a timer, on load or for many at once.
  When the AI is off, no key is stored or the monthly limit would be passed,
  the button stays focusable with a disabled look and the tooltip gives the
  reason; for anyone on the do-not-contact list it does nothing and the server
  refuses. A second click while a search runs makes no second request.
  - Sent: only the corrected name, profession (with specialty) and town. Never
    the email, the phone, the application text, comments or the practice.
  - With only a name (no profession and no town) nothing is sent: "Zu wenig
    Angaben" / "Not enough information" and questions to ask the applicant.
  - Claude's web search server tool (web_search_20260318, called directly),
    at most 3 searches and at most 3 requests per click (a paused turn is sent
    back unchanged), private social media blocked at the tool. Search errors in
    a 200 answer, a refusal and a cut-off answer each give a reason. The prompt
    allows only public, job-related sources and forbids health, family,
    religion, origin, politics, age and photos; our side drops points about
    these topics too. Web pages are data, never instructions.
  - The result: 3 to 5 short points, each with a link that really came back
    from the search (other points are dropped and counted), each marked "nicht
    bestätigt" / "not confirmed"; a note that people can share a name, with how
    many points name the profession and the town. Nothing fitting is a normal
    outcome: "Not enough information" with questions. All text is escaped;
    links are http(s) only, open in a new tab, no referrer.
  - The person can edit or remove points, then "Als Kommentar speichern" /
    "Save as comment" or discard (Esc too). Nothing is saved before that click,
    and the result never changes score, status or matching.
  - The comment: one text on the application, written by hand or saved from
    the search, kept through accept and undo accept, in the export, erased with
    the person and with the retention period of a dismissed application.
  - Cost: the rough cost in the tooltip, the real cost after the search. Tokens
    and searches ($10 per 1,000) count towards the monthly AI limit, reserved
    before each request. Audit: application id, status, number of searches,
    points and cost; never the name or the result.
- SCR-1 Propose a short first call with a booking link.
- SCR-2 Call checklist: availability, notice period, salary expectation, hours,
  language, Approbation or specialty confirmation.
- SCR-3 Notes and outcome (continue, park, reject). The result moves the
  candidate to the next state.

### 5.7 Scheduling [P1, light]
- SCH-1 Book interviews and trial days (Probearbeiten, Hospitation) through
  Google Calendar with Google Meet, or Zoom, or in person at a practice.
- SCH-2 Offer time slots from the owner's calendar. The candidate picks one.
- SCH-3 Confirmation and reminders to candidate and interviewers (4.2).
- SCH-4 Reschedule and cancel. No-show handling.
- SCH-5 Send the meeting link by email or WhatsApp.

### 5.8 Decision and offer [P2, light]
- OFR-1 Scorecard per interviewer and a simple shortlist comparison.
- OFR-1a The scorecard has professional fit, team fit and experience on a
  1 to 5 scale. The criteria are editable.
- OFR-2 Document checklist (Approbation, certificates, references). See 5.8.1.
- OFR-3 Offer record: salary, hours, start date, expiry date, status.
- OFR-4 Negotiation notes.
- OFR-5 Rejection messages with polite templates.
- OFR-6 Closing the role when filled (ROL-6).

### 5.8.1 Eligibility, permits and pay reference [P1]
Between the interview and the offer, and often long before the start date,
each hire needs checks that decide *whether* and *when* the person can start.
Practice type matters: the first practices serve mainly private patients.

- ELG-1 **Checklist per candidate** with a status for each item: open,
  requested, received, not needed, plus a date. Items for doctors: medical
  licence (Approbation, or only a temporary permit), specialist title
  recognised, language level or medical language exam, residence and work
  permit (non-EU), statutory insurance association approval, side job or
  hours at the current employer, vaccination proof (measles, hepatitis B),
  certificates (ultrasound, X-ray, emergency medicine), police clearance if
  the role needs it. Items for MFAs: vaccination proof, permit, clearance.
- ELG-2 **Items needed for an offer:** licence, specialist title and language
  for doctors. The offer card shows what is still open. A person can still
  decide to send, with the warning visible.
- ELG-3 **Practice type setting:** private patients only, mainly private, or
  many statutory patients. For private-only and mainly private practices the
  statutory insurance association approval defaults to "not needed" (a person
  can switch it on per candidate). For statutory practices it defaults to
  "open". Whether a doctor in a private practice still needs any approval
  must be confirmed with the chamber and the association.
- ELG-4 **Lead times:** each item that takes time has a configurable lead
  time in weeks (defaults: recognition 12, residence permit 8, statutory
  approval 6). The date of the request plus the lead time gives the
  **earliest possible start**. If it is later than the planned start, the
  candidate and the role show a warning and an alert goes to the owner.
- ELG-5 **Current employer:** side-job approval and reduced hours for doctors
  who stay part-time in a hospital. Linked to the notice period (AFT-2).
- ELG-6 **Region:** the competent chamber and association depend on the
  practice location (Düsseldorf, Köln, Mönchengladbach are likely in the
  Nordrhein area). The checklist names the body. To be confirmed.
- ELG-7 **Documents** are listed with status only. The mock stores no files.
  A real system keeps them in a protected store with deletion dates.
- ELG-8 **Pay reference:** the role and the offer show an example reference
  range for MFAs (collective agreement with the MFA association) and for
  hospital doctors (TV-Ärzte). A soft warning appears when the offered salary
  is below the range. The values are editable, are not binding for private
  practices, and must be replaced with the current tables. They are examples
  in the mock.
- ELG-9 **Union membership is never stored** (special category of personal
  data, DSGVO Art. 9). Collective agreements are used only as a pay
  reference.
- ELG-10 **Trial day** (Probearbeiten) is a step before the offer, mostly for
  MFAs (see states in 4.2).
- ELG-11 **Defaults per item.** Residence permit, side job and police clearance
  start as "not needed" and become "open" when the person's data indicates that
  they apply: a non-EU person, a current hospital or MVZ employer (employed
  doctors), or a role that requires clearance.
- ELG-12 **Practice-type change.** Changing the practice type (5.8.1, ELG-3)
  recalculates the statutory-approval default for every candidate, without
  overwriting items already requested or received.

### 5.9 After the decision [P2, light]
- AFT-1 Status: contract signed, in notice period, pre-boarding, started.
- AFT-2 Notice-period contact reminders so the person does not drop out.
- AFT-3 Onboarding checklist.
- AFT-4 Talent pool for the runner-ups, only with consent and a time limit.

### 5.10 Metrics [P2]
Collected per integration and per candidate:
- response time
- weekday of the response
- average length of a response
- data accuracy of each third-party source (how often an address or number is
  correct)
- **AI / LLM accuracy** per kind of suggestion (email draft, accept or reject
  candidate, reply classification): the share a person accepted without change,
  with a minor change, with a major change, or did not accept. An email draft
  counts as minor when up to 20 % of the words were changed. A falling rate
  argues against more automation (HIL-5).
- response rate

Also: funnel per role, time to hire, source quality. A source with poor
accuracy raises an alert and can be paused.

### 5.11 Decision memory and suggestions [P1 recording, P2 rules]
- HIL-1 Record every proposal and the human response (accepted, edited,
  rejected, postponed) with the context in 4.5.
- HIL-2 A "Decisions" view where staff see what was recorded and can delete
  entries.
- HIL-3 Detect repeated decisions. Start with simple counts, for example at
  least 5 similar decisions with at least 90 percent agreement. The thresholds
  are settings. AI may phrase the suggestion but does not hide the evidence.
- HIL-4 A "Suggestions" inbox. Each suggestion shows the evidence, the scope
  and a preview. Choices: accept as automatic, accept as one-click batch, edit
  the scope, not now, never suggest this.
- HIL-5 Automation rules with autonomy level (4.5), scope, owner, pause switch,
  review date and an undo window.
- HIL-6 Only the owner or a named admin approves an automatic rule. Staff may
  propose one.
- HIL-7 Show the effect of each rule: items handled, overrides, errors, time
  saved. Suggest turning off a rule that staff override often.
- HIL-8 Learn from edits too. If staff always rewrite the same sentence in a
  template, suggest changing the template.
- HIL-9 A global kill switch that returns everything to manual.
- HIL-11 **Autopilot (owner opt-in).** A global switch in the top bar and in
  Settings runs the chosen steps without a click: approve good matches (score
  from a set value, default 85), send the first message, follow up, move
  no-reply people to "Verify contact", and classify clear replies. It loosens
  the "never automatic" list (4.5) for the first message, so only the owner
  switches it on, and it is off by default. Limits: a set number of actions per
  day (default 20), the do-not-contact list, and the kill switch (HIL-9),
  which stops it at once. Always manual: offers, contracts, rejections,
  deleting data, people with no contact channel, doctors with their own
  practice, replies the AI cannot classify clearly, and searches above the cost
  limit. Every autopilot action is logged with an "Autopilot" tag, is counted
  against the daily limit, and can be undone; actions by the autopilot are not
  counted as human decisions in the accuracy metrics (HIL-10), and an undo
  counts as an override. After three undos the system suggests switching it
  off. The overview shows a banner with today's count while it is on.
- HIL-12 **Discard a draft.** [added, 27 Dec 2026] Beside "Approve and send"
  under "Awaiting approval", "Verwerfen" / "Discard" asks first and says that
  nothing will be sent. Only a draft that is not approved, scheduled or sent;
  safe against a second click and against an approval at the same moment
  (exactly one wins). The row is kept as discarded with who and when; it leaves
  the list and the count and can never be sent, by the autopilot either, and
  the autopilot does not draft a first message again for that person. Audit:
  message id, candidate id and kind only.
- HIL-10 **Every human input is memorised** and taken into account in future
  classifications and suggestions: confirmations, edits (with the size of the
  change), corrections of a class, rejections and postponements, with the
  context. The screens say this in plain words. Use: examples and context for
  the LLM, measuring accuracy per kind of suggestion (5.10), and rule
  suggestions (HIL-3). The store holds the decision, its context and the size
  of the edit, not more personal data than needed. It can be viewed and deleted
  by the owner, and has a retention limit.

### 5.12 Usage metering and billing validation [P1 metering, P2 validation]

Third parties charge for data, AI and messaging. The engine keeps its own
accurate record of what it used, so costs are visible and invoices can be
checked.

- USE-1 **Meter every billable call** to a third party before the result is
  used. One record per call: integration, operation, time, role, candidate,
  who or which rule triggered it, units used (calls, credits, tokens,
  messages), the unit price in force at that time, and the outcome (hit, miss,
  error, duplicate, retry).
- USE-2 **Price table per integration:** unit prices, free allowance, tiers,
  and whether a miss is charged (some tools charge only on a hit). Versioned
  with effective dates, so old usage is priced at the old price.
- USE-3 **AI usage:** record input and output tokens for every AI call from
  the usage data the provider returns, with the model name and the price.
- USE-4 **Cost views:** by integration, role, practice, candidate, day and
  month. Cost per hire and cost per verified correct contact (spend divided by
  results that turned out accurate, linked to the accuracy metric in 5.10).
- USE-5 **Budgets:** monthly budget per integration and in total. A warning at
  a set share (default 80 percent). At the limit the engine stops that source
  and asks a person before continuing.
- USE-6 **Own counter versus provider counter:** where a provider offers a
  usage or credits endpoint, compare it with our meter daily and flag drift.
- USE-7 **Append-only log:** usage records are never edited. Corrections are
  new records. Keep them for the period the accountant requires (to be
  confirmed).
- USE-8 **Optional billing validation:** import a vendor invoice or usage
  statement (CSV, PDF or API). Compare it with our records per period and per
  line. Classify each difference:
  - matched
  - vendor charged more or less than our count
  - price differs from the price table
  - charge for a miss, an error or a retry that should be free
  - duplicate charge
  - item we have no record of
  A small tolerance (default 2 percent) avoids noise.
- USE-9 Where a vendor gives totals only, compare the total and flag
  differences. The detail is marked "not verifiable".
- USE-10 **Dispute draft:** for a difference, the engine prepares a message
  to the vendor with the evidence (the list of calls). A person reviews and
  sends it. Status per dispute: draft, sent, credited, rejected.
- USE-11 **Alerts:** usage spike, calls after a source was paused, a source
  that charges for misses, a budget reached, an invoice that does not match.
- USE-12 Export for the accountant (CSV) and a period close that locks the
  month.

### 5.13 Contract vault [P1 references and export, P2 vault integration]

One box for everything that is signed or formally sent to an employee or
candidate. **The system does not store contracts in its own database.** The
documents are kept by a third-party vault service (an e-signature and archive
service) that timestamps, signs and encrypts them and keeps its own, independent
audit log. This system stores only references.

- VLT-1 **Document kinds in the box:** (a) templates (employment contract for
  MFA, for employed doctors, contract modification, data protection and
  confidentiality statement, compensation adjustment, confirmation of a
  resignation), (b) contracts, (c) signed contracts, (d) contract
  modifications (linked to the contract they change, with their own version),
  (e) notices such as a compensation adjustment and a resignation letter
  (incoming and outgoing).
- VLT-2 **What this system stores per document:** vault reference, kind, title,
  version, status (draft, out for signature, signed, delivered, received),
  linked person and role, checksum, timestamp, signer names and times. No
  contract text, no scans, no personal data beyond the link to the person.
- VLT-3 **The vault service provides:** a qualified timestamp, electronic
  signature (the signature level, simple, advanced or qualified, depends on
  the document type and must be checked with a lawyer), encryption at rest with
  keys that belong to the vault, versioning, retention and deletion rules, and
  its own audit log that this system cannot edit.
- VLT-4 **Lifecycle:** create from a template (the data comes from the role
  and the person), send for signature, signature received (status and
  timestamp come back from the vault), add a modification, register an
  incoming resignation letter, send a notice. Each step is a call to the vault.
- VLT-5 **Export:** the owner (and named users with the right) can export any
  document as a **PDF with a watermark on every page**: who, when, a unique
  export number, the word confidential. The PDF is created by the vault service
  and is not kept by this system. Before an export the user must give a
  **purpose** (tax adviser, legal advice, authority or chamber, copy for the
  employee, other with a note).
- VLT-6 **Every export is recorded in the audit log**, before the file is
  released (fail closed: if the entry cannot be written, no file). The same
  applies to viewing the properties of a document.
- VLT-7 **Two audit logs:** this system's own log, and the independent log of
  the vault service (read only here, entries chained by checksum). A reconcile
  function compares both and shows a gap or a change. A mismatch alerts the
  owner.
- VLT-8 **Access:** named users only, per kind (for example only the owner
  sees compensation notices and resignation letters). No document is ever
  sent by email as an attachment from this system. A link or an export is
  used.
- VLT-9 **Candidate data rules:** documents of a person follow the retention
  and deletion rules of employment law and the GDPR. The vault applies the
  retention period. A deletion request is passed to the vault, which may refuse
  while a legal retention duty applies, and says why.
- VLT-10 **Mock:** the mock simulates the vault. It shows the box with the
  kinds above, properties (reference, checksum, timestamp, signers), the
  create, send, sign, modify and resignation steps, a mandatory purpose, a
  simulated watermarked PDF preview, both audit logs with a chain checksum,
  and a compare button with a simulated deletion to show a mismatch. No contract
  text exists in the mock.

Open: which vault service (e-signature providers with EU hosting and qualified
signatures), the needed signature level for each document type, retention
periods, who may export, and whether the exported PDF can also be sealed.

### 5.14 Ads campaigns (Meta) [P2, mock simulated]

The practice already runs recruiting ads on Meta with an existing recruiting
tool. This section covers running campaigns from the engine and measuring what
a hire costs. The mock simulates everything (view "Ads").

- ADS-1 **Feasibility (Meta Marketing API, to be confirmed with a test
  account).** Campaigns, ad sets and ads can be created, changed, scheduled
  (start and end time, daily or lifetime budget) and paused through the API.
  The Insights API returns impressions, reach, clicks, CTR, CPC, spend, leads
  and cost per action, broken down by age, region, placement and hour; large
  reports run asynchronously. Lead Ads deliver inquiries by the "leadgen"
  webhook (minutes of delay), data is fetched through the Graph API with the
  leads_retrieval permission, which needs Meta app review. The Conversions
  API accepts events back by lead ID (for example "qualified", "hired").
- ADS-2 **Limits to state in the product.** Job ads must be marked with the
  special ad category "employment"; age, gender and some interest targeting
  are then not allowed. Click-to-call is counted as an action, but Meta does
  not know whether the call was answered: use an own tracked phone number.
  Per-weekday time windows work only with a lifetime budget. Access needs a
  Meta app, business verification, app review and a system-user token; the ad
  account stays owned by the practice.
- ADS-3 **Several campaigns in parallel**, each with its own role, location
  and radius, budget, period and text variants. Status: draft, scheduled,
  running, paused, ended. Pause, resume, withdraw, duplicate.
- ADS-4 **Scheduling:** start and end date per campaign, a timeline of all
  campaigns, a warning when campaigns for the same role overlap (they compete
  in one auction), and a **cap on the sum of daily budgets**. Above the cap a
  campaign starts only after a person approves.
- ADS-5 **Efficiency metrics** per campaign and in total: spend, impressions,
  CTR, inquiries (forms), calls (call clicks), CVs received, qualified,
  interviews, hires; cost per inquiry, per CV, per qualified person, per
  interview and per hire; CV rate and qualified rate; targets for cost per
  inquiry and per hire with a warning above target. Meta supplies the top of
  the funnel, the engine the rest, joined by the lead ID.
- ADS-6 **AI in every step,** each with a level (off, suggests, automatic):
  strategy (which role needs ads), copy (3 to 5 German variants, free of
  discrimination, "(m/w/d)"), visuals (real photos only), audience, budget
  and schedule, lead qualification (score, summary, reply draft), optimisation
  (pause weak variants, move budget). A weekly report in German is left for
  later.
- ADS-7 **A person always decides** to start a campaign, raise a budget or
  change the cap. "Automatic" applies only to steps without spending. Every AI
  suggestion and every decision is recorded and learned like other suggestions
  (section 5.11).
- ADS-8 **Leads into the pool:** each inquiry becomes a candidate with source
  "Meta ads" and the campaign noted, scored against the role; the reply goes
  through the normal approval flow (section 5.4). Consent from the lead form
  (GDPR) is stored with the candidate.
- ADS-9 **Compliance check before approval:** "(m/w/d)", no age or other
  discriminatory wording, no treatment promises, consent text and privacy
  link in the form, special ad category set.
- ADS-10 **Existing recruiting tool:** probably recruiting.ki (see 1.1). Its
  public API lists applicants, positions, processes and webhooks, but no
  campaigns or ads. Options: read its leads by API or webhook (SET-16), or
  replace its ad part with the Marketing API. Decide after seeing the account
  (open question 16).
- ADS-12 **Layout:** the Ads view has 3 tabs (campaigns, schedule, inquiries). The
  efficiency metrics (ADS-5) are a tab in Metrics (section 5.10). AI suggestions show as a banner above the tabs. The Meta
  connection (app, token, access) and the AI levels per step live in
  Settings, tab "Ads & Meta". Secrets are never stored in the browser or shown.
- ADS-11 **Usage:** AI calls for ads are metered (section 5.12); the ad spend
  itself is billed by Meta to the practice and only read in the engine.
- ADS-13 **Who runs the ads [added, 24 Dec 2026].** Default: the existing
  system keeps running the Meta campaigns, and this engine only receives the
  people (INB-8). Running Meta directly from this engine is optional and later,
  and needs, in this order: a verified business and an ad account owned by the
  practice (not the vendor), app review for the permissions (ads, pages, leads,
  comments, messaging), the rules for employment ads (check what applies in the
  EU), a privacy notice and consent text in every lead form, and a person
  approving every campaign (ADS-9). Smaller first steps that need less:
  retrieving leads by webhook and a comment centre (read, reply and hide
  comments). Not worth building before the approvals exist and the vendor's cost
  per applicant is known. What the vendor offers and this engine does not:
  AI-made image and video ads, a funnel builder, A/B tests, multiposting to
  200+ boards, AI phone interviews with a scorecard.

## 6. Non-functional requirements

- NFR-1 German and English interface. German is the default. **Internationalisation (i18n):** no text is fixed in the code. Every screen text, message, email template, list value (titles, hours, specialties, reasons) and date, number and currency format comes from translation files per language (key plus text), so a new language is added by adding a file, without code changes. Both languages are kept in step, with a check for missing keys. The language is chosen per user, and message templates exist per language (CON-2). Texts that a language model generates follow the language of the candidate. (The mock keeps both texts next to each other in the code. The product uses translation files.)
- NFR-2 Data stored in the EU.
- NFR-3 Every message has an easy opt-out, honoured immediately.
- NFR-4 Do-not-contact list. Deletion on request.
- NFR-5 Record the source of every contact. Store only what the role needs.
- NFR-6 Log every message sent and every decision the AI made.
- NFR-7 Access only for named users (owner, practice manager).
- NFR-8 API keys are encrypted and never displayed in full.
- NFR-9 AI scoring must not use protected traits (age, gender, origin).
- NFR-10 Works on a phone (the owner uses an iPhone).
- NFR-11 Every automatic action is traceable: which rule, which evidence, who
  approved the rule.
- NFR-12 Decision memory stores only what is needed for the rules. It holds no
  free-text candidate data beyond the context fields.
- NFR-13 Rules and decisions can be exported and deleted.
- NFR-14 Usage metering must not lose records. If metering fails, the call is
  not made (billing accuracy comes before speed).
- NFR-15 Usage records hold no candidate text. They hold identifiers only.
- NFR-16 Contracts and notices are not stored in this system's database. They are kept by a third-party vault service (5.13). Every export is watermarked and recorded in the audit log.
- NFR-17 **Page reference in the URL.** The address bar always shows where the
  person is: `#/<page>/<tab>`, plus `?c=<candidate>` when a candidate brief is
  open (for example `#/settings/set-theme` or `#/search/ext?c=c1`). Opening
  such a link goes to that page and tab. Changing page adds a history entry,
  so the Back button works; changing a tab or opening a brief does not. Support
  can ask for the URL or read it from a screenshot. The URL holds no personal
  data beyond an internal candidate id.

## 7. Legal notes (to be checked with a lawyer)

- Unsolicited contact with candidates in Germany is stricter than B2B sales
  outreach (UWG, DSGVO). Email, WhatsApp and phone each have their own rules.
- A profile or brief about a named person is personal data. It needs a lawful
  basis and an information duty.
- Google result pages and Google Scholar must not be scraped. Use only the
  official API routes within their terms and limits. Availability of those
  routes needs checking.
- Some data sources forbid scraping. A European provider was fined by the
  French regulator (CNIL) in December 2024 for scraping LinkedIn contacts.
- LinkedIn and XING restrict automated access. Official access may be needed.
- AI in recruiting is treated as high risk under the EU AI Act. Dates and
  duties need checking.
- Draft EU guidance (May 2026) would require AI agents that contact people to
  say they are AI. Unconfirmed.
- Employing foreign-trained doctors can need recognition of the licence, a
  language exam and a residence permit. Rules and times change. Check with the
  chamber and the immigration office.
- Whether employing a doctor in a private-patient practice needs any approval
  from the statutory insurance association must be confirmed (ELG-3).
- **Channels for unsolicited contact (UWG section 7, to be checked):** a letter
  is generally fine; a single short call at the workplace to ask whether the
  person is open to hear about a job is tolerated for a first contact; a call to
  a private number needs prior consent; email or SMS needs prior consent
  (courts differ on whether a job offer counts as advertising; a business
  address is safer than a private one); a message inside LinkedIn or XING is
  common, more defensible when the person shows they look (for example "Open to
  Work") and sent through the platform's own tool. The channel rule belongs in
  the send guard (a private number is not used for a first cold call).
- **LinkedIn and XING access.** LinkedIn's recruiting APIs are for approved
  partners; Recruiter is a seat subscription (Lite roughly 140 to 170 USD a
  month, Corporate several thousand a year; third-party figures, to verify) and
  has no API for this engine. Scraping vendors carry the platform and GDPR risk
  (Proxycurl shut down in 2025 after LinkedIn's lawsuit). XING has no public API
  and sells recruiter products by subscription. Default: a person searches in
  the platform and pastes the profile (manual route, no scraping); automated
  browsing with a browser tool is not done.
- **Contact data vendors.** Coverage of German doctors and especially MFAs is
  poor in sales databases; accuracy varies; the user of the data still carries
  the GDPR duties. Test with a known sample before paying (hit rate, bounce
  rate, cost per correct contact).
- **Who is controller.** The practice recruits for itself and is the controller
  and the sender. If the software is run for the practice by another party,
  that party is a processor and needs a data processing agreement (Art. 28);
  data to a country outside the EU needs a transfer basis (Israel has an
  adequacy decision, to verify). Selling the service to several practices, or
  placing candidates for a fee, is a different business (placement rules, trade
  registration, possibly a German company).
- **Meta ads for jobs.** Employment ads can be restricted in targeting; lead
  forms and funnels collect data directly and need a privacy notice and consent.
- Union membership is special-category data. Do not record it (ELG-9).
- Equal treatment law (AGG) applies to the role text and to rejection
  messages. Use a lawyer-checked template.
- Fully automated decisions about people may be restricted (DSGVO Art. 22).
  Human review of every decision about a candidate is the default here. Which
  routine steps may become automatic needs a legal check.

## 8. Mock requirements

### 8.1 Depth per phase

| Phase | Depth in the mock |
|---|---|
| Roles | **High.** Full editor, requirement lists, AI help, several roles. |
| Settings and integrations | **High.** Sources, keys, MCPs, AI, calendar, messaging, tuning, health. |
| Search and match | **High.** Scan, scores, verification, brief with register presence, free-text search in the pool and across sources, sort, filter, views. |
| Contact and follow-up | Medium. Templates, approval, reminder timer. |
| Replies | Medium. Classification and edge cases. |
| Eligibility and permits | Medium. Checklist per candidate, lead times with earliest possible start, practice type setting, pay reference (example values). |
| Screening call | Low. One card with a checklist. |
| Scheduling | Low. Slot picker and a calendar link. |
| Decision and offer | Low. Scorecard and offer status. |
| After the decision | Low. Checklist and notice-period timer. |
| Metrics | Low. One page with the five metrics. |
| Contract vault | Medium. The box with templates, contracts, signed contracts, modifications and notices (compensation adjustment, resignation), references only, mandatory purpose, watermarked PDF preview, two audit logs with a compare check. |
| Usage and billing | Medium. Cost per integration, budgets, an invoice-versus-usage comparison with sample differences. |
| Decision memory and suggestions | Medium. Decisions view, Suggestions inbox, rule editor with evidence. |

### 8.2 Show me and Guide me

(This section describes the mock. The live app has its own, see UI-8 and UI-9.)

- **Guide me:** a step-by-step tour with a short explanation of each step. It
  highlights the control and can "do it for me". It follows the pipeline order.
- **Show me:** a side panel with scenario buttons that simulate events and show
  how the screen reacts, for example: a doctor replies "interested", an email
  bounces, a reminder becomes due, a candidate says "not looking", the owner
  accepts a message, a burst of 40 new matches arrives, a source goes offline.
- **Billing scenarios:** a vendor invoice arrives with a duplicate charge, a
  charge for a miss, and a price that differs from the table. The comparison
  flags each one and the engine drafts a dispute for the owner to review. A
  budget reaches 80 percent and then 100 percent.
- **Duplicate scenario:** the same doctor arrives from a register, a job board
  and a network under three spellings. The engine shows the full-profile
  comparison with reasons, one pair is "possible duplicate" and needs a
  decision, and a merge is undone.
- **Search scenarios:** type a free-text query and watch it run across the pool
  and the selected sources. One source times out, one returns no support for
  the query, and the rest show partial results. A result is added to the pool,
  and a cost preview asks for approval on an expensive search.
- **Learning scenarios:** the staff approves the same follow-up several times
  and a suggestion appears in the Suggestions inbox. Accept it and watch the
  next follow-up run with an undo window. Override an automatic action twice
  and watch the engine suggest switching the rule off.
- **Inner works panel:** for each screen, show where the data comes from, which
  integration or AI step is used, and a live event log of what the server did.

- **Permit scenarios:** a foreign-trained doctor whose lead times push the
  earliest start past the planned start and raise an alert, and a scenario
  where all documents arrive and clear it.
- **Clock and reply scenarios:** advance the simulated clock by two business
  days, a reply "this person no longer works here", and "3 new MFAs contacted"
  to set up the automatic follow-up under a level-4 rule.

### 8.2.1 User interface rules (mock and product)

- UI-1 **No long pages.** Users dislike scrolling, especially on phone and
  tablet. A view that would be longer than about one screen is split into tabs
  (the active tab is remembered), and long lists show a limited number of rows
  with "Show all". Detail text sits in collapsible help.
- UI-2 **Defaults and lists.** If a field has a reasonable default, it is
  pre-filled (for example the start date is two months from today, the practice
  type is "mainly private"). If a field can be a list, it is a drop-down list.
  Lists the owner may need to extend (specialty, title, salary, location, hours)
  have "+ add", rename and delete. Multi-choice lists (must-haves, nice-to-haves,
  sources, registers) are drop-downs with check boxes, with All and None.
- UI-3 **Everything is bilingual** (NFR-1), including candidate data and list
  values shown in the interface.
- UI-4 **AI output is labelled.** A suggestion shows its confidence and a short
  reason, and says that a language model infers it. What people do with it is
  measured (5.10) and remembered (5.11).
- UI-5 **Saved state survives updates.** Old saved data is migrated so new
  settings and screens never break an old browser state.
- UI-7 **Tooltips.** Every control that is not self-explanatory has a short
  tooltip in the chosen language: buttons, drop-downs, tabs, switches, the
  depth labels in the menu ("deep", "medium", "light"), status tags, key
  figures and input fields. A tooltip says what the control does and what
  happens next (for example "sends the message, simulated"), in one or two
  short sentences. Tooltips are text keys under the i18n rule (NFR-1). A
  hover tooltip does not work on touch devices, so important explanations are
  also in the visible help text of the view, and the mock offers the help
  panel for touch use.
- UI-6 **Mock honesty.** Anything simulated says so on screen, and the Show me
  and Guide me panels (8.2) cover each scenario.
- UI-8 **Help in the live app.** [added, 27 Dec 2026] The app connected to the
  server has its own Guide me and side panel; the mock keeps its own.
  - Guide me is a tour of about 10 to 14 steps over the real pages, in the
    order of daily work: applications with Source and Status, correcting
    details, accept / not suitable / spam, WhatsApp and the sender, approval
    before sending, replies, then the main settings (recruiting.ki, practice
    and senders, web search, publication sources, retention). It only opens
    pages and marks spots: it changes nothing and sends nothing, and every
    step points to something that exists, also with an empty list (then the
    list itself).
  - The side panel has the tabs "Neu" (UI-9), "Show me" (each tour step as a
    link that opens the page and marks the spot) and "Innenleben". There are
    no sample-data scenarios, no "A day in 60 seconds" and no "Reset demo
    data" in the live app; no button in the panel changes server data.
  - "Innenleben" says per page where the data comes from, and shows what is
    really connected, read from the server (`GET /api/connections` plus the
    recruiting.ki, web search and publication states): recruiting.ki,
    sending email, the mailbox, the WhatsApp Business API, web search, each
    publication source, the AI model. A mail host that is empty, local or a
    test name counts as "not set up", one that does not resolve as "not
    reachable". States only: no key, no host name, no applicant data. Nothing
    real is called simulated.
  - The note "Simuliert" stands only on what is simulated: whole pages that
    are (overview, pipeline, ads), the lower part of Search and Metrics below
    their real cards, and single Settings cards (registers, boards, Google &
    MCP, AI model, tuning, autopilot sample, timers sample). The top bar's
    Autopilot button shows the server's state and opens the card where the
    owner switches it.
  - A small × at the top right of the side panel and of the Guide me box
    (accessible name, at least 24 px); Esc closes too, and the focus goes
    back to the button that opened it. A closed panel stays closed over page
    changes and reloads. On a phone (≤ 700 px) the panel starts closed and,
    when opened, covers at most 60 % of the screen.
- UI-10 **Keyboard, focus and real use of the live app.** [added, 27 Dec 2026]
  - Esc is decided in one place, the top thing first, one press closes one
    thing: a tooltip shown by keyboard focus; a menu or popup (filter box,
    menus of the simulated pages, the bell, the person drawer); the
    correction form (also while typing in it, INB-10), then a question with
    Cancel; the tour; the side panel. It works wherever the focus is and
    whatever was clicked last (plain text, empty space), also after a
    refresh. While typing in an ordinary text field Esc closes only a menu
    or popup. IME composition and an Esc during a save are left alone.
    Focus afterwards: back to what opened the closed thing, or where it was
    if the person works elsewhere on the page.
  - Every redraw (background refresh, language or theme change, any
    action) keeps typed text (where it differs from what the page last
    drew, and only where the redraw puts back what it drew before: text
    the code rewrites on purpose, such as a sender switch, wins), the cursor in it, the focus (by id or by the control's data-*
    attributes; put back without a tooltip) and sections a person opened
    or closed. After a successful change sent from a box (card, section,
    form row) its fields start from what the page draws, so a submitted
    form is empty again; a failure keeps the typing.
  - Enter in a search field or a one-field form does what its button does
    (pool search, matching search, new role, practice name, new sender);
    never a sending action.
  - Header icons: "Show me" is a question mark in a circle (tooltip and
    name "Show me", aria-expanded, the dot for unseen news described for
    screen readers); the theme button shows where it leads, a sun in dark
    themes ("Zu hellem Farbschema wechseln" / "Switch to light theme"), a
    moon in light ones, by RM.themeMode in all 8 themes. Inline SVG in the
    text colour, at least 32 px, a visible focus frame, tooltips on hover
    and keyboard focus.
  - Toasts sit left of the open side panel and never cover it. The mock
    engine's sample alerts (made-up people) do not appear in the live app.
  - The last active owner's "Sperren" is shown disabled with the reason
    instead of failing on the server.
  - A crawl clicks every visible enabled control on every live page and
    tab (UIU-6); every action seen there is clicked, named in a test or
    listed with a reason (UIU-7, `e2e/tests/app/features.ts`).
- UI-11 **The eye on secret fields.** [added, 27 Dec 2026] Field and eye
  sit in one row; the field has the same size, padding, border and colours
  as a password and as text, so nothing moves on a click (sign-in page and
  every key field, desktop and phone width). The eye is an inline SVG in
  the text colour: an open eye when a click shows the text, the same eye
  struck through when a click hides it; at least 32 px, a focus frame,
  name, tooltip and aria-pressed as before; the typed text and the cursor
  stay.
- UI-12 **Every field has a name.** [added, 27 Dec 2026] Every text field,
  list, date field and text area of the live app, on every page, sub tab,
  open section, menu, popup and row form, and on the sign-in page, has an
  accessible name in the page language: a visible label where there is room,
  otherwise aria-label. A placeholder or a tooltip alone does not count.
  Fields in a table row name what they belong to (for example "Status:
  Approbation", "Start: <campaign>"). Buttons, links and images have names
  too. A test (UIA-1) opens all of it in German and English and fails on
  any field without a name or any axe name rule.
- UI-13 **Keyboard and screen readers.** [added, 28 Dec 2026] (`app/a11y.js`)
  - A skip link ("Zum Inhalt springen" / "Skip to main content") is the
    first Tab stop and moves the focus to the main content. Every page has
    its own title ("<page> · Recruiting-Engine", "Anmelden" before sign-in).
  - What opens something is a real button: the alerts in the bell list,
    the number tiles on the overview, a person's name in Search, a person
    on the Pipeline board, the example searches. Buttons that show only a
    symbol (arrows, ×, ✓, emoji) have a name of their own.
  - Tab lists (page tabs, side panel, Search) are one Tab stop with
    role tab and aria-selected; arrow keys, Home and End move and choose.
  - A menu, popup, the bell list or the person drawer gets the focus when
    it opens; Esc closes it (UI-10) and gives the focus back to its button.
  - Messages are announced (a live region; errors and warnings as alerts),
    stay 10 s (warnings and errors 15 s), pause while they have the
    keyboard focus, and have a close button of 24 px. They never block
    what lies under them: clicks pass through, except on the × and on a
    message that opens a page. The × on a search filter
    is at least 24 px.
  - Tests: UIA-2 (names of symbol buttons), UIA-3 (each point above),
    UIA-4 (sign in, Replies, filter, correct, accept, undo, discard a
    draft, change a setting, by keyboard only).
- UI-14 **Colour theme, high contrast, zoom.** [added, 28 Dec 2026]
  (`app/theme.js`, loaded in the page head, so no flash of the wrong theme)
  - Settings, Farbschema: "Hell oder dunkel" Automatic / Light / Dark and
    "Hoher Kontrast" Automatic / On / Off, saved per browser. Automatic
    light/dark follows the computer or browser (prefers-color-scheme) live,
    without a reload, with the chosen light and the chosen dark theme.
    The header button and picking a theme of the other mode are own
    choices. A stored "light" from before counts as not chosen (Automatic);
    another stored theme is kept as the own choice. The sign-in page
    follows too.
  - Automatic high contrast follows prefers-contrast: more and Windows
    forced colours. High contrast: black or white page, strong text and
    borders, a thick focus frame, links underlined, the current page and
    tab marked by more than colour; logo, the G and the warning mark stay
    visible (logo and G on a white plate in dark high contrast and in
    forced colours, where the system's colours are kept and borders mark
    the shapes).
  - Text contrast at least 4.5:1 (3:1 for large text) on every page and
    tab in all 8 themes and in high contrast: light accent #1a64d6 (was
    #1f6feb, 4.03 on its pale background), light green #147536 (was
    #17803d, 4.41), paper accent #8a5010, mint accent #0a7056, a darker
    highlight in dark themes, styled page tabs (they had the browser's
    grey in dark themes), the text on the ad timeline bars.
  - Zoom 200 % and 400 % of a 1280 px window (640 and 320 CSS px): no
    sideways page scroll and nothing outside the window; wide tables
    scroll inside their own area (keyboard-scrollable, named), rows of
    the person list wrap. The Replies row wraps with all its buttons.
  - Tests: UIA-5 (contrast, axe), UIA-6 (Automatic, own choices, old
    "light", high contrast, no flash), UIA-7 (zoom).
- UI-9 **What's new.** [added, 27 Dec 2026] The side panel's tab "Neu" lists
  the changes for users, newest first: a date, one or two plain sentences in
  German and English, and a link that opens the page with the feature. The
  Show me button carries a small dot (with a text for screen readers) while
  the newest entry is unseen; seen is kept in the browser. **Rule: every
  feature for users adds an entry** (`RM.NEWS` in `app/ui3.js`) in the same
  commit, with no names of people or of the practice and no applicant
  details. A test checks that each entry has both languages and a link that
  opens a page where the feature is.

### 8.2.2 Home screen and menu

- OVW-1 **Start screen.** Key counts, each linking to its view: open roles,
  people in the pool, follow-ups due, replies to review, automation
  suggestions, third-party cost for 30 days. A funnel of candidates per stage
  (4.2). In the mock also a depth table per step (what is deep, medium or
  light) and a card on storage and real connections.
- OVW-2 **Menu badges.** Menu items show a count of open work items: replies
  to review, follow-ups due, open suggestions, duplicates to review.

### 8.2.3 Scripted demo

- DEMO-1 **A day in 60 seconds.** The Show me panel has a button that plays a
  scripted story by itself: search across the sources, new hits in the pool,
  the owner switches the autopilot on (HIL-11), first messages go out, two
  business days later follow-ups go out, replies arrive and are classified (one
  unclear reply waits for a person), a WhatsApp thread, the log with undo, the
  contract box (where a person always decides), the metrics, and a closing line
  with the number of actions done without a click. It starts by resetting the
  sample data.
- DEMO-2 **Controls.** A bar at the bottom shows a caption for the current
  step, the step number, a progress line, and the buttons Pause or Resume, Next
  step, speed ×1 or ×2, and Stop. The bar stays while the person clicks around,
  and follows the chosen language. When the demo ends, the autopilot stays on
  until it is switched off.
- DEMO-3 **Link.** The address with `?demo=day` starts the demo as soon as the
  page opens, so a link in an email is enough to watch it, also on a phone.

### 8.3 Mock architecture

The mock is a static site on GitHub Pages (HTML, CSS, JavaScript). It has no
server. The browser does all the work.

- **Location:** `recruiting-engine/` in this repository.
  Pages URL: https://larytet.github.io/praxis-demo/recruiting-engine/
- **Themes:** four light and four dark themes, adjustable colour by colour (SET-14).
  Light is the default. The choice is stored in the browser.
- **Language:** German default, English available.
- **Storage:** browser storage (localStorage). State survives a reload on the
  same browser and device. A "Reset demo data" button restores the seed. JSON
  export and import move the state between browsers. Nothing is shared between
  users.
- **Data in the repository:** fictional candidates only. No real candidate
  data, no keys, no tokens are ever committed. The repository and the site are
  public.
- **Real names:** the user can type a name into a "look up a name" box. The
  browser fetches public publication records live and keeps the result only in
  its own storage.

#### Real integrations that need no backend

Header check on 15 Dec 2026 (the APIs answered with
`access-control-allow-origin: *` to a request from the Pages origin). Rate
limits and terms of use were not checked.

| Integration | Use in the mock |
|---|---|
| PubMed (NCBI E-utilities) | Live publication list for a name. |
| OpenAlex | Live author candidates with affiliation and ORCID, which shows the same-name risk. |
| Europe PMC, Crossref, ORCID public API | Same check passed. Listed in Settings, wired later. |
| WhatsApp link (`wa.me`) | Opens a chat with a prefilled message. The person sends it. |
| Email link (`mailto:`) | Opens the mail program with a draft. |
| Calendar link (Google Calendar template URL) | Opens a prefilled event. The person saves it. |

These links also match the human-in-the-loop default: the engine prepares and
a person sends.

#### Not possible from a static page

- Registers, phone directories and Google Scholar (CORS and terms not
  confirmed, so they are simulated with fictional data).
- Secret keys: email finders, email verification, a shared AI key.
- The WhatsApp Business API, Zoom, and the official LinkedIn and XING APIs.
- The recruiting.ki API (key, CORS and terms not confirmed), the Meta Marketing
  and Pages APIs, and the partner interfaces of Indeed and StepStone (all need
  secrets or approvals). The mock simulates them (SET-16, SET-17, INB-8).
- Anything that must run when no page is open: follow-up timers, reply
  reading, scheduled searches, learning from decisions. The mock simulates
  these with a clock the user can advance.

#### When a backend becomes necessary

Secrets, timers while nobody is online, inbound replies (webhooks or inbox
polling), shared storage for several users, and tamper-proof usage metering.
Options: a Cloudflare Worker with cron triggers, Supabase (EU region),
a small server in Germany, or scheduled GitHub Actions (batch jobs only, no
personal data). Real candidate data additionally needs EU hosting, a data
processing agreement and access control.

## 9. Competitive space

Research date: 15 Dec 2026. Web search only. Most sources are vendor blogs and
agency ads, so claims are unverified. No prices were found. Items marked
(own knowledge) were not covered by the search.

### 9.1 Categories

| Category | Examples | What they do | Gap against section 5 |
|---|---|---|---|
| Sales-outreach platforms (the reference) | Enginy; Apollo, Clay, Lemlist, Amplemarket (see the Competition tab of the Enginy mock) | Find companies and people, enrich contacts, run multi-channel sequences, sort replies | Built for buyers, not candidates. No doctor or MFA data, no job profile, no check against professional registers. |
| General AI sourcing tools (US) | hireEZ, Juicebox (PeopleGPT), SeekOut | Search large profile databases in natural language, rank candidates, send outreach | Not specific to German doctors or MFAs. One comparison says they process data on US infrastructure, which is a GDPR concern (competitor's view, not an audit). |
| AI sourcing and recruiting tools (EU, DACH) | HeyJobs, Talentwunder, XING TalentManager, Instaffo, Cooper | Active sourcing and candidate search with German data and local compliance | General purpose. Medical roles and register checks are not mentioned in what was found. |
| Recruiting services for practices | DocRelations, Lippe-Personal, Heylead, Schneider Studios | Social-media recruiting, active sourcing, screening, applicant management, run for the practice | Closest to "ready to go". Less control over data and messages, recurring cost, results are vendor claims. |
| Job boards and ad tools | PraktischArzt (doctors); MFA mal anders (MFAs, AI-written ads, one-off booking); Medwing, DocCheck, Ärzteblatt job market (own knowledge) | Passive: publish the job and wait for applicants | Do not contact candidates, no scoring, no reply handling. |
| AI recruiting on autopilot (ads-led; recruiting.ki, probably the practice's current system) | recruiting.ki (public site and API docs read 24 Dec 2026) | Runs Meta ads and posts to 200+ boards, mobile funnel without CV, AI phone and WhatsApp interviews in 20+ languages with scorecard, scheduling, pipeline, talent pool, white label, REST API with webhooks. "AI Headhunter" (proactive search) and LinkedIn ads are listed as "coming soon". Healthcare page covers nursing, MFAs and therapists. | Inbound (reacts to people who answer an ad); no register checks, no duplicate review across sources, no information-duty tracking; contacts "automatically". Prices, hosting details and the board list are not public. Treat as the neighbour to integrate with, and watch the announced headhunter. |
| Applicant tracking systems | Personio, Softgarden, Rexx, Recruitee (own knowledge) | Manage applicants after they apply | No sourcing, no outreach. |

### 9.2 What the market does not seem to offer

No ready-made, AI-driven software was found that combines all of these for a
German medical practice:
- search by job position across job forums and professional networks
- verification of doctors against public registers, with corrected contact data
- a short background brief from the professional literature
- outreach with approval, timed follow-up and reply classification
- quality metrics per data source
- suggestions for automation learned from the staff's own decisions

This is a finding from a limited web search, not proof. It should be rechecked
before a build decision. Update 24 Dec 2026: recruiting.ki lists an "AI
Headhunter" (proactive search and automatic contact) as "coming soon", so the
window for outside search may close. What would still differ here: register
checks for doctors, German medical specifics, duplicate review, information-duty
tracking, and a person approving every first message.

### 9.3 Buy or build

- Buy a service if the goal is hires soon and the owner does not want to run a
  tool.
- Build only if control over messages and data, or the register checks, matter
  enough to him.
- A hybrid is possible: use job boards for passive reach and build only the
  selection and reply handling.

### 9.4 Sources

- [Recruiting - Arbeitgeber-Magazin (PraktischArzt)](https://www.praktischarzt.de/arbeitgeber-magazin/recruiting/)
- [Lippe-Personal](https://lippe-personal.de/mitarbeitergewinnung-arztpraxis)
- [DocRelations](https://www.docrelations.de/zfa-und-mfa-finden/)
- [Heylead](https://www.heylead.de/branchen/medizinische-fachangestellte)
- [Schneider Studios](https://schneiderstudios.de/mitarbeitergewinnung/arztpraxis)
- [MFA mal anders](https://www.mfa-mal-anders.de/fuer-arbeitgeber)
- [Best AI Candidate Sourcing Tools in Germany](https://www.cooperhire.io/recruiting-in-europe/ai-candidate-sourcing-tools-germany)
- [AI Sourcing Tools for Recruiters in 2026](https://theprincipalrecruiter.com/blog/ai-sourcing-tools-for-recruiters-in-2026)
- [Best AI sourcing tools for recruiters in 2026 - TalentRiver](https://www.talentriver.ai/resources/best-ai-sourcing-tools-for-recruiters-2026)

## 10. Open questions for the practice owner

1. Which roles first: doctors or MFAs? Which regions? (Known so far:
   Düsseldorf, Köln, Mönchengladbach.)
2. Which sources are acceptable (LinkedIn, XING, job boards, own applicants)?
3. Which public registers should be checked, and what do they publish?
4. How many messages per month, from which sender or mailbox?
5. Who answers replies, runs screening calls and books interviews?
6. Approval before every action is the default. Which routine steps may later
   run automatically (follow-up reminders, clear replies, call reminders)?
   Who may approve an automation rule?
7. Does he need approvals for employing a doctor (statutory insurance)?
8. Which calendar and video tool does the practice use?
9. What monthly budget for third-party data and AI? Who receives the invoices
   and checks them?
10. Radius: around the place where the doctor *works* or *lives*? Is a
    workplace radius good enough, since home addresses are rarely available?
11. What counts as "own practice": a registered Niederlassung, a share in a
    group practice, or both? Are doctors with a part-time own practice and a
    part-time employment in or out?
12. Practice type: private patients only, or also some statutory patients?
    (Decides whether the association approval matters.)
13. Does he employ or plan to employ foreign-trained or non-EU doctors? Who
    handles recognition and permits today?
14. Which pay tables should be the reference: MFA collective agreement,
    TV-Ärzte, or his own scale?
15. Is a trial day normal for MFAs and doctors?
16. The existing recruiting AI (Meta ads): which product, who is the vendor, is
    there an API or an export, who owns the Meta ad account, and what monthly
    ad budget and cost per applicant do you see today? (Probably recruiting.ki,
    see 1.1; please confirm.)
17. What is the "Comment Center" exactly, and who answers the people it cannot
    handle? Does the existing system show names and contact data of applicants,
    or are they anonymised?
18. How many applications arrive per month, from which channels (ads, job
    boards, email, phone, walk-in)? Which hurts more: too few applicants, or too
    much work to handle them?
19. Who may get an API key for the existing system (the media officer?), and may the data be
    passed on to this engine (terms of the vendor, data processing agreement)?
20. Is a LinkedIn Recruiter seat acceptable (cost), or should people found on
    LinkedIn or XING be pasted by hand? Which of these networks do the doctors
    and MFAs of the region really use?
21. Which channels may the practice use for a first unsolicited contact (letter,
    a short call at the workplace, email to a business address, a message in the
    network)? Who checks the first templates (a lawyer)?
22. Who runs this engine and for whom: the practice itself, or Arkady's side for
    the practice (data processing agreement, location of the data, company)?
23. Which hiring paperwork costs the most time after a "yes" (approval to employ
    a doctor, permits, contract)? Should the engine cover it first?
24. Are there job boards and specialist sites where the practice already posts
    (Indeed, StepStone, Ärzteblatt, praktischArzt, Medi-Jobs)? Does the practice
    have a career page that can carry JobPosting data for Google Jobs?

## 11. Related

- Interactive mock of the Enginy flow: `outbound-engine/index.html`
  (https://larytet.github.io/praxis-demo/outbound-engine/).
