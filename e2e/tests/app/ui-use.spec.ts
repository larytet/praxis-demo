// Real UI use of the live app (spec UI-10): mouse clicks at positions, typing, keyboard shortcuts. Made-up data from the test setup;
// sending and deleting only against the simulators.
import { test, expect, Page } from '@playwright/test';
import { reset, call } from '../backend/helpers';
import { open, go, refresh, clickAt, focused, seed } from './uihelp';

test.beforeEach(async ({ request }) => reset(request));

const side = (page: Page) => page.locator('#sidepanel');
const opener = (page: Page) => page.locator('header [data-a="toggleSide"]');

test('UIU-1 Esc closes the side panel wherever the focus is: after a click on plain text in it, on empty space in it, on the main page, with no click, and after a refresh @p1', async ({ page }) => {
  await open(page);
  for (const how of ['text', 'space', 'main', 'none', 'text+refresh', 'none+refresh', 'main-focus', 'main-focus+refresh']) {
    if (!(await side(page).count())) await opener(page).click();
    await expect(side(page)).toBeVisible();
    await page.locator('#sidepanel [data-a="sideTab"][data-t="inner"]').click();
    await expect(page.locator('#sidepanel .sidebody p').first()).toBeVisible();
    if (how.startsWith('text')) await clickAt(page, '#sidepanel .sidebody p', 0.3, 0.5);
    if (how === 'space') { const b = (await side(page).boundingBox())!; await page.mouse.click(b.x + b.width / 2, b.y + b.height - 12); }
    if (how === 'main') await clickAt(page, '#main h1');
    if (how === 'none') { await page.evaluate(() => (document.activeElement as HTMLElement)?.blur()); }
    if (how.startsWith('main-focus')) await page.locator('nav [data-v="replies"]').focus();   // working elsewhere, by keyboard
    if (how.endsWith('refresh')) await refresh(page);
    const before = await focused(page);
    if (how === 'main-focus+refresh') { expect(before).toBe('button[data-a=nav]'); await page.mouse.move(600, 500); }   // the focus survived the redraw, put back without a tooltip
    if (how === 'main-focus') { await expect(page.locator('#tipbox')).toHaveClass(/on/); await page.keyboard.press('Escape'); await expect(page.locator('#tipbox')).not.toHaveClass(/on/); await expect(side(page), 'tooltip Esc only, ' + how).toBeVisible(); }   // its tooltip first
    await page.keyboard.press('Escape');
    await expect(side(page), 'Esc after ' + how).toHaveCount(0);
    if (how.startsWith('main-focus')) expect(await focused(page)).toBe(before);   // the focus stays where the person works
    else await expect(opener(page)).toBeFocused();   // the focus was nowhere or in the panel: back to the opener
  }
});

// any address outside the test stack (Google, recruiting.ki, WhatsApp, …) gets a stand-in page: the tests never reach a real site
const INSIDE = new Set(['web', 'app', 'sim', 'greenmail', 'localhost', '127.0.0.1']);
const blockOutside = async (context: any) => { await context.route((u: URL) => /^https?:$/.test(u.protocol) && !INSIDE.has(u.hostname), (r: any) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' })); };

test('UIU-2 Esc closes one thing at a time, the top one first: filter box, bell, correction form, a question, the tour, the side panel; also after a click on plain text and after a refresh @p1', async ({ page, request, context }) => {
  await blockOutside(context); await seed(request);
  await open(page); await go(page, 'replies');
  const form = page.locator('#applications tr[data-fix]'), bellp = page.locator('.bellp'), guide = page.locator('.guide');
  const firstPencil = page.locator('#applications [data-a="bAppEdit"]').first();
  // tour over the panel: a click on the tour's text, then Esc ends the tour only; the next one closes the panel
  await page.locator('header [data-a="guide"]').click(); await expect(guide).toBeVisible();
  await clickAt(page, '.guide p', 0.2, 0.5);
  await page.keyboard.press('Escape'); await expect(guide).toHaveCount(0); await expect(side(page)).toBeVisible();
  await page.keyboard.press('Escape'); await expect(side(page)).toHaveCount(0);
  await opener(page).click();
  // the bell over the panel, after a refresh
  await page.locator('header [data-a="bell"]').click(); await expect(bellp).toBeVisible();
  await refresh(page); await expect(bellp).toBeVisible();
  await page.keyboard.press('Escape'); await expect(bellp).toHaveCount(0); await expect(side(page)).toBeVisible();
  await expect(page.locator('header [data-a="bell"]')).toBeFocused();
  // a filter box over the correction form over the panel: three presses, three things
  await go(page, 'replies');
  await firstPencil.click(); await expect(form).toBeVisible();
  await page.locator('#applications [data-a="bAfToggle"]').first().click();
  await expect(page.locator('#applications .afbox[open]')).toHaveCount(1);
  await clickAt(page, '#applications h2', 0.1, 0.5);   // plain text: the focus leaves the form
  await page.keyboard.press('Escape'); await expect(page.locator('#applications .afbox[open]')).toHaveCount(0); await expect(form).toBeVisible();
  await page.keyboard.press('Escape'); await expect(form).toHaveCount(0); await expect(side(page)).toBeVisible();
  await page.keyboard.press('Escape'); await expect(side(page)).toHaveCount(0);
  // typing in the correction form: Esc cancels it (INB-10); typing in an ordinary field: Esc leaves the panel open and the text alone
  await opener(page).click(); await firstPencil.click();
  await form.locator('input').first().fill('Neuer Name'); await page.keyboard.press('Escape'); await expect(form).toHaveCount(0); await expect(side(page)).toBeVisible();
  await page.locator('#ba-paste summary').click(); await page.locator('#ba-text').fill('Text, der bleibt'); await page.keyboard.press('Escape');
  await expect(side(page)).toBeVisible(); await expect(page.locator('#ba-text')).toHaveValue('Text, der bleibt');
  // a question with Cancel (remove a sender): Esc answers Cancel, the focus goes back to its button; then the panel
  await page.goto('/app/#/settings/set-practice'); await expect(page.locator('#set-practice')).toBeVisible();
  await page.locator('[data-snd-entry] [data-a="bSndDel"]').first().click(); await expect(page.locator('#snd-ask')).toBeVisible();
  await clickAt(page, '#snd-ask', 0.05, 0.3);
  await page.keyboard.press('Escape'); await expect(page.locator('#snd-ask')).toHaveCount(0); await expect(page.locator('[data-snd-entry] [data-a="bSndDel"]').first()).toBeFocused();
  await expect(side(page)).toBeVisible();
  await page.mouse.move(600, 600);
  await page.keyboard.press('Escape'); await expect(side(page)).toHaveCount(0);
  // nothing open: Esc does nothing, and no error
  await page.keyboard.press('Escape'); await expect(page.locator('#set-practice')).toBeVisible();
});

test('UIU-3 text fields: typed text, cursor and focus survive a refresh, a language change and a theme change; umlauts, long text and pasted line breaks; Tab and Enter @p1', async ({ page, request, context }) => {
  await blockOutside(context); await seed(request);
  await open(page, undefined, 'de'); await page.goto('/app/#/settings/set-practice'); await expect(page.locator('#set-practice')).toBeVisible();
  const sig = page.locator('#snd-new-sig'), name = page.locator('#snd-new-name');
  await page.locator('#set-practice details summary').click();
  const long = 'Praxis Ärztehaus Süd – Öffnungszeiten Mo–Fr; ' + 'ß'.repeat(20) + ' Ende';
  await name.click(); await page.keyboard.type(long);
  await sig.click(); await page.keyboard.insertText('Viele Grüße\nDr. Jürgen Weiß\n\nTelefon 0211 1234');   // pasted, with line breaks
  await sig.evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(5, 5));
  const caret = () => sig.evaluate((e: HTMLTextAreaElement) => [e.selectionStart, e.selectionEnd]);
  const R = (f: string) => page.evaluate(f);
  for (const what of ['refresh', 'lang', 'theme']) {
    if (what === 'refresh') await refresh(page);
    if (what === 'lang') await R('(() => { RM.S.lang = "en"; RM.render(); })()');      // a change while typing (as fix 20 will make for the theme)
    if (what === 'theme') await R('(() => { RM.S.theme = "midnight"; RM.render(); })()');
    await expect(sig, what).toBeFocused();
    expect(await caret(), what).toEqual([5, 5]);
    await expect(sig).toHaveValue('Viele Grüße\nDr. Jürgen Weiß\n\nTelefon 0211 1234');
    await expect(name).toHaveValue(long);
  }
  // the language and theme buttons by mouse: the text stays (the focus is on the button pressed)
  await page.locator('[data-a="lang"][data-l="de"]').click(); await page.locator('header [data-a="theme"]').click();
  await expect(sig).toHaveValue('Viele Grüße\nDr. Jürgen Weiß\n\nTelefon 0211 1234'); await expect(name).toHaveValue(long);
  // Tab moves from the name to the signature; Enter in the signature is a new line, Enter in the name adds the entry
  await name.focus(); await page.keyboard.press('Tab'); await expect(sig).toBeFocused();
  await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('Zeile');
  await expect(sig).toHaveValue('Viele Grüße\nDr. Jürgen Weiß\n\nTelefon 0211 1234\nZeile');
  await name.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#toasts')).toContainText(/Eintrag hinzugefügt|Entry added/);
  const saved = (await call(request, 'GET', '/api/senders')).json.find((s: any) => s.name === long);
  expect(saved.signature).toBe('Viele Grüße\nDr. Jürgen Weiß\n\nTelefon 0211 1234\nZeile');
  await expect(name).toHaveValue('');   // the submitted form starts empty again
  // Enter in the pool search runs the search; in a single-line field a pasted line break is dropped by the browser
  await go(page, 'search'); await page.locator('#bp-q').click(); await page.keyboard.insertText('MFA\nNeuss');
  await expect(page.locator('#bp-q')).toHaveValue(/^MFA ?Neuss$/);
  await page.keyboard.press('Enter'); await expect(page.locator('#live-pool table, #live-pool .muted').first()).toBeVisible();
});

test('UIU-4 shortcuts from more than one place: Enter signs in; Space and Enter on buttons and checkboxes; Tab reaches the header icons with a visible frame and a tooltip; the theme icon names where it leads in all themes @p1', async ({ page, browser, request, context }) => {
  await blockOutside(context); await seed(request);
  // Enter in the token field signs in (a fresh browser, no token)
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL }); const p2 = await ctx.newPage();
  await p2.goto('/app/'); await p2.locator('#btoken').fill('owner-token'); await p2.locator('#btoken').press('Enter');
  await expect(p2.locator('nav.nav')).toBeVisible(); await ctx.close();
  await open(page);
  // Show me: icon, name, aria-expanded; Space and Enter toggle it
  const sm = opener(page);
  await expect(sm).toHaveAttribute('aria-label', 'Show me'); await expect(sm.locator('svg')).toHaveCount(1);
  const box = (await sm.boundingBox())!; expect(box.width).toBeGreaterThanOrEqual(32); expect(box.height).toBeGreaterThanOrEqual(32);
  await page.locator('header [data-a="apToggle"]').focus(); await page.keyboard.press('Tab'); await expect(sm).toBeFocused();   // by keyboard: frame and tooltip
  await expect(page.locator('#tipbox')).toHaveText('Show me');
  expect(await sm.evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe('none');
  const exp = await sm.getAttribute('aria-expanded');
  await page.keyboard.press('Space'); await expect(sm).toHaveAttribute('aria-expanded', exp === 'true' ? 'false' : 'true');
  await sm.focus(); await page.keyboard.press('Enter'); await expect(sm).toHaveAttribute('aria-expanded', exp!);
  // the theme icon: a sun in dark themes, a moon in light ones; name and tooltip say where it leads, in all 8 themes, at once
  const th = page.locator('header [data-a="theme"]');
  const themes = await page.evaluate(() => (window as any).RM.THEMES.map((t: any) => [t[0], t[1]]));
  for (const lang of ['en', 'de']) {
    await page.locator(`[data-a="lang"][data-l="${lang}"]`).click();
    for (const [id, mode] of themes) {
      await page.evaluate((t) => { const R = (window as any).RM; R.S.theme = t; R.render(); }, id);
      const want = mode === 'dark' ? (lang === 'en' ? 'Switch to light theme' : 'Zu hellem Farbschema wechseln') : (lang === 'en' ? 'Switch to dark theme' : 'Zu dunklem Farbschema wechseln');
      await expect(th).toHaveAttribute('aria-label', want); await expect(th).toHaveAttribute('data-tip', want);
      await expect(th).toHaveAttribute('data-mode', mode);
    }
  }
  const tb = (await th.boundingBox())!; expect(tb.width).toBeGreaterThanOrEqual(32); expect(tb.height).toBeGreaterThanOrEqual(32);
  // keyboard: Enter on the theme icon switches mode, the name follows at once, the focus stays on it
  await page.evaluate(() => { const R = (window as any).RM; R.S.theme = 'light'; R.render(); });
  await th.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark'); await expect(th).toBeFocused(); await expect(th).toHaveAttribute('aria-label', 'Zu hellem Farbschema wechseln');
  await page.keyboard.press('Space'); await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
  // Tab from the language buttons reaches the theme icon next
  await page.locator('[data-a="lang"][data-l="en"]').focus(); await page.keyboard.press('Tab'); await expect(th).toBeFocused();
  // Space on a checkbox (a filter value) and Enter on a sort header, starting from the keyboard
  await go(page, 'replies');
  const sortBtn = page.locator('#applications [data-a="bAppSort"]').first(); await sortBtn.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#applications th[aria-sort]:not([aria-sort="none"])')).toHaveCount(1);
  await page.locator('#applications [data-a="bAfToggle"]').first().focus(); await page.keyboard.press('Enter');
  const cb = page.locator('#applications .afbox[open] input[type="checkbox"]').first(); await cb.focus(); const was = await cb.isChecked();
  await page.keyboard.press('Space'); await expect(page.locator('#applications .afbox[open] input[type="checkbox"]').first()).toBeChecked({ checked: !was });
});

test('UIU-5 the eye on secret fields (UI-11): field and eye keep position and size when clicked, on the sign-in page and in Settings, desktop and phone width, light and dark; an SVG, no emoji; the cursor stays @p1', async ({ browser }) => {
  for (const [w, hgt] of [[1280, 800], [390, 800]]) for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, baseURL: test.info().project.use.baseURL }); const page = await ctx.newPage();
    await page.goto('/app/'); await expect(page.locator('#btoken')).toBeVisible();
    await page.evaluate((t) => { const R = (window as any).RM; R.S.theme = t; R.save(); }, theme); await page.reload();
    const check = async (id: string, where: string) => {
      const f = page.locator('#' + id), eye = page.locator(`[data-eye="${id}"]`);
      await f.fill('tok_' + 'x'.repeat(70)); await f.evaluate((e: HTMLInputElement) => e.setSelectionRange(4, 4));
      await eye.evaluate((e) => e.scrollIntoView({ block: 'center' }));   // the click would scroll a button at (or 1 px past) the window's edge into view, which moves both by itself
      const before = [await f.boundingBox(), await eye.boundingBox()];
      expect(before[1]!.width, where).toBeGreaterThanOrEqual(32); expect(before[1]!.height).toBeGreaterThanOrEqual(32);
      expect(Math.abs((before[0]!.y + before[0]!.height / 2) - (before[1]!.y + before[1]!.height / 2)), where + ': one line ' + JSON.stringify(before) + ' ' + await page.evaluate((i) => { const w = document.getElementById(i)!.parentElement!; return w.className + ' ' + w.parentElement!.outerHTML.slice(0, 300); }, id)).toBeLessThan(4);
      expect(before[1]!.x + before[1]!.width, where + ': inside the page').toBeLessThanOrEqual(w);
      for (const pressed of ['true', 'false']) {
        await eye.click(); await expect(eye).toHaveAttribute('aria-pressed', pressed);
        const after = [await f.boundingBox(), await eye.boundingBox()];
        expect(after, `${where} after a click (${pressed})`).toEqual(before);
        expect(await f.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd])).toEqual([4, 4]);
        expect((await eye.textContent())!.trim(), 'no emoji, only the SVG').toBe(''); await expect(eye.locator('svg')).toHaveCount(1);
        expect(await eye.evaluate((e) => getComputedStyle(e.querySelector('svg path')!).stroke)).toBe(await eye.evaluate((e) => getComputedStyle(e).color));
      }
      // the field looks the same in both states
      const st = () => f.evaluate((e) => { const c = getComputedStyle(e); return [c.paddingLeft, c.borderTopWidth, c.borderRadius, c.backgroundColor, c.height].join(' '); });
      const s1 = await st(); await eye.click(); expect(await st()).toBe(s1); await eye.click();
    };
    await check('btoken', `sign-in ${w} ${theme}`);
    await page.locator('#btoken').fill('owner-token'); await page.locator('#btoken').press('Enter'); await expect(page.locator('nav.nav')).toBeVisible();
    await page.goto('/app/#/settings/set-rki'); await expect(page.locator('#rki-key')).toBeVisible();
    await check('rki-key', `settings ${w} ${theme}`);
    await ctx.close();
  }
});

test('UIU-8 senders by mouse: make another one the default, a removal asked and cancelled, then confirmed @p1', async ({ page, request }) => {
  await seed(request); await call(request, 'POST', '/api/senders', { name: 'Zweiter Absender', signature: 'Gruß' });
  await open(page, undefined, 'de'); await page.goto('/app/#/settings/set-practice'); await expect(page.locator('#set-practice')).toBeVisible();
  const row = page.locator('[data-snd-entry]').filter({ has: page.locator('input[value="Zweiter Absender"]') });
  await row.locator('[data-a="bSndDefault"]').click();
  await expect(page.locator('#toasts')).toContainText('Standard geändert'); await expect(row).toContainText('Standard');
  const other = page.locator('[data-snd-entry]').filter({ has: page.locator('input[value="Testpraxis Absender"]') });
  const n0 = await page.locator('[data-snd-entry]').count();
  await other.locator('[data-a="bSndDel"]').click(); await expect(page.locator('#snd-ask')).toBeVisible();
  await page.locator('#snd-ask [data-a="bSndDelNo"]').click(); await expect(page.locator('#snd-ask')).toHaveCount(0);
  await expect(other.locator('[data-a="bSndDel"]')).toBeFocused();
  await other.locator('[data-a="bSndDel"]').click(); await page.locator('#snd-ask [data-a="bSndDelSure"]').click();
  await expect(page.locator('[data-snd-entry]')).toHaveCount(n0 - 1);
  const names = (await call(request, 'GET', '/api/senders')).json.map((s: any) => s.name);
  expect(names).toContain('Zweiter Absender'); expect(names).not.toContain('Testpraxis Absender');
});

test('UIU-9 short names with the sentence as tooltip and description: "Use the AI" (AI-1) and "Add an application by hand" (INB-16), both languages, hover and keyboard @p1', async ({ page, request }) => {
  const DE_HAND = 'Für Bewerbungen per E-Mail, WhatsApp, Post oder Website: Text einfügen, die App liest die Angaben heraus. Es wird nichts gesendet.';
  const EN_HAND = 'For applications by email, WhatsApp, post or website: paste the text and the app reads out the details. Nothing is sent.';
  const kbFocus = async (sel: string) => { await page.locator(sel).focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await expect(page.locator(sel)).toBeFocused(); };
  for (const [lang, name, tip] of [['de', 'Bewerbung von Hand eintragen', DE_HAND], ['en', 'Add an application by hand', EN_HAND]]) {
    await open(page, undefined, lang); await go(page, 'replies');
    const sum = page.locator('#ba-paste > summary');
    await expect(sum).toHaveText(name); await expect(sum).toHaveAttribute('data-tip', tip); await expect(sum).toHaveAttribute('aria-description', tip);   // a description, not the name
    await kbFocus('#ba-paste > summary'); await expect(page.locator('#tipbox')).toHaveText(tip);
    await page.mouse.move(0, 0); await sum.hover(); await expect(page.locator('#tipbox')).toHaveText(tip);
    await expect(page.locator('#app')).not.toContainText(/Nachricht einfügen|Paste a message/);
  }
  await page.locator('#ba-paste > summary').click(); await expect(page.locator('#ba-text')).toBeVisible();      // the behaviour stays
  // the AI switch: only the words, the sentence as tooltip; a disabled switch says why
  const DE_KEY = 'Ein Schlüssel allein schaltet nichts ein.';
  await open(page, undefined, 'de'); await page.goto('/app/#/settings/set-ai'); await expect(page.locator('#ai-on-l')).toBeVisible();
  await expect(page.locator('#ai-on-l')).toHaveText('KI verwenden'); await expect(page.getByRole('checkbox', { name: 'KI verwenden', exact: true })).toHaveCount(1);
  await expect(page.locator('#set-ai')).not.toContainText(DE_KEY);                                              // no longer on the page itself
  await expect(page.locator('#ai-on')).toBeDisabled(); await expect(page.locator('#ai-on-l')).toHaveAttribute('data-tip', 'Erst einen Schlüssel speichern. ' + DE_KEY);
  await page.locator('#ai-on-l').hover(); await expect(page.locator('#tipbox')).toHaveText('Erst einen Schlüssel speichern. ' + DE_KEY);
  await call(request, 'PUT', '/api/secrets/ANTHROPIC_API_KEY', { value: 'sk-ant-sim-0000-uiu9' });
  await page.reload(); await expect(page.locator('#ai-on')).toBeEnabled();
  await expect(page.locator('#ai-on')).toHaveAttribute('data-tip', DE_KEY); await expect(page.locator('#ai-on')).toHaveAttribute('aria-description', DE_KEY);
  await kbFocus('#ai-on'); await expect(page.locator('#tipbox')).toHaveText(DE_KEY);
  await page.locator('[data-a="lang"][data-l="en"]').click();
  await expect(page.locator('#ai-on-l')).toHaveText('Use the AI'); await expect(page.locator('#ai-on')).toHaveAttribute('data-tip', 'A key alone switches nothing on.');
  await page.evaluate(() => localStorage.setItem('praxis.token', 'manager-token')); await page.reload(); await expect(page.locator('#ai-on')).toBeDisabled();
  await expect(page.locator('#ai-on-l')).toHaveAttribute('data-tip', 'Only the owner can switch the AI on and off.');
});

test('UIU-10 discard a draft (MSG-8) and undo an accept (INB-17): asked first, Esc cancels with focus back, blocked undo says why, on Replies and on the person @p1', async ({ page, request }) => {
  const c = (await call(request, 'POST', '/api/candidates', { name: 'Testperson Verwerfen', prof: 'mfa', email: 'verwerfen@mail.example', source: 'manual' })).json;
  const mid = (await call(request, 'POST', `/api/candidates/${c.id}/propose-first`, {})).json.message_id;
  let nr = 0;
  const inbound = async (email: string) => (await call(request, 'POST', '/api/applications/inbound', { text: 'Ich bewerbe mich als MFA in Neuss.', from_name: 'Testbewerberin ' + email.split('@')[0], from_email: email, from_mobile: '0171 66' + String(++nr).padStart(5, '0') })).json.id as number;
  const accept = async (id: number) => (await call(request, 'POST', `/api/applications/${id}/accept`, { prof: 'mfa' })).json;
  // discard
  await open(page, undefined, 'de'); await page.goto('/app/#/contact/approval'); await expect(page.locator('#approval')).toBeVisible();
  const disc = page.locator(`#approval [data-a="bDiscard"][data-id="${mid}"]`);
  await expect(disc).toHaveText('Verwerfen'); await expect(disc).toHaveAttribute('data-tip', /nicht senden/);
  await disc.click();
  const ask = page.locator(`[data-disc-ask="${mid}"]`);
  await expect(ask).toHaveAttribute('role', 'alertdialog'); await expect(ask).toContainText('Diesen Entwurf verwerfen?'); await expect(ask).toContainText('Es wird nichts gesendet');
  await expect(ask.locator('[data-a="bDiscardSure"]')).toBeFocused();
  await page.keyboard.press('Escape'); await expect(ask).toHaveCount(0); await expect(disc).toBeFocused();                 // cancelled, focus back
  expect((await call(request, 'GET', '/api/messages?state=draft')).json).toHaveLength(1);
  await disc.click(); await page.locator(`[data-disc-ask="${mid}"] [data-a="bDiscardSure"]`).click();
  await expect(page.locator('#approval h2')).toHaveText('Zur Freigabe (0)');
  expect(((await call(request, 'GET', '/api/messages')).json as any[]).find((m) => m.id === mid).state).toBe('discarded');
  // undo on Replies
  const a1 = await inbound('rueck@mail.example'); await accept(a1);
  const a2 = await inbound('gesendet@mail.example'); const c2 = await accept(a2);
  expect((await call(request, 'POST', `/api/messages/${c2.ack_message_id}/approve`, {})).json.sent).toBe(true);
  await go(page, 'replies');
  const acc = page.locator('#apps-acc');
  await expect(acc.locator('summary')).toHaveText('Übernommen (2)'); await acc.locator('summary').click();
  const blocked = acc.locator(`[data-a="bUndoAcc"][data-id="${a2}"]`);
  await expect(blocked).toHaveAttribute('aria-disabled', 'true'); await expect(blocked).toHaveAttribute('data-tip', /Nicht möglich: der Dank wurde gesendet/);
  await blocked.focus(); await expect(page.locator('#tipbox')).toContainText('der Dank wurde gesendet');                    // focusable, says why
  await blocked.click({ force: true }); await expect(page.locator('[data-undo-ask]')).toHaveCount(0);                                   // does nothing
  const undo = acc.locator(`[data-a="bUndoAcc"][data-id="${a1}"]`);
  await expect(undo).toHaveText(/Übernahme rückgängig/); await undo.click();
  const uask = page.locator(`[data-undo-ask="${a1}"]`);
  await expect(uask).toContainText('Übernahme rückgängig machen?'); await expect(uask).toContainText('Es wird nichts gesendet');
  await page.keyboard.press('Escape'); await expect(uask).toHaveCount(0); await expect(undo).toBeFocused();
  await undo.click(); await page.locator(`[data-undo-ask="${a1}"] [data-a="bUndoAccSure"]`).click();
  await expect(acc.locator('summary')).toHaveText('Übernommen (1)');
  expect(((await call(request, 'GET', '/api/applications')).json as any[]).map((x) => x.id)).toContain(a1);              // undecided again
  // undo on the person's row
  const a3 = await inbound('person@mail.example'); const c3 = await accept(a3);
  await page.goto('/app/#/contact/people'); await page.reload(); await expect(page.locator('#people')).toBeVisible();
  const pu = page.locator(`#people [data-a="bUndoAcc"][data-id="${a3}"]`);
  await expect(pu).toBeVisible(); await pu.click(); await page.locator(`[data-undo-ask="${a3}"] [data-a="bUndoAccSure"]`).click();
  await expect(page.locator(`#people [data-a="bUndoAcc"][data-id="${a3}"]`)).toHaveCount(0);
  expect((await call(request, 'GET', `/api/candidates/${c3.candidate_id}`)).status).toBe(404);
  // English
  await open(page, undefined, 'en'); await go(page, 'replies');
  await expect(page.locator('#apps-acc summary')).toHaveText('Accepted (1)'); await page.locator('#apps-acc summary').click();
  await expect(page.locator(`#apps-acc [data-a="bUndoAcc"][data-id="${a2}"]`)).toHaveText(/Undo accept/);
  await expect(page.locator(`#apps-acc [data-a="bUndoAcc"][data-id="${a2}"]`)).toHaveAttribute('data-tip', /Not possible: the thank-you was sent/);
});
