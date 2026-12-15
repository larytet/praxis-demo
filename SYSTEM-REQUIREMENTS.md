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

## 8. Competitive space

Research date: 15 Dec 2026. Web search only. Most sources are vendor blogs and
agency ads, so claims are unverified. No prices were found. Items marked
(own knowledge) were not covered by the search.

### 8.1 Categories

| Category | Examples | What they do | Gap against section 4 |
|---|---|---|---|
| Sales-outreach platforms (the reference) | Enginy; Apollo, Clay, Lemlist, Amplemarket (see the Competition tab of the mock) | Find companies and people, enrich contacts, run multi-channel sequences, sort replies | Built for buyers, not candidates. No doctor or MFA data, no job profile, no check against professional registers. |
| General AI sourcing tools (US) | hireEZ, Juicebox (PeopleGPT), SeekOut | Search large profile databases in natural language, rank candidates, send outreach | Not specific to German doctors or MFAs. One comparison says they process data on US infrastructure, which is a GDPR concern (competitor's view, not an audit). |
| AI sourcing and recruiting tools (EU, DACH) | HeyJobs, Talentwunder, XING TalentManager, Instaffo, Cooper | Active sourcing and candidate search with German data and local compliance | General purpose. Medical roles and register checks are not mentioned in what was found. |
| Recruiting services for practices | DocRelations, Lippe-Personal, Heylead, Schneider Studios | Social-media recruiting, active sourcing, screening, applicant management, run for the practice | Closest to "ready to go". Less control over data and messages, recurring cost, results are vendor claims. |
| Job boards and ad tools | PraktischArzt (doctors); MFA mal anders (MFAs, AI-written ads, one-off booking); Medwing, DocCheck, Ärzteblatt job market (own knowledge) | Passive: publish the job and wait for applicants | Do not contact candidates, no scoring, no reply handling. |
| Applicant tracking systems | Personio, Softgarden, Rexx, Recruitee (own knowledge) | Manage applicants after they apply | No sourcing, no outreach. |

### 8.2 What the market does not seem to offer

No ready-made, AI-driven software was found that combines all of these for a
German medical practice:
- search by job position across job forums and professional networks
- verification of doctors against public registers, with corrected contact data
- a short background brief from the professional literature
- outreach with approval, reminders and reply classification
- quality metrics per data source

This is a finding from a limited web search, not proof. It should be rechecked
before a build decision.

### 8.3 Buy or build

- Buy a service if the goal is hires soon and Vladimir does not want to run a
  tool.
- Build only if control over messages and data, or the register checks, matter
  enough to him.
- A hybrid is possible: use job boards for passive reach and build only the
  selection and reply handling.

### 8.4 Sources

- [Recruiting - Arbeitgeber-Magazin (PraktischArzt)](https://www.praktischarzt.de/arbeitgeber-magazin/recruiting/)
- [Lippe-Personal](https://lippe-personal.de/mitarbeitergewinnung-arztpraxis)
- [DocRelations](https://www.docrelations.de/zfa-und-mfa-finden/)
- [Heylead](https://www.heylead.de/branchen/medizinische-fachangestellte)
- [Schneider Studios](https://schneiderstudios.de/mitarbeitergewinnung/arztpraxis)
- [MFA mal anders](https://www.mfa-mal-anders.de/fuer-arbeitgeber)
- [Best AI Candidate Sourcing Tools in Germany](https://www.cooperhire.io/recruiting-in-europe/ai-candidate-sourcing-tools-germany)
- [AI Sourcing Tools for Recruiters in 2026](https://theprincipalrecruiter.com/blog/ai-sourcing-tools-for-recruiters-in-2026)
- [Best AI sourcing tools for recruiters in 2026 - TalentRiver](https://www.talentriver.ai/resources/best-ai-sourcing-tools-for-recruiters-2026)

## 9. Related

- Interactive mock of the Enginy flow: `outbound-engine/index.html`
  (https://larytet.github.io/praxis-demo/outbound-engine/).
