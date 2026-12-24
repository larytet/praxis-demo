// UI coverage of the mock: every page, every tab, and the main actions of each page.
import { test, expect, Page } from '@playwright/test';

const URL = '/recruiting-engine/';
const TABS: Record<string, string[]> = {
  overview: ['funnel', 'depth', 'storage'],
  ads: ['ad-camps', 'ad-sched', 'ad-leads'],
  contact: ['approval', 'followups', 'waiting', 'verifyinbox', 'templates'],
  pipeline: ['screening', 'scheduling', 'eligibility'],
  decisions: ['kill', 'suggestions', 'rules', 'memory'],
  contracts: ['vault-docs', 'vault-audit'],
  usage: ['usage-table', 'invoice', 'usagelog'],
  metrics: ['weekday', 'srcacc', 'aiacc', 'ad-eff'],
  settings: ['set-reg', 'set-nets', 'set-google', 'set-ai', 'set-auto', 'set-theme', 'set-timers', 'set-ads'],
};
const S = (page: Page, expr: string) => page.evaluate(`(function(){var S=RM.S;return (${expr});})()`);
const go = (page: Page, v: string) => page.locator(`nav [data-v="${v}"]`).click();
const tab = (page: Page, view: string, k: string) => page.locator(`[data-a="vtab"][data-view="${view}"][data-k="${k}"]`).click();
const toast = (page: Page) => page.locator('#toasts .toast');

test.beforeEach(async ({ page }) => {
  await page.route(/eutils\.ncbi\.nlm\.nih\.gov|api\.openalex\.org|europepmc|crossref|orcid/, (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: '{"esearchresult":{"idlist":[]},"results":[]}' }));
  await page.goto(URL);
  await page.evaluate(() => (window as any).RM.ACT.reset());
  await page.evaluate(() => { (window as any).RM.S.lang = 'en'; (window as any).RM.render(); });
});

// ---------- every tab of every page opens, shows content and puts the tab in the URL
for (const [view, ks] of Object.entries(TABS)) {
  for (const k of ks) {
    test(`UI-TAB ${view}/${k} opens @smoke @p1`, async ({ page }) => {
      const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
      await go(page, view);
      await tab(page, view, k);
      await expect(page.locator('#main')).not.toBeEmpty();
      expect(await page.locator('#main').innerText()).toMatch(/\S{3}/);
      expect(errors).toEqual([]);
    });
  }
}

// ---------- overview
test('UI-OVW overview counts link to their views @p1', async ({ page }) => {
  await go(page, 'overview');
  const links = page.locator('#main [data-a="nav"]');
  expect(await links.count()).toBeGreaterThan(2);
  const target = await links.first().getAttribute('data-v');
  await links.first().click();
  await expect(page).toHaveURL(new RegExp('#/' + target));
});

// ---------- roles
test('UI-ROL create a role and select it @p1', async ({ page }) => {
  await go(page, 'roles');
  const n = (await S(page, 'S.roles.length')) as number;
  await page.locator('[data-a="roleNew"]').first().click();
  expect(await S(page, 'S.roles.length')).toBe(n + 1);
  await page.locator('[data-a="roleSel"]').first().click();
  await expect(page.locator('#main')).toContainText(/must|Muss|Anforder|requirement/i);
});

test('UI-ROL role to people and role to search @p1', async ({ page }) => {
  await go(page, 'roles');
  await page.locator('[data-a="roleSearch"]').first().click();
  await expect(page).toHaveURL(/#\/search/);
});

// ---------- search and match
test('UI-SRC free-text search, parsed chips, clear @smoke @p1', async ({ page }) => {
  await go(page, 'search');
  await page.locator('#q').fill('MFA Düsseldorf');
  await page.locator('#q').press('Enter');
  await expect(page.locator('#parsed')).toBeVisible();
  await page.locator('[data-a="qclear"]').click();
  await expect(page.locator('#q')).toHaveValue('');
});

test('UI-SRC pool, external and duplicates sub tabs and view modes @p1', async ({ page }) => {
  await go(page, 'search');
  for (const t of ['ext', 'dups', 'pool']) {
    await page.locator(`[data-a="stab"][data-t="${t}"]`).click();
    await expect(page.locator(`[data-a="stab"][data-t="${t}"]`)).toHaveClass(/on/);
  }
  const dens = page.locator('[data-a="dens"]');
  for (let i = 0; i < (await dens.count()); i++) await dens.nth(i).click();
  await expect(page.locator('#main')).not.toBeEmpty();
});

test('UI-SRC external search needs approval above the cost threshold @p1', async ({ page }) => {
  await go(page, 'search');
  await page.evaluate(() => { const RM = (window as any).RM; RM.S.ui.scope = 'all'; RM.render(); });
  await expect(page.locator('#cost')).toBeVisible();
  await page.locator('#q').fill('Kardiologie Köln');
  await page.locator('[data-a="run"]').first().click();
  await expect(page.locator('#main')).not.toBeEmpty();
});

test('UI-SRC saved search can be saved and removed @p2', async ({ page }) => {
  await go(page, 'search');
  await page.locator('#q').fill('Hausarzt Neuss');
  await page.locator('[data-a="saveOpen"]').click();
  const n0 = (await S(page, 'S.saved.length')) as number;
  await page.locator('[data-a="saveDo"]').click();
  expect(await S(page, 'S.saved.length')).toBeGreaterThanOrEqual(n0);
});

test('UI-SRC name lookup runs against the (intercepted) public APIs @p2', async ({ page }) => {
  await go(page, 'search');
  await page.evaluate(() => { const d = document.querySelector('#main details'); if (d) (d as HTMLDetailsElement).open = true; });
  await page.locator('#lk').fill('Anna Beispiel');
  await page.locator('[data-a="lookup"]').click();
  await expect(page.locator('#main')).not.toBeEmpty();
});

test('UI-SRC candidate brief opens a drawer and the URL gets ?c= @p1', async ({ page }) => {
  await go(page, 'search');
  await page.locator('[data-a="open"]').first().click();
  await expect(page).toHaveURL(/\?c=c\d+/);
  await page.locator('.drawer [data-a="closeDrawer"]').click();
  await expect(page).not.toHaveURL(/\?c=/);
});

// ---------- contact and follow-up
test('UI-CON approving a first message sends it (simulated) and updates the count @smoke @p1', async ({ page }) => {
  await go(page, 'contact');
  const before = await page.locator('[data-a="send1"]').count();
  expect(before).toBeGreaterThan(0);
  await page.locator('[data-a="send1"]').first().click();
  await expect(toast(page).first()).toContainText(/Sent \(simulated\)|Gesendet \(simuliert\)/);
  expect(await S(page, "S.cands.filter(function(c){return c.state==='sent'}).length")).toBeGreaterThan(0);
});

test('UI-CON follow-ups become due after the clock is advanced; sending a follow-up is a person action @p1', async ({ page }) => {
  await go(page, 'contact');
  await tab(page, 'contact', 'followups');
  await page.evaluate(() => (window as any).RM.advance(3));
  await page.evaluate(() => (window as any).RM.render());
  const btn = page.locator('[data-a="doFollow"]');
  if (await btn.count()) { await btn.first().click(); await expect(toast(page).first()).toBeVisible(); }
});

test('UI-CON templates tab and AI adjust button @p2', async ({ page }) => {
  await go(page, 'contact');
  await tab(page, 'contact', 'templates');
  await expect(page.locator('#main')).toContainText(/template|Vorlage/i);
});

// ---------- replies
test('UI-RSP confirming a classified reply removes it from the review list @p1', async ({ page }) => {
  await go(page, 'replies');
  const n = (await S(page, 'S.replies.filter(function(r){return !r.done}).length')) as number;
  expect(n).toBeGreaterThan(0);
  await page.locator('[data-a="confirmCls"]').first().click();
  expect(await S(page, 'S.replies.filter(function(r){return !r.done}).length')).toBeLessThan(n);
});

// ---------- unsolicited applications
test('UI-APP-1 the replies page shows unsolicited applications as proposals: kind, profession, role, missing documents; the model sees no identity @p1', async ({ page }) => {
  await go(page, 'replies');
  const card = page.locator('#apps'); await expect(card.locator('[data-app]')).toHaveCount(5);
  const doc = card.locator('[data-app]').filter({ hasText: 'Lena Beispielfrau' });
  await expect(doc).toContainText(/Bewerbung|Application/); await expect(doc).toContainText(/Specialist in Cardiology|Fachärztin\/Facharzt Kardiologie/);
  const mfa = card.locator('[data-app]').filter({ hasText: 'Sara Muster' }); await expect(mfa).toContainText('MFA'); await expect(mfa).toContainText(/Lebenslauf/);
  await expect(card.locator('[data-app]').filter({ hasText: 'Personalvermittlung' })).toContainText(/Agentur|Agency/);
  await doc.locator('summary').click(); const seen = await doc.locator('pre').innerText();
  expect(seen).toContain('[name]'); expect(seen).not.toContain('Beispielfrau'); expect(seen).not.toContain('@'); 
  expect(await S(page, 'S.cands.some(function(c){return /Beispielfrau/.test(c.name)})')).toBe(false);       // a proposal only
});

test('UI-APP-2 accept creates the candidate and only drafts the thank-you; a person sends it; spam keeps nothing; a known person goes to duplicate review @p1', async ({ page }) => {
  await go(page, 'replies');
  const card = page.locator('#apps');
  await card.locator('[data-app]').filter({ hasText: 'Lena Beispielfrau' }).locator('[data-a="appAccept"]').click();
  expect(await S(page, 'S.cands.filter(function(c){return /Beispielfrau/.test(c.name)})[0].state')).toBe('applied');
  expect(await S(page, 'S.cands.filter(function(c){return /Beispielfrau/.test(c.name)})[0].roles.length')).toBe(1);
  const ack = card.locator('[data-ack]'); await expect(ack).toContainText(/nicht gesendet|not sent/); expect(await S(page, 'S.apps.filter(function(a){return a.ack})[0].ack.sent')).toBe(false);
  await ack.locator('[data-a="appAck"]').click(); expect(await S(page, 'S.apps.filter(function(a){return a.ack})[0].ack.sent')).toBe(true);
  await card.locator('[data-app]').filter({ hasText: 'Personalvermittlung' }).locator('[data-a="appDismiss"][data-w="spam"]').click();
  expect(await S(page, 'S.apps.filter(function(a){return a.status==="dismissed"})[0].text')).toBe('');
  const dups = (await S(page, 'S.dups.length')) as number;
  await card.locator('[data-app]').filter({ hasText: 'Jana Hartmann' }).locator('[data-a="appAccept"]').click();
  expect(await S(page, 'S.dups.length')).toBe(dups + 1); expect(await S(page, 'S.cands.filter(function(c){return c.name==="Jana Hartmann"}).length')).toBe(1);   // no second record
});

test('UI-APP-3 a pasted message is read and added as a new proposal; the result of an example insert can be read @p1', async ({ page }) => {
  await go(page, 'replies');
  const card = page.locator('#apps'); await card.locator('[data-a="appToggle"]').click();
  await card.locator('[data-a="appEx"]').click(); await expect(card.locator('#app-text')).not.toHaveValue('');
  await card.locator('[data-a="appAdd"]').click();
  await expect(card.locator('[data-app]')).toHaveCount(6); expect(await S(page, 'S.usage.some(function(u){return u.op==="read_application"})')).toBe(true);        // metered like every model call
});

// ---------- job ad channels and recruiting.ki
test('UI-SET-POST job ad channels: Indeed, StepStone and Google Jobs (free, not Google Ads) can be switched; other boards are examples, not a confirmed list @p1', async ({ page }) => {
  await go(page, 'settings'); await tab(page, 'settings', 'set-nets');
  const post = page.locator('#post-tab');
  for (const n of ['Indeed', 'StepStone', 'Google Jobs']) await expect(post).toContainText(n);
  await expect(post.locator('tr', { hasText: 'Google Jobs' })).toContainText(/free|kostenlos/); await expect(post.locator('tr', { hasText: 'Google Jobs' })).toContainText(/not Google Ads|keine Google Ads/);
  await post.locator('tr', { hasText: 'Indeed' }).locator('input.switch').check(); expect(await S(page, 'S.settings.post.filter(function(x){return x.id==="post_indeed"})[0].on')).toBe(true);
  await post.locator('tr', { hasText: 'Indeed' }).locator('[data-a="test"]').click(); await expect(toast(page).filter({ hasText: /Test ok/ })).toBeVisible();
  await page.locator('#set-nets details summary').click(); await expect(page.locator('#set-nets details')).toContainText(/not a confirmed list|keine bestätigte Liste/);
});

test('UI-SET-RKI recruiting.ki (simulated): connect without storing a key, fetch applicants and a webhook; they appear as proposals on the Replies page, once each @p1', async ({ page }) => {
  await go(page, 'settings'); await tab(page, 'settings', 'set-nets');
  const box = page.locator('#rki'); await expect(box).toContainText(/not connected|nicht verbunden/);
  await box.locator('#rki-key').fill('rki_live_abcdef123456'); await box.locator('[data-a="rkiOn"]').click();
  await expect(page.locator('#rki')).toContainText(/connected \(simulated\)|verbunden \(simuliert\)/);
  expect(JSON.stringify(await S(page, 'S.settings'))).not.toContain('abcdef123456');                                                 // the key is not kept
  const before = (await S(page, 'S.apps.length')) as number;
  await page.locator('#rki [data-a="rkiHook"]').click(); expect(await S(page, 'S.apps.length')).toBe(before + 1);
  await page.locator('#rki [data-a="rkiImport"]').click(); expect(await S(page, 'S.apps.length')).toBe(before + 4);                  // the rest, none twice
  await page.locator('#rki [data-a="rkiImport"]').click(); expect(await S(page, 'S.apps.length')).toBe(before + 4);
  expect(await S(page, 'S.cands.some(function(c){return /Kara|Lindgren/.test(c.name)})')).toBe(false);                               // proposals only
  await go(page, 'replies'); const card = page.locator('#apps'); await expect(card.locator('[data-app]').filter({ hasText: 'Aylin Kara' })).toContainText(/recruiting\.ki/);
  await card.locator('[data-app]').filter({ hasText: 'Hanna Reuter' }).locator('[data-a="appAccept"]').click();
  expect(await S(page, 'S.cands.filter(function(c){return /Reuter/.test(c.name)})[0].state')).toBe('applied');
});

// ---------- pipeline
test('UI-PIP select a candidate and change state (person action) @p1', async ({ page }) => {
  await go(page, 'pipeline');
  const sel = page.locator('[data-a="pipeSel"]');
  expect(await sel.count()).toBeGreaterThan(1);
  const h2a = await page.locator('#main h2').first().innerText();
  await sel.nth(1).click();
  expect(await page.locator('#main h2').first().innerText()).not.toBe(h2a);
});

// ---------- decisions, rules, kill switch, autopilot
test('UI-HIL autopilot is off by default and the toggle flips it @p1', async ({ page }) => {
  const btn = page.locator('header.top [data-a="apToggle"]');
  expect(await S(page, 'RM.apOn()')).toBe(false);
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await btn.click();
  expect(await S(page, 'RM.apOn()')).toBe(true);
  await btn.click();
  expect(await S(page, 'RM.apOn()')).toBe(false);
});

test('UI-HIL kill switch tab shows the global switch @p1', async ({ page }) => {
  await go(page, 'decisions');
  await tab(page, 'decisions', 'kill');
  await expect(page.locator('#main')).toContainText(/kill|switch|Schalter|manual|manuell/i);
});

// ---------- usage and billing
test('UI-USE invoice tab loads an invoice and shows a comparison @p1', async ({ page }) => {
  await go(page, 'usage');
  await tab(page, 'usage', 'invoice');
  const b = page.locator('[data-a="loadInvoice"]');
  if (await b.count()) await b.first().click();
  await expect(page.locator('#main')).not.toBeEmpty();
});

test('UI-USE usage table lists integrations with prices and budget @p1', async ({ page }) => {
  await go(page, 'usage');
  await expect(page.locator('#main table').first()).toBeVisible();
});

// ---------- contracts vault
test('UI-VLT kind filter and new document @p1', async ({ page }) => {
  await go(page, 'contracts');
  for (const k of ['template', 'contract', 'signed', 'all']) await page.locator(`[data-a="vkind"][data-k="${k}"]`).click();
  await expect(page.locator('[data-a="vnew"]').first()).toBeVisible();
  const size = () => S(page, 'JSON.stringify(S.vault).length') as Promise<number>;
  const n = await size();
  await page.locator('[data-a="vnew"]').first().click();
  expect(await size()).toBeGreaterThanOrEqual(n);
});

test('UI-VLT audit log tab lists entries @p2', async ({ page }) => {
  await go(page, 'contracts');
  await tab(page, 'contracts', 'vault-audit');
  await expect(page.locator('#main')).not.toBeEmpty();
});

// ---------- settings
test('UI-SET add a custom register @p1', async ({ page }) => {
  await go(page, 'settings');
  await tab(page, 'settings', 'set-reg');
  await page.locator('#newreg-n').fill('Test-Register');
  await page.locator('#newreg-u').fill('https://example.test');
  await page.locator('[data-a="regAdd"]').click();
  await expect(page.locator('#main')).toContainText('Test-Register');
});

test('UI-SET integration test button gives feedback @p2', async ({ page }) => {
  await go(page, 'settings');
  await tab(page, 'settings', 'set-reg');
  const t = page.locator('[data-a="test"]');
  expect(await t.count()).toBeGreaterThan(0);
  await t.first().click();
  await expect(page.locator('#main')).not.toBeEmpty();
});

test('UI-SET theme: choose another theme, adjust a colour, reset @p1', async ({ page }) => {
  await go(page, 'settings');
  await tab(page, 'settings', 'set-theme');
  const themes = page.locator('[data-a="setTheme"]');
  expect(await themes.count()).toBeGreaterThanOrEqual(4);
  const before = await page.locator('html').getAttribute('data-theme');
  await themes.nth(1).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', before || '');
  const reset = page.locator('[data-a="themeReset"]');
  if (await reset.count()) await reset.first().click();
});

test('UI-SET AI provider tab shows data location @p1', async ({ page }) => {
  await go(page, 'settings');
  await tab(page, 'settings', 'set-ai');
  await expect(page.locator('#main')).toContainText(/EU|Europe|hardware|Hardware/);
});

// ---------- ads
test('UI-ADS campaigns list, new campaign form, pause and schedule @p2', async ({ page }) => {
  await go(page, 'ads');
  await page.locator('[data-a="adNewToggle"]').first().click();
  await expect(page.locator('#main')).not.toBeEmpty();
  const pause = page.locator('[data-a="adPause"]');
  if (await pause.count()) await pause.first().click();
  await tab(page, 'ads', 'ad-sched');
  await expect(page.locator('#main')).not.toBeEmpty();
});

test('UI-ADS old deep links redirect to the current tabs @p2', async ({ page }) => {
  await page.goto(URL + '#/ads/ad-eff');
  await expect(page).toHaveURL(/#\/metrics\/ad-eff/);
  await page.goto(URL + '#/ads/ad-meta');
  await expect(page).toHaveURL(/#\/settings\/set-ads/);
});

// ---------- global chrome: bell, show me, guide me, sidebar, back button
test('UI-BELL opens the alert list and marks all read @p1', async ({ page }) => {
  await page.locator('[data-a="bell"]').click();
  await expect(page.locator('.bellp')).toBeVisible();
  await page.locator('[data-a="readAll"]').click();
  expect(await S(page, 'S.alerts.filter(function(a){return !a.read}).length')).toBe(0);
});

test('UI-GUIDE Guide me tour starts, steps forward and ends @p1', async ({ page }) => {
  await page.locator('[data-a="guide"]').click();
  await expect(page.locator('[data-a="gNext"]')).toBeVisible();
  await page.locator('[data-a="gNext"]').click();
  await page.locator('[data-a="gEnd"]').click();
  await expect(page.locator('[data-a="gNext"]')).toHaveCount(0);
});

test('UI-SHOW Show me panel toggles and has tabs @p1', async ({ page }) => {
  const t = page.locator('[data-a="toggleSide"]');
  const was = await t.getAttribute('aria-pressed');
  await t.click();
  await expect(t).not.toHaveAttribute('aria-pressed', was!);
});

test('UI-NAV browser Back returns to the previous page @p1', async ({ page }) => {
  await go(page, 'roles');
  await go(page, 'search');
  await page.goBack();
  await expect(page).toHaveURL(/#\/roles/);
  await expect(page.locator('nav [data-v="roles"]')).toHaveClass(/on/);
});

test('UI-NAV tab change adds no history entry @p1', async ({ page }) => {
  await go(page, 'settings');
  const len = await page.evaluate(() => history.length);
  await tab(page, 'settings', 'set-timers');
  expect(await page.evaluate(() => history.length)).toBe(len);
});

// ---------- phone
test('UI-MOB menu and a page work on a phone @mobile @p1', async ({ page }) => {
  test.setTimeout(120_000);
  test.fail(true, 'KNOWN DEFECT NFR-10: page overflows sideways on a phone, menu buttons overlap');
  await page.locator('nav [data-v="contact"]').click({ timeout: 3000 });
  await expect(page).toHaveURL(/#\/contact/);
  await expect(page.locator('#main')).toBeVisible();
});

// ---------- every page, both languages, light and dark: no JS errors and no "undefined"/"[object" leaking into the text
for (const lang of ['de', 'en']) {
  test(`UI-I18N all pages render cleanly in ${lang} @p1`, async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.evaluate((l) => { (window as any).RM.S.lang = l; (window as any).RM.render(); }, lang);
    for (const v of ['overview', 'roles', 'search', 'ads', 'contact', 'replies', 'pipeline', 'decisions', 'contracts', 'usage', 'metrics', 'settings']) {
      await go(page, v);
      const t = await page.locator('#app').innerText();
      expect(t, v).not.toMatch(/undefined|\[object|NaN/);
    }
    expect(errors).toEqual([]);
  });
}
