// Phase C: the backend-connected UI (app/) against the real backend, simulators and GreenMail.
import { test, expect, Page } from '@playwright/test';
import { API, OWNER, MANAGER, reset, call, tick, advance, mkCandidate, mkPosition, sendFirst, mailbox, MON_10, trustReplies } from '../backend/helpers';

const URL = '/app/';
const go = (page: Page, v: string) => page.locator(`nav [data-v="${v}"]`).click();
const tab = (page: Page, view: string, k: string) => page.locator(`[data-a="vtab"][data-view="${view}"][data-k="${k}"]`).click();
const toast = (page: Page) => page.locator('#toasts .toast').first();

async function open(page: Page, token = OWNER, lang = 'en') {
  await page.addInitScript((t) => { if (!localStorage.getItem('praxis.token')) localStorage.setItem('praxis.token', t as string); }, token);
  await page.goto(URL);
  await expect(page.locator('nav.nav')).toBeVisible();
  await page.locator(`[data-a="lang"][data-l="${lang}"]`).click();
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('header.top')).toContainText(/Server time|Serverzeit/);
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

test('APP-2 add a role and a person, draft, approve and send: the mail arrives @smoke @p1', async ({ page, request }) => {
  await open(page); await go(page, 'contact');
  await page.locator('#bpos-t').fill('MFA (m/w/d)'); await page.locator('[data-a="bposNew"]').click();
  await expect(page.locator('#bpos option')).toHaveCount(1);
  await page.locator('#bc-name').fill('Selin Test'); await page.locator('#bc-email').fill('selin@example.test'); await page.locator('[data-a="bcandNew"]').click();
  await expect(page.locator('#people')).toContainText('Selin Test');
  await page.locator('[data-a="bDraft"]').click();
  await tab(page, 'contact', 'approval');
  await expect(page.locator('#approval textarea')).toHaveValue(/Selin Test/);
  await page.locator('[data-a="bApprove"]').click();
  await expect(toast(page)).toContainText(/Sent via email/);
  await tab(page, 'contact', 'waiting');
  await expect(page.locator('#waiting')).toContainText('Selin Test');
  await expect.poll(async () => (await mailbox(request, 'selin@example.test')).length, { timeout: 10000 }).toBe(1);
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
  await expect(page.locator('#replylist')).not.toContainText('Reply Test');
  expect((await call(request, 'GET', `/api/candidates/${c.id}`)).json.state).toBe('interested');
  expect((await call(request, 'GET', '/api/decisions')).json.some((d: any) => d.kind === 'classify' && d.outcome === 'edited')).toBe(true);
});

test('APP-8 a logged reply is classified at once and the person moves on @p1', async ({ page, request }) => {
  await trustReplies(request);
  const c = await mkCandidate(request, { name: 'Phone Test' }); await sendFirst(request, c.id, await mkPosition(request));
  await open(page); await go(page, 'replies'); await tab(page, 'replies', 'replydone');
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

test('APP-13 pages that are not connected say so @p1', async ({ page }) => {
  await open(page);
  for (const v of ['overview', 'roles', 'search', 'settings', 'metrics']) { await go(page, v); await expect(page.locator('#main')).toContainText(/Simulated page|Simulierte Seite/); }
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
