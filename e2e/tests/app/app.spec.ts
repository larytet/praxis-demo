// Phase C: the backend-connected UI (app/) against the real backend, simulators and GreenMail.
import { test, expect, Page } from '@playwright/test';
import { LOGO_WIDE, LOGO_SQUARE } from '../backend/logos';
import { API, OWNER, MANAGER, reset, call, tick, advance, mkCandidate, mkPosition, sendFirst, mailbox, MON_10, trustReplies, simLog, simBase, aiOn, AI_KEY, simFault, smtpDeliver } from '../backend/helpers';

const URL = '/app/';
const go = async (page: Page, v: string) => { await page.locator(`nav [data-v="${v}"]`).click(); await page.waitForLoadState('networkidle'); };   // wait for the refresh a page change starts, so it cannot redraw under a click
const tab = (page: Page, view: string, k: string) => page.locator(`[data-a="vtab"][data-view="${view}"][data-k="${k}"]`).click();
const toast = (page: Page) => page.locator('#toasts .toast').first();

async function open(page: Page, token = OWNER, lang = 'en') {
  await page.addInitScript((t) => { if (!localStorage.getItem('praxis.token')) localStorage.setItem('praxis.token', t as string); }, token);
  await page.goto(URL);
  await expect(page.locator('nav.nav')).toBeVisible();
  await page.locator(`[data-a="lang"][data-l="${lang}"]`).click();
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('header.top')).toContainText(/(Server time|Serverzeit): .*\d/);
  await page.waitForLoadState('networkidle');
}

test.beforeEach(async ({ request }) => reset(request));

test('APP-1 sign-in: wrong token is refused, the right one opens the app @smoke @p1', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('#btoken')).toBeVisible();
  await page.locator('#btoken').fill('wrong'); await page.locator('[data-a="blogin"]').click();
  await expect(page.locator('#blerr')).toContainText(/Invalid|ungültig/);
  await page.locator('#btoken').fill(OWNER); await page.locator('[data-a="blogin"]').click();
  await expect(page.locator('nav.nav')).toBeVisible();
  await expect(page.locator('header.top')).toContainText(/Connected to the backend|Mit Backend verbunden/);
});

const SELIN = `selin.${Date.now()}@example.test`;   // mail stays in GreenMail between runs, so every run uses its own address
test('APP-2 add a role and a person, draft, approve and send: the mail arrives @smoke @p1', async ({ page, request }) => {
  await open(page); await go(page, 'contact');
  await page.locator('#bpos-t').fill('MFA (m/w/d)'); await page.locator('[data-a="bposNew"]').click();
  await expect(page.locator('#bpos option[value]:not([value=""])')).toHaveCount(1);
  await page.locator('#bc-name').fill('Selin Test'); await page.locator('#bc-email').fill(SELIN); await page.locator('[data-a="bcandNew"]').click();
  await expect(page.locator('#toasts')).toContainText(/Person added/);
  await expect(page.locator('#people')).toContainText('Selin Test');
  await page.locator('[data-a="bDraft"]').click();
  await tab(page, 'contact', 'approval');
  await expect(page.locator('#approval textarea')).toHaveValue(/Selin Test/);
  await page.locator('[data-a="bApprove"]').click();
  await expect(toast(page)).toContainText(/Sent via email/);
  await tab(page, 'contact', 'waiting');
  await expect(page.locator('#waiting')).toContainText('Selin Test');
  await expect.poll(async () => (await mailbox(request, SELIN)).length, { timeout: 10000 }).toBe(1);
  const decisions = (await call(request, 'GET', '/api/decisions')).json; expect(decisions[0]).toMatchObject({ kind: 'first', outcome: 'accepted' });
});

test('APP-3 an edited draft is sent as edited and recorded as edited @p1', async ({ page, request }) => {
  await open(page); const pos = await mkPosition(request); const c = await mkCandidate(request, { name: 'Edit Test' });
  await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos });
  await go(page, 'contact'); await tab(page, 'contact', 'approval');
  await page.locator('#approval textarea').fill('Mein eigener Text.'); await page.locator('#approval textarea').blur();
  await page.locator('[data-a="bApprove"]').click(); await expect(toast(page)).toContainText(/Sent via/);
  expect((await call(request, 'GET', '/api/decisions')).json[0].outcome).toBe('edited');
  await expect.poll(async () => JSON.stringify(await mailbox(request, c.email!))).toContain('Mein eigener Text');
});

test('APP-4 a blocked send shows the reason (quiet hours, do-not-contact) @p1', async ({ page, request }) => {
  await open(page); const pos = await mkPosition(request); const c = await mkCandidate(request, { name: 'Night Test' });
  await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos });
  await request.post(API + '/test/clock', { data: { now: '2026-12-14T21:30:00Z' } });
  await go(page, 'contact'); await tab(page, 'contact', 'approval');
  await page.locator('[data-a="bApprove"]').click();
  await expect(toast(page)).toContainText(/Not sent: Quiet hours/);
  expect((await mailbox(request, c.email!)).length).toBe(0);
  const d = await mkCandidate(request, { name: 'Dnc Test' }); await go(page, 'contact'); await tab(page, 'contact', 'people');
  await page.locator('#people tr', { hasText: 'Dnc Test' }).locator('[data-a="bDnc"]').click();
  await expect(page.locator('#people tr', { hasText: 'Dnc Test' })).toContainText(/Do not contact|Nicht kontaktieren/);
  expect((await call(request, 'GET', `/api/candidates/${d.id}`)).json.state).toBe('dnc');
});

test('APP-5 follow-up after 2 business days: prepared, then approved by a person @p1', async ({ page, request }) => {
  const c = await mkCandidate(request, { name: 'Follow Test' }); await sendFirst(request, c.id, await mkPosition(request));
  await advance(request, 2); await tick(request);
  await open(page); await go(page, 'contact'); await tab(page, 'contact', 'followups');
  await expect(page.locator('#followups')).toContainText('Follow Test');
  expect((await call(request, 'GET', '/api/messages?state=sent')).json).toHaveLength(1);       // nothing sent by itself
  await page.locator('[data-a="bFollow"]').click();
  await expect(toast(page)).toContainText(/Sent via email/);
  await tab(page, 'contact', 'waiting'); await expect(page.locator('#waiting tbody tr').first()).toContainText('2');
});

test('APP-6 test clock buttons drive the follow-up flow from the UI (test mode only) @p2', async ({ page, request }) => {
  const c = await mkCandidate(request, { name: 'Clock Test' }); await sendFirst(request, c.id, await mkPosition(request));
  await open(page); await go(page, 'contact'); await tab(page, 'contact', 'followups');
  await page.locator('[data-a="bAdvance"]').click(); await page.locator('[data-a="bAdvance"]').click();
  await expect(page.locator('#followups')).toContainText('Clock Test');
});

test('APP-7 low-confidence reply waits for a person; the person confirms the class @p1', async ({ page, request }) => {
  const c = await mkCandidate(request, { name: 'Reply Test' }); await sendFirst(request, c.id, await mkPosition(request));
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Hmm, schwer zu sagen.' });
  await open(page); await go(page, 'replies');
  await expect(page.locator('#replylist')).toContainText('Reply Test'); await expect(page.locator('#replylist')).toContainText('Hmm, schwer zu sagen.');
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('sent');       // not acted on automatically
  await page.locator('#replylist select').selectOption('interested'); await page.locator('[data-a="bClassify"]').click();
  await expect(toast(page)).toContainText(/Class saved/);
  await expect(page.locator('#replylist')).toHaveCount(0);                                       // the last open reply: the block goes (INB-26)
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('interested');
  expect((await call(request, 'GET', '/api/decisions')).json.some((d: any) => d.kind === 'classify' && d.outcome === 'edited')).toBe(true);
});

test('APP-8 a logged reply is classified at once and the person moves on @p1', async ({ page, request }) => {
  await trustReplies(request);
  const c = await mkCandidate(request, { name: 'Phone Test' }); await sendFirst(request, c.id, await mkPosition(request));
  await open(page); await go(page, 'replies');                                    // nothing to review: one card, no tabs (INB-26)
  await expect(page.locator('[data-a="vtab"][data-view="replies"]')).toHaveCount(0);
  await page.locator('#br-t').fill('Bitte melden Sie sich im März noch einmal.'); await page.locator('[data-a="bReply"]').click();
  await expect(toast(page)).toContainText(/Call later/);
  await expect(page.locator('#replydone tbody')).toContainText('Phone Test');
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('call_later');
});

test('APP-9 kill switch from the UI is stored in the backend @p1', async ({ page, request }) => {
  await open(page); await go(page, 'decisions'); await tab(page, 'decisions', 'kill');
  await page.locator('input[data-c="bkill"]').check();
  await expect.poll(async () => (await call(request, 'GET', '/api/state')).json.kill).toBe(true);
  await page.reload(); await expect(page.locator('input[data-c="bkill"]')).toBeChecked();
});

async function eightApprovals(request: any) {
  const pos = await mkPosition(request);
  for (let i = 0; i < 8; i++) { const c = await mkCandidate(request, { prof: 'mfa' }); await sendFirst(request, c.id, pos); }
  await advance(request, 2); await tick(request);
  for (const t of (await call(request, 'GET', '/api/tasks?kind=follow_up')).json) await call(request, 'POST', `/api/tasks/${t.id}/approve`, {});
}
test('APP-10 8 identical approvals give a suggestion; the owner accepts it and a rule appears @p1', async ({ page, request }) => {
  await eightApprovals(request);
  await open(page); await go(page, 'decisions'); await tab(page, 'decisions', 'suggestions');
  await expect(page.locator('#suggestions')).toContainText('follow_up');
  await page.locator('[data-a="bSugOk"]').click(); await expect(toast(page)).toContainText(/Rule created/);
  await tab(page, 'decisions', 'rules'); await expect(page.locator('#rules')).toContainText('follow_up');
  expect((await call(request, 'GET', '/api/rules')).json[0]).toMatchObject({ kind: 'follow_up', prof: 'mfa', level: 2 });
});
test('APP-10b the practice manager cannot accept a suggestion or pause a rule @p1', async ({ page, request }) => {
  await eightApprovals(request);
  await open(page, MANAGER); await go(page, 'decisions'); await tab(page, 'decisions', 'suggestions');
  await expect(page.locator('[data-a="bSugOk"]')).toBeDisabled();
  expect((await call(request, 'POST', '/api/suggestions/1/accept', { level: 2 }, MANAGER)).status).toBe(403);
});

test('APP-11 automatic follow-up waits in the undo window and can be undone from the UI @p1', async ({ page, request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 4 });
  const c = await mkCandidate(request, { name: 'Auto Test' }); await sendFirst(request, c.id, await mkPosition(request));
  await advance(request, 2); expect((await tick(request)).auto).toBe(1);
  await open(page); await go(page, 'decisions'); await tab(page, 'decisions', 'rules');
  await expect(page.locator('#rules')).toContainText('Auto Test');
  await page.locator('[data-a="bUndo"]').click(); await expect(toast(page)).toContainText(/Undone/);
  expect((await call(request, 'GET', '/api/messages?state=cancelled')).json).toHaveLength(1);
});

test('APP-12 usage page lists provider calls with identifiers only @p1', async ({ page, request }) => {
  await call(request, 'POST', '/api/search', { q: 'Internist Düsseldorf' });
  const c = await mkCandidate(request, { name: 'Secret Name' }); await sendFirst(request, c.id, await mkPosition(request));
  await open(page); await go(page, 'usage');
  await expect(page.locator('#usage-table')).toContainText('google'); await expect(page.locator('#usage-table')).toContainText('email');
  await tab(page, 'usage', 'usagelog');
  await expect(page.locator('#usagelog')).toContainText('done');
  expect(await page.locator('#usagelog').innerText()).not.toContain('Secret Name');
});

test('APP-13 simulated parts say so, and only they (UI-8): whole pages, the lower part of Search and Metrics, single Settings cards @p1', async ({ page }) => {
  await open(page);
  for (const v of ['overview', 'pipeline', 'ads']) { await go(page, v); await expect(page.locator('#main #sim-page')).toContainText('Simulated page'); }
  for (const v of ['search', 'metrics']) { await go(page, v); await expect(page.locator('#main #sim-page')).toHaveCount(0); await expect(page.locator('#main #sim-part')).toContainText('Simulated from here on'); }
  await go(page, 'metrics'); expect(await page.evaluate(() => { const l = document.getElementById('live-metrics'), s = document.getElementById('sim-part'); return !!l && !!s && !!(l.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING); })).toBe(true);   // the real card comes first
  for (const v of ['contact', 'replies', 'decisions', 'usage', 'roles']) { await go(page, v); await expect(page.locator('#main')).not.toContainText(/Simulated|Simuliert/); }
  await go(page, 'settings');
  for (const [k, sim] of [['set-rki', false], ['set-practice', false], ['set-search', false], ['set-pub', false], ['set-theme', false], ['set-nets', true], ['set-ai', false], ['set-auto', true]] as [string, boolean][]) {
    await tab(page, 'settings', ({ 'set-pub': 'set-reg' } as any)[k] || k); const h2 = page.locator(`#${k} h2`).first();
    if (sim) await expect(h2.locator('.simtag')).toHaveText('Simulated'); else await expect(page.locator(`#${k} .simtag`)).toHaveCount(0);
  }
  await tab(page, 'settings', 'set-timers'); await expect(page.locator('#set-retention .simtag')).toHaveCount(0);
});

test('APP-14 German interface and the bell shows backend alerts @p2', async ({ page, request }) => {
  await trustReplies(request);
  const c = await mkCandidate(request, { name: 'Bell Test' }); await sendFirst(request, c.id, await mkPosition(request));
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, das klingt gut. Rufen Sie mich an.' });
  await open(page, OWNER, 'de'); await go(page, 'contact');
  await expect(page.locator('#main h1')).toContainText('Ansprache & Nachfassen');
  await page.locator('[data-a="bell"]').click(); await expect(page.locator('.bellp')).toContainText('Positive reply: Bell Test');
});

test('APP-15 sign out returns to the login @p2', async ({ page }) => {
  await open(page); await go(page, 'decisions'); await tab(page, 'decisions', 'kill');
  await page.locator('[data-a="blogout"]').click(); await expect(page.locator('#btoken')).toBeVisible();
});

// ---------------------------------------------------------------- new features in the UI
test.use({ timezoneId: 'UTC' });

test('APP-16 role details are saved and matching lists scored candidates with a source @p1', async ({ page, request }) => {
  await aiOn(request);
  const pos = await mkPosition(request);
  await open(page); await go(page, 'roles');
  await page.locator(`#rp${pos}-specialty`).fill('Innere Medizin'); await page.locator(`#rp${pos}-hours`).fill('30 h');
  await page.locator('[data-a="bPosSave"]').click(); await expect(toast(page)).toContainText(/Saved/);
  expect((await call(request, 'GET', '/api/positions')).json[0]).toMatchObject({ specialty: 'Innere Medizin', hours: '30 h' });
  await tab(page, 'roles', 'rmatch');
  await page.locator('#bm-q').fill('Internist Düsseldorf'); await page.locator('[data-a="bMatch"]').click();
  await expect(page.locator('#rmatch tbody tr')).toHaveCount(2);
  await expect(page.locator('#rmatch')).toContainText('Anna Beispiel');
  await page.locator('[data-a="bMatch"]').click();                                             // same search again: duplicates
  await expect(page.locator('#rmatch tbody')).toContainText(/Duplicate/);
  await go(page, 'contact'); await tab(page, 'contact', 'people');
  await expect(page.locator('#people')).toContainText(/Fit \d+/);
});

test('APP-17 doctor: register check and publications are shown on the person @p1', async ({ page, request }) => {
  await mkCandidate(request, { name: 'Dr. med. Katharina Brandt', prof: 'doctor' }); await mkCandidate(request, { name: 'Dr. Aylin Demir', prof: 'doctor' });
  await open(page); await go(page, 'contact'); await tab(page, 'contact', 'people');
  const row = (n: string) => page.locator('#people tr', { hasText: n });
  await row('Katharina Brandt').locator('[data-a="bRegister"]').click(); await expect(toast(page)).toContainText(/active/);
  await expect(row('Katharina Brandt')).toContainText(/Register: verified/);
  await row('Aylin Demir').locator('[data-a="bPubs"]').click();
  await expect(row('Aylin Demir')).toContainText('Strain-Echokardiographie');
  await expect(row('Katharina Brandt').locator('[data-a="bDraft"]')).toHaveCount(1);
});

test('APP-18 book, refuse a conflict, mark and cancel appointments @p1', async ({ page, request }) => {
  const c = await mkCandidate(request, { name: 'Termin Person' });
  await open(page); await go(page, 'contact'); await tab(page, 'contact', 'appts');
  await page.locator('#ba-t').fill('2026-12-15T09:00'); await page.locator('[data-a="bAppt"]').click();
  await expect(toast(page)).toContainText(/Booked/); await expect(page.locator('#appts tbody')).toContainText('Termin Person');
  await page.locator('#ba-t').fill('2026-12-15T11:00'); await page.locator('[data-a="bAppt"]').click();        // 12:00 Berlin = lunch
  await expect(page.locator('#toasts')).toContainText(/conflict/);
  expect((await call(request, 'GET', '/api/appointments')).json).toHaveLength(1);
  await page.locator('[data-a="bApptNo"]').click(); await expect(page.locator('#appts tbody')).toContainText('no_show');
  await page.locator('#ba-t').fill('2026-12-16T09:00'); await page.locator('[data-a="bAppt"]').click();
  await expect(page.locator('#appts tbody tr')).toHaveCount(2);
  await page.locator('[data-a="bApptCancel"]').click(); await expect(page.locator('#appts tbody')).toContainText('cancelled');
  expect((await simLog(request, 'calendar')).some((x: any) => x.method === 'DELETE')).toBe(true); void c;
});

test('APP-19 contracts: owner creates, signs and exports; the manager sees only a notice @p1', async ({ page, request }) => {
  await mkCandidate(request, { name: 'Vertrag Person' });
  await open(page, MANAGER); await go(page, 'contracts'); await expect(page.locator('#main')).toContainText(/Only the owner/);
  await page.evaluate((t) => localStorage.setItem('praxis.token', t), OWNER); await page.reload();
  await go(page, 'contracts'); await page.locator('#bk-t').fill('Arbeitsvertrag'); await page.locator('[data-a="bContractNew"]').click(); await expect(toast(page)).toContainText(/Created/);
  await expect(page.locator('#vault-docs tbody')).toContainText('Arbeitsvertrag');
  await page.locator('[data-a="bContractSign"]').click(); await expect(toast(page)).toContainText(/QTS-/);
  const dl = page.waitForEvent('download'); await page.locator('[data-a="bContractExport"]').click(); const d = await dl;
  expect(d.suggestedFilename()).toContain('contract-');
  expect((await call(request, 'GET', '/api/audit')).json.map((x: any) => x.action)).toEqual(expect.arrayContaining(['contract_created', 'contract_signed', 'contract_exported']));
});

test('APP-20 AI model switch is stored; only the owner can change it @p2', async ({ page, request }) => {
  await call(request, 'PUT', '/api/secrets/ANTHROPIC_API_KEY', { value: AI_KEY });   // the switch needs a key (AI-1)
  await open(page); await go(page, 'decisions'); await tab(page, 'decisions', 'kill');
  await page.locator('input[data-c="bllm"]').check();
  await expect.poll(async () => (await call(request, 'GET', '/api/state')).json.use_llm).toBe(true);
  await page.evaluate((t) => localStorage.setItem('praxis.token', t), MANAGER); await page.reload();
  await go(page, 'decisions'); await tab(page, 'decisions', 'kill');
  await expect(page.locator('input[data-c="bllm"]')).toBeDisabled();
});

// ---------------------------------------------------------------- screens for the later backend features
test('APP-21 autopilot switch in Decisions: owner switches it on and sets limits; the manager sees it disabled @p1', async ({ page, request, browser }) => {
  await open(page); await go(page, 'decisions'); await tab(page, 'decisions', 'kill');
  const sw = page.locator('[data-c="bap"]'); await expect(sw).not.toBeChecked();
  await page.locator('#bap-l').fill('7'); await page.locator('#bap-m').fill('90'); await page.locator('[data-a="bApSave"]').click();
  await expect(toast(page)).toContainText(/Saved|Gespeichert/);
  await sw.check();
  await expect(page.locator('#autopilot')).toContainText('Today 0 / 7');
  expect((await call(request, 'GET', '/api/state')).json).toMatchObject({ autopilot: true, autopilot_limit: 7, autopilot_min_score: 90 });
  await page.reload(); await expect(page.locator('nav.nav')).toBeVisible(); await go(page, 'decisions'); await tab(page, 'decisions', 'kill');
  await expect(page.locator('#bap-m')).toHaveValue('90');
  const m = await (await browser.newContext()).newPage(); await open(m, MANAGER); await go(m, 'decisions'); await tab(m, 'decisions', 'kill');
  await expect(m.locator('[data-c="bap"]')).toBeDisabled();
});

test('APP-22 level-3 rule: follow-ups show their level and one click approves and sends the batch @p1', async ({ page, request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 3 });
  const pos = await mkPosition(request); const cs: any[] = [];
  for (let i = 0; i < 2; i++) { const c = await mkCandidate(request, { prof: 'mfa' }); await sendFirst(request, c.id, pos); cs.push(c); }
  await advance(request, 2); await tick(request);
  await open(page); await go(page, 'contact'); await tab(page, 'contact', 'followups');
  await expect(page.locator('#followups')).toContainText('Level 3');
  await page.locator('[data-a="bBatch"]').click();
  await expect(toast(page)).toContainText(/Sent: 2/);
  for (const c of cs) await expect.poll(async () => (await mailbox(request, c.email)).length, { timeout: 10000 }).toBe(2);
  await expect(page.locator('[data-a="bBatch"]')).toHaveCount(0);
});

test('APP-23 templates: the owner edits one, a new draft uses it; restore brings the default back @p1', async ({ page, request }) => {
  await open(page); await go(page, 'settings'); await tab(page, 'settings', 'set-tpl');           // since SET-22 in Settings
  await page.locator('[data-a="bTplPick"][data-id="r:first"]').click();
  const ta = page.locator('#tpl-en'); await expect(ta).toBeVisible();
  await ta.fill('Hello {{name}}, we are a friendly practice in Düsseldorf and would like to talk about a job.');
  await page.locator('[data-a="bTplSave"]').click();
  await expect(toast(page)).toContainText(/Template saved|Vorlage gespeichert/);
  await expect(page.locator('[data-a="bTplPick"][data-id="r:first"]')).toContainText(/customised|angepasst/);
  const pos = await mkPosition(request); const c = await mkCandidate(request, { extra: { lang: 'en' } }); const d = await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, { position_id: pos });
  expect(JSON.stringify((await call(request, 'GET', '/api/messages?state=draft')).json)).toContain('friendly practice'); void d;
  await page.locator('[data-a="bTplRestore"]').click();
  await expect(page.locator('[data-a="bTplPick"][data-id="r:first"]')).not.toContainText(/customised|angepasst/);
  await expect(ta).not.toHaveValue(/friendly practice/);
});

test('APP-24 interview and offer: checklist, scorecard, offer; sending is blocked until the checklist is complete @p1', async ({ page, request }) => {
  const c = (await call(request, 'POST', '/api/candidates', { name: 'Offer Person', prof: 'mfa', email: `offer.${Date.now()}@example.test`, source: 'manual' })).json;
  await open(page); await go(page, 'contact'); await tab(page, 'contact', 'offers');
  await page.locator('#bs-p').selectOption(String(c.id)); await page.locator('#bs-fach').fill('5'); await page.locator('#bs-team').fill('4'); await page.locator('#bs-komm').fill('4');
  await page.locator('[data-a="bScore"]').click(); await expect(toast(page)).toContainText(/average 4\.3/);
  await page.locator('#bo-p').selectOption(String(c.id)); await page.locator('#bo-s').fill('42000'); await page.locator('[data-a="bOfferNew"]').click();
  await expect(page.locator('#offers table')).toContainText('Offer Person'); await expect(page.locator('#offers table')).toContainText('Draft');
  await page.locator('[data-a="bOfferSend"]').click(); await expect(toast(page)).toContainText(/Checklist incomplete/);
  await page.locator('#be-p').selectOption(String(c.id));
  const ticks = page.locator('[data-c="beligtick"]'); const n = await ticks.count(); expect(n).toBe(3);
  for (let i = 0; i < n; i++) { await ticks.nth(i).check(); await expect(ticks.nth(i)).toBeChecked(); }
  await page.locator('[data-a="bOfferSend"]').click(); await expect(toast(page)).toContainText(/Offer sent/);
  await expect(page.locator('#offers table')).toContainText('Sent');
  await page.locator('[data-a="bOfferAns"][data-s="accepted"]').click(); await expect(page.locator('#offers table')).toContainText('Accepted');
});

test('APP-25 team: the owner adds a person, the token is shown once; disable cuts access at once @p1', async ({ page, request, browser }) => {
  await open(page); await go(page, 'decisions'); await tab(page, 'decisions', 'team');
  await page.locator('#bu-n').fill('Frau Berg'); await page.locator('[data-a="bUserNew"]').click();
  const tok = (await page.locator('#bnewtoken').textContent())!; expect(tok).toHaveLength(48);
  expect((await call(request, 'GET', '/api/state', undefined, tok)).json.user.name).toBe('Frau Berg');
  await page.locator('[data-a="bTokDone"]').click(); await expect(page.locator('#bnewtoken')).toHaveCount(0);
  await page.locator('tr', { hasText: 'Frau Berg' }).locator('[data-a="bUserDis"]').click();
  await expect(page.locator('tr', { hasText: 'Frau Berg' })).toContainText(/disabled|gesperrt/);
  expect((await call(request, 'GET', '/api/state', undefined, tok)).status).toBe(401);
  const m = await (await browser.newContext()).newPage(); await open(m, MANAGER); await go(m, 'decisions'); await tab(m, 'decisions', 'team');
  await expect(m.locator('#team')).toContainText(/Only the owner/);
});

test('APP-26 usage: prices and invoice check; a 40 % difference is a dispute; CSV downloads @p1', async ({ page, request }) => {
  await call(request, 'POST', '/api/search', { q: 'Internist' });
  await open(page); await go(page, 'usage'); await tab(page, 'usage', 'prices');
  await page.locator('#bp-google').fill('9'); await page.locator('[data-a="bPriceSave"][data-i="google"]').click();
  await expect(toast(page)).toContainText(/Price saved|Preis gespeichert/);
  await expect(page.locator('#prices tr', { hasText: 'google' })).toContainText(/custom|angepasst/);
  await tab(page, 'usage', 'invoice');
  await page.locator('#bi-i').selectOption('google'); await page.locator('#bi-c').fill('99999'); await page.locator('[data-a="bInvoice"]').click();
  await expect(toast(page)).toContainText(/Dispute|Beanstandung/);
  await expect(page.locator('#invoice table')).toContainText(/dispute|Beanstandung/);
  const dl = page.waitForEvent('download'); await page.locator('[data-a="bCsv"]').click(); const f = await dl;
  expect(f.suggestedFilename()).toBe('usage.csv');
});

test('APP-27 rules table shows what each rule achieved @p2', async ({ page, request }) => {
  await call(request, 'POST', '/api/rules', { kind: 'follow_up', prof: 'mfa', level: 4 });
  await open(page); await go(page, 'decisions'); await tab(page, 'decisions', 'rules');
  await expect(page.locator('#rules')).toContainText(/Handled|Erledigt/); await expect(page.locator('#rules')).toContainText(/Time saved|Zeit gespart/);
  await expect(page.locator('#rules tbody tr').first()).toContainText('0 min');
});

test('APP-28 metrics page shows live figures from the backend above the simulated ones @p2', async ({ page, request }) => {
  const pos = await mkPosition(request); const c = await mkCandidate(request); await sendFirst(request, c.id, pos);
  await call(request, 'POST', '/api/replies', { candidate_id: c.id, text: 'Ja, gerne.' });
  await open(page); await go(page, 'metrics');
  const card = page.locator('#live-metrics'); await expect(card).toContainText(/Response rate|Antwortquote/); await expect(card).toContainText('100 %');
  await expect(card).toContainText('register:test'); await expect(card).toContainText('first');
  await expect(page.locator('#toasts')).not.toContainText(/error|Fehler/i);
});

test('APP-29 metrics: source accuracy with a pause button (owner); response times are listed @p2', async ({ page, request }) => {
  const pos = await mkPosition(request); const c = await mkCandidate(request, { extra: { source: 'register:ui' } }); await sendFirst(request, c.id, pos);
  await call(request, 'POST', '/api/search', { q: 'Internist' });
  await open(page); await go(page, 'metrics');
  const card = page.locator('#live-metrics'); await expect(card).toContainText('register:ui'); await expect(card).toContainText(/p95 ms/); await expect(card).toContainText('google');
  await card.locator('[data-a="bSrcPause"][data-s="register:ui"]').click();
  await expect(toast(page)).toContainText(/Source paused|Quelle pausiert/);
  await expect.poll(async () => (await call(request, 'POST', '/api/candidates', { name: 'Blocked', prof: 'mfa', email: 'b@example.test', source: 'register:ui' })).status).toBe(409);
});

test('APP-30 search page: the box is parsed into filters, results come from the pool, outside results are added by a person, duplicates and information duty are worked on @p1', async ({ page, request }) => {
  const mk = (o: any) => call(request, 'POST', '/api/candidates', { prof: 'doctor', source: 'register:ui', lang: 'de', ...o }).then((r) => r.json.id as number);
  await mk({ name: 'Dr. Nah Dran', specialty: 'Innere Medizin', town: 'Viersen', own_practice: 'no' }); await mk({ name: 'Dr. Weit Weg', specialty: 'Innere Medizin', town: 'Berlin' });
  const a = await mk({ name: 'Dr. Paar Eins', employer: 'Klinik A' }); await mk({ name: 'Dr. Paar Eins', employer: 'Klinik A', email: 'paar@example.test' });
  await open(page); await go(page, 'search');
  const card = page.locator('#live-pool'); await expect(card).toBeVisible();
  await expect(card).toContainText('Possible duplicates'); await expect(card).toContainText('Dr. Paar Eins');
  await card.locator('#bp-q').fill('Fachärzte für Innere Medizin im Umkreis von 20 km um Mönchengladbach ohne eigene Praxis'); await card.locator('[data-a="bPoolSearch"]').click();
  await expect(card).toContainText('Recognised filters'); await expect(card.locator('tbody tr').filter({ hasText: 'Dr. Nah Dran' })).toContainText(/\d+ km \(workplace\)/);
  await expect(card).not.toContainText('Dr. Weit Weg');                                                                  // 500 km away
  await card.locator('#bp-q').fill('Beispiel'); await card.locator('[data-a="bExtSearch"]').click();
  await expect(card).toContainText('Outside the pool'); await expect(card).toContainText('linkedin: not_supported');
  expect(((await call(request, 'GET', '/api/candidates?q=Beispiel')).json as any[]).length).toBe(0);                      // nothing saved yet
  await card.locator('[data-a="bExtAdd"]').first().click(); await expect(toast(page)).toContainText(/Added to the pool/);
  await expect.poll(async () => ((await call(request, 'GET', '/api/information-duty')).json as any[]).length).toBe(1);
  await page.locator('#live-pool [data-a="bDupDecide"][data-d="different"]').first().click(); await expect(toast(page)).toContainText(/Kept apart/);
  expect((await call(request, 'GET', '/api/duplicates')).json.filter((d: any) => d.a_id === a)).toHaveLength(0);
});

test('APP-31 saved searches with alerts on new matches; find contact data from the verification inbox @p1', async ({ page, request }) => {
  await trustReplies(request);
  const bounced = await mkCandidate(request, { name: 'Dr. Anna Beispiel', prof: 'doctor' }); await sendFirst(request, bounced.id, await mkPosition(request));
  await call(request, 'POST', '/api/replies', { candidate_id: bounced.id, text: 'Diese E-Mail-Adresse existiert nicht.', channel: 'email' });
  await open(page); await go(page, 'contact');
  await tab(page, 'contact', 'verifyinbox'); const inbox = page.locator('#verifyinbox'); await expect(inbox).toContainText('Dr. Anna Beispiel');
  await inbox.locator('[data-a="bFindContact"]').click(); await expect(toast(page)).toContainText(/Hit, the person is back to matched/);
  await expect.poll(async () => (await call(request, 'GET', `/api/candidates/${bounced.id}`)).json.state).toBe('matched');
  await go(page, 'search');
  const card = page.locator('#live-pool'); await card.locator('#bp-q').fill('Hinzu'); await card.locator('[data-a="bPoolSearch"]').click();
  await page.locator('[data-a="bSavedAdd"]').click(); await expect(toast(page)).toContainText(/Saved|Gespeichert/);
  const saved = page.locator('#saved-searches'); await expect(saved.locator('tbody tr')).toHaveCount(1);
  await saved.locator('[data-a="bSavedNotify"]').click(); await expect(toast(page)).toContainText(/alerted on new matches/);
  await mkCandidate(request, { name: 'Dr. Neu Hinzu', prof: 'doctor' }); await tick(request);
  expect(((await call(request, 'GET', '/api/alerts')).json as any[]).filter((a) => a.kind === 'saved_search_new').length).toBeGreaterThanOrEqual(1);
  await saved.locator('[data-a="bSavedDel"]').click(); await expect(saved.locator('tbody tr')).toHaveCount(0);
});

test('APP-32 unsolicited applications: add one by hand, the proposal is shown, accepting drafts the thank-you and sends nothing @p1', async ({ page, request }) => {
  await call(request, 'POST', '/api/positions', { title: 'Kardiologin/Kardiologe (m/w/d)', state: 'open', requirements: 'Kardiologie' });
  await open(page); await go(page, 'replies');
  const card = page.locator('#applications'); await expect(card).toContainText(/No new applications|Keine neuen/);
  await card.locator('summary', { hasText: 'Add an application by hand' }).click();
  await card.locator('#ba-email').fill('lena.beispielfrau@mail.example');
  await card.locator('#ba-text').fill('Ich bewerbe mich als Fachärztin für Kardiologie. Approbation und Lebenslauf liegen bei. Ich wohne in Düsseldorf.\nMit freundlichen Grüßen\nDr. Lena Beispielfrau');
  await card.locator('[data-a="bAppAdd"]').click(); await expect(toast(page)).toContainText(/Read: Application|Gelesen: Bewerbung/);
  const row = page.locator('#applications tr[data-app]'); await expect(row).toContainText('Dr. Lena Beispielfrau'); await expect(row).toContainText(/Kardiologie|kardiologie/); await expect(row).toContainText('Düsseldorf');
  expect((await call(request, 'GET', '/api/candidates')).json.some((c: any) => c.name.includes('Beispielfrau'))).toBe(false);          // proposal only
  await row.locator('[data-a="bAppAccept"]').click(); await expect(toast(page)).toContainText(/Accepted|Übernommen/);
  await expect.poll(async () => (await call(request, 'GET', '/api/candidates')).json.some((c: any) => c.name.includes('Beispielfrau') && c.state === 'applied')).toBe(true);
  expect((await call(request, 'GET', '/api/messages?state=draft')).json.some((m: any) => m.kind === 'ack')).toBe(true);
  expect((await call(request, 'GET', '/api/messages?state=sent')).json.some((m: any) => m.kind === 'ack')).toBe(false);                  // nothing sent
});

test('APP-36 a recruiting.ki lead without a known profession: the row asks for doctor or MFA before accepting @p1', async ({ page, request }) => {
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [{ id: 'ap-7', name: 'Testbewerber Sieben', email: 'sieben@mail.example', source: 'facebook_lead', additional_data: {} }] } });
  await call(request, 'POST', '/api/recruitingki/sync', {});
  await open(page); await go(page, 'replies');
  const row = page.locator('#applications tr[data-app]'); await expect(row).toHaveCount(1);
  await row.locator('[data-a="bAppAccept"]').click(); await expect(toast(page)).toContainText(/choose the profession|Beruf wählen/);
  await row.locator('select[id^="ba-prof-"]').selectOption('doctor'); await row.locator('[data-a="bAppAccept"]').click();
  await expect(toast(page)).toContainText(/Accepted|Übernommen/);
  expect((await call(request, 'GET', '/api/candidates')).json.find((c: any) => c.name === 'Testbewerber Sieben')).toMatchObject({ prof: 'doctor' });
});

test('APP-37 every button has a tooltip; it shows ABOVE the button on hover and on keyboard focus, in the chosen language, with no native tooltip as well @p1', async ({ page, request }) => {
  await page.goto(URL);
  const login = page.locator('[data-a="blogin"]'); await expect(login).toHaveAttribute('data-tip', /.+/); await expect(login).not.toHaveAttribute('title', /.*/);
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  await open(page);
  for (const v of ['overview', 'search', 'ads', 'pipeline', 'contact', 'roles', 'replies', 'decisions', 'metrics', 'usage', 'settings']) {
    await go(page, v);
    const bare = await page.evaluate(() => [...document.querySelectorAll('#app button, #app .btn, #app [data-a]')].filter((e) => (e as HTMLElement).offsetParent !== null && !e.getAttribute('data-tip')).map((e) => (e as HTMLElement).dataset.a || (e as HTMLElement).textContent?.trim()));
    expect(bare, 'buttons without a tooltip on ' + v).toEqual([]);
  }
  for (const k of ['set-timers', 'set-search', 'set-rki']) {                                                                                   // the server-only tabs too
    await tab(page, 'settings', k);
    const bare = await page.evaluate(() => [...document.querySelectorAll('#app button, #app .btn, #app [data-a]')].filter((e) => (e as HTMLElement).offsetParent !== null && !e.getAttribute('data-tip')).map((e) => (e as HTMLElement).dataset.a || e.textContent));
    expect(bare, 'buttons without a tooltip on settings/' + k).toEqual([]);
  }
  const btn = page.locator('#set-rki [data-a="bRkiKey"]');
  await btn.hover();
  const box = page.locator('#tipbox'); await expect(box).toHaveClass(/on/); await expect(box).toContainText(/encrypted/);
  const [b, k] = [await btn.boundingBox(), await box.boundingBox()];
  expect(k!.y + k!.height).toBeLessThanOrEqual(b!.y);                                                                          // above the button
  await page.mouse.move(1, 1); await expect(box).not.toHaveClass(/on/);
  await page.locator('#set-rki #rki-key').focus(); await page.keyboard.press('Tab');                                           // keyboard: the eye button gets focus
  await expect(box).toHaveClass(/on/); await expect(box).toContainText(/Show input/);
  await page.keyboard.press('Escape'); await expect(box).not.toHaveClass(/on/);
  await page.locator('[data-a="lang"][data-l="de"]').click(); await go(page, 'settings'); await tab(page, 'settings', 'set-rki');
  await page.locator('#set-rki [data-a="bRkiKey"]').hover(); await expect(box).toContainText(/verschlüsselt/);
});

test('APP-38 menu badges count the server to-dos, not the browser sample data, and match the page headings @p1', async ({ page, request }) => {
  const badge = (v: string) => page.locator(`nav [data-v="${v}"] .tag`);
  await open(page);
  for (const v of ['contact', 'replies', 'decisions', 'search']) await expect(badge(v)).toHaveCount(0);                     // empty server: no badges, whatever the sample data holds
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_email: 'eins@mail.example', from_name: 'Testbewerberin Eins' });
  const two = await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Düsseldorf.', from_email: 'zwei@mail.example', from_name: 'Testbewerberin Zwei' });
  await page.reload(); await page.waitForLoadState('networkidle');
  await expect(badge('replies')).toHaveText('2');
  await call(request, 'POST', `/api/applications/${two.json.id}/accept`, {});                                                     // makes a thank-you draft
  await go(page, 'contact');
  await expect(badge('replies')).toHaveText('1'); await expect(badge('contact')).toHaveText('1');
  await tab(page, 'contact', 'approval'); await expect(page.locator('#approval h2')).toContainText('(1)');                                                              // same number as the heading
});

test('APP-39 the suggested profession is pre-selected with its reason; a person can change it before accepting @p1', async ({ page, request }) => {
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/jobs', { data: { jobs: [{ id: 'J-1', title: 'Fachärztin/Facharzt Allgemeinmedizin (m/w/d)', status: 'published', apply: { list_id: 'L-1' } }] } });
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [{ id: 'ap-8', name: 'Testbewerberin Acht', email: 'acht@mail.example', source: 'facebook_lead', list_id: 'L-1', additional_data: {} }] } });
  await call(request, 'POST', '/api/recruitingki/sync', {});
  await open(page); await go(page, 'replies');
  const row = page.locator('#applications tr[data-app]'); await expect(row).toHaveCount(1);
  await expect(row.locator('select[id^="ba-prof-"]')).toHaveValue('doctor');
  await expect(row.locator('.prof-why')).toHaveCount(0);                                                                       // no line under the field
  const sel = row.locator('select[id^="ba-prof-"]');
  await expect(sel).toHaveAttribute('data-tip', /Suggested from job: „Fachärztin\/Facharzt Allgemeinmedizin/); await expect(sel).not.toHaveAttribute('title', /.*/);
  await sel.hover(); await expect(page.locator('#tipbox')).toContainText(/Profession for accepting.*Suggested from job/);
  await row.locator('select[id^="ba-prof-"]').selectOption('mfa'); await row.locator('[data-a="bAppAccept"]').click();
  await expect(toast(page)).toContainText(/Accepted/);
  expect((await call(request, 'GET', '/api/candidates')).json.find((c: any) => c.name === 'Testbewerberin Acht')).toMatchObject({ prof: 'mfa' });
});

test('APP-40 the name of an applicant and of a pool person is a link to a normal Google search in a new tab, with the tooltip above it and no app address sent; without a name the text stays plain @p1', async ({ page, request }) => {
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_email: 'eins@mail.example', from_name: 'Testbewerberin Eins' });
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_email: 'ohnename@mail.example' });
  await mkCandidate(request, { name: 'Dr. Testarzt <Zwei>', prof: 'doctor', email: 'zwei@mail.example' });
  await open(page); await go(page, 'replies');
  await expect(page.locator('a.gbtn')).toHaveCount(0);                                                                           // no separate button any more
  const g = page.locator('#applications tr[data-app] a.gname');
  await expect(g).toHaveCount(1); await expect(g).toHaveText('Testbewerberin Eins');
  await expect(g).toHaveAttribute('target', '_blank'); await expect(g).toHaveAttribute('rel', 'noopener noreferrer');
  const href = await g.getAttribute('href'); expect(href).toMatch(/^https:\/\/www\.google\.com\/search\?q=/);
  expect(decodeURIComponent(href!.split('q=')[1])).toBe('"Testbewerberin Eins" MFA Neuss');                                  // name, profession, town
  await expect(g).toHaveAttribute('data-tip', /Opens a normal Google search in a new tab/); await expect(g).not.toHaveAttribute('title', /.*/);
  await expect(page.locator('#applications tr[data-app]').filter({ hasText: 'ohnename@mail.example' }).locator('b a')).toHaveCount(0);   // no name: plain text
  await g.hover(); await expect(page.locator('#tipbox')).toContainText('Opens a normal Google search');
  const gb = await g.boundingBox(), tb = await page.locator('#tipbox').boundingBox(); expect(tb!.y + tb!.height).toBeLessThanOrEqual(gb!.y + 1);   // above the name
  await page.mouse.move(0, 0); await g.focus(); await expect(page.locator('#tipbox')).toHaveClass(/on/);                           // keyboard focus too
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.route('https://www.google.com/**', (r) => r.fulfill({ body: 'ok' })).then(() => g.click())]);
  expect(popup.url()).toContain('google.com/search'); await popup.close();
  await go(page, 'search'); await page.locator('#bp-q').fill('Testarzt'); await page.locator('[data-a="bPoolSearch"]').click();
  const pg = page.locator('a.gname').first(); await expect(pg).toHaveText('Dr. Testarzt <Zwei>');                                    // escaped, shown as text
  expect(decodeURIComponent((await pg.getAttribute('href'))!.split('q=')[1])).toContain('doctor');
});

test('APP-41 recruiting.ki down: the Replies card says so (DE and EN) with the last successful read, and still lists the saved applicants after a reload @p1', async ({ page, request }) => {
  const rki = simBase('recruitingki');
  await request.post(API + '/test/clock', { data: { now: '2026-03-02T09:00:00Z' } });
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  await request.post(rki + '/__sim/recruitingki/applicants', { data: { applicants: [1, 2].map((n) => ({ id: 'ap-' + n, name: 'Testbewerberin ' + n, email: `b${n}@mail.example`, source: 'facebook_lead', additional_data: { qualification: 'MFA' } })) } });
  await call(request, 'POST', '/api/recruitingki/sync', {});
  await request.post(API + '/test/clock', { data: { now: '2026-03-02T11:00:00Z' } });
  await request.post(rki + '/__sim/fault', { data: { service: 'recruitingki', mode: '500' } });
  await open(page); await go(page, 'replies');
  await expect(page.locator('#rki-line')).toContainText('connected');
  await page.locator('#rki-line [data-a="bRkiSync"]').click();                                                                      // the read fails
  const line = page.locator('#rki-line');
  await expect(line).toContainText('recruiting.ki cannot be reached'); await expect(line).toContainText('Showing the applications saved in our own database');
  await expect(line).toContainText(/Last successful read: .*09:00|Last successful read: .*10:00/);                                   // 09:00 UTC, shown in local time
  await expect(page.locator('#applications tr[data-app]')).toHaveCount(2);
  await page.reload(); await page.waitForLoadState('networkidle'); await go(page, 'replies');
  await expect(page.locator('#applications tr[data-app]')).toHaveCount(2); await expect(page.locator('#applications')).toContainText('Testbewerberin 1');
  await expect(line).toContainText('recruiting.ki cannot be reached');
  await page.locator('[data-a="lang"][data-l="de"]').click();                                                                            // German
  await expect(line).toContainText('recruiting.ki nicht erreichbar'); await expect(line).toContainText('gespeicherten Bewerbungen aus unserer Datenbank');
  await request.post(rki + '/__sim/fault', { data: { service: 'recruitingki', mode: 'off' } });
});

test('APP-42 the pencil corrects an applicant; the corrected value shows with an "edited" mark; the switch shows both and is remembered; a field resets to the original @p1', async ({ page, request }) => {
  const r = await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.\nGruß\nSara Tippfehler', from_email: 'sara@mail.example' });
  await open(page); await go(page, 'replies');
  const row = page.locator(`#applications tr[data-app="${r.json.id}"]`);
  const pen = row.locator('[data-a="bAppEdit"]'); await expect(pen).toHaveAttribute('aria-label', 'Correct the details'); await expect(pen).toHaveAttribute('data-tip', /original is kept/);
  await pen.click();
  const form = page.locator(`tr[data-fix="${r.json.id}"]`); await expect(form).toBeVisible();
  await expect(form.locator(`#bf-name-${r.json.id}`)).toHaveValue('Sara Tippfehler');
  await form.locator(`#bf-name-${r.json.id}`).fill('Sara Richtig'); await form.locator(`#bf-email-${r.json.id}`).fill('richtig@mail.example');
  await form.locator(`#bf-prof-${r.json.id}`).selectOption('doctor');
  await form.locator('[data-a="bAppFixSave"]').click();
  await expect(toast(page)).toContainText('The original is kept'); await expect(form).toHaveCount(0);
  await expect(row.locator('a.gname')).toHaveText('Sara Richtig');                                                                  // the Google link uses the correction
  expect(decodeURIComponent((await row.locator('a.gname').getAttribute('href'))!.split('q=')[1])).toContain('"Sara Richtig" doctor');
  await expect(row.locator('[data-edited]')).toHaveCount(3); await expect(row.locator('[data-orig]')).toHaveCount(0);
  await expect(row.locator('select[id^="ba-prof-"]')).toHaveValue('doctor');                                                          // the profession pre-selection too
  await expect(page.locator('#app-viewsw [data-v="fixed"]')).toHaveClass(/on/);
  await page.locator('#app-viewsw [data-v="both"]').click();
  await expect(row.locator('[data-orig="name"]')).toContainText('original: Sara Tippfehler'); await expect(row.locator('[data-orig="prof"]')).toContainText('MFA');
  await page.reload(); await page.waitForLoadState('networkidle'); await go(page, 'replies');                                       // the choice is remembered
  await expect(page.locator('#app-viewsw [data-v="both"]')).toHaveClass(/on/); await expect(row.locator('[data-orig="email"]')).toContainText('sara@mail.example');
  await row.locator('[data-a="bAppEdit"]').click();
  await form.locator('[data-a="bAppFixReset"][data-f="name"]').click();                                                              // back to the original
  await expect(row.locator('a.gname')).toHaveText('Sara Tippfehler'); await expect(row.locator('[data-edited="name"]')).toHaveCount(0);
  await form.locator(`#bf-email-${r.json.id}`).fill('kein-at'); await form.locator('[data-a="bAppFixSave"]').click();
  await expect(toast(page)).toContainText(/not a valid address/);
  await expect(form.locator(`#bf-email-${r.json.id}`)).toHaveValue('kein-at');                                                   // the form stays, with what was typed
  await form.locator('[data-a="bAppFixCancel"]').click(); await expect(form).toHaveCount(0);
  await page.locator('#app-viewsw [data-v="fixed"]').click();
});

test('APP-43 Accept, Not suitable and Spam are icon buttons with their words as tooltip and name; spam keeps the data and can be put back from the Dismissed list; a reset keeps typing in other fields @p1', async ({ page, request }) => {
  const a = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.\nGruß\nSara Spam', from_email: 'spam@mail.example' })).json.id;
  const b = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.\nGruß\nTom Tipp', from_email: 'tom@mail.example' })).json.id;
  await open(page); await go(page, 'replies');
  const row = page.locator(`#applications tr[data-app="${a}"]`);
  for (const [act, name] of [['bAppAccept', 'Accept + draft thanks'], ['bAppDismiss[data-r="not_suitable"]', 'Not suitable'], ['bAppDismiss[data-r="spam"]', 'Spam']] as const) {
    const sel = act.includes('[') ? `[data-a="${act.replace('[', '"][')}` : `[data-a="${act}"]`;
    const btn = row.locator(sel);
    await expect(btn).toHaveAttribute('aria-label', name); await expect(btn).toHaveAttribute('data-tip', new RegExp('^' + name.replace('+', '\\+')));
    await expect(btn.locator('svg')).toHaveCount(1); await expect(btn).not.toContainText(name);                                      // an icon, not words
    const bx = await btn.boundingBox(); expect(bx!.width).toBeGreaterThanOrEqual(40); expect(bx!.height).toBeGreaterThanOrEqual(40);  // big enough to tap
  }
  await expect(page.getByRole('button', { name: 'Spam' }).first()).toBeVisible();                                                     // found by its name
  await row.locator('[data-a="bAppDismiss"][data-r="spam"]').focus(); await page.keyboard.press('Enter');                             // keyboard, one step
  await expect(toast(page)).toContainText('Marked as spam'); await expect(row).toHaveCount(0);
  expect((await call(request, 'GET', `/api/applications/${a}`)).json).toMatchObject({ state: 'dismissed', from_email: 'spam@mail.example' });
  const gone = page.locator('#apps-gone'); await expect(gone.locator('summary')).toContainText('Dismissed (1)');
  await gone.locator('summary').click(); const g = gone.locator(`tr[data-gone="${a}"]`);
  await expect(g).toContainText('Sara Spam'); await expect(g).toContainText('Spam');
  await g.locator('[data-a="bAppRestore"]').click();
  await expect(toast(page)).toContainText('Put back'); await expect(row).toHaveCount(1); await expect(gone.locator('summary')).toContainText('Dismissed (0)');
  const rb = page.locator(`#applications tr[data-app="${b}"]`);                                                                       // pencil: a reset keeps typing elsewhere
  await rb.locator('[data-a="bAppEdit"]').click(); const form = page.locator(`tr[data-fix="${b}"]`);
  await form.locator(`#bf-name-${b}`).fill('Tom Richtig'); await form.locator('[data-a="bAppFixSave"]').click(); await expect(form).toHaveCount(0);
  await rb.locator('[data-a="bAppEdit"]').click();
  await form.locator(`#bf-town-${b}`).fill('Krefeld'); await form.locator(`#bf-email-${b}`).fill('tom.neu@mail.example');           // typed, not saved
  await form.locator('[data-a="bAppFixReset"][data-f="name"]').click();
  await expect(rb.locator('a.gname')).toHaveText('Tom Tipp');
  await expect(form.locator(`#bf-name-${b}`)).toHaveValue('Tom Tipp');
  await expect(form.locator(`#bf-town-${b}`)).toHaveValue('Krefeld'); await expect(form.locator(`#bf-email-${b}`)).toHaveValue('tom.neu@mail.example');
});

test('APP-44 Settings: the owner sets the retention period; a shorter one first shows what would be deleted and asks in the page; managers see it read-only @p1', async ({ page, request, browser }) => {
  const app = (await call(request, 'POST', '/api/applications/inbound', { channel: 'email', from_email: 'alt@mail.example', text: 'Ich bewerbe mich als MFA in Neuss.\nGruß\nAlt Person' })).json.id;
  await call(request, 'POST', `/api/applications/${app}/dismiss`, { reason: 'not_suitable' });
  const now = (await call(request, 'GET', '/api/state')).json.now as string;
  await request.post(API + '/test/clock', { data: { now: new Date(Date.parse(now) + 75 * 86400_000).toISOString().replace(/\.\d+Z$/, 'Z') } });
  let dialogs = 0; page.on('dialog', (d) => { dialogs++; d.dismiss(); });
  await open(page); await go(page, 'settings'); await tab(page, 'settings', 'set-timers');
  const card = page.locator('#set-retention'), inp = card.locator('#ret-months');
  await expect(card).toContainText('Delete data of rejected applicants after (months)'); await expect(card).toContainText('not people in the talent pool');
  await expect(inp).toHaveValue('6');
  await inp.fill('12'); await card.locator('[data-a="bRetSave"]').click();                                                           // longer: saved at once
  await expect(toast(page)).toContainText('Retention: 12 months'); await expect(card.locator('#ret-confirm')).toHaveCount(0);
  await inp.fill('2'); await card.locator('[data-a="bRetSave"]').click();                                                            // shorter: asks first
  const conf = card.locator('#ret-confirm'); await expect(conf).toContainText('12 → 2 months'); await expect(conf).toContainText('1 dismissed applications'); await expect(conf).toContainText('0 rejected candidates');
  await conf.locator('[data-a="bRetCancel"]').click(); await expect(conf).toHaveCount(0);
  expect((await call(request, 'GET', '/api/state')).json.retention_months).toBe(12);
  await inp.fill('2'); await card.locator('[data-a="bRetSave"]').click(); await card.locator('#ret-confirm [data-a="bRetConfirm"]').click();
  await expect(toast(page)).toContainText('Retention: 2 months'); expect((await call(request, 'GET', '/api/state')).json.retention_months).toBe(2);
  await inp.fill('-1'); await card.locator('[data-a="bRetSave"]').click(); await expect(toast(page)).toContainText('whole number from 1 to 24');
  expect(dialogs).toBe(0);                                                                                                            // no browser dialog
  await page.locator('[data-a="lang"][data-l="de"]').click(); await expect(card).toContainText('Daten abgelehnter Bewerber löschen nach (Monaten)');
  await page.locator('[data-a="lang"][data-l="en"]').click();
  const ctx = await browser.newContext(); const mp = await ctx.newPage();                                                      // the manager, in a browser of their own
  await open(mp, MANAGER); await go(mp, 'settings'); await tab(mp, 'settings', 'set-timers');
  const mcard = mp.locator('#set-retention'), minp = mcard.locator('#ret-months');
  await expect(minp).toHaveAttribute('aria-readonly', 'true'); expect(await minp.evaluate((e: any) => e.readOnly)).toBe(true); await expect(mcard.locator('[data-a="bRetSave"]')).toHaveCount(0); await expect(mcard).toContainText('Only the owner');
  await expect(minp).toHaveValue('2'); await ctx.close();
});

test('APP-45 recruiting.ki is its own Settings tab with its own address; the retention card is only in the Timers tab; nothing shows above the tabs @p1', async ({ page }) => {
  await open(page); await go(page, 'settings');
  const t = page.locator('.vtabs [data-a="vtab"][data-view="settings"]');
  await expect(t.filter({ hasText: 'recruiting.ki' })).toHaveCount(1); await expect(t.filter({ hasText: 'Ads & Meta' })).toHaveCount(1);
  await expect(page.locator('#set-rki')).toHaveCount(0); await expect(page.locator('#set-retention')).toHaveCount(0);           // not above the first tab
  const first = (await page.locator('.vtabs').boundingBox())!.y;
  await tab(page, 'settings', 'set-rki');
  await expect(page.locator('#set-rki')).toBeVisible(); await expect(page.locator('#set-retention')).toHaveCount(0);
  await expect(t.filter({ hasText: 'recruiting.ki' })).toHaveAttribute('aria-selected', 'true');
  expect((await page.locator('#set-rki').boundingBox())!.y).toBeGreaterThan(first);                                               // below the tab row
  await expect(page).toHaveURL(/#\/settings\/set-rki$/);
  await page.reload(); await page.waitForLoadState('networkidle');                                                                 // a reload stays on the tab
  await expect(page.locator('#set-rki')).toBeVisible(); await expect(t.filter({ hasText: 'recruiting.ki' })).toHaveAttribute('aria-selected', 'true');
  await tab(page, 'settings', 'set-timers');
  await expect(page.locator('#set-retention')).toBeVisible(); await expect(page.locator('#set-rki')).toHaveCount(0);
  await tab(page, 'settings', 'set-google'); await expect(page.locator('#set-retention')).toHaveCount(0);
  await t.filter({ hasText: 'recruiting.ki' }).focus(); await page.keyboard.press('Enter'); await expect(page.locator('#set-rki')).toBeVisible();   // keyboard
  await page.goto(page.url().replace(/#.*$/, '') + '#/settings/set-rki'); await page.waitForLoadState('networkidle');            // a direct link opens the tab
  await expect(page.locator('#set-rki')).toBeVisible();
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/state', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });      // server data not there yet
  await page.reload(); await expect(page.locator('#set-rki')).toHaveCount(0);
  await expect(page.locator('#set-rki')).toBeVisible({ timeout: 10000 });                                                          // the tab comes when the data does
  expect(errors).toEqual([]);
});

test('APP-35 the eye on secret fields: hidden by default, shows and hides the typed token or key, starts hidden again after a redraw, disabled where the field is @p1', async ({ page }) => {
  await page.goto(URL);
  const tok = page.locator('#btoken'), eye = page.locator('[data-eye="btoken"]');
  await expect(tok).toHaveAttribute('type', 'password'); await expect(eye).toHaveAttribute('aria-pressed', 'false');
  await tok.fill('wrong'); await eye.click();
  await expect(tok).toHaveAttribute('type', 'text'); await expect(tok).toHaveValue('wrong'); await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await eye.click(); await expect(tok).toHaveAttribute('type', 'password');
  await tok.fill(OWNER); await page.locator('[data-a="blogin"]').click(); await expect(page.locator('nav.nav')).toBeVisible();     // the eye does not get in the way of signing in
  await page.locator('[data-a="lang"][data-l="en"]').click(); await page.waitForLoadState('networkidle');
  await go(page, 'settings'); await tab(page, 'settings', 'set-rki');
  const key = page.locator('#rki-key'), keye = page.locator('[data-eye="rki-key"]');
  await expect(key).toHaveAttribute('type', 'password');
  await key.fill('rki_live_example'); await keye.click(); await expect(key).toHaveAttribute('type', 'text'); await expect(key).toHaveValue('rki_live_example');
  await go(page, 'replies'); await go(page, 'settings'); await tab(page, 'settings', 'set-rki');
  await expect(page.locator('#rki-key')).toHaveAttribute('type', 'password');                                                   // a redraw starts hidden
  await page.evaluate((t) => localStorage.setItem('praxis.token', t), MANAGER); await page.reload(); await go(page, 'settings'); await tab(page, 'settings', 'set-rki');
  await expect(page.locator('[data-eye="rki-key"]')).toBeDisabled();
});

test('APP-34 recruiting.ki on the Settings page: the owner saves the key (tested at once, never shown), sets up the webhook, changes the interval and removes the key; a manager only sees the status @p1', async ({ page, request }) => {
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [{ id: 'ap-9', name: 'Testbewerberin Neun', email: 'neun@mail.example', location: 'Neuss', source: 'Facebook', additional_data: { position: 'MFA (m/w/d)' } }] } });
  await open(page); await go(page, 'settings'); await tab(page, 'settings', 'set-rki');
  const card = page.locator('#set-rki'); await expect(card).toContainText(/not connected|nicht verbunden/);
  await card.locator('#rki-key').fill('wrong-key'); await card.locator('[data-a="bRkiKey"]').click();
  await expect(toast(page)).toContainText(/could not be read|konnte nicht gelesen/);                                           // saved, but the test read failed
  await expect(card.locator('#rki-status')).toContainText(/refused/);
  await card.locator('#rki-key').fill('rki-test-key'); await card.locator('[data-a="bRkiKey"]').click();
  await expect(toast(page)).toContainText(/read: 1 new|gelesen: 1 neu/);
  await expect(card.locator('#rki-status')).toContainText(/connected|verbunden/); await expect(card.locator('#rki-status')).toContainText('…-key');
  await expect(card.locator('#rki-key')).toHaveValue('');                                                                       // the key is not kept in the page
  expect(await page.content()).not.toContain('rki-test-key');
  await card.locator('[data-a="bRkiHook"]').click(); await expect(toast(page)).toContainText(/verified/);
  await expect(card.locator('#rki-status')).toContainText(/Webhook active|Webhook aktiv/);
  await card.locator('#rki-mins').fill('30'); await card.locator('[data-a="bRkiMins"]').click(); await expect(toast(page)).toContainText(/Saved|Gespeichert/);
  expect((await call(request, 'GET', '/api/recruitingki')).json.sync_minutes).toBe(30);
  await page.evaluate((t) => localStorage.setItem('praxis.token', t), MANAGER); await page.reload(); await go(page, 'settings'); await tab(page, 'settings', 'set-rki');
  await expect(page.locator('#set-rki #rki-status')).toContainText(/connected|verbunden/);
  await expect(page.locator('#set-rki #rki-key')).toBeDisabled(); await expect(page.locator('#set-rki [data-a="bRkiDel"]')).toBeDisabled();
  await page.evaluate((t) => localStorage.setItem('praxis.token', t), OWNER); await page.reload(); await go(page, 'settings'); await tab(page, 'settings', 'set-rki');
  await page.locator('#set-rki [data-a="bRkiDel"]').click(); await expect(toast(page)).toContainText(/Key removed|Schlüssel entfernt/);
  await expect(page.locator('#set-rki')).toContainText(/not connected|nicht verbunden/);
  expect((await call(request, 'GET', '/api/recruitingki')).json.connected).toBe(false);
});

test('APP-33 recruiting.ki: the Replies page shows the connection, "Read now" brings its applicants in as proposals with the source, a refused key shows the error @p1', async ({ page, request }) => {
  await open(page); await go(page, 'replies');
  await expect(page.locator('#rki-line')).toHaveCount(0);                                                                    // no key: no line
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [{ id: 'ap-1', name: 'Testbewerber Eins', email: 'eins@mail.example', phone: '+49 170 5550001', location: 'Neuss', source: 'Facebook', pipeline_status: 'neu', additional_data: { position: 'MFA (m/w/d)' }, created_at: '2026-12-20T09:00:00Z' }] } });
  await open(page); await go(page, 'replies');
  const line = page.locator('#rki-line'); await expect(line).toContainText(/connected|verbunden/);
  await line.locator('[data-a="bRkiSync"]').click(); await expect(toast(page)).toContainText(/recruiting.ki (read|gelesen): 1/);
  const row = page.locator('#applications tr[data-app]'); await expect(row).toHaveCount(1); await expect(row).toContainText('Testbewerber Eins'); await expect(row).toContainText('recruiting.ki');
  expect((await call(request, 'GET', '/api/candidates')).json.some((c: any) => c.name.includes('Testbewerber'))).toBe(false);   // a proposal only
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'wrong' });
  await line.locator('[data-a="bRkiSync"]').click(); await expect(toast(page)).toContainText(/could not be read|konnte nicht gelesen/);
});

test('APP-46 web search settings (SRC-34): owner picks the provider, stores a key it never sees again, tests it; a wrong key shows a clear message in German; a manager only reads @p1', async ({ page, request, browser }) => {
  await open(page, OWNER, 'de'); await go(page, 'settings'); await tab(page, 'settings', 'set-search');
  const card = page.locator('#set-search');
  await expect(card.locator('#ws-google')).toContainText('in Gebrauch');                                                       // the test server already has a Google key
  await card.locator('#ws-key-brave').fill('brv-test-key-4321'); await card.locator('#ws-brave [data-a="bWsKey"]').click();
  await expect(card.locator('#ws-brave')).toContainText('…4321');
  await expect(card.locator('#ws-key-brave')).toHaveValue('');
  await card.locator('#ws-prov').selectOption('brave'); await card.locator('[data-a="bWsProv"]').click();
  await expect(card.locator('#ws-brave')).toContainText('in Gebrauch');
  await card.locator('#ws-brave [data-a="bWsTest"]').click();
  await expect(card.locator('#ws-test-brave')).toContainText('Test erfolgreich: 2 Treffer');
  await request.post(simBase('brave') + '/__sim/fault', { data: { service: 'brave', mode: 'badkey' } });
  await card.locator('#ws-brave [data-a="bWsTest"]').click();
  await expect(card.locator('#ws-test-brave')).toContainText('lehnt den Schlüssel ab');
  await card.locator('#ws-day-brave').fill('50'); await card.locator('#ws-bud-brave').fill('2,50'); await card.locator('#ws-brave [data-a="bWsLimits"]').click();
  await expect.poll(async () => (await call(request, 'GET', '/api/websearch')).json.providers.find((p: any) => p.id === 'brave')).toMatchObject({ daily_limit: 50, budget_cents: 250 });
  expect(await page.content()).not.toContain('brv-test-key');
  // a failing web search does not block the role search page: the message is shown where the results would be
  await mkPosition(request);
  await go(page, 'roles'); await tab(page, 'roles', 'rmatch'); await page.locator('[data-a="bMatch"]').click();
  await expect(page.locator('#bm-err')).toContainText('lehnt den Schlüssel ab');
  await expect(page.locator('[data-a="bMatch"]')).toBeEnabled();
  await tab(page, 'roles', 'rlist'); await expect(page.locator('#rlist')).toBeVisible();
  const ctx = await browser.newContext(); const mp = await ctx.newPage();
  await open(mp, MANAGER, 'en'); await go(mp, 'settings'); await tab(mp, 'settings', 'set-search');
  await expect(mp.locator('#set-search #ws-prov')).toBeDisabled();
  await expect(mp.locator('#set-search')).toContainText('Only the owner can change this.');
  await ctx.close();
});

test('APP-47 WhatsApp button (INB-11): only next to a mobile number; opens wa.me with the number and a short text, no opener, no referrer; nothing before the click; audited as opened @p1', async ({ page, request }) => {
  await page.addInitScript(() => { (window as any).__opened = []; window.open = ((u: string, t: string, f: string) => { (window as any).__opened.push([u, t, f]); return null; }) as any; });
  await page.route(/wa\.me/, (r) => r.abort());                                                                                    // never the real site
  const mk = async (mobile: string, text: string, name: string) => (await call(request, 'POST', '/api/applications/inbound', { text, from_name: name, from_email: name.replace(/\W/g, '').toLowerCase() + '@mail.example', from_mobile: mobile })).json.id;
  const de = await mk('0171 1234567', 'Ich bewerbe mich als MFA in Neuss. Lebenslauf anbei.', 'Testbewerberin Wa');
  const en = await mk('+43 664 1234567', 'Dear team, I would like to apply for the MFA position. Please find my CV attached.', 'Test Applicant');
  const land = await mk('0211 1234567', 'Ich bewerbe mich als MFA in Düsseldorf.', 'Testbewerber Festnetz');
  const waReq: string[] = []; page.on('request', (r) => { if (/wa\.me/.test(r.url())) waReq.push(r.url()); });
  await open(page, OWNER, 'de'); await go(page, 'replies');
  const btn = (id: number) => page.locator(`#applications tr[data-app="${id}"] [data-a="bAppWa"]`);
  await expect(btn(de)).toHaveAttribute('aria-label', 'In WhatsApp öffnen');
  await expect(btn(en)).toHaveCount(1);
  await expect(btn(land)).toHaveCount(0);
  await expect(btn(de).locator('svg')).toHaveCount(1);                                                                            // inline icon, nothing loaded
  expect(waReq).toEqual([]);
  // the click opens the panel (SET-22): template, finished text, then WhatsApp with exactly that text
  const sent: string[] = [];
  for (const id of [de, en]) {
    await btn(id).click(); const panel = page.locator(`tr[data-cmp="${id}"]`); await expect(panel).toBeVisible();
    const ta = panel.locator('textarea[data-c="bCmpText"]'); await expect(ta).toBeFocused(); sent.push(await ta.inputValue());
    expect(await page.evaluate(() => (window as any).__opened.length)).toBe(sent.length - 1);                  // nothing opened before the click
    await panel.locator('[data-a="bCmpGo"]').click(); await expect(panel).toHaveCount(0);
  }
  const opened = await page.evaluate(() => (window as any).__opened);
  expect(sent[0]).toMatch(/^Guten Tag Testbewerberin Wa,\s+vielen Dank für Ihre Bewerbung/); expect(sent[1]).toMatch(/^Hello Test Applicant,\s+thank you for your application/);
  expect(opened[0]).toEqual(['https://wa.me/491711234567?text=' + encodeURIComponent(sent[0]), '_blank', 'noopener,noreferrer']);
  expect(decodeURIComponent(opened[1][0].split('text=')[1])).toBe(sent[1]);
  expect(opened[1][0]).toContain('https://wa.me/436641234567?');
  await expect.poll(async () => (await call(request, 'GET', '/api/audit')).json.filter((x: any) => x.action === 'whatsapp_opened').length).toBe(2);
  expect((await call(request, 'GET', '/api/applications/' + de)).json.state).toBe('new');
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await expect(btn(de)).toHaveAttribute('aria-label', 'Open in WhatsApp');
});

test('APP-48 Esc closes the pencil form like Cancel (INB-10): from a field, right after opening, with the focus outside; a tooltip or the bell on top closes first; not during IME or a save; focus back on the pencil @p1', async ({ page, request }) => {
  const id = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin Esc', from_email: 'esc@mail.example', from_mobile: '0171 1234567' })).json.id;
  await open(page, OWNER, 'de'); await go(page, 'replies');
  const pencil = page.locator(`#applications [data-a="bAppEdit"][data-id="${id}"]`), form = page.locator(`#applications tr[data-fix="${id}"]`);
  const onPencil = () => page.evaluate((i) => { const a = document.activeElement as HTMLElement; return a?.dataset.a === 'bAppEdit' && a.dataset.id === String(i); }, id);
  const stored = async () => (await call(request, 'GET', '/api/applications/' + id)).json;
  // 1. typing, then Esc in the field: closed, nothing saved, typing dropped, focus on the pencil
  await pencil.click(); await expect(form).toBeVisible();
  await page.locator(`#bf-name-${id}`).fill('Neuer Name'); await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0); expect(await onPencil()).toBe(true);
  expect((await stored()).from_name).toBe('Testbewerberin Esc'); expect((await stored()).fixed || {}).toEqual({});
  await pencil.click(); await expect(page.locator(`#bf-name-${id}`)).toHaveValue('Testbewerberin Esc');      // the typing is gone
  // 2. right after opening (focus in the first field)
  await page.keyboard.press('Escape'); await expect(form).toHaveCount(0);
  // 3. the focus outside the form, on the page
  await pencil.click(); await page.locator('#applications h2').click(); await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  // 4. a tooltip on top: the first Esc closes only the tooltip
  await pencil.click(); await page.locator(`#bf-name-${id}`).focus();
  await page.locator(`${'#applications'} [data-a="bAppFixSave"][data-id="${id}"]`).focus();
  await expect(page.locator('#tipbox')).toHaveClass(/on/);
  await page.keyboard.press('Escape'); await expect(page.locator('#tipbox')).not.toHaveClass(/on/); await expect(form).toBeVisible();
  await page.keyboard.press('Escape'); await expect(form).toHaveCount(0); expect(await onPencil()).toBe(true);
  // 5. the bell's box on top: first Esc closes the box, the next one the form
  await pencil.click(); await page.locator('[data-a="bell"]').click(); await page.mouse.move(1, 400);
  await expect(page.locator('.bellp')).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.locator('.bellp')).toHaveCount(0); await expect(form).toBeVisible();
  await page.keyboard.press('Escape'); await expect(form).toHaveCount(0);
  // 6. an Esc that ends text composition does not close the form
  await pencil.click();
  await page.locator(`#bf-name-${id}`).evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })));
  await expect(form).toBeVisible();
  // 7. Cancel also puts the focus back on the pencil; its tooltip names Esc
  await expect(page.locator(`[data-a="bAppFixCancel"][data-id="${id}"]`)).toHaveAttribute('data-tip', /Esc/);
  await page.locator(`[data-a="bAppFixCancel"][data-id="${id}"]`).click(); await expect(form).toHaveCount(0); expect(await onPencil()).toBe(true);
  // 8. during a save, Esc does not make it look cancelled: the form stays until the save is done, and the value is saved
  let release!: () => void; const held = new Promise<void>((r) => { release = r; });
  await page.route(`**/api/applications/${id}/fix`, async (r) => { await held; await r.continue(); });
  await pencil.click(); await page.locator(`#bf-name-${id}`).fill('Gespeicherter Name');
  await page.locator(`[data-a="bAppFixSave"][data-id="${id}"]`).click();
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await expect(form).toBeVisible(); await expect(page.locator(`#bf-name-${id}`)).toHaveValue('Gespeicherter Name');
  release(); await expect(form).toHaveCount(0);
  await expect.poll(async () => (await stored()).from_name).toBe('Gespeicherter Name');
  // 9. Esc elsewhere with no form open changes nothing here
  await page.keyboard.press('Escape'); await expect(page.locator('#applications')).toBeVisible();
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await pencil.click(); await expect(page.locator(`[data-a="bAppFixCancel"][data-id="${id}"]`)).toHaveAttribute('data-tip', /Esc does the same/);
});

test('APP-49 recruiting.ki as the source (INB-12): its stored logo is a real link to the applicant there (UUID only, else the list), no opener, no referrer; nothing loaded from their site; keyboard; dismissed list too; a click changes nothing @p1', async ({ page, request, context }) => {
  const external: string[] = []; await context.route(/recruiting\.ki/, (r) => { external.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }); });   // never the real site
  const UUID = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';
  const ap = (id: string, n: string) => ({ id, name: n, email: n.replace(/\W/g, '').toLowerCase() + '@mail.example', phone: '+49 170 5550001', location: 'Neuss', source: 'Facebook', pipeline_status: 'neu', additional_data: { position: 'MFA (m/w/d)' }, created_at: '2026-12-14T08:00:00Z' });
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [ap(UUID, 'Testbewerberin Uuid'), ap('ap-7"><b>x', 'Testbewerber Ohneuuid')] } });
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json.imported).toBe(2);
  const pasted = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA.', from_name: 'Testbewerber Mail', from_email: 'mail@mail.example', source: 'email' })).json.id;
  const apps = (await call(request, 'GET', '/api/applications')).json; const byName = (n: string) => apps.find((x: any) => x.from_name === n).id;
  await open(page, OWNER, 'de'); await go(page, 'replies');
  const link = (id: number) => page.locator(`#applications tr[data-app="${id}"] a.rkilink`);
  const one = link(byName('Testbewerberin Uuid'));
  await expect(one).toHaveAttribute('href', 'https://app.recruiting.ki/bewerber/' + UUID);
  await expect(one).toHaveAttribute('target', '_blank'); await expect(one).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(one).toHaveAttribute('aria-label', 'recruiting.ki – öffnet diese Person in recruiting.ki');   // INB-15: the name says the source and where it leads
  await expect(one).toHaveAttribute('data-tip', 'recruiting.ki – öffnet diese Person in recruiting.ki');
  expect(await one.locator('img').getAttribute('src')).toMatch(/^data:image\/png;base64,/);
  await expect(page.locator(`#applications tr[data-app="${byName('Testbewerberin Uuid')}"] .tag`).filter({ hasText: /^recruiting\.ki$/ })).toHaveCount(0);   // the logo replaces the text label
  await expect(link(byName('Testbewerber Ohneuuid'))).toHaveAttribute('href', 'https://app.recruiting.ki/bewerber');      // not a UUID: the list, nothing of the id
  await expect(link(byName('Testbewerber Ohneuuid'))).toHaveAttribute('data-tip', /Bewerberliste/);
  await expect(link(pasted)).toHaveCount(0);
  expect(external).toEqual([]);                                                                                                      // the page loaded nothing from their site
  const box = await one.boundingBox(); expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(40);
  // keyboard: the link takes focus and Enter opens the applicant's page in a new tab
  const before = { apps: (await call(request, 'GET', '/api/applications?state=all')).json, audit: (await call(request, 'GET', '/api/audit')).json.length };
  await one.focus(); await expect(one).toBeFocused();
  const [pop] = await Promise.all([context.waitForEvent('page', { timeout: 8000 }), one.press('Enter')]);
  await pop.waitForLoadState().catch(() => {}); expect(pop.url()).toBe('https://app.recruiting.ki/bewerber/' + UUID);
  expect(await pop.evaluate(() => [window.opener === null, document.referrer])).toEqual([true, '']); await pop.close();
  expect((await call(request, 'GET', '/api/applications?state=all')).json).toEqual(before.apps);                                    // nothing changed here
  expect((await call(request, 'GET', '/api/audit')).json.length).toBe(before.audit);
  // dismissed list: the same link
  await call(request, 'POST', `/api/applications/${byName('Testbewerberin Uuid')}/dismiss`, { reason: 'not_suitable' });
  await page.reload(); await go(page, 'replies'); await page.locator('#apps-gone summary').click();
  await expect(page.locator(`#apps-gone tr[data-gone="${byName('Testbewerberin Uuid')}"] a.rkilink`)).toHaveAttribute('href', 'https://app.recruiting.ki/bewerber/' + UUID);
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await expect(page.locator(`#apps-gone a.rkilink`)).toHaveAttribute('data-tip', 'recruiting.ki – opens this applicant in recruiting.ki');
});

test('APP-50 the status in recruiting.ki (INB-13, INB-25): rejected or hired there moves to the list "Decided in recruiting.ki" with its count; in review, new, unknown and no status stay open; one visible status, ours, with the stage there and its read time in the tooltip (keyboard, screen reader), DE/EN, escaped; muted buttons still work there; Accept asks first @p1', async ({ page, request, context }) => {
  await context.route(/recruiting\.ki/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }));   // never the real site
  const ap = (n: number, name: string, st: string) => ({ id: `0000000${n}-7b4d-4e8a-9c2f-1a2b3c4d5e6f`, name, email: `rks${n}@mail.example`, phone: '+49 170 555000' + n, location: 'Neuss', source: 'Facebook', pipeline_status: st, additional_data: { position: 'MFA (m/w/d)' }, created_at: '2026-12-14T08:00:00Z' });
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [ap(1, 'Testbewerberin Neu', 'neu'), ap(2, 'Testbewerber Abgelehnt', 'Abgelehnt'), ap(3, 'Testbewerber Zwei', 'abgelehnt'), ap(4, 'Testbewerber Unbekannt', '<i>Warteliste</i>'), ap(5, 'Testbewerberin Absage', '764705ab-503c-45cd-b7d0-6078a51e89ea'), ap(6, 'Testbewerberin Pruefung', 'In Prüfung'), ap(7, 'Testbewerber Eingestellt', 'Eingestellt')] } });
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/processes', { data: { processes: [{ id: 'aaaaaaaa-1111-4222-8333-444444444444', stages: [{ id: '764705ab-503c-45cd-b7d0-6078a51e89ea', name: 'Absage', type: 'rejected', position: 7 }] }] } });
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json.imported).toBe(7);
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin Ohne', from_email: 'ohne50@mail.example' });
  const apps = (await call(request, 'GET', '/api/applications')).json; const id = (n: string) => apps.find((x: any) => x.from_name === n).id;
  expect(apps.every((x: any) => x.state === 'new')).toBe(true);                                                // a view only: our state stays
  expect(apps.filter((x: any) => x.rki_decided).map((x: any) => x.from_name).sort()).toEqual(['Testbewerber Abgelehnt', 'Testbewerber Eingestellt', 'Testbewerber Zwei', 'Testbewerberin Absage']);
  const open1 = page.locator('#apps-open tr[data-app]'), dec = page.locator('#apps-rki tr[data-app]');
  const row = (n: string) => page.locator(`#applications tr[data-app="${id(n)}"]`);
  await open(page, OWNER, 'de'); await go(page, 'replies');
  await expect(open1).toHaveCount(4);                                                                         // neu, unknown, in review, no status
  await expect(page.locator('#applications h2')).toContainText('(4)');
  await expect(page.locator('#apps-rki summary')).toHaveText('In recruiting.ki entschieden (4)');
  await expect(page.locator('#apps-rki')).not.toHaveAttribute('open', '');                                      // collapsed
  await expect(page.locator('nav [data-v="replies"] .tag')).toHaveText('4');   // the menu badge counts the open list
  // one visible status: ours; the stage there in the tooltip, with the time it was read; escaped
  const st = (n: string) => row(n).locator('td.cst button');
  await expect(st('Testbewerberin Neu')).toHaveText('Offen'); await expect(st('Testbewerberin Neu')).toHaveAccessibleName('Status: Offen');
  await expect(st('Testbewerberin Neu')).toHaveAttribute('data-tip', /^recruiting\.ki: Neu \(gelesen am \d\d\.\d\d\.\d{4}.*\)\. Klick: nur „Offen“ zeigen$/);
  await expect(st('Testbewerberin Neu')).toHaveAttribute('aria-description', /^recruiting\.ki: Neu \(gelesen am /);   // named for screen readers
  await expect(st('Testbewerberin Pruefung')).toHaveAttribute('data-tip', /^recruiting\.ki: In Prüfung /);
  await expect(st('Testbewerber Unbekannt')).toHaveAttribute('data-tip', /^recruiting\.ki: <i>Warteliste<\/i> /);
  await expect(row('Testbewerber Unbekannt').locator('i')).toHaveCount(0);
  await expect(st('Testbewerberin Ohne')).toHaveText('Offen'); await expect(st('Testbewerberin Ohne')).toHaveAttribute('data-tip', 'Klick: nur „Offen“ zeigen');   // no stage there: no recruiting.ki part
  await expect(page.locator('#applications .rkist')).toHaveCount(0);                                           // the old label is gone
  await st('Testbewerberin Pruefung').focus(); await expect(page.locator('#tipbox')).toHaveText(/^recruiting\.ki: In Prüfung/);   // by keyboard too
  // the filter "without those rejected in recruiting.ki" is gone; the Status filter holds our states
  await page.locator('#af-st-sum').click(); await expect(page.locator('#af-st label')).toHaveText(['Alle', 'Offen (4)']);
  // the separate list: same columns, the stage in the tooltip, the decisions and "Back to the open list"
  await page.locator('#apps-rki summary').click(); await expect(dec).toHaveCount(4);
  await expect(page.locator('#apps-rki thead th')).toHaveText(['Name', 'Quelle', 'Status', 'Eingang', 'Angaben', 'Entscheidung']);
  await expect(st('Testbewerber Abgelehnt')).toHaveText('Offen'); await expect(st('Testbewerber Abgelehnt')).toHaveAttribute('data-tip', /^recruiting\.ki: Abgelehnt \(gelesen am /);
  await expect(st('Testbewerberin Absage')).toHaveAttribute('data-tip', /^recruiting\.ki: Absage /);            // a custom stage of type rejected
  await expect(st('Testbewerber Eingestellt')).toHaveAttribute('data-tip', /^recruiting\.ki: Eingestellt /);
  await expect(row('Testbewerber Abgelehnt').locator('[data-a="bRkiBack"]')).toHaveText('Zurück in die offene Liste');
  await expect(row('Testbewerber Eingestellt').locator('[data-a="bAppDismiss"][data-r="spam"]')).not.toHaveClass(/muted/);   // hired: no "already rejected" mark
  // muted but working: Not suitable from the separate list; the dismissed list shows our status, the stage there in its tooltip
  const ns = row('Testbewerber Abgelehnt').locator('[data-a="bAppDismiss"][data-r="not_suitable"]');
  await expect(ns).toHaveClass(/muted/); await expect(ns).toHaveAttribute('data-tip', /^Bereits in recruiting\.ki abgelehnt – Passt nicht/);
  await ns.click();
  await expect.poll(async () => ((await call(request, 'GET', '/api/applications?state=all')).json.find((x: any) => x.id === id('Testbewerber Abgelehnt')) || {}).state).toBe('dismissed');
  await expect(page.locator('#apps-rki summary')).toHaveText('In recruiting.ki entschieden (3)');
  await page.locator('#apps-gone summary').click();
  const goneSt = page.locator(`#apps-gone tr[data-gone="${id('Testbewerber Abgelehnt')}"] td.cst .tag`);
  await expect(goneSt).toHaveText('Abgelehnt'); await expect(goneSt).toHaveAttribute('data-tip', /^recruiting\.ki: Abgelehnt \(gelesen am /);
  // Accept from the separate list on one rejected there: asked in the page; Cancel changes nothing; Yes accepts
  const r3 = row('Testbewerber Zwei');
  await r3.locator('select').selectOption('mfa');
  await r3.locator('[data-a="bAppAccept"]').click();
  const ask = page.locator(`tr[data-confirm="${id('Testbewerber Zwei')}"]`);
  await expect(ask).toContainText('Bereits in recruiting.ki abgelehnt. Trotzdem übernehmen?');
  await expect(ask.locator('[data-a="bAppAcceptSure"]')).toBeFocused();
  await ask.locator('[data-a="bAppAcceptNo"]').click();
  await expect(ask).toHaveCount(0);
  expect((await call(request, 'GET', '/api/applications')).json.find((x: any) => x.id === id('Testbewerber Zwei')).state).toBe('new');
  await r3.locator('[data-a="bAppAccept"]').click();
  await page.locator(`tr[data-confirm="${id('Testbewerber Zwei')}"] [data-a="bAppAcceptSure"]`).click();
  await expect.poll(async () => ((await call(request, 'GET', '/api/applications?state=all')).json.find((x: any) => x.id === id('Testbewerber Zwei')) || {}).state).toBe('accepted');
  // Accept on one not rejected there: no question
  await row('Testbewerberin Neu').locator('select').selectOption('mfa');
  await row('Testbewerberin Neu').locator('[data-a="bAppAccept"]').click();
  await expect(page.locator('tr[data-confirm]')).toHaveCount(0);
  await expect.poll(async () => ((await call(request, 'GET', '/api/applications?state=all')).json.find((x: any) => x.id === id('Testbewerberin Neu')) || {}).state).toBe('accepted');
  // English
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await expect(page.locator('#apps-rki summary')).toHaveText('Decided in recruiting.ki (2)');
  await expect(st('Testbewerberin Pruefung')).toHaveText('Open'); await expect(st('Testbewerberin Pruefung')).toHaveAttribute('data-tip', /^recruiting\.ki: In review \(read at .*\)\. Click: show only "Open"$/);
  await expect(goneSt).toHaveText('Dismissed'); await expect(goneSt).toHaveAttribute('data-tip', /^recruiting\.ki: Rejected \(read at /);
  await page.locator('#apps-rki summary').click();
  await expect(row('Testbewerberin Absage').locator('[data-a="bRkiBack"]')).toHaveText('Back to the open list');
});

test('APP-51 the practice name and logo (SET-19): set in Settings by the owner, top left on every page and on the sign-in page, tooltip the name, a link home that reloads at home, escaped, several logos, one active, switch and remove @p1', async ({ page, browser }) => {
  await open(page, OWNER, 'de');
  const brand = page.locator('header.top a.brandlink');
  await expect(brand).toHaveAttribute('href', '#/overview');                                                 // nothing set: the app's name, as before
  await expect(brand).toContainText('Recruiting-Engine'); await expect(brand).toHaveAttribute('data-tip', 'Startseite');
  await page.goto(URL + '#/settings/set-practice'); await expect(page.locator('#set-practice')).toBeVisible();
  await page.locator('#pr-name').fill('Praxis <b>Muster</b> & Co'); await page.locator('[data-a="bPrName"]').click();
  await expect(brand.locator('.pname')).toHaveText('Praxis <b>Muster</b> & Co');                             // escaped: no markup
  await expect(brand.locator('b')).toHaveCount(0);
  await expect(brand).toHaveAttribute('data-tip', 'Praxis <b>Muster</b> & Co');
  await expect(brand).toHaveAttribute('aria-label', 'Praxis <b>Muster</b> & Co – zur Startseite');
  // upload a wide logo: preview, header, the same place on several pages
  await page.locator('#pr-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(LOGO_WIDE, 'base64') });
  await page.locator('[data-a="bPrLogo"]').click();
  await expect(page.locator('#pr-logos .prrow .prlight img')).toBeVisible();
  const img = brand.locator('img:visible'); await expect(img).toBeVisible();
  expect(await img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBe(120);
  const pos: any[] = [];
  for (const v of ['overview', 'replies', 'settings']) { await go(page, v); const b = await brand.boundingBox(); pos.push([Math.round(b!.x), Math.round(b!.y)]); expect(b!.height).toBeLessThanOrEqual(44); }
  expect(new Set(pos.map(String)).size).toBe(1);
  // a click from another page goes home; at home it reloads
  await go(page, 'replies'); await brand.click();
  await expect(page).toHaveURL(/#\/overview$/); await expect(page.locator('nav [data-v="overview"]')).toHaveClass(/on/);
  await page.evaluate(() => { (window as any).__marker = 1; });
  await Promise.all([page.waitForEvent('load'), brand.click()]);
  expect(await page.evaluate(() => (window as any).__marker)).toBeUndefined();
  // keyboard: focus and Enter
  await go(page, 'replies'); await brand.focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/overview$/);
  // the logo is shown as it is: no chip behind it, so a transparent background stays transparent (also in dark mode)
  await page.locator('[data-a="theme"]').click();
  expect(await img.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  // the sign-in page shows the same, without a token
  const ctx = await browser.newContext(); const anon = await ctx.newPage();
  await anon.goto(URL); await expect(anon.locator('#btoken')).toBeVisible();
  const ab = anon.locator('header.top a.brandlink');
  await expect(ab.locator('img:visible')).toHaveCount(1); await expect(ab).toHaveAttribute('data-tip', 'Praxis <b>Muster</b> & Co');
  await ctx.close();
  // a second logo (square JPEG): added and active, the first stays; shown without a hard reload
  await page.goto(URL + '#/settings/set-practice');
  const old = await img.getAttribute('src');
  await page.locator('#pr-file').setInputFiles({ name: 'square.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(LOGO_SQUARE, 'base64') });
  await page.locator('[data-a="bPrLogo"]').click();
  await expect(img).not.toHaveAttribute('src', old!);
  await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBe(64);
  const rows = page.locator('#pr-logos .prrow'); await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('aktiv'); await expect(rows.nth(1)).not.toContainText('aktiv');
  await expect.poll(() => rows.nth(1).locator('.prlight img').evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBe(120);   // the passive one's preview, with the token
  // switch back to the first, for light and dark (SET-21)
  await rows.nth(1).locator('[data-c="bPrSlot"][data-slot="light"]').check();
  await expect(rows.nth(1)).toContainText('aktiv für hell');
  await rows.nth(1).locator('[data-c="bPrSlot"][data-slot="dark"]').check();
  await expect(rows.nth(1)).toContainText('aktiv für dunkel'); await expect(rows.nth(0)).not.toContainText('aktiv');
  await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBe(120);
  // a file named .png that is not an image is refused with a message
  await page.locator('#pr-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('<!DOCTYPE html><p>x</p>') });
  await page.locator('[data-a="bPrLogo"]').click();
  await expect(page.locator('.toast.bad')).toContainText('Nur PNG, JPEG oder WebP.');
  await expect(rows).toHaveCount(2);
  // remove the active one: asked in the page, saying what comes next; Cancel keeps it; Yes removes it and the other becomes active
  await rows.nth(1).locator('[data-a="bPrDel"]').click();
  await expect(page.locator('#pr-ask-light')).toHaveText(/^Logo \d+ \(/); await expect(page.locator('#pr-ask-dark')).toContainText('das helle Logo (Logo ');
  await expect(page.locator('#pr-ask [data-a="bPrDelSure"]')).toBeFocused();
  await page.locator('#pr-ask [data-a="bPrDelNo"]').click(); await expect(page.locator('#pr-ask')).toHaveCount(0); await expect(rows).toHaveCount(2);
  await rows.nth(1).locator('[data-a="bPrDel"]').click(); await page.locator('#pr-ask [data-a="bPrDelSure"]').click();
  await expect(rows).toHaveCount(1); await expect(rows.nth(0)).toContainText('aktiv');
  await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBe(64);
  // the last one: the name as text afterwards
  await rows.nth(0).locator('[data-a="bPrDel"]').click();
  await expect(page.locator('#pr-ask-light')).toHaveText('der Name als Text'); await expect(page.locator('#pr-ask-dark')).toHaveText('der Name als Text');
  await page.locator('#pr-ask [data-a="bPrDelSure"]').click();
  await expect(page.locator('#pr-nologo')).toBeVisible();
  await expect(img).toHaveCount(0); await expect(brand.locator('.pname')).toHaveText('Praxis <b>Muster</b> & Co');
  // English
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await expect(brand).toHaveAttribute('aria-label', 'Praxis <b>Muster</b> & Co – to the home page');
});

test('APP-52 a manager sees the practice settings but cannot change them @p1', async ({ page }) => {
  await open(page, MANAGER, 'de');
  await page.goto(URL + '#/settings/set-practice'); await expect(page.locator('#set-practice')).toBeVisible();
  await expect(page.locator('#pr-name')).toBeDisabled();
  await expect(page.locator('#pr-file')).toHaveCount(0); await expect(page.locator('[data-a="bPrName"]')).toHaveCount(0);
  await expect(page.locator('#set-practice')).toContainText('Nur der Inhaber kann das ändern.');
});

test('APP-53 senders (SET-20): entries in Settings; a draft picks who it goes out as with an instant preview, edits kept on a switch; WhatsApp with several entries opens a panel; escaped; English @p1', async ({ page, request }) => {
  await page.addInitScript(() => { (window as any).__opened = []; window.open = ((u: string) => { (window as any).__opened.push(u); return null; }) as any; });
  await page.route(/wa\.me/, (r) => r.abort());
  await call(request, 'POST', '/api/settings', { practice_name: 'Praxis Musterstadt' });
  await call(request, 'PUT', '/api/templates/first/de', { body: 'Guten Tag {{name}}, hier ist {{clinic}}. Dürfen wir Sie anrufen?\n\n{{signature}}' });
  await open(page, OWNER, 'de');
  // Settings: the first entry follows the practice name; add one with markup and several lines
  await page.goto(URL + '#/settings/set-practice'); await expect(page.locator('#set-senders')).toBeVisible();
  const first = page.locator('[data-snd-entry]').first();
  await expect(first).toContainText('Standard'); await expect(first.locator('input')).toHaveAttribute('placeholder', 'leer = Name der Praxis: Praxis Musterstadt');
  await first.locator('textarea').fill('Praxis Musterstadt\nMusterweg 1'); await first.locator('[data-a="bSndSave"]').click();
  await expect(page.locator('.toast.ok').last()).toContainText('Gespeichert');
  await page.locator('#set-practice details summary').filter({ hasText: 'Neuer Eintrag' }).click();
  await page.locator('#snd-new-name').fill('Zweig <b>Nord</b>'); await page.locator('#snd-new-sig').fill('Zweig Nord\nNordweg 2');
  await page.locator('[data-a="bSndAdd"]').click();
  await expect(page.locator('[data-snd-entry]')).toHaveCount(2);
  await expect(page.locator('[data-snd-entry]').nth(1).locator('input')).toHaveValue('Zweig <b>Nord</b>');
  // a draft: the picker, the preview, edits kept on a switch
  const c = await mkCandidate(request, { name: 'Testperson Picker' });
  const mid = (await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, {})).json.message_id;
  await page.goto(URL + '#/contact/approval'); await page.reload();
  const card = page.locator('#approval .card').filter({ hasText: 'Testperson Picker' });
  const pick = card.locator('select[data-c="bSender"]');
  await expect(pick.locator('option')).toHaveText(['Praxis Musterstadt – Standard', 'Zweig <b>Nord</b>']);
  await expect(card.locator('.sndtext')).toContainText('hier ist Praxis Musterstadt.');
  await expect(card.locator('.sndtext')).toContainText('Musterweg 1');
  const ta = card.locator('textarea[data-c="bdraft"]');
  await ta.fill('Guten Tag, eigener Text von mir. {{clinic}}\n{{signature}}');
  await expect(card.locator('.sndtext')).toContainText('eigener Text von mir. Praxis Musterstadt');   // at once, while typing
  await ta.blur();
  await pick.selectOption({ label: 'Zweig <b>Nord</b>' });
  await expect(card.locator('.sndtext')).toContainText('eigener Text von mir. Zweig <b>Nord</b>');
  await expect(card.locator('.sndtext b')).toHaveCount(0);
  await expect(ta).toHaveValue('Guten Tag, eigener Text von mir. {{clinic}}\n{{signature}}');            // the person's edit stays
  await card.locator('[data-a="bApprove"]').click();
  await expect.poll(async () => ((await call(request, 'GET', '/api/messages')).json as any[]).find((x) => x.id === mid).state).toBe('sent');
  expect(((await call(request, 'GET', '/api/messages')).json as any[]).find((x) => x.id === mid).body).toBe('Guten Tag, eigener Text von mir. Zweig <b>Nord</b>\nZweig Nord\nNordweg 2');
  // WhatsApp with two entries: a panel; switching swaps name and signature but keeps an edit
  const app = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin Panel', from_email: 'panel@mail.example', from_mobile: '0171 1234567' })).json.id;
  await go(page, 'replies');
  await page.locator(`#applications [data-a="bAppWa"][data-id="${app}"]`).click();
  const panel = page.locator(`tr[data-cmp="${app}"]`); await expect(panel).toBeVisible();
  const wt = panel.locator('textarea[data-c="bCmpText"]'); await expect(wt).toBeFocused();
  await expect(wt).toHaveValue(/^Guten Tag Testbewerberin Panel,\s.*\nPraxis Musterstadt\nMusterweg 1$/s);
  await wt.fill((await wt.inputValue()).replace('Guten Tag', 'Liebe')); await wt.blur();
  await panel.locator('select[data-c="bCmpSender"]').selectOption({ label: 'Zweig <b>Nord</b>' });
  await expect(wt).toHaveValue(/^Liebe Testbewerberin Panel,\s.*\nZweig Nord\nNordweg 2$/s);           // the edit stays, the signature changes
  await panel.locator('[data-a="bCmpNo"]').click(); await expect(panel).toHaveCount(0);                        // Cancel closes it, nothing opened
  expect(await page.evaluate(() => (window as any).__opened || [])).toEqual([]);
  await page.locator(`#applications [data-a="bAppWa"][data-id="${app}"]`).click(); await expect(panel).toBeVisible();
  await wt.fill((await wt.inputValue()).replace('Guten Tag', 'Liebe')); await wt.blur();
  await panel.locator('select[data-c="bCmpSender"]').selectOption({ label: 'Zweig <b>Nord</b>' });
  await panel.locator('[data-a="bCmpGo"]').click();
  await expect(panel).toHaveCount(0);
  const opened = await page.evaluate(() => (window as any).__opened);
  expect(decodeURIComponent(opened[0].split('text=')[1])).toMatch(/^Liebe Testbewerberin Panel,\s.*\nZweig Nord\nNordweg 2$/s);
  await expect.poll(async () => ((await call(request, 'GET', '/api/audit')).json as any[]).filter((x) => x.action === 'whatsapp_opened').map((x) => JSON.parse(x.detail).sender_name)).toEqual(['Zweig <b>Nord</b>']);
  // English
  await page.locator('[data-a="lang"][data-l="en"]').click(); await page.goto(URL + '#/settings/set-practice');
  await expect(page.locator('#set-senders')).toHaveText('Senders: name and signature');
});

test('APP-54 Replies (INB-14): Source and Status as columns of their own, sortable by keyboard with aria-sort, filters with counts that work together, kept across reloads; hidden rows always counted; open forms survive; the old switch and old stage filters dropped (INB-25); escaped; phone width; DE/EN @p1', async ({ page, request, context }) => {
  test.setTimeout(60_000);   // many pages and checks: about 30 s on a busy test host already before the mail features
  await context.route(/recruiting\.ki/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }));   // never the real site
  const ap = (n: number, name: string, st: string) => ({ id: `0000000${n}-7b4d-4e8a-9c2f-2b2b3c4d5e6f`, name, email: `inb14-${n}@mail.example`, phone: '+49 170 555100' + n, location: 'Neuss', source: 'Facebook', pipeline_status: st, additional_data: { position: 'MFA (m/w/d)' }, created_at: '2026-12-14T08:00:00Z' });
  const rki = [ap(1, 'Testbewerberin Dora', 'Interview'), ap(2, 'Testbewerber Anton', 'Abgelehnt'), ap(3, 'Testbewerberin Cleo', 'neu'), ap(4, 'Testbewerber Bert', '<b>Warteliste</b>')];
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: rki } });
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json.imported).toBe(4);
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_email: 'inb14-e@mail.example', from_name: 'Testbewerberin Emma', channel: 'email' });
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Düsseldorf.', from_email: 'inb14-f@mail.example', from_name: 'Testbewerber Fritz', channel: 'web' });
  const apps = (await call(request, 'GET', '/api/applications')).json; const id = (n: string) => apps.find((x: any) => x.from_name === n).id;
  await call(request, 'POST', `/api/applications/${id('Testbewerber Anton')}/rki-back`, {});                   // INB-25: rejected there, put back into the open list by hand
  const rows = page.locator('#apps-open tr[data-app]');
  const names = async () => (await rows.locator('a.gname').allTextContents()).map((t) => t.replace('Testbewerber', '').replace(/^in /, '').trim());
  await open(page, OWNER, 'de'); await go(page, 'replies');
  // real table headers; the default order is as received
  await expect(page.locator('#applications thead th[scope="col"]')).toHaveCount(6);
  await expect(page.locator('#applications thead th[aria-sort="none"]')).toHaveCount(4);
  expect(await names()).toEqual(['Dora', 'Anton', 'Cleo', 'Bert', 'Emma', 'Fritz']);
  const r = (n: string) => page.locator(`#applications tr[data-app="${id(n)}"]`);
  await expect(r('Testbewerberin Dora').locator('td.csrc a.rkilink')).toHaveCount(1);
  await expect(r('Testbewerberin Dora').locator('td.csrc')).toHaveText('');                                   // INB-15: only the logo, no words
  await expect(r('Testbewerberin Dora').locator('td.csrc a.rkilink')).toHaveAttribute('aria-label', /^recruiting\.ki – öffnet /);
  await expect(r('Testbewerberin Dora').locator('td.csrc a.rkilink')).toHaveAttribute('data-tip', /^recruiting\.ki – öffnet /);
  await expect(r('Testbewerberin Dora').locator('td.cst button')).toHaveText('Offen');                           // INB-25: our own state; the stage there in the tooltip
  await expect(r('Testbewerberin Dora').locator('td.cst button')).toHaveAttribute('data-tip', /^recruiting\.ki: Interview \(gelesen am /);
  await expect(r('Testbewerberin Emma').locator('td.csrc')).toHaveText('E-Mail (eingefügt)');
  await expect(r('Testbewerberin Emma').locator('td.cst')).toHaveText('Offen');                                // other sources: our state too, a filter button (INB-18)
  await expect(r('Testbewerberin Emma').locator('td.cst button')).toHaveAccessibleName('Status: Offen');
  await expect(r('Testbewerber Fritz').locator('td.csrc')).toHaveText('Webformular');
  // Status sorts by our own state (INB-25): all open here, so equal rows keep their order, both ways
  await page.locator('#as-st').click();
  await expect(page.locator('#applications thead th:has(#as-st)')).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.locator('#as-st')).toBeFocused();
  expect(await names()).toEqual(['Dora', 'Anton', 'Cleo', 'Bert', 'Emma', 'Fritz']);
  await page.keyboard.press('Enter');                                                                         // by keyboard, the focus stayed
  await expect(page.locator('#applications thead th:has(#as-st)')).toHaveAttribute('aria-sort', 'descending');
  expect(await names()).toEqual(['Dora', 'Anton', 'Cleo', 'Bert', 'Emma', 'Fritz']);
  await page.locator('#as-name').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#as-name')).toBeFocused();
  expect(await names()).toEqual(['Anton', 'Bert', 'Fritz', 'Cleo', 'Dora', 'Emma']);                         // the whole name: "Testbewerber …" before "Testbewerberin …"
  await page.locator('#as-src').click();                                                                      // E-Mail…, recruiting.ki ×4 (in the order received), Webformular
  expect(await names()).toEqual(['Emma', 'Dora', 'Anton', 'Cleo', 'Bert', 'Fritz']);
  await page.locator('#as-src').click();                                                                      // by the source's name, not the empty cell: reversed
  expect(await names()).toEqual(['Fritz', 'Dora', 'Anton', 'Cleo', 'Bert', 'Emma']);
  await expect(page.locator('#applications thead th:has(#as-src)')).toHaveAttribute('aria-sort', 'descending');
  await page.locator('#as-recv').click(); expect(await names()).toEqual(['Dora', 'Anton', 'Cleo', 'Bert', 'Emma', 'Fritz']);
  await page.locator('#as-name').click(); await page.locator('#as-name').click();                             // name, descending
  await page.reload(); await go(page, 'replies');
  expect(await names()).toEqual(['Emma', 'Dora', 'Cleo', 'Fritz', 'Bert', 'Anton']);                         // kept
  await expect(page.locator('#applications thead th:has(#as-name)')).toHaveAttribute('aria-sort', 'descending');
  // filters: values from the data, each with its count; escaped; several picked; both together; the focus stays
  await page.locator('#af-src-sum').click();
  await expect(page.locator('#af-src label')).toHaveText(['Alle', 'E-Mail (eingefügt) (1)', 'recruiting.ki (4)', 'Webformular (1)']);
  await page.locator('#af-st-sum').click();
  await expect(page.locator('#af-st label')).toHaveText(['Alle', 'Offen (6)']);
  await expect(r('Testbewerber Bert').locator('td.cst button')).toHaveAttribute('data-tip', /^recruiting\.ki: <b>Warteliste<\/b> /);
  await expect(page.locator('#applications b:text("Warteliste")')).toHaveCount(0);                             // escaped
  await page.locator('#af-src input[data-k="ch:web"]').uncheck();
  await expect(page.locator('#af-src input[data-k="ch:web"]')).toBeFocused();
  await expect(rows).toHaveCount(5); await expect(page.locator('#app-hidden')).toContainText('1 ausgeblendet');
  await page.locator('#af-src input[data-k="ch:email"]').uncheck(); await page.locator('#af-st input[data-c="bAf"][data-k="new"]').uncheck(); await page.locator('#af-st input[data-c="bAf"][data-k="new"]').check();
  expect(await names()).toEqual(['Dora', 'Cleo', 'Bert', 'Anton']);                                          // recruiting.ki only, by name descending; both filters together
  await expect(page.locator('#app-hidden')).toContainText('2 ausgeblendet');
  await expect(page.locator('#af-src-sum')).toContainText('1 von 3');
  // a new applicant from a source not picked: hidden, and counted
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin Gina', from_mobile: '0171 5551234', channel: 'whatsapp' });
  await page.reload(); await go(page, 'replies');
  expect(await names()).toEqual(['Dora', 'Cleo', 'Bert', 'Anton']);
  await expect(page.locator('#app-hidden')).toContainText('3 ausgeblendet');
  await page.locator('#af-src-sum').click();
  await expect(page.locator('#af-src input[data-k="ch:whatsapp"]')).not.toBeChecked();
  // an open pencil form and an open Accept question survive sorting and filtering; typed text stays
  await r('Testbewerber Anton').locator('select').selectOption('mfa'); await r('Testbewerber Anton').locator('[data-a="bAppAccept"]').click();
  await expect(page.locator(`tr[data-confirm="${id('Testbewerber Anton')}"]`)).toHaveCount(1);
  await r('Testbewerberin Dora').locator('[data-a="bAppEdit"]').click();
  await page.locator(`#bf-town-${id('Testbewerberin Dora')}`).fill('Neuss-Mitte');
  await page.locator('#as-st').click();
  await expect(page.locator(`#bf-town-${id('Testbewerberin Dora')}`)).toHaveValue('Neuss-Mitte');
  await page.locator('#af-src input[data-k="recruiting.ki"]').uncheck();
  await expect(r('Testbewerber Anton')).toHaveCount(1); await expect(page.locator(`tr[data-confirm="${id('Testbewerber Anton')}"]`)).toHaveCount(1);
  await expect(r('Testbewerberin Dora')).toContainText('Offen, darum trotz Filter sichtbar');
  await expect(page.locator(`#bf-town-${id('Testbewerberin Dora')}`)).toHaveValue('Neuss-Mitte');
  await page.locator(`tr[data-confirm="${id('Testbewerber Anton')}"] [data-a="bAppAcceptNo"]`).click();
  await page.locator(`[data-a="bAppFixCancel"][data-id="${id('Testbewerberin Dora')}"]`).click();
  await expect(r('Testbewerber Anton')).toHaveCount(0); await expect(r('Testbewerberin Dora')).toHaveCount(0);  // closed: the filter applies again
  // a stored Source value that no longer exists hides nobody without a hint
  await page.evaluate(() => localStorage.setItem('praxis.appFilter', JSON.stringify({ src: ['gibt-es-nicht'], st: null })));
  await page.reload(); await go(page, 'replies');
  await expect(rows).toHaveCount(0); await expect(page.locator('#app-allhidden')).toBeVisible();
  await expect(page.locator('#app-hidden')).toContainText('7 ausgeblendet');
  await page.locator('#af-src-sum').click();
  await expect(page.locator('#af-src label.muted')).toContainText('gibt-es-nicht (0) – zur Zeit niemand');
  await page.locator('#app-hidden [data-a="bAfReset"]').click();
  await expect(rows).toHaveCount(7); await expect(page.locator('#app-hidden')).toHaveCount(0);
  // INB-25: a stored Status filter of recruiting.ki stages (the old way) is dropped cleanly: everyone shows
  await page.evaluate(() => localStorage.setItem('praxis.appFilter', JSON.stringify({ src: null, st: ['neu', 'abgelehnt', ''] })));
  await page.reload(); await go(page, 'replies');
  await expect(rows).toHaveCount(7); await expect(page.locator('#app-hidden')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('praxis.appFilter') || '{}').st)).toBeNull();
  // the old switch "without those rejected" is not needed any more (INB-25): it is removed and hides nobody
  await page.evaluate(() => { localStorage.removeItem('praxis.appFilter'); localStorage.setItem('praxis.rkiHide', '1'); });
  await page.reload(); await go(page, 'replies');
  await expect(rows).toHaveCount(7); await expect(r('Testbewerber Anton')).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem('praxis.rkiHide'))).toBeNull();
  // English
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await expect(page.locator('#applications thead th')).toHaveText([/^Name/, /^Source/, /^Status/, /^Received/, 'Details', 'Decision']);
  await page.locator('#af-src-sum').click(); await page.locator('#af-src input[data-k="ch:email"]').uncheck();   // after a reload the boxes start closed
  await expect(page.locator('#app-hidden')).toContainText('1 hidden'); await expect(page.locator('#app-hidden [data-a="bAfReset"]')).toHaveText('Show everyone');
  await expect(page.locator('#app-hidden [data-a="bAfReset"]')).toHaveAttribute('data-tip', /Clears both filters/);
  // the Dismissed list has the same Source and Status columns
  await call(request, 'POST', `/api/applications/${id('Testbewerber Anton')}/dismiss`, { reason: 'not_suitable' });
  await page.reload(); await go(page, 'replies'); await page.locator('#apps-gone summary').click();
  const gone = page.locator(`#apps-gone tr[data-gone="${id('Testbewerber Anton')}"]`);
  await expect(gone.locator('td.csrc a.rkilink')).toHaveCount(1); await expect(gone.locator('td.cst .tag')).toHaveText('Dismissed');
  await expect(gone.locator('td.cst .tag')).toHaveAttribute('data-tip', /^recruiting\.ki: Rejected \(read at /);
  await expect(gone.locator('td.csrc')).toHaveText('');                                                       // INB-15 in the dismissed list too
  await expect(page.locator('#apps-gone thead th[scope="col"]')).toHaveCount(6);
  // the Source header stays on one line (INB-15)
  const oneLine = () => page.evaluate(() => { const b = document.querySelector('#as-src') as HTMLElement; if (!b || !b.offsetParent) return true; const lh = parseFloat(getComputedStyle(b).lineHeight) || 18; return b.getBoundingClientRect().height < lh * 1.9 + 12; });
  expect(await oneLine()).toBe(true);
  // a phone: the columns stack under the name, no sideways scroll
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await oneLine()).toBe(true);
  await expect(page.locator('#as-name')).toBeVisible();
  expect(await page.evaluate(() => { const t = document.querySelector('#applications table') as HTMLElement; return [t.scrollWidth <= t.clientWidth + 1, document.documentElement.scrollWidth <= window.innerWidth + 1]; })).toEqual([true, true]);
  const box = async (sel: string) => (await r('Testbewerberin Cleo').locator(sel).boundingBox())!;
  expect((await box('td.csrc')).y).toBeGreaterThan((await box('td:first-child')).y);                         // under the name
});

test('APP-55 publication sources (SRC-35): Settings shows the server\'s real state instead of "live in the mock"; switches act on the server; a test with a public name; the optional key; sources not built cannot be switched; a limit is shown as such; hits are "same name" until confirmed; DE/EN @p1', async ({ page, request }) => {
  await open(page, OWNER, 'de'); await page.goto(URL + '#/settings/set-pub');
  const card = page.locator('#set-pub'); await expect(card).toBeVisible();
  await expect(card).not.toContainText('live im Mock');
  await expect(card.locator('tr[data-pub="pubmed"]')).toContainText('an, noch nicht benutzt');
  await expect(card.locator('tr[data-pub="crossref"]')).toContainText('noch nicht verfügbar');
  await expect(card.locator('tr[data-pub="crossref"] input')).toBeDisabled();
  // the test: a public name, the state follows
  await card.locator('tr[data-pub="pubmed"] [data-a="bPubTest"]').click();
  await expect(page.locator('#pub-test-pubmed')).toContainText('Test erfolgreich: 1 Treffer für „Robert Koch“');
  await expect(card.locator('tr[data-pub="pubmed"]')).toContainText('zuletzt erfolgreich');
  // the switch turns the source off on the server
  await card.locator('#pub-on-openalex').uncheck();
  await expect.poll(async () => ((await call(request, 'GET', '/api/pubsources')).json as any[]).find((x) => x.id === 'openalex').on).toBe(false);
  await expect(card.locator('tr[data-pub="openalex"]')).toContainText('aus');
  await card.locator('#pub-on-openalex').check();
  await expect.poll(async () => ((await call(request, 'GET', '/api/pubsources')).json as any[]).find((x) => x.id === 'openalex').on).toBe(true);
  // the optional key: saved, not shown again
  await card.locator('#pub-key-openalex').fill('oa-ui-key-1234');
  await card.locator('[data-a="bPubKey"]').click();
  await expect(card.locator('tr[data-pub="openalex"]')).toContainText('Schlüssel gespeichert');
  await expect(card.locator('#pub-key-openalex')).toHaveValue('');
  expect(await page.content()).not.toContain('oa-ui-key-1234');
  await expect(card.locator('[data-a="bPubTest"]')).toHaveCount(2);
  // outside search: a limit is said as such; hits are marked "same name only"
  await go(page, 'search');
  const pool = page.locator('#live-pool');
  await pool.locator('#bp-q').fill('zzlimit'); await pool.locator('[data-a="bExtSearch"]').click();
  await expect(page.locator('#ext-pub-err')).toContainText('Limit des Dienstes erreicht');
  await pool.locator('#bp-q').fill('Demir'); await pool.locator('[data-a="bExtSearch"]').click();
  await expect(pool.locator('[data-uncertain]').first()).toHaveText('nur gleicher Name');
  // a person's publications: uncertain until confirmed
  await mkCandidate(request, { name: 'Prof. Dr. med. Robert Koch', prof: 'doctor' });
  await go(page, 'contact'); await tab(page, 'contact', 'people');
  const row = page.locator('#people tr', { hasText: 'Robert Koch' });
  await row.locator('[data-a="bPubs"]').click();
  await expect(row.locator('.pubrow')).toContainText('gleicher Name – nicht bestätigt');
  await row.locator('[data-a="bPubOk"]').click();
  await expect(row.locator('.pubrow')).toContainText('bestätigt'); await expect(row.locator('[data-a="bPubOk"]')).toHaveCount(0);
  // English; a manager sees the state but cannot switch or test
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await page.goto(URL + '#/settings/set-pub');
  await expect(card.locator('tr[data-pub="crossref"]')).toContainText('not available yet');
  await expect(card.locator('tr[data-pub="pubmed"]')).toContainText('last success');
  await page.evaluate((t) => localStorage.setItem('praxis.token', t), MANAGER); await page.goto(URL + '#/settings/set-pub'); await page.reload();
  await expect(card).toBeVisible(); await expect(card.locator('tr[data-pub="pubmed"]')).toContainText(/last success|zuletzt erfolgreich/);
  await expect(card.locator('#pub-on-pubmed')).toBeDisabled(); await expect(card.locator('[data-a="bPubTest"]')).toHaveCount(0);
});

// ---------- side panel, What's new and Guide me on the live app (UI-8, UI-9)
const NEWS_ID = /^n-[a-z]+$/;
test('APP-56 side panel (UI-8): What\'s new, Show me, Inner works; x and Esc close it with focus back on the opener; stays closed over pages and reloads; starts closed on a phone; nothing in it changes data @p1', async ({ page, request }) => {
  await open(page);
  const side = page.locator('#sidepanel'), opener = page.locator('header [data-a="toggleSide"]');
  await expect(side).toBeVisible();
  await expect(side.locator('[data-a="sideTab"]')).toHaveText(['What\'s new', 'Show me', 'Inner works']);
  await expect(page.locator('#app [data-a="scn"], #app [data-a="demoStart"], #app [data-a="reset"], #app [data-a="gAuto"]')).toHaveCount(0);   // the sample-data scenarios are only in the mock
  const x = side.locator('[data-a="sideClose"]');
  await expect(x).toHaveAttribute('aria-label', 'Close the side panel');
  const box = await x.boundingBox(); expect(box!.width).toBeGreaterThanOrEqual(24); expect(box!.height).toBeGreaterThanOrEqual(24);
  await x.click(); await expect(side).toHaveCount(0); await expect(opener).toBeFocused(); await expect(opener).toHaveAttribute('aria-expanded', 'false');
  await go(page, 'replies'); await expect(side).toHaveCount(0);
  await page.reload(); await expect(page.locator('nav.nav')).toBeVisible(); await expect(side).toHaveCount(0);
  await opener.click(); await expect(side).toBeVisible();
  await side.locator('[data-a="sideTab"][data-t="show"]').click(); await expect(side.locator('[data-a="sideTab"][data-t="show"]')).toBeFocused();
  await page.keyboard.press('Escape'); await expect(side).toHaveCount(0); await expect(opener).toBeFocused();
  await opener.click();
  // Show me only opens pages: nothing on the server changes
  const before = JSON.stringify([(await call(request, 'GET', '/api/applications')).json, (await call(request, 'GET', '/api/messages')).json.length, (await call(request, 'GET', '/api/candidates')).json.length]);
  await side.locator('[data-a="sideTab"][data-t="show"]').click();
  const n = await side.locator('[data-a="showMe"]').count(); expect(n).toBeGreaterThanOrEqual(10);
  for (let i = 0; i < n; i++) { await page.locator('#sidepanel [data-a="showMe"]').nth(i).click(); await expect(page.locator('#main .hl')).toHaveCount(1); }
  // Inner works: read from the server, states only
  await page.locator('#sidepanel [data-a="sideTab"][data-t="inner"]').click();
  const inner = page.locator('#inner-conn');
  await expect(inner.locator('tr[data-conn]')).toHaveCount(9);
  await expect(inner.locator('[data-conn="recruitingki"]')).toContainText('not connected');
  await expect(inner.locator('[data-conn="ai"]')).toContainText(/key stored|no key/);
  await expect(inner.locator('[data-conn="websearch"]')).toBeVisible();
  await expect(inner.locator('[data-conn="pub-pubmed"]')).toContainText(/on|off/);
  await expect(page.locator('#sidepanel')).not.toContainText(/simulated in the browser|is simulated/i);   // nothing real is called simulated there
  const conn = (await call(request, 'GET', '/api/connections')).json;
  expect(Object.keys(conn).sort()).toEqual(['ai', 'ai_available', 'ai_on', 'email_inbox', 'email_send', 'mailbox', 'recruitingki', 'whatsapp_api']);   // mailbox: INB-29
  expect(JSON.stringify(conn).replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, 'TIME')).not.toMatch(/greenmail|localhost|[a-z0-9.]:\d{2,5}|key|secret/i);   // a time is not a host:port   // no host:port (a JSON number after a key is not one)
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key-ui8' });
  expect((await call(request, 'GET', '/api/connections')).json.recruitingki).toBe(true);
  await expect(page.locator('#sidepanel')).not.toContainText('rki-test-key-ui8');
  const after = JSON.stringify([(await call(request, 'GET', '/api/applications')).json, (await call(request, 'GET', '/api/messages')).json.length, (await call(request, 'GET', '/api/candidates')).json.length]);
  expect(after).toBe(before);
  // a phone starts with the panel closed, until a person opens it
  const ctx = await page.context().browser()!.newContext({ viewport: { width: 390, height: 800 }, baseURL: test.info().project.use.baseURL });
  const ph = await ctx.newPage(); await open(ph);
  await expect(ph.locator('#sidepanel')).toHaveCount(0);
  await ph.locator('header [data-a="toggleSide"]').click(); await expect(ph.locator('#sidepanel')).toBeVisible();
  const pb = await ph.locator('#sidepanel').boundingBox(); expect(pb!.height).toBeLessThanOrEqual(800 * 0.61);   // never the whole page
  await ph.locator('#sidepanel [data-a="sideClose"]').click(); await expect(ph.locator('#sidepanel')).toHaveCount(0);
  await ctx.close();
});

test('APP-57 What\'s new (UI-9): newest first, dated, German and English, every link opens a page where the feature is; a dot with screen-reader text until seen @p1', async ({ page }) => {
  test.setTimeout(60_000);   // many pages and checks: about 30 s on a busy test host already before the mail features
  await open(page);
  const news = await page.evaluate(() => (window as any).RM.NEWS);
  expect(news.length).toBeGreaterThanOrEqual(8);
  const today = new Date().toISOString().slice(0, 10);                                                        // no entry lies in the future
  expect(news.filter((n: any) => n.d > today).map((n: any) => n.id + ' ' + n.d)).toEqual([]);
  const ids = new Set();
  for (const n of news) {
    expect(n.id).toMatch(NEWS_ID); expect(ids.has(n.id)).toBe(false); ids.add(n.id);
    expect(n.d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const t of [n.de, n.en]) { expect(t.length).toBeGreaterThan(20); expect(t.length).toBeLessThan(400); expect(t.split(/[.!?](\s|$)/).filter((x: string) => x && x.trim()).length).toBeLessThanOrEqual(3); }
    expect(n.de).not.toBe(n.en);
    expect(n.link).toMatch(/^#\/[a-z]+(\/[\w-]+)?$/); expect(n.sel).toMatch(/^#[\w-]+$/);
  }
  expect(news.map((n: any) => n.d)).toEqual([...news.map((n: any) => n.d)].sort().reverse());   // newest first
  // the dot: shown until the tab has been seen, kept in the browser
  const opener = page.locator('header [data-a="toggleSide"]');
  await page.evaluate(() => localStorage.removeItem('praxis.newsSeen')); await page.reload(); await expect(page.locator('nav.nav')).toBeVisible();
  await expect(opener.locator('.ndot')).toHaveCount(1); await expect(opener.locator('.sr')).toHaveText(/News available/); await expect(opener).toHaveAttribute('aria-describedby', 'news-dot-t');
  await page.locator('#sidepanel [data-a="sideTab"][data-t="new"]').click();
  await expect(page.locator('#sidepanel ol.news li')).toHaveCount(news.length);
  await expect(opener.locator('.ndot')).toHaveCount(0);
  await page.reload(); await expect(page.locator('nav.nav')).toBeVisible(); await expect(opener.locator('.ndot')).toHaveCount(0);
  // every link opens its page with the feature on it, in both languages
  for (const lang of ['en', 'de']) {
    await page.locator(`[data-a="lang"][data-l="${lang}"]`).click();
    await page.locator('#sidepanel [data-a="sideTab"][data-t="new"]').click();
    for (const n of news) {
      await expect(page.locator(`#sidepanel li[data-news="${n.id}"]`)).toContainText(lang === 'de' ? n.de.slice(0, 30) : n.en.slice(0, 30));
      await page.locator(`#sidepanel li[data-news="${n.id}"] a[data-a="newsGo"]`).click();
      await expect(page).toHaveURL(new RegExp(n.link.replace(/[/#]/g, (c: string) => '\\' + c) + '$'));
      await expect(page.locator(`#main ${n.sel}`)).toBeVisible();
    }
  }
});

async function tourSteps(page: Page, request: any) {
  const before = JSON.stringify([(await call(request, 'GET', '/api/applications')).json, (await call(request, 'GET', '/api/messages')).json, (await call(request, 'GET', '/api/candidates')).json.length]);
  await page.locator('header [data-a="guide"]').click();
  const g = page.locator('.guide[role="dialog"]'); await expect(g).toBeVisible();
  const steps = await page.evaluate(() => (window as any).RM.GUIDE.length);
  expect(steps).toBeGreaterThanOrEqual(10); expect(steps).toBeLessThanOrEqual(14);
  const used: string[] = [];
  for (let i = 0; i < steps; i++) {
    await expect(g.locator('.st')).toHaveText(`Step ${i + 1} / ${steps}`);
    const s = await page.evaluate((k) => { const st = (window as any).RM.GUIDE[k]; return { v: st.v, anchor: st.anchor, sel: st.sel }; }, i);
    await expect(page.locator(`nav [data-v="${s.v}"]`)).toHaveAttribute('aria-current', 'page');
    await expect(page.locator(`#main ${s.anchor}`)).toBeVisible();   // the card the step is about is there and its tab is open
    await expect(page.locator('#main .hl')).toHaveCount(1);
    used.push(await page.evaluate((sel) => sel.find((q: string) => document.querySelector(q)) || '', s.sel));
    if (i < steps - 1) await g.locator('[data-a="gNext"]').click();
  }
  await g.locator('[data-a="gPrev"]').click(); await expect(g.locator('.st')).toHaveText(`Step ${steps - 1} / ${steps}`);
  await g.locator('[data-a="gEnd"]').click(); await expect(g).toHaveCount(0);
  await expect(page.locator('header [data-a="guide"]')).toBeFocused();
  await page.locator('header [data-a="guide"]').click(); await expect(g).toBeVisible(); await page.keyboard.press('Escape'); await expect(g).toHaveCount(0);
  const after = JSON.stringify([(await call(request, 'GET', '/api/applications')).json, (await call(request, 'GET', '/api/messages')).json, (await call(request, 'GET', '/api/candidates')).json.length]);
  expect(after, 'the tour changes nothing').toBe(before);
  return used;
}
test('APP-58 Guide me (UI-8): every step points to something that exists, on an empty and on a filled database; x and Esc end it; it changes and sends nothing @p1', async ({ page, request, context }) => {
  await context.route(/recruiting\.ki/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }));
  await open(page);
  await expect(page.locator('.guide')).toHaveCount(0);
  const x = async () => { await page.locator('header [data-a="guide"]').click(); const b = page.locator('.guide [data-a="gEnd"]'); await expect(b).toHaveAttribute('aria-label', 'End the tour'); const bb = await b.boundingBox(); expect(bb!.width).toBeGreaterThanOrEqual(24); await b.click(); await expect(page.locator('.guide')).toHaveCount(0); };
  await x();
  const empty = await tourSteps(page, request);
  expect(empty.every((s) => s !== '')).toBe(true);
  // filled: applications from recruiting.ki with a mobile number, and one by email
  const ap = (n: number) => ({ id: `0000000${n}-7b4d-4e8a-9c2f-2b2b3c4d5e70`, name: 'Testbewerberin Tour ' + n, email: `ui8-${n}@mail.example`, phone: '+49 170 555200' + n, location: 'Neuss', source: 'Facebook', pipeline_status: 'neu', additional_data: {} });
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [ap(1), ap(2)] } });
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json.imported).toBe(2);
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_email: 'ui8-e@mail.example', from_name: 'Testbewerber Tour E', channel: 'email' });
  await page.reload(); await expect(page.locator('nav.nav')).toBeVisible(); await page.waitForLoadState('networkidle');
  const filled = await tourSteps(page, request);
  for (const s of ['#applications .pencil', '#applications [data-a="bAppAccept"]', '#applications [data-a="bAppWa"]']) expect(filled, 'filled database points at ' + s).toContain(s);
});

test('APP-59 logos for light and dark (SET-21): two slots in Settings with labels and keyboard, previews on light and dark, upload for light, dark or both; the header follows every theme at once with no flash on load; no dark logo: the light one on a light chip; the removal question names what comes next per slot @p1', async ({ page, browser }) => {
  // record any moment the light-only logo is visible while the theme is dark (a flash), from the first paint on
  await page.addInitScript(() => { (window as any).__flash = 0; new MutationObserver(() => { const R = (window as any).RM; const i = document.querySelector('a.brandlink img.lg-l:not(.lg-both)'); if (i && R && R.S && R.themeMode(R.S.theme) === 'dark' && getComputedStyle(i).display !== 'none') (window as any).__flash++; }).observe(document, { subtree: true, childList: true, attributes: true }); });
  await open(page, OWNER, 'de');
  await page.goto(URL + '#/settings/set-practice'); await expect(page.locator('#set-practice')).toBeVisible();
  await expect(page.locator('#pr-slots')).toHaveValue('both');
  await expect(page.locator('label[for="pr-slots"]')).toHaveText('Verwenden für');
  await page.locator('#pr-file').setInputFiles({ name: 'wide.png', mimeType: 'image/png', buffer: Buffer.from(LOGO_WIDE, 'base64') });
  await page.locator('[data-a="bPrLogo"]').click();
  const rows = page.locator('#pr-logos .prrow'); await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toContainText('aktiv für hell'); await expect(rows.nth(0)).toContainText('aktiv für dunkel');
  await page.locator('#pr-file').setInputFiles({ name: 'square.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(LOGO_SQUARE, 'base64') });
  await page.locator('#pr-slots').selectOption('dark'); await page.locator('[data-a="bPrLogo"]').click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('aktiv für dunkel'); await expect(rows.nth(0)).not.toContainText('aktiv für hell');
  await expect(rows.nth(1)).toContainText('aktiv für hell'); await expect(rows.nth(1)).not.toContainText('aktiv für dunkel');
  // previews on a light and on a dark background
  for (const k of ['.prlight', '.prdark']) await expect.poll(() => rows.nth(0).locator(k + ' img').evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBe(64);
  expect(await rows.nth(0).locator('.prdark').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(23, 27, 34)');
  // labels: each checkbox has its name; the light one in use cannot be unticked and says why
  await expect(rows.nth(1).getByLabel('Für hell verwenden')).toBeDisabled();
  await expect(rows.nth(1).getByLabel('Für hell verwenden')).toHaveAttribute('aria-describedby', /pr-l-hint-/);
  await expect(rows.nth(0).getByLabel('Für dunkel verwenden')).toBeChecked();
  // the header follows every theme at once, without a reload, whatever switches it
  const brand = page.locator('header.top a.brandlink'), vis = brand.locator('img:visible');
  const themes = await page.evaluate(() => (window as any).RM.THEMES.map((t: any) => [t[0], t[1]]));
  for (const [id, mode] of themes) {
    await page.evaluate((t) => { const R = (window as any).RM; R.S.theme = t; R.render(); }, id);
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    await expect(vis).toHaveCount(1);
    await expect.poll(() => vis.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBe(mode === 'dark' ? 64 : 120);
  }
  // no flash on load in a dark theme, also on the sign-in page
  await page.evaluate(() => { const R = (window as any).RM; R.S.theme = 'graphite'; R.S.themeDark = 'graphite'; R.S.themePref = 'dark'; R.render(); R.save(); });   // an own choice of dark (UI-14)
  await page.reload(); await expect(vis).toHaveCount(1); await expect.poll(() => vis.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(64);
  expect(await page.evaluate(() => (window as any).__flash)).toBe(0);
  const st = await page.evaluate(() => localStorage.getItem('rm.app.state.v1'));   // the saved theme, without the token
  const ctx = await browser.newContext(); const anon = await ctx.newPage();
  await anon.addInitScript((s) => { localStorage.setItem('rm.app.state.v1', s as string); }, st);
  await anon.goto(URL); await expect(anon.locator('#btoken')).toBeVisible();
  await expect(anon.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect.poll(() => anon.locator('header.top a.brandlink img:visible').evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(64);
  await ctx.close();
  // keyboard: untick dark with Space → dark themes show the light logo on a light chip
  const dk = rows.nth(0).getByLabel('Für dunkel verwenden');
  await page.goto(URL + '#/settings/set-practice'); await dk.focus(); await page.keyboard.press(' ');
  await expect(page.locator('#toasts')).toContainText('das helle wird gezeigt');
  await expect(rows.nth(0)).not.toContainText('aktiv für');
  await expect.poll(() => vis.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(120);
  expect(await vis.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');   // readable on the dark header
  // the removal question names what each slot shows next
  await rows.nth(0).getByLabel('Für dunkel verwenden').check(); await expect(rows.nth(0)).toContainText('aktiv für dunkel');
  await rows.nth(1).locator('[data-a="bPrDel"]').click();   // the light one
  await expect(page.locator('#pr-ask-light')).toHaveText(/^Logo \d+ \(/);
  await expect(page.locator('#pr-ask-dark')).toHaveText(/^bleibt Logo \d+ \(/);
  await page.locator('#pr-ask [data-a="bPrDelNo"]').click();
  await rows.nth(0).locator('[data-a="bPrDel"]').click();   // the dark one
  await expect(page.locator('#pr-ask-light')).toHaveText(/^bleibt Logo/);
  await expect(page.locator('#pr-ask-dark')).toHaveText(/^das helle Logo \(Logo \d+ .*\) auf heller Fläche$/);
  await page.locator('#pr-ask [data-a="bPrDelSure"]').click(); await expect(rows).toHaveCount(1);
  await expect.poll(() => vis.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(120);
  // a manager sees the slots but cannot change them
  await page.evaluate((t) => localStorage.setItem('praxis.token', t), MANAGER); await page.reload();
  await page.goto(URL + '#/settings/set-practice');
  await expect(rows.nth(0).getByLabel('Für dunkel verwenden')).toBeDisabled(); await expect(page.locator('#pr-slots')).toHaveCount(0);
});

test('APP-60 a click on a status shows only that status, a second click all (INB-18, INB-25: our own state): the filter box agrees, keyboard, aria-pressed, rows from every source, the stage there only in the tooltip, no status changes @p1', async ({ page, request, context }) => {
  await context.route(/recruiting\.ki/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }));   // never the real site
  const ap = (n: number, name: string, st: string) => ({ id: `0000000${n}-7b4d-4e8a-9c2f-1a2b3c4d5e6f`, name, email: `rkf${n}@mail.example`, phone: '+49 170 555100' + n, location: 'Neuss', source: 'Facebook', pipeline_status: st, additional_data: { position: 'MFA (m/w/d)' }, created_at: '2026-12-14T08:00:00Z' });
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [ap(1, 'Testbewerberin Neu', 'neu'), ap(2, 'Testbewerber Abgelehnt', 'Abgelehnt'), ap(3, 'Testbewerber Pruefung', 'In Prüfung')] } });
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  expect((await call(request, 'POST', '/api/recruitingki/sync', {})).json.imported).toBe(3);
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin Ohne', from_email: 'ohne@mail.example' });
  const apps = (await call(request, 'GET', '/api/applications')).json; const id = (n: string) => apps.find((x: any) => x.from_name === n).id;
  const st = (n: string) => page.locator(`#applications tr[data-app="${id(n)}"] td.cst button`);
  const rows = page.locator('#apps-open tr[data-app]');
  await open(page, OWNER, 'de'); await go(page, 'replies');
  await expect(rows).toHaveCount(3);                                                                          // the one rejected there is in its own list
  const neu = st('Testbewerberin Neu');
  await expect(neu).toHaveAttribute('aria-pressed', 'false'); await expect(neu).toHaveAttribute('data-tip', /^recruiting\.ki: Neu \(gelesen am \S.*\)\. Klick: nur „Offen“ zeigen$/);
  await neu.click();
  await expect(rows).toHaveCount(3); await expect(st('Testbewerberin Neu')).toHaveAttribute('aria-pressed', 'true'); await expect(st('Testbewerberin Neu')).toBeFocused();
  await expect(st('Testbewerberin Neu')).toHaveAttribute('data-tip', /\. Klick: alle zeigen$/);
  await expect(st('Testbewerberin Ohne')).toHaveAttribute('aria-pressed', 'true');                           // the same state for every open row, whatever the source
  await expect(page.locator('#af-st-sum')).toContainText('1 von 1'); await expect(page.locator('#app-hidden')).toHaveCount(0);   // all are open: nobody hidden
  await page.keyboard.press('Enter'); await expect(st('Testbewerberin Neu')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#af-st-sum')).toContainText('alle');
  // keyboard: Space; a row without a stage there has no recruiting.ki part in its tooltip
  await st('Testbewerberin Ohne').focus(); await page.keyboard.press(' ');
  await expect(st('Testbewerberin Ohne')).toHaveAttribute('aria-pressed', 'true'); await expect(st('Testbewerberin Ohne')).toHaveAttribute('data-tip', 'Klick: alle zeigen');
  await expect(st('Testbewerberin Ohne')).toHaveAccessibleName('Status: Offen');
  await page.locator('#af-st-sum').click(); await expect(page.locator('#af-st input[data-c="bAf"][data-k="new"]')).toBeChecked();   // the box and the button share one state
  await page.locator('#af-st input[data-c="bAfAll"]').check(); await expect(st('Testbewerberin Ohne')).toHaveAttribute('aria-pressed', 'false');
  // nothing changed in the data; English
  const after = (await call(request, 'GET', '/api/applications')).json;
  expect(after.map((x: any) => [x.id, x.state, x.rki_status])).toEqual(apps.map((x: any) => [x.id, x.state, x.rki_status]));
  await open(page, OWNER, 'en'); await go(page, 'replies');
  await expect(st('Testbewerber Pruefung')).toHaveAttribute('data-tip', /^recruiting\.ki: In review \(read at \S.*\)\. Click: show only "Open"$/);
  await st('Testbewerber Pruefung').click(); await expect(st('Testbewerber Pruefung')).toHaveAttribute('data-tip', /\. Click: show all$/);
  await page.reload(); await go(page, 'replies'); await expect(st('Testbewerber Pruefung')).toHaveAttribute('aria-pressed', 'true');   // kept like the filter
  await st('Testbewerber Pruefung').click(); await expect(st('Testbewerber Pruefung')).toHaveAttribute('aria-pressed', 'false');
});

test('APP-61 the line under the name: email and mobile only, no channel, no dangling separator (INB-19); it wraps on a phone with the pencil, G, email and WhatsApp @p1', async ({ page, request }) => {
  const mk = (b: any) => call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', channel: 'web', ...b });
  await mk({ from_name: 'Testbewerberin Beides', from_email: 'beides@mail.example', from_mobile: '0171 5550101' });
  await mk({ from_name: 'Testbewerberin Mail', from_email: 'nurmail@mail.example' });
  await mk({ from_name: 'Testbewerberin Handy', from_mobile: '0171 5550102' });
  const line = (n: string) => page.locator('#applications tr[data-app]').filter({ hasText: n }).locator('.contactline');
  await open(page, OWNER, 'de'); await go(page, 'replies');
  await expect(line('Testbewerberin Beides')).toHaveText('beides@mail.example · 0171 5550101');
  await expect(line('Testbewerberin Mail')).toHaveText('nurmail@mail.example');
  await expect(line('Testbewerberin Handy')).toHaveText('0171 5550102');
  for (const n of ['Beides', 'Mail', 'Handy']) await expect(line('Testbewerberin ' + n)).not.toContainText(/web|·\s*$|^\s*·/);
  await expect(page.locator('#applications tr[data-app] td.csrc').first()).toContainText('Webformular');                // the Source column still says it
  await page.setViewportSize({ width: 360, height: 760 }); await page.reload(); await page.waitForLoadState('networkidle');
  await expect(page.locator('#applications')).toBeVisible();
  const cell = page.locator('#applications tr[data-app]').filter({ hasText: 'Testbewerberin Beides' }).locator('td').first();
  const cb = await cell.boundingBox(); expect(cb!.width).toBeLessThanOrEqual(360);
  for (const sel of ['.pencil', '.gsearch', 'a.mailopen', '[data-a="bAppWa"]']) {
    const b = await cell.locator(sel).boundingBox(); expect(b, sel).not.toBeNull();
    expect(b!.x + b!.width, sel).toBeLessThanOrEqual(360 + 1); expect(b!.height, sel).toBeGreaterThanOrEqual(24);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('APP-62 the Google G beside the pencil (INB-21): name OR email OR phone (+49 and 0), corrected values, no quotes, new tab without referrer, the G for light and dark themes inline, no request before the click @p1', async ({ page, request }) => {
  const google: string[] = [], refs: (string | undefined)[] = [];
  await page.context().route(/google\./, (r) => { google.push(r.request().url()); refs.push(r.request().headers()['referer']); return r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }); });
  const id = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin "Gee"', from_email: 'alt@mail.example', from_mobile: '0171 5550103' })).json.id;
  await call(request, 'PUT', `/api/applications/${id}/fix`, { email: 'gee@mail.example' });
  await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA.', from_name: 'Testbewerberin Ohne', from_mobile: '+49 171 5550104' });
  await open(page, OWNER, 'de'); await go(page, 'replies');
  const g = page.locator(`#applications tr[data-app="${id}"] a.gsearch`);
  await expect(g).toHaveAttribute('target', '_blank'); await expect(g).toHaveAttribute('rel', /noreferrer/); await expect(g).toHaveAttribute('rel', /noopener/);
  await expect(g).toHaveAccessibleName('Bei Google suchen');
  await expect(g).toHaveAttribute('data-tip', 'Bei Google suchen – Name, E-Mail und Telefon gehen an Google.');
  const q = decodeURIComponent((await g.getAttribute('href'))!.split('q=')[1]);
  expect(q).toBe('"Testbewerberin Gee" OR "gee@mail.example" OR "+491715550103" OR "01715550103"');                       // corrected email, quotes gone
  const q2 = decodeURIComponent((await page.locator('#applications tr[data-app]').filter({ hasText: 'Testbewerberin Ohne' }).locator('a.gsearch').getAttribute('href'))!.split('q=')[1]);
  expect(q2).toBe('"Testbewerberin Ohne" OR "+491715550104" OR "01715550104"');                                         // no email: left out
  // beside the pencil, before the email
  const order = await page.locator(`#applications tr[data-app="${id}"] td`).first().evaluate((td) => Array.from(td.querySelectorAll('.pencil, .gsearch, a.mailopen')).map((e) => e.className.split(' ').pop()));
  expect(order).toEqual(['pencil', 'gsearch', 'mailopen']);
  // inline SVG for each mode, one visible; nothing loaded from Google so far
  await expect(g.locator('svg')).toHaveCount(2); await expect(g.locator('img')).toHaveCount(0);
  const themes = await page.evaluate(() => (window as any).RM.THEMES.map((t: any) => [t[0], t[1]]));
  for (const [t, mode] of themes) {
    await page.evaluate((x) => { const R = (window as any).RM; R.S.theme = x; R.render(); }, t);
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    await expect(page.locator(`#applications tr[data-app="${id}"] a.gsearch svg:visible`)).toHaveCount(1);
    await expect(page.locator(`#applications tr[data-app="${id}"] a.gsearch svg.${mode === 'dark' ? 'g-d' : 'g-l'}`)).toBeVisible();
    // fix 35: the visible G has four different colours, never white, each at least 3:1 against the button, plain and on hover
    const fills: string[] = await g.locator('svg:visible path').evaluateAll((ps) => ps.map((p) => p.getAttribute('fill')!.toLowerCase()));
    expect(new Set(fills).size, t).toBe(4);
    for (const f of fills) expect(f, t).not.toMatch(/^#f[0-9a-f]f[0-9a-f]f[0-9a-f]$|^#fff(fff)?$/);
    if (mode === 'dark') expect(fills, t).toEqual(['#ff7369', '#7baaf7', '#fdd663', '#5bb974']);
    else expect(fills, t).toEqual(['#ea4335', '#4285f4', '#fbbc05', '#34a853']);
    const bgs: string[] = await g.evaluate((el) => { const cs = getComputedStyle(document.documentElement); return [cs.getPropertyValue('--panel'), cs.getPropertyValue('--panel2')].map((x) => x.trim()); });
    const lum = (hx: string) => { const c = [1, 3, 5].map((i) => parseInt(hx.replace('#', '').padEnd(6, '0').slice(i - 1, i + 1), 16) / 255).map((x) => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const cr = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    if (mode === 'dark') for (const f of fills) for (const b of bgs) expect(cr(f, b), `${t} ${f} on ${b}`).toBeGreaterThanOrEqual(3);
  }
  expect(google).toEqual([]);
  await page.locator(`#applications tr[data-app="${id}"] a.gsearch`).hover(); await expect(page.locator('#tipbox')).toContainText('gehen an Google');
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator(`#applications tr[data-app="${id}"] a.gsearch`).click()]);
  await popup.waitForLoadState(); expect(popup.url()).toContain('google.com/search');
  expect(refs).toEqual([undefined]); await popup.close();                                                                // no referrer sent
  // the name keeps its own, narrower search
  expect(decodeURIComponent((await page.locator(`#applications tr[data-app="${id}"] a.gname`).getAttribute('href'))!.split('q=')[1])).toBe('"Testbewerberin Gee" MFA Neuss');
  await open(page, OWNER, 'en'); await go(page, 'replies');
  await expect(page.locator(`#applications tr[data-app="${id}"] a.gsearch`)).toHaveAttribute('data-tip', 'Search in Google – the name, email and phone go to Google.');
});

test('APP-63 the address opens Gmail with a draft (INB-20): to, subject, text with greeting, role and signature, umlauts and line breaks, a length limit; the sender picked when there are several; "Gmail opened on"; mailto as a setting; none for do-not-contact @p1', async ({ page, request, context }) => {
  const refs: (string | undefined)[] = [];
  await context.route(/mail\.google\.com/, (r) => { refs.push(r.request().headers()['referer']); return r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }); });   // never the real Gmail
  const s0 = ((await call(request, 'GET', '/api/senders')).json as any[])[0];                                           // the seeded default entry
  expect((await call(request, 'PUT', `/api/senders/${s0.id}`, { name: 'Praxis Süd', signature: 'Dr. Testärztin\nPraxis Süd' })).status).toBe(200);
  const id = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Jürgen Größe', from_email: 'juergen@mail.example', from_mobile: '0171 5550105' })).json.id;
  const params = (u: string) => Object.fromEntries(new globalThis.URL(u).searchParams.entries());
  const link = () => page.locator(`#applications tr[data-app="${id}"] a.mailopen`);
  await open(page, OWNER, 'de'); await go(page, 'replies');
  await expect(link()).toHaveText('juergen@mail.example');
  await expect(link()).toHaveAttribute('data-tip', /^In Gmail öffnen – mit einem Entwurf; gesendet wird erst/);
  await expect(link()).toHaveAttribute('target', '_blank'); await expect(link()).toHaveAttribute('rel', /noreferrer/);
  await expect.poll(async () => params((await link().getAttribute('href'))!).body).toMatch(/^Guten Tag .*Praxis Süd$/s);   // after the senders and templates are read
  const u = (await link().getAttribute('href'))!;
  expect(u.startsWith('https://mail.google.com/mail/?')).toBe(true);
  const p = params(u);
  expect(p.view).toBe('cm'); expect(p.to).toBe('juergen@mail.example'); expect(p.su).toBe('Ihre Bewerbung als MFA'); expect(p.authuser).toBeUndefined();
  // no CV: the template "Documents missing" (SET-22), with the role and what is missing
  expect(p.body).toBe('Guten Tag Jürgen Größe,\n\nvielen Dank für Ihre Bewerbung als MFA. Damit wir sie prüfen können, fehlt uns noch: Lebenslauf, Zeugnisse; bitte senden Sie uns die Unterlagen per E-Mail.\n\nMit freundlichen Grüßen\nDr. Testärztin\nPraxis Süd');
  // a click opens the panel (SET-22) with the same text; Gmail in a new tab without referrer, the row notes it, nothing is sent
  await link().click(); const panel = page.locator(`tr[data-cmp="${id}"]`); await expect(panel).toBeVisible();
  const ta = panel.locator('textarea[data-c="bCmpText"]'); await expect(ta).toBeFocused(); expect(await ta.inputValue()).toBe(p.body);
  await expect(panel.locator('select[data-c="bCmpTpl"]')).toHaveValue('r:docs');
  const [tab] = await Promise.all([page.waitForEvent('popup'), panel.locator('[data-a="bCmpGo"]').click()]);
  await tab.waitForLoadState(); expect(params(tab.url()).to).toBe('juergen@mail.example'); expect(params(tab.url()).body).toBe(p.body); expect(refs).toEqual([undefined]); await tab.close();
  await expect(panel).toHaveCount(0); await expect(link()).toBeFocused();
  await expect(page.locator(`[data-mailmark="${id}"]`)).toContainText('Gmail geöffnet am');
  const a = ((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === id);
  expect(a.state).toBe('new'); expect(a.mail_opened_how).toBe('gmail');
  // several senders: pick who writes first, Esc cancels
  await call(request, 'POST', '/api/senders', { name: 'Praxis Nord', signature: 'Praxis Nord' });
  await page.reload(); await go(page, 'replies');
  await link().click(); await expect(panel).toBeVisible();
  await expect(ta).toBeFocused(); await page.keyboard.press('Escape'); await expect(panel).toHaveCount(0); await expect(link()).toBeFocused();   // Esc from the text
  await link().click(); await panel.locator('[data-a="bCmpNo"]').click(); await expect(panel).toHaveCount(0);        // Cancel too
  await link().click(); const nord = await panel.locator('select[data-c="bCmpSender"] option', { hasText: 'Praxis Nord' }).getAttribute('value');
  await panel.locator('select[data-c="bCmpSender"]').selectOption(nord!);
  await expect(ta).toHaveValue(/\nPraxis Nord$/);
  const [tab2] = await Promise.all([page.waitForEvent('popup'), panel.locator('[data-a="bCmpGo"]').click()]);
  await tab2.waitForLoadState(); expect(params(tab2.url()).body).toMatch(/\nPraxis Nord$/); await tab2.close();
  const au = ((await call(request, 'GET', '/api/audit')).json as any[]).filter((x) => x.action === 'mail_opened');
  expect(au).toHaveLength(2); expect(au[1].detail).toContain('Praxis Nord'); expect(au[1].detail).not.toContain('juergen');
  // a Gmail account and the mail program as settings
  await call(request, 'POST', '/api/settings', { gmail_account: 'praxis.test@gmail.example' });
  await page.reload(); await go(page, 'replies');
  expect(params((await link().getAttribute('href'))!).authuser).toBe('praxis.test@gmail.example');
  await call(request, 'POST', '/api/settings', { mail_open: 'mailto' });
  await page.reload(); await go(page, 'replies');
  await expect.poll(async () => (await link().getAttribute('href'))!).toMatch(/&body=Guten%20Tag%20J%C3%BCrgen/);
  const mt = (await link().getAttribute('href'))!;
  expect(mt.startsWith('mailto:juergen@mail.example?subject=Ihre%20Bewerbung%20als%20MFA&body=Guten%20Tag%20J%C3%BCrgen')).toBe(true);
  expect(mt).toContain('%0D%0A'); await expect(link()).not.toHaveAttribute('target', /.*/);
  await expect(link()).toHaveAttribute('data-tip', /^Im E-Mail-Programm öffnen/);
  await call(request, 'POST', '/api/settings', { mail_open: 'gmail', gmail_account: '' });
  await page.reload(); await go(page, 'replies');
  // a long text is shortened, never the address or the subject
  const long = await page.evaluate(() => { const B = (window as any).RM.BE; return B.mailUrl({ from_email: 'lang@mail.example' }, { su: 'Betreff', body: 'ä'.repeat(3000) }); });
  expect(long.length).toBeLessThanOrEqual(1900); const lp = params(long); expect(lp.to).toBe('lang@mail.example'); expect(lp.su).toBe('Betreff'); expect(lp.body.endsWith('…')).toBe(true);
  // the do-not-contact list: the address as text, the tooltip says why
  const c = (await call(request, 'POST', '/api/candidates', { name: 'Gesperrt', prof: 'mfa', email: 'juergen@mail.example', source: 'manual' })).json;
  await call(request, 'POST', '/api/dnc', { candidate_id: c.id });
  await page.reload(); await go(page, 'replies');
  await expect(link()).toHaveCount(0);
  const nm = page.locator(`#applications tr[data-app="${id}"] .nomail`);
  await expect(nm).toHaveText('juergen@mail.example'); await expect(nm).toHaveAttribute('data-tip', 'Auf der Nicht-kontaktieren-Liste: kein Link zum Schreiben.');
  await open(page, OWNER, 'en'); await go(page, 'replies');
  await expect(page.locator(`#applications tr[data-app="${id}"] .nomail`)).toHaveAttribute('data-tip', 'On the do-not-contact list: no link to write.');
  await expect(page.locator(`[data-mailmark="${id}"]`)).toContainText('Gmail opened on');
});

test('APP-64 Smart Google search on Replies (INB-22): beside the G with its own name, an honest tooltip with the cost, focusable but inert when the AI is off; one click, escaped points with links and "not confirmed", the name-sharing note, remove a point, Esc and focus, nothing saved without Save @p1', async ({ page, request }) => {
  const id = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin Smart', from_email: 'smartui@mail.example', from_mobile: '0171 5550170' })).json.id;
  await open(page, OWNER, 'de'); await go(page, 'replies');
  const btn = page.locator(`#applications tr[data-app="${id}"] [data-a="bSmartGo"]`);
  await expect(btn).toHaveAttribute('aria-label', 'Smart-Google-Suche');
  await expect(page.locator(`#applications tr[data-app="${id}"] a.gsearch + [data-a="bSmartGo"]`)).toHaveCount(1);   // right beside the plain G
  await expect(btn).toHaveAttribute('aria-disabled', 'true');                                                      // the AI is off
  await expect(btn).toHaveAttribute('aria-description', /Claude sucht im Web und schlägt einen Kommentar vor.*Name, Beruf und Ort gehen an Claude.*Etwa \d+,\d\d \$ je Klick.*KI ist ausgeschaltet/);
  await btn.focus(); await expect(btn).toBeFocused();
  await btn.click({ force: true }); await expect(page.locator('tr[data-smart]')).toHaveCount(0);
  expect((await simLog(request, 'llm')).length).toBe(0);
  await aiOn(request); await page.reload(); await page.waitForLoadState('networkidle'); await go(page, 'replies');
  await expect(btn).not.toHaveAttribute('aria-disabled', 'true');
  // script text from a web page stays text
  await simFault(request, 'llm', 'smart_script');
  await btn.dblclick();
  const panel = page.locator(`tr[data-smart="${id}"]`);
  await expect(panel.locator('input.smartpt')).toHaveCount(3);
  expect((await simLog(request, 'llm')).filter((r: any) => /TASK:smartsearch/.test(r.body.system)).length).toBe(1);   // a double click: one request
  expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
  await expect(panel.locator('script, img')).toHaveCount(0);
  await expect(panel.locator('input.smartpt').first()).toHaveValue(/<script>window.__xss=2<\/script> Teamseite/);
  await expect(panel.locator('input.smartpt').first()).toBeFocused();
  await expect(panel).toContainText('Gleicher Name heißt nicht gleiche Person.');
  await expect(panel).toContainText('Dafür spricht: Beruf in');
  await expect(panel.locator('.tag', { hasText: 'nicht bestätigt' })).toHaveCount(3);
  const links = panel.locator('a[href]');
  await expect(links).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await expect(links.nth(i)).toHaveAttribute('href', /^https:\/\//); await expect(links.nth(i)).toHaveAttribute('target', '_blank');
    await expect(links.nth(i)).toHaveAttribute('rel', 'noopener noreferrer'); await expect(links.nth(i)).toHaveAttribute('referrerpolicy', 'no-referrer');
  }
  await expect(panel.locator('[data-smart-cost]')).toContainText(/Kosten: \d+,\d+ \$ · 2 Suchen/);
  // remove a point; Esc from a point closes without saving and puts focus back on the button
  await panel.locator('[data-a="bSmartDel"][data-i="1"]').click();
  await expect(panel.locator('input.smartpt')).toHaveCount(2);
  await panel.locator('input.smartpt').first().focus(); await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0); await expect(btn).toBeFocused();
  expect(((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === id).comment).toBeNull();
  // again, edit a point and save: the comment holds the edited points, marked not confirmed
  await simFault(request, 'llm', 'off');
  await btn.click();
  await expect(panel.locator('input.smartpt')).toHaveCount(3);
  await panel.locator('input.smartpt').nth(2).fill('Eigene Notiz zum dritten Punkt');
  await panel.locator('[data-a="bSmartSave"]').click();
  await expect(panel).toHaveCount(0);
  const c = ((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === id).comment;
  expect(c).toMatch(/^Smart-Google-Suche, .* \(nicht bestätigt\):\n- Arbeitet laut Teamseite/);
  expect(c).toContain('- Eigene Notiz zum dritten Punkt (https://publikationen-beispiel.example/');
  await expect(page.locator(`tr[data-app="${id}"] .appcmt`)).toContainText('Eigene Notiz zum dritten Punkt');
  expect(((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === id).state).toBe('new');   // nothing else changed
});

test('APP-65 Smart Google search: only a name gives "Not enough information" with questions and no request; the comment field saves only on Save and Esc cancels @p1', async ({ page, request }) => {
  await aiOn(request);
  const id = (await call(request, 'POST', '/api/applications/inbound', { text: 'Hello, I am interested.', from_name: 'Only Name', from_email: 'onlyname@mail.example', from_mobile: '0171 5550171' })).json.id;
  const n0 = (await simLog(request, 'llm')).length;
  await open(page, OWNER, 'en'); await go(page, 'replies');
  await page.locator(`#applications tr[data-app="${id}"] [data-a="bSmartGo"]`).click();
  const panel = page.locator(`tr[data-smart="${id}"]`);
  await expect(panel).toContainText('Not enough information');
  await expect(panel.locator('li')).toContainText([/profession/, /town/, /CV/]);
  await expect(panel.locator('[data-a="bSmartSave"]')).toHaveCount(0);
  expect((await simLog(request, 'llm')).length).toBe(n0);
  await panel.locator('[data-a="bSmartNo"]').click(); await expect(panel).toHaveCount(0);
  // the comment form
  const edit = page.locator(`#applications tr[data-app="${id}"] [data-a="bCmtEdit"]`);
  await edit.click();
  const ta = page.locator(`#cmt-${id}`); await expect(ta).toBeFocused();
  await ta.fill('Not saved'); await page.keyboard.press('Escape');
  await expect(ta).toHaveCount(0); await expect(edit).toBeFocused();
  await edit.click(); await ta.fill('Not saved either'); await page.locator('[data-a="bCmtNo"]').click();
  await expect(ta).toHaveCount(0); await expect(edit).toBeFocused();
  expect(((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === id).comment).toBeNull();
  await edit.click(); await ta.fill('Call back on Monday'); await page.locator('[data-a="bCmtSave"]').click();
  await expect(page.locator(`tr[data-app="${id}"] .appcmt`)).toContainText('Call back on Monday');
  expect(((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === id).comment).toBe('Call back on Monday');
});

test('APP-66 every action name is registered once: a second RM.ACT or RM.CHG of the same name would replace the first (the bUndo bug), except the deliberate overrides of the mock @p1', async ({ request }) => {
  // the scripts the app really serves, in the order of its page
  const html = await (await request.get(URL)).text();
  const files = [...html.matchAll(/<script[^>]+src="([^"]+\.js)[^"]*"/g)].map((m) => m[1]);
  expect(files.length).toBeGreaterThan(5);
  const seen: Record<string, string[]> = {};
  for (const f of files) {
    const res = await request.get(new globalThis.URL(f, 'http://x' + URL).pathname); expect(res.status(), f).toBe(200);
    const src = await res.text();
    for (const m of src.matchAll(/RM\.(ACT|CHG)\.([A-Za-z0-9_]+)\s*=(?!=)/g)) (seen[m[1] + '.' + m[2]] = seen[m[1] + '.' + m[2]] || []).push(f);
  }
  // the app replaces these three mock actions on purpose (backend.js wraps nav; the side panel and the kill switch behave differently)
  const ALLOWED = ['ACT.apToggle', 'ACT.nav', 'ACT.toggleSide'];
  const twice = Object.keys(seen).filter((k) => seen[k].length > 1 && !ALLOWED.includes(k)).map((k) => k + ' in ' + seen[k].join(', '));
  expect(twice).toEqual([]);
  for (const k of ALLOWED) expect(seen[k], k).toHaveLength(2);                                // the allowed ones stay exactly two
  expect(Object.keys(seen).length).toBeGreaterThan(200);                                       // the scan found the actions
});

test('APP-67 one warning mark beside the name for missing information (INB-23): documents, contact and name, German and English, unknown items as they are, none when complete; tooltip on keyboard focus; 3:1 in every theme, 24 px @p1', async ({ page, request }) => {
  const mk = (b: any) => call(request, 'POST', '/api/applications/inbound', { channel: 'email', ...b }).then((r) => r.json.id as number);
  const full = await mk({ text: 'Ich bewerbe mich als MFA in Neuss. Lebenslauf und Zeugnisse anbei.', from_name: 'Testbewerberin Komplett', from_email: 'komplett@mail.example', from_mobile: '0171 5550180' });
  const doc = await mk({ text: 'Ich bewerbe mich als Ärztin in Neuss.', from_name: 'Testbewerberin Ärztin', from_email: 'aerztin@mail.example' });
  const bare = await mk({ text: 'Ich bewerbe mich als MFA.' });
  const mark = (id: number) => page.locator(`#applications tr[data-app="${id}"] .missmark`);
  await open(page, OWNER, 'de'); await go(page, 'replies');
  await expect(page.locator('#applications')).not.toContainText('Fehlt:');                              // the old tag is gone
  await expect(mark(full)).toHaveCount(0);
  await expect(mark(doc)).toHaveCount(1);
  await expect(mark(doc)).toHaveAttribute('aria-label', 'Es fehlt: Lebenslauf, Approbation');
  await expect(mark(bare)).toHaveAttribute('aria-label', 'Es fehlt: Name, Kontakt (keine E-Mail und kein Telefon), Lebenslauf, Zeugnisse');
  await expect(mark(doc).locator('svg')).toHaveCount(1); await expect(mark(doc)).toHaveAttribute('role', 'img');
  // beside the name, in the first cell, no extra line
  await expect(page.locator(`#applications tr[data-app="${doc}"] td`).first().locator('.missmark')).toHaveCount(1);
  // keyboard: Tab from the name reaches the mark and shows its tooltip
  await page.locator(`#applications tr[data-app="${doc}"] a.gname`).focus(); await page.keyboard.press('Tab');
  await expect(mark(doc)).toBeFocused();
  await expect(page.locator('#tipbox')).toBeVisible(); await expect(page.locator('#tipbox')).toHaveText('Es fehlt: Lebenslauf, Approbation');
  const box = await mark(doc).boundingBox(); expect(box!.width).toBeGreaterThanOrEqual(24); expect(box!.height).toBeGreaterThanOrEqual(24);
  // contrast of the mark against its row in every theme
  const themes = await page.evaluate(() => (window as any).RM.THEMES.map((t: any) => t[0]));
  for (const t of themes) {
    await page.evaluate((x) => { const R = (window as any).RM; R.S.theme = x; R.render(); }, t);
    const ratio = await mark(doc).evaluate((el) => {
      const rgb = (s: string) => (s.match(/[\d.]+/g) || []).map(Number);
      const lum = (c: number[]) => { const v = c.slice(0, 3).map((x) => x / 255).map((x) => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      let bg: number[] = [255, 255, 255], n: Element | null = el;
      while (n) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c.length < 4 || c[3] > 0.5)) { bg = c; break; } n = n.parentElement; }
      const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(bg)].sort((p, q) => q - p); return (a + 0.05) / (b + 0.05);
    });
    expect(ratio, t).toBeGreaterThanOrEqual(3);
  }
  // English: translated for display only; an unknown item as it is
  await open(page, OWNER, 'en'); await go(page, 'replies');
  await expect(mark(doc)).toHaveAttribute('aria-label', 'Missing: CV, medical licence');
  await expect(mark(bare)).toHaveAttribute('aria-label', 'Missing: name, contact (no email and no phone), CV, certificates');
  expect(await page.evaluate(() => (window as any).RM.BE.missItems({ missing: ['Lebenslauf', 'Röntgenschein'], from_name: 'X', from_email: 'x@mail.example' }))).toEqual(['CV', 'Röntgenschein']);
  expect(((await call(request, 'GET', '/api/applications')).json as any[]).find((x) => x.id === doc).missing).toEqual(['Lebenslauf', 'Approbation']);   // stored in German
});

test('APP-68 Replies: a narrow Details column, never wider than before at 1366 px and about 16em at 1920 px; the message in full on several lines, also a long link or address, not cut mid-sentence; a very long one opens with "Show more" (mouse, keyboard, aria-expanded), also in "Decided in recruiting.ki"; nothing overlaps (INB-24) @p1', async ({ page, request }) => {
  await reset(request);
  // about 300 characters, ending with words that must be visible (the old excerpt stopped at 160)
  const mid = 'Bewerbung als Medizinische Fachangestellte mit Erfahrung in Abrechnung und Labor (m/w/d). Qualifikation: qualified. Anzeige: [Bild] Assistent - 29.07.2026. (Quelle bei Testportal https://bewerbung.example/stellen/mfa-abrechnung-und-labor-vollzeit, Kontakt bewerbung.langer-name@praxis-beispiel.example) Ich freue mich auf Ihre Antwort, Schlusswort.';
  expect(mid.length).toBeGreaterThan(280); expect(mid.length).toBeLessThan(600);
  const longer = 'Sehr geehrte Damen und Herren, ' + 'ich arbeite seit vielen Jahren in einer Praxis und kenne Abrechnung, Labor und Empfang. '.repeat(8) + 'Ende der langen Nachricht.';
  expect(longer.length).toBeGreaterThan(600);
  const a = (await call(request, 'POST', '/api/applications/inbound', { text: mid, from_name: 'Testperson Breite', from_email: 'breite@mail.example' })).json.id;
  const b = (await call(request, 'POST', '/api/applications/inbound', { text: longer, from_name: 'Testperson Lang', from_email: 'lang@mail.example' })).json.id;
  // one decided in recruiting.ki with a long message: the same cell in its own list
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: [{ id: '00000009-7b4d-4e8a-9c2f-2b2b3c4d5e79', name: 'Testperson Entschieden', email: 'ent@mail.example', phone: '', location: 'Neuss', source: 'Facebook', pipeline_status: 'Abgelehnt', additional_data: { nachricht: longer } }] } });
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' }); await call(request, 'POST', '/api/recruitingki/sync', {});
  const widths: Record<number, number> = {};
  for (const [w, hgt] of [[1366, 800], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: hgt });
    await open(page); await go(page, 'replies');
    const row = page.locator(`#applications tr[data-app="${a}"]`); await expect(row).toBeVisible();
    const m = await row.evaluate((tr) => {
      const tds = [...tr.children] as HTMLElement[], det = tds[4], dec = tds[5], tab = tr.closest('table')!;
      const t = det.querySelector('.dettext') as HTMLElement, lh = parseFloat(getComputedStyle(t).lineHeight) || 18;
      const over = [det, ...det.querySelectorAll('*')].filter((e) => (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').length;
      const r = (e: Element) => e.getBoundingClientRect();
      return { det: Math.round(r(det).width), em: parseFloat(getComputedStyle(det).fontSize), lines: Math.round(r(t).height / lh), spill: [...det.querySelectorAll('*')].some((e) => r(e).right > r(det).right + 1),
        over, decRight: Math.round(r(dec).right), view: document.documentElement.clientWidth, sideScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth || tab.parentElement!.scrollWidth > tab.parentElement!.clientWidth + 1,
        text: t.textContent, more: det.querySelectorAll('[data-a="bDetMore"]').length };
    });
    console.log(`APP-68 ${w}px: Details ${m.det} px, ${m.lines} lines, decision column ends at ${m.decRight} of ${m.view} px`);
    widths[w] = m.det;
    expect(m.det, `Details column at ${w}px`).toBeLessThanOrEqual(w === 1366 ? 235 : Math.round(18 * m.em));
    expect(m.lines).toBeGreaterThan(1);
    expect(m.spill, 'nothing sticks out of the cell').toBe(false);
    expect(m.over, 'no scrolling or cut inside the cell').toBe(0);
    expect(m.sideScroll, 'no sideways scrolling').toBe(false);
    expect(m.decRight).toBeLessThanOrEqual(m.view);
    expect(m.text).toBe(mid); expect(m.more).toBe(0);                                                   // in full, no button
    await expect(row.locator('.dettext')).toContainText('Ich freue mich auf Ihre Antwort, Schlusswort.');
  }
  // a very long message: the start, then "Show more" opens the rest in the row; by mouse and by keyboard
  const lrow = page.locator(`#applications tr[data-app="${b}"]`), more = lrow.locator('[data-a="bDetMore"]'), lt = lrow.locator('.dettext');
  await expect(lt).toHaveText(/ …$/); await expect(lt).not.toContainText('Ende der langen Nachricht.');
  expect(longer.startsWith((await lt.textContent())!.replace(/ …$/, ''))).toBe(true);                    // the start as written, cut at a word end
  await expect(more).toHaveText('Show more'); await expect(more).toHaveAttribute('aria-expanded', 'false'); await expect(more).toHaveAttribute('aria-controls', `det-${b}`);
  await more.click(); await expect(lt).toHaveText(longer); await expect(more).toHaveAttribute('aria-expanded', 'true'); await expect(more).toHaveText('Show less'); await expect(more).toBeFocused();
  await page.keyboard.press('Enter'); await expect(lt).not.toContainText('Ende der langen Nachricht.'); await expect(more).toHaveAttribute('aria-expanded', 'false'); await expect(more).toBeFocused();
  await page.keyboard.press('Space'); await expect(lt).toContainText('Ende der langen Nachricht.');
  // the same in "Decided in recruiting.ki"
  await page.locator('#apps-rki-sum').click();
  const drow = page.locator('#apps-rki tr[data-app]').first(), dmore = drow.locator('[data-a="bDetMore"]');
  await expect(drow.locator('.dettext')).not.toContainText('Ende der langen Nachricht.');
  await dmore.click(); await expect(drow.locator('.dettext')).toContainText('Ende der langen Nachricht.'); await expect(dmore).toHaveAttribute('aria-expanded', 'true');
  const dw = await drow.evaluate((tr) => Math.round((tr.querySelector('td.cdet') as HTMLElement).getBoundingClientRect().width));
  expect(dw).toBeLessThanOrEqual(widths[1920] + 1);
  // German
  await page.locator('[data-a="lang"][data-l="de"]').click();
  await expect(page.locator(`#applications tr[data-app="${b}"] [data-a="bDetMore"]`)).toHaveText('Weniger anzeigen');
});

test('APP-69 "Decided in recruiting.ki" (INB-25): by keyboard into the list and back to the open list; the mark with Undo; it survives a later read; the menu badge and the bell count the open list only; DE/EN; nothing is written to recruiting.ki @p1', async ({ page, request, context }) => {
  await context.route(/recruiting\.ki/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }));   // never the real site
  const ap = (n: number, name: string, st: string) => ({ id: `0000000${n}-7b4d-4e8a-9c2f-3c3b3c4d5e6f`, name, email: `rkb${n}@mail.example`, phone: '+49 170 555200' + n, location: 'Neuss', source: 'Facebook', pipeline_status: st, additional_data: { position: 'MFA (m/w/d)' }, created_at: '2026-12-14T08:00:00Z' });
  const feed = [ap(1, 'Testbewerber Zurueck', 'Abgelehnt'), ap(2, 'Testbewerberin Offen', 'neu')];
  await request.post(simBase('recruitingki') + '/__sim/recruitingki/applicants', { data: { applicants: feed } });
  await call(request, 'PUT', '/api/secrets/RECRUITINGKI_TOKEN', { value: 'rki-test-key' });
  await call(request, 'POST', '/api/recruitingki/sync', {});
  await advance(request, 2); await tick(request);                                                              // a waiting alert for the open one only
  const apps = (await call(request, 'GET', '/api/applications')).json; const id = (n: string) => apps.find((x: any) => x.from_name === n).id;
  const open1 = page.locator('#apps-open tr[data-app]'), badge = page.locator('nav [data-v="replies"] .tag'), bell = page.locator('[data-a="bell"] .badge');
  await open(page, OWNER, 'de'); await go(page, 'replies');
  await expect(open1).toHaveCount(1); await expect(badge).toHaveText('1'); await expect(bell).toHaveText('1');
  // by keyboard: open the list, "Back to the open list" with Enter
  await page.locator('#apps-rki-sum').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#apps-rki')).toHaveAttribute('open', ''); await expect(page.locator('#apps-rki-sum')).toBeFocused();
  const back = page.locator(`#apps-rki tr[data-app="${id('Testbewerber Zurueck')}"] [data-a="bRkiBack"]`);
  await expect(back).toHaveAttribute('data-tip', /nichts entschieden oder geändert; rückgängig machbar/);
  await back.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#toasts')).toContainText('In die offene Liste geholt. Hier und in recruiting.ki ist nichts geändert.');
  await expect(open1).toHaveCount(2); await expect(page.locator('#apps-rki-sum')).toHaveText('In recruiting.ki entschieden (0)');
  await expect(badge).toHaveText('2');
  const mark = page.locator(`#apps-open [data-back="${id('Testbewerber Zurueck')}"]`);
  await expect(mark).toContainText(/^Von Hand in die offene Liste geholt; recruiting\.ki: Abgelehnt \(gelesen am /);
  // a later read does not move the person out again
  await call(request, 'POST', '/api/recruitingki/sync', {});
  await page.reload(); await go(page, 'replies'); await expect(open1).toHaveCount(2);
  // Undo: back in the separate list; the counts follow
  await mark.locator('[data-a="bRkiBackUndo"]').click();
  await expect(open1).toHaveCount(1); await expect(page.locator('#apps-rki-sum')).toHaveText('In recruiting.ki entschieden (1)'); await expect(badge).toHaveText('1');
  await tick(request); await page.reload(); await go(page, 'replies'); await expect(bell).toHaveText('1');      // nobody reminded about the one decided there
  // English
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await expect(page.locator('#apps-rki-sum')).toHaveText('Decided in recruiting.ki (1)');
  await page.locator('#apps-rki-sum').click();
  await expect(back).toHaveText('Back to the open list'); await back.click();
  await expect(page.locator('#toasts')).toContainText('Moved to the open list. Nothing changed, here or in recruiting.ki.');
  await expect(mark).toContainText(/^Put back into the open list by hand; recruiting\.ki: Rejected \(read at /);
  await expect(mark.locator('[data-a="bRkiBackUndo"]')).toHaveText('Undo');
  // our state never changed; only reads went to recruiting.ki
  expect(((await call(request, 'GET', '/api/applications')).json as any[]).map((x) => x.state)).toEqual(['new', 'new']);
  expect([...new Set((await simLog(request, 'recruitingki')).filter((x: any) => !x.path.startsWith('/__sim')).map((x: any) => x.method))]).toEqual(['GET']);
});

test('APP-70 message templates (SET-22): own Settings tab, the old address leads there; DE and EN side by side with a live preview; placeholder buttons; unknown placeholders refused; new, duplicate, delete (asks), restore; empty values; turn a message into a template by rules with the AI off; Replies: choose template and sender, edit, open exactly that text; manager views; English @p1', async ({ page, request, browser }) => {
  await page.addInitScript(() => { (window as any).__opened = []; window.open = ((u: string) => { (window as any).__opened.push(u); return null; }) as any;
    (window as any).__clip = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t: string) => { (window as any).__clip.push(t); return Promise.resolve(); } } }); });
  await page.route(/wa\.me|mail\.google\.com/, (r) => r.abort());                                                        // never the real sites
  const saved = 'Guten Tag {{name}}, gespeicherter Dank der Praxis. Wir melden uns bald. {{signature}}';
  await call(request, 'PUT', '/api/templates/ack/de', { body: saved });                                                    // saved before: taken over
  const id = (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin Vorlage', from_email: 'vorlage@mail.example', from_mobile: '0171 5550177' })).json.id;
  const own = async () => (await call(request, 'GET', '/api/msg-templates')).json.own as any[];
  await open(page, OWNER, 'de');
  // 1. the old address leads to the new tab
  await page.goto(URL + '#/contact/templates'); await expect(page.locator('#set-tpl')).toBeVisible();
  await expect(page).toHaveURL(/#\/settings\/set-tpl$/);
  await expect(page.locator('[data-a="vtab"][data-view="settings"][data-k="set-tpl"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-a="vtab"][data-view="contact"][data-k="templates"]')).toHaveCount(0);
  const items = page.locator('#set-tpl .tplitem');
  await expect(items).toHaveCount(6); await expect(page.locator('#set-tpl .tpllist .tag', { hasText: 'automatisch' })).toHaveCount(3);
  await expect(page.locator('[data-a="bTplPick"][data-id="r:ack"]')).toContainText('angepasst');
  // 2. side by side, with a preview of a made-up person and marked placeholders
  await page.locator('[data-a="bTplPick"][data-id="r:docs"]').click();
  const de = page.locator('#tpl-de'), en = page.locator('#tpl-en'), bd = (await de.boundingBox())!, be = (await en.boundingBox())!;
  expect(Math.abs(bd.y - be.y)).toBeLessThan(2); expect(be.x).toBeGreaterThan(bd.x + bd.width - 1);
  await expect(page.locator('#tpl-prev-de')).toContainText('Guten Tag Erika Beispiel,'); await expect(page.locator('#tpl-prev-de')).not.toContainText('{{');
  await expect(page.locator('#tpl-prev-de mark.ph').first()).toHaveAttribute('title', 'Platzhalter: Name der Person');
  await expect(page.locator('#tpl-prev-en')).toContainText('CV, certificates');
  await expect(page.locator('#set-tpl [data-a="bTplPh"]')).toHaveCount(5);
  await page.locator('[data-a="bTplPick"][data-id="r:first"]').click();
  await expect(page.locator('#set-tpl [data-a="bTplPh"]')).toHaveCount(3);                                             // automatic: name, practice, signature
  // 3. a new own template: placeholder buttons insert at the cursor; the preview follows; an unknown placeholder is refused
  await page.locator('[data-a="bTplNew"]').click(); await expect(page.locator('#tpl-name')).toBeFocused();
  await page.locator('#tpl-name').fill('Einladung Hospitation');
  await de.click(); await de.pressSequentially('Guten Tag ');
  await page.locator('[data-a="bTplPh"][data-ph="name"]').click(); await expect(de).toBeFocused();
  await de.pressSequentially(', wir laden Sie als ');
  await page.locator('[data-a="bTplPh"][data-ph="role"]').click();
  await de.pressSequentially(' zur Hospitation ein. {{vorname}}');
  await expect(page.locator('#tpl-err')).toContainText('Unbekannter Platzhalter {{vorname}}');
  await de.fill('Guten Tag {{name}}, wir laden Sie als {{role}} zur Hospitation ein.');
  await expect(page.locator('#tpl-err')).toHaveText('');
  await expect(page.locator('#tpl-prev-de')).toHaveText('Guten Tag Erika Beispiel, wir laden Sie als MFA zur Hospitation ein.');
  await page.locator('[data-a="bTplSave"]').click(); await expect(page.locator('.toast').last()).toContainText('Vorlage gespeichert');
  await expect.poll(async () => (await own()).map((o) => [o.name, o.body_en])).toEqual([['Einladung Hospitation', '']]);   // one language is enough
  const ownId = (await own())[0].id;
  await expect(page.locator(`[data-a="bTplPick"][data-id="o:${ownId}"]`)).toContainText('DE');
  // 4. duplicate a ready-made one; delete it, asking first (Esc and Cancel keep it)
  await page.locator('[data-a="bTplPick"][data-id="r:reject"]').click(); await page.locator('[data-a="bTplDup"]').click();
  await expect.poll(async () => (await own()).length).toBe(2);
  await expect(page.locator('#tpl-name')).toHaveValue('Kopie von Freundliche Absage');
  await page.locator('[data-a="bTplDel"]').click(); await expect(page.locator('#tpl-delq')).toContainText('Das lässt sich nicht rückgängig machen');
  await page.keyboard.press('Escape'); await expect(page.locator('#tpl-delq')).toHaveCount(0); expect((await own()).length).toBe(2);
  await page.locator('[data-a="bTplDel"]').click(); await page.locator('[data-a="bTplDelNo"]').click(); await expect(page.locator('#tpl-delq')).toHaveCount(0);
  await expect(page.locator('[data-a="bTplDel"]')).toBeFocused(); expect((await own()).length).toBe(2);
  await page.locator('[data-a="bTplDel"]').click(); await page.locator('[data-a="bTplDelYes"]').click();
  await expect.poll(async () => (await own()).length).toBe(1);
  // 5. change a ready-made one and restore it; a ready-made one has no Delete
  await page.locator('[data-a="bTplPick"][data-id="r:call"]').click(); await expect(page.locator('[data-a="bTplDel"]')).toHaveCount(0);
  await de.fill('Guten Tag {{name}}, wir möchten Sie gern anrufen. Wann passt es Ihnen?');
  await page.locator('[data-a="bTplSave"]').click(); await expect(page.locator('[data-a="bTplPick"][data-id="r:call"]')).toContainText('angepasst');
  await page.locator('[data-a="bTplRestore"]').click(); await expect(page.locator('[data-a="bTplPick"][data-id="r:call"]')).not.toContainText('angepasst');
  // 6. empty values read well (the rules of SET-22)
  expect(await page.evaluate(() => (window as any).RM.BE.tplFill('Guten Tag {{name}}, als {{role}} bei {{clinic}}.\n{{signature}}', {}, 'de'))).toBe('Guten Tag, bei unserer Praxis.\nIhr Praxisteam');
  expect(await page.evaluate(() => (window as any).RM.BE.tplFill('Hello {{name}}, we still need {{missing}}.', {}, 'en'))).toBe('Hello, we still need further documents.');
  // 7. turn a message into a template with the AI off: the rules convert, a suggestion, stored only on Save, the pasted text nowhere
  await expect(page.locator('#tpl-ai-price')).toContainText('Die KI ist ausgeschaltet');
  await expect(page.locator('#tpl-paste-note')).toContainText('entfernt die App E-Mail-Adressen, Telefonnummern, Links');
  await page.locator('#tpl-paste').fill('Liebe Frau Musterfrau,\n\nEinmalsatz-4410 danke für Ihre Nachricht. Schreiben Sie an chefin@mail.example.\n\nViele Grüße\nDr. Erika Test');
  await page.locator('[data-a="bTplAi"]').click();
  await expect(page.locator('#tpl-sugg')).toContainText('Vorschlag'); await expect(page.locator('#tpl-sugg')).toContainText('Ersetzt wurden: Name, Signatur, E-Mail');
  await expect(de).toHaveValue(/^Liebe Frau \{\{name\}\},/); await expect(de).not.toHaveValue(/chefin|Erika/);
  await expect(page.locator('#tpl-prev-de mark.ph')).toHaveCount(2);
  expect((await own()).length).toBe(1);
  expect((await (await request.post(API + '/test/db-contains', { data: { text: 'Einmalsatz-4410' } })).json()).tables).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify(localStorage) + location.href)).not.toContain('Einmalsatz');
  await page.locator('[data-a="bTplDrop"]').click(); expect((await own()).length).toBe(1);
  // 8. Replies: choose the template, edit this message only, open exactly that text; the status stays
  await go(page, 'replies');
  await page.locator(`#applications [data-a="bAppWa"][data-id="${id}"]`).click();
  const panel = page.locator(`tr[data-cmp="${id}"]`), ta = panel.locator('textarea[data-c="bCmpText"]'), pick = panel.locator('select[data-c="bCmpTpl"]');
  await expect(pick).toHaveValue('r:docs');                                                                              // no CV: documents missing
  await pick.selectOption('r:ack'); await expect(ta).toHaveValue(/^Guten Tag Testbewerberin Vorlage, gespeicherter Dank der Praxis\. Wir melden uns bald\. \S/);   // the saved text
  await pick.selectOption(`o:${ownId}`); await expect(ta).toHaveValue(/^Guten Tag Testbewerberin Vorlage, wir laden Sie als MFA zur Hospitation ein\.\n\n/);
  await pick.selectOption('r:reject'); await expect(panel).toContainText('der Status bleibt, wie er ist');
  await ta.fill((await ta.inputValue()).replace('Guten Tag', 'Sehr geehrte'));
  const text = await ta.inputValue();
  await panel.locator('[data-a="bCmpGo"]').click(); await expect(panel).toHaveCount(0);
  expect(decodeURIComponent((await page.evaluate(() => (window as any).__opened))[0].split('text=')[1])).toBe(text);
  expect((await call(request, 'GET', '/api/applications/' + id)).json.state).toBe('new');
  expect((await call(request, 'GET', '/api/msg-templates')).json.ready.find((r: any) => r.kind === 'reject').de.body).toMatch(/^Guten Tag \{\{name\}\}/);   // the template is unchanged
  // 9. email: a text too long for the link is announced, with the whole text to copy
  await page.locator(`#applications tr[data-app="${id}"] a.mailopen`).click(); await expect(panel).toBeVisible();
  await expect(panel.locator(`#cmp-long-${id}`)).toBeHidden();
  await expect(panel.locator('input[data-c="bCmpSu"]')).toHaveValue('Ihre Bewerbung als MFA');                          // the subject, editable too
  await ta.fill('Ä'.repeat(1500)); await expect(panel.locator(`#cmp-long-${id}`)).toBeVisible();
  await panel.locator('[data-a="bCmpCopy"]').click(); expect((await page.evaluate(() => (window as any).__clip))[0]).toBe('Ä'.repeat(1500));
  await panel.locator('[data-a="bCmpNo"]').click(); await expect(page.locator(`#applications tr[data-app="${id}"] a.mailopen`)).toBeFocused();
  // 10. a manager views the templates and uses them, but changes nothing
  const m = await (await browser.newContext()).newPage(); await open(m, MANAGER, 'de'); await m.goto(URL + '#/settings/set-tpl');
  await expect(m.locator('#set-tpl')).toContainText('Nur der Inhaber ändert Vorlagen');
  await expect(m.locator('#tpl-de')).toBeDisabled(); await expect(m.locator('[data-a="bTplSave"]')).toBeDisabled(); await expect(m.locator('#tpl-ai')).toHaveCount(0);
  await go(m, 'replies'); await m.locator(`#applications [data-a="bAppWa"][data-id="${id}"]`).click();
  await expect(m.locator(`tr[data-cmp="${id}"] select[data-c="bCmpTpl"] option[value="o:${ownId}"]`)).toHaveCount(1);
  await m.close();
  // 11. English
  await page.locator('[data-a="lang"][data-l="en"]').click(); await page.goto(URL + '#/settings/set-tpl');
  await expect(page.locator('[data-a="vtab"][data-k="set-tpl"]')).toHaveText(/Templates/);
  await expect(page.locator('[data-a="bTplPick"][data-id="r:docs"]')).toHaveText('Documents missing');
  await expect(page.locator('#tpl-ai h3')).toHaveText('Turn message into template');
});

test('APP-71 the "Replies" review block (INB-26): hidden while no reply waits, one hidden h1 keeps the page title; shown at once when a logged reply waits, can be confirmed, hidden again after the last one; "All replies" and "Log a reply" always there; English @p1', async ({ page, request }) => {
  const c = await mkCandidate(request, { name: 'Reply Hide' }); await sendFirst(request, c.id, await mkPosition(request));
  await open(page, OWNER, 'de'); await go(page, 'replies');
  const h1 = page.locator('#main h1'), review = page.locator('#replylist'), note = page.locator('#main .note', { hasText: 'Antworten kommen per E-Mail' });
  const hiddenState = async (lang: 'de' | 'en') => {
    await expect(review).toHaveCount(0); await expect(note).toHaveCount(0);
    await expect(h1).toHaveCount(1); await expect(h1).toHaveClass('sr'); await expect(h1).toHaveText(lang === 'de' ? 'Antworten' : 'Replies');
    expect(await page.evaluate(() => document.querySelector('#main')!.querySelector('h1,h2,.card') === document.querySelector('#main h1'))).toBe(true);   // first on the page
    await expect(page.locator('#replydone h2')).toContainText(lang === 'de' ? 'Alle Antworten' : 'All replies');
    await expect(page.locator('#br-t')).toBeVisible();
  };
  await hiddenState('de');
  // a reply the engine is unsure about waits: the block appears without a reload
  await page.locator('#br-c').selectOption({ label: 'Reply Hide' }); await page.locator('#br-t').fill('Hmm, schwer zu sagen.'); await page.locator('[data-a="bReply"]').click();
  await expect(review).toContainText('Reply Hide'); await expect(note).toHaveCount(1);
  await expect(h1).toHaveCount(1); await expect(h1).not.toHaveClass('sr'); await expect(h1).toBeVisible();
  // confirm it: the last open reply, so the block goes again
  await page.locator('#replylist select').selectOption('interested'); await page.locator('[data-a="bClassify"]').click();
  await hiddenState('de');
  await page.locator('[data-a="lang"][data-l="en"]').click(); await hiddenState('en');
});

test('APP-72 mail on Replies and in Settings (INB-27..31): the quote folded, attachments listed and opened, "Read CV" asks first with the cost and shows the text marked, automatic emails apart; the mailbox tab @p1', async ({ page, request }) => {
  const TO = 'recruiting@praxis.test', tag = Math.random().toString(36).slice(2, 7);
  const cv = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n(Medizinische Fachangestellte seit 2015) Tj\n(Sprachen: Deutsch, Englisch) Tj\n%%EOF\n', 'latin1');
  await smtpDeliver(`lea${tag}@mail.example`, TO, '', '', `From: Lea Anhang <lea${tag}@mail.example>\r\nTo: ${TO}\r\nSubject: Bewerbung\r\nMessage-Id: <a${tag}@mail.example>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="M"\r\n\r\n` +
    `--M\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\nIch bewerbe mich als MFA.\r\n\r\nAm 14.12.2026 um 09:00 schrieb Praxis <${TO}>:\r\n> Wir suchen eine Aerztin.\r\n` +
    `--M\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="Lebenslauf.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n${cv.toString('base64')}\r\n--M--\r\n`);
  await smtpDeliver(`news${tag}@shop.example`, TO, '', '', `From: Shop <news${tag}@shop.example>\r\nTo: ${TO}\r\nSubject: Willkommen\r\nList-Unsubscribe: <mailto:u@shop.example>\r\nMessage-Id: <n${tag}@mail.example>\r\n\r\nWillkommen beim Newsletter.\r\n`);
  await expect.poll(async () => { await call(request, 'POST', '/api/mail/poll', {}); return ((await call(request, 'GET', '/api/applications?state=all')).json as any[]).length; }, { timeout: 15000 }).toBe(2);
  await open(page, OWNER, 'de'); await go(page, 'replies');
  const row = page.locator('#apps-open tr', { hasText: 'Lea Anhang' });
  await expect(row.locator('.dettext').first()).toContainText('Ich bewerbe mich als MFA'); await expect(row.locator('.dettext').first()).not.toContainText('Aerztin');
  await expect(row.locator('details.quoted')).not.toHaveAttribute('open', ''); await row.locator('details.quoted summary').click(); await expect(row.locator('details.quoted')).toContainText('Aerztin');
  await expect(row.locator('.mailfile')).toContainText('Lebenslauf.pdf'); await expect(row.locator('.mailfile')).toContainText('PDF');
  const dl = page.waitForEvent('download'); await row.locator('[data-a="bFileOpen"]').click(); const d = await dl;
  expect(d.suggestedFilename()).toBe('Lebenslauf.pdf');
  // "Read CV": with the AI off the question says so; Cancel sends nothing
  const readBtn = row.locator('[data-a="bCvAsk"]');
  await expect(readBtn).toHaveAttribute('data-tip', /ganze Datei.*Name, Adresse und Foto.*Claude/);
  await readBtn.click(); await expect(page.locator('[id^="cvask-"]')).toContainText('Geschätzte Kosten'); await expect(page.locator('[id^="cvask-"]')).toContainText('Die KI ist ausgeschaltet');
  await page.locator('[data-a="bCvNo"]').click(); await expect(page.locator('[id^="cvask-"]')).toHaveCount(0);
  await aiOn(request); await page.reload(); await page.waitForLoadState('networkidle'); await go(page, 'replies');
  await row.locator('[data-a="bCvAsk"]').click(); await page.locator('[data-a="bCvRead"]').click();
  await expect(row.locator('.cvread')).toContainText('Von KI gelesen, nicht geprüft'); await expect(row.locator('.cvread')).toContainText('Medizinische Fachangestellte seit 2015');
  await expect(row.locator('.cvread')).toContainText('Kosten');
  await row.locator('[data-a="bCvHint"][data-k="languages"]').click(); await expect(toast(page)).toContainText('Übernommen');
  await row.locator('[data-a="bCvDel"]').click(); await expect(row.locator('.cvread')).toHaveCount(0);
  // automatic emails: collapsed, not counted, one moves to the open list
  const auto = page.locator('#apps-auto');
  await expect(auto.locator('summary')).toContainText('Automatische E-Mails (1)'); await auto.locator('summary').click();
  await auto.locator('[data-a="bAutoToOpen"]').click(); await expect(page.locator('#apps-open')).toContainText('Shop');
  // Settings, Mailbox: the state, "Check now"
  await go(page, 'settings'); await tab(page, 'settings', 'set-mail');
  await expect(page.locator('#set-mail')).toContainText('Zuletzt erfolgreich gelesen'); await expect(page.locator('#mbox-state')).toContainText('liest');
  await page.locator('[data-a="bMboxPoll"]').click(); await expect(toast(page)).toContainText('Postfach gelesen');
  await page.locator('[data-a="lang"][data-l="en"]').click(); await expect(page.locator('#set-mail')).toContainText('Last successful read');
});

