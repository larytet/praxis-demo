// Features of the live app and what tests them (spec UI-10). Every action a live page offers (data-a, data-c) is tested by name in a
// spec file, clicked by the crawl (UIU-6), or listed here with a reason. UIU-7 fails on any action that is none of these.
// No-visible-effect list: controls the crawl clicks that may legitimately show nothing new, with the reason.
export const QUIET: Record<string, string> = {
  nav: 'the page that is already shown',
  readAll: 'with no unread alert there is nothing to mark; the focus is already on it, because opening the bell moves the focus into the list (UI-13)',
  srcAll: 'all sources are already chosen; the focus is already on it, because opening the menu moves the focus into it (UI-13)',
  brand: 'the logo link reloads the page when it is already home (APP-51)',
  vtab: 'the tab that is already open',
  lang: 'the language that is already chosen',
  sideTab: 'the tab that is already open',
  bAfToggle: 'a <details> summary: the browser opens it; covered by UIU-2 and APP-54',
  bGoneToggle: 'a <details> summary: the browser opens it',
  bAccToggle: 'a <details> summary: the browser opens it; covered by UIU-10',
  bWaText: 'typing in the text of the WhatsApp panel changes only that text; APP-53 checks what is opened',
  gPrev: 'on the first step there is no step before',
  blogin: 'not reached in the crawl (signed in)',
};
// failed requests a click may cause on purpose, shown to the person as a message
export const EXPECTED_FAIL: Record<string, string> = {
  bOfferSend: 'refused (409 eligibility_incomplete) while papers are missing; the page names the missing items',
  bMboxPoll: 'Mailbox "Check now": a mailbox that cannot be read answers 502 mail_<reason>; the page says so and the card shows the reason in plain words (INB-29)',
};
// actions not covered by any test, with the reason
export const NOT_COVERED: Record<string, string> = {
  saveDel: 'simulated search page (sample data in this browser): a saved search appears only after saving one, two clicks deep',
  sdef: 'simulated search page: makes a saved search the default; needs a saved search first',
  fclr: 'simulated search page: clears the filters; shown only once a filter is set',
  chipRm: 'simulated search page: removes one filter chip; shown only once a filter is set',
  adDel: 'simulated ads page: deletes a sample ad from this browser; reached only after a new ad is made, which the crawl does one level deep',
  bOfferWd: 'needs an offer, which needs complete eligibility papers; the server side is E2E-OFR-5, the button calls the same endpoint',
};
