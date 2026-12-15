# System requirements: recruiting outreach tool

Status: draft. Not yet confirmed with Dr. Vladimir Miasnikov.

## 1. Purpose

Find doctors and MFAs (medical assistants) for the practices, contact them
automatically, and select the right ones for a personal contact.

This is recruiting, not sales. Enginy (the reference product) has many
functions that are probably not needed. Only the parts below are in scope.

## 2. Sources of these requirements

- Walkthrough of the public Enginy product tour (AI Finder, Lead Enrichment,
  Campaigns, Smart Inbox, Analytics). The AI Finder results are blurred behind
  "Book demo", so that part is not fully observed.
- Feedback from Vladimir (German email, Dec 2026).
- Items marked **[added]** are not in the Enginy tour. They are our own
  additions for recruiting and are not confirmed.

## 3. Scope

In scope: find, enrich and score, first message and follow-ups, inbox,
simple reporting.

Out of scope for now: CRM sync, Slack alerts, ROI calculator, team
administration, domain warm-up (needed only for bulk email).

## 4. Functional requirements

### 4.1 Find candidates
- FR-1 One free-text search box, for example "Fachärzte und MFA in Düsseldorf".
- FR-2 Example queries the user can click.
- FR-3 The text is turned into visible filters that the user can edit.
- FR-4 Results table with name, profession, fit score, email, phone, employer,
  location, and source.
- FR-5 **[added]** Candidate fields: profession (Facharzt, MFA), specialty,
  current employer, location, languages, availability, licence status.
- FR-6 Each lookup uses credits. A credit counter is always visible.

### 4.2 Enrich and score
- FR-7 Saved lists of candidates.
- FR-8 Enrichment finds email and phone from several providers in order and
  charges only on a hit. A verification step checks the address.
- FR-9 Each candidate gets a score (High, Medium, Low) with a short reason.
- FR-10 **[added]** Scoring is against a job profile (practice, role, location),
  not an ideal customer.
- FR-11 A personalised first line per candidate, written by AI.

### 4.3 Outreach campaigns
- FR-12 A visual flow of steps: send message, wait N days, condition
  (replied / opened), send follow-up.
- FR-13 Message editor with personalisation fields, AI draft, and preview.
- FR-14 Status "Draft" and a "Launch" button.
- FR-15 Sender identities (which mailbox or profile sends).
- FR-16 **[added]** Daily sending limits per sender.
- FR-17 **[added]** Human approval before anything is sent (review mode).
  Fully automatic sending is optional and off by default.
- FR-18 **[added]** Messages and interface in German.

### 4.4 Inbox
- FR-19 One inbox for all replies.
- FR-20 Folders: All, Drafts, Unread, Scheduled, Sent.
- FR-21 AI tags: Interested, Meeting booked, Referred, Not interested,
  Bad timing.
- FR-22 A thread shows the whole outreach history above the reply.
- FR-23 AI-drafted answer that the user can edit, with a calendar link.
- FR-24 **[added]** Hand-over: a candidate marked "Interested" is assigned to
  Vladimir or the practice manager for the personal contact.

### 4.5 Reporting
- FR-25 Funnel: audience, contacted, replied, positive.
- FR-26 Table per campaign, with a date range.
- FR-27 **[added]** Filter by role and by practice.

## 5. Non-functional requirements

- NFR-1 German and English interface. German is the default.
- NFR-2 Data stored in the EU.
- NFR-3 Every message has an easy opt-out. Opt-outs are honoured immediately.
- NFR-4 A do-not-contact list that is checked before every send.
- NFR-5 Deletion of a person's data on request.
- NFR-6 Store only the data the role needs. Record the source of each contact.
- NFR-7 A log of every message sent and every decision the AI made.
- NFR-8 Access only for named users (Vladimir, practice manager).

## 6. Legal notes (to be checked with a lawyer)

- Unsolicited contact with candidates in Germany is stricter than B2B sales
  outreach (UWG, DSGVO). A lawful basis and clear information about where the
  data came from are needed.
- Some data sources forbid scraping. One European provider was fined by the
  French regulator (CNIL) in December 2024 for scraping LinkedIn contacts.
- Enginy states GDPR compliance and ISO 27001, but says nothing about the German
  rules for contacting job candidates.

## 7. Open questions for Vladimir

1. Which roles first: doctors or MFAs?
2. Which regions: only Düsseldorf, or more?
3. Which data sources are acceptable (LinkedIn, XING, job boards, own
   applicants)?
4. How many messages per month, and from which sender?
5. Who answers replies and books the calls?
6. Is full automation wanted, or approval before every message?

## 8. Related

- Interactive mock of the Enginy flow: `outbound-engine/index.html`
  (https://larytet.github.io/praxis-demo/outbound-engine/).
