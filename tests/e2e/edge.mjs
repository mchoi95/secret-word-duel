// Edge cases: lost replies, realtime outage, two devices for one player,
// racing to set the first word, back button, small screens, dark mode.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE || 'http://localhost:4173/';
const GW = process.env.GW || 'http://localhost:54321';
const SHOTS = process.env.SHOTS || '/tmp/swd-shots';
const results = [];
const errors = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`); };
const ctl = path => fetch(GW + '/__ctl/' + path).then(r => r.json());
const rpc = (fn, args) => fetch(`${GW}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));

const browser = await chromium.launch();

async function newGame() {
  const g = (await rpc('swd_create_game', {})).body;
  const m = (await rpc('swd_join', { p_game: g, p_seat: 'martin' })).body;
  const y = (await rpc('swd_join', { p_game: g, p_seat: 'yanni' })).body;
  return { g, m, y };
}
async function phone(dev, game, seat, token, extra = {}) {
  const ctx = await browser.newContext({ ...devices[dev], deviceScaleFactor: 1, ...extra });
  await ctx.addInitScript(([g, s, t]) => {
    if (!localStorage.getItem('swd:seat:' + g)) localStorage.setItem('swd:seat:' + g, JSON.stringify({ seat: s, token: t }));
  }, [game, seat, token]);
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(`[${seat}/${dev}] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${seat}/${dev}] pageerror: ${e.message}`));
  page.on('response', async r => { if (r.status() >= 400) errors.push(`[${seat}/${dev}] HTTP ${r.status()} ${r.url().split('/').pop()} ${(await r.text().catch(() => '')).slice(0, 120)}`); });
  await page.goto(`${BASE}?g=${game}`);
  await page.locator('.turn-banner').waitFor();
  return { ctx, page };
}
async function typeGuess(page, word) {
  for (const ch of word) await page.getByRole('button', { name: ch, exact: true }).click();
  await page.getByRole('button', { name: 'Enter guess' }).click();
}
const revealedRows = page => page.evaluate(() => [...document.querySelectorAll('.board-row')].filter(r => r.querySelector('.tile.revealed')).length);
async function waitFor(fn, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return Date.now() - t0; await new Promise(r => setTimeout(r, 150)); } return -1; }

// ---- 1. Lost reply on a guess (server saved it, phone never heard back) ----
{
  const { g, m, y } = await newGame();
  await rpc('swd_set_word', { p_game: g, p_token: m, p_word: 'PANDA', p_hint: null });
  const Y = await phone('Pixel 7', g, 'yanni', y);
  await Y.page.getByRole('button', { name: 'Start guessing' }).click();
  await ctl('dropreply?fn=swd_guess');
  await typeGuess(Y.page, 'PLANT');
  await waitFor(async () => (await revealedRows(Y.page)) === 1 && !(await Y.page.locator('.tile.flipping').count()));
  const st = (await rpc('swd_state', { p_game: g, p_token: y })).body;
  check('Lost reply: guess recorded exactly once on the server', st.rounds[0].guesses.length === 1, `${st.rounds[0].guesses.length}`);
  check('Lost reply: phone shows the guess and clears the typed row', (await revealedRows(Y.page)) === 1 &&
    (await Y.page.locator('.board-row').nth(1).innerText()).trim() === '');

  // ---- 2. Lost reply when setting a word ----
  await typeGuess(Y.page, 'PANDA');
  await Y.page.getByText('Ju Babe Wins!').waitFor({ timeout: 10000 });
  await Y.page.getByRole('button', { name: 'Yay! 💛' }).click();
  await Y.page.getByRole('button', { name: /Now pick a word for Martin/ }).click();
  await ctl('dropreply?fn=swd_set_word');
  await Y.page.locator('.word-input').fill('KOALA');
  await Y.page.getByRole('button', { name: 'Send to Martin 💌' }).click();
  await Y.page.getByRole('button', { name: 'Send it' }).click();
  await Y.page.locator('.turn-banner').waitFor({ timeout: 10000 });
  const st2 = (await rpc('swd_state', { p_game: g, p_token: m })).body;
  check('Lost reply on set-word: treated as sent, no duplicate, no error', st2.rounds.length === 2 && /Martin’s turn/.test(await Y.page.locator('.turn-banner').innerText()));

  // ---- 3. Realtime outage → polling still delivers the move ----
  const M = await phone('iPhone 13', g, 'martin', m);
  await ctl('realtime?down=1');
  await M.page.getByRole('button', { name: 'Start guessing' }).click();
  await typeGuess(M.page, 'KOALA');
  await M.page.getByText('Ju Babe Wins!').waitFor({ timeout: 10000 });
  await M.page.getByRole('button', { name: 'Yay! 💛' }).click();
  await M.page.getByRole('button', { name: /Now pick a word for Yanni/ }).click();
  await M.page.locator('.word-input').fill('OTTER');
  await M.page.getByRole('button', { name: 'Send to Yanni 💌' }).click();
  await M.page.getByRole('button', { name: 'Send it' }).click();
  await M.page.locator('.turn-banner').waitFor({ timeout: 10000 });
  const tPoll = await waitFor(async () => /Your turn, Yanni/.test(await Y.page.locator('.turn-banner').innerText().catch(() => '')), 25000);
  check('Realtime down: Yanni still gets the move by polling (≤20s)', tPoll >= 0 && tPoll <= 20000, `${tPoll}ms`);
  await ctl('realtime?down=0');
  // reconnect → live again
  await Y.page.waitForTimeout(6000);
  const live = await Y.page.evaluate(() => document.body.dataset.live);
  check('Realtime reconnects by itself after an outage', live === 'on', live);

  // ---- 4. Same player on two devices at once ----
  const Y2 = await phone('iPad Mini', g, 'yanni', y);
  await Y.page.getByRole('button', { name: 'Start guessing' }).click();
  await Y2.page.getByRole('button', { name: 'Start guessing' }).click();
  await typeGuess(Y.page, 'OCEAN');
  const t2 = await waitFor(async () => (await revealedRows(Y2.page)) === 1, 8000);
  check('Second device of the same player shows the new guess live', t2 >= 0, `${t2}ms`);
  // device 2 types a guess based on a stale view? It's already updated; force a stale one through the API:
  const stale = (await rpc('swd_guess', { p_game: g, p_token: y, p_round: st2.rounds.length + 1 > 0 ? (await rpc('swd_state', { p_game: g, p_token: y })).body.rounds.at(-1).id : 0, p_guess: 'OTTER', p_expected: 0 })).body;
  check('Stale guess from an out-of-date device is ignored, not double-counted', stale.stale === true && stale.guesses.length === 1);
  await Y2.ctx.close();

  // ---- 5. Back button ----
  await Y.page.goBack();
  await Y.page.locator('.turn-banner').waitFor();
  check('Phone back button returns from the board to home', /Keep guessing \(1\/6\)/.test(await Y.page.locator('.turn-banner').innerText()));
  await Y.page.getByRole('button', { name: /Our history/ }).click();
  await Y.page.goBack();
  check('Back from history returns home', await Y.page.locator('.turn-banner').isVisible());
  await M.ctx.close(); await Y.ctx.close();
}

// ---- 6. Race: both try to set the very first word at once ----
{
  const { g, m, y } = await newGame();
  const [a, b] = await Promise.all([
    rpc('swd_set_word', { p_game: g, p_token: m, p_word: 'APPLE', p_hint: null }),
    rpc('swd_set_word', { p_game: g, p_token: y, p_word: 'BERRY', p_hint: null }),
  ]);
  const oks = [a, b].filter(r => r.status === 200).length;
  const st = (await rpc('swd_state', { p_game: g, p_token: m })).body;
  check('Simultaneous first words: exactly one wins, the other is told it’s not their turn', oks === 1 && st.rounds.length === 1 && /not_your_turn/.test(JSON.stringify(a.status === 200 ? b.body : a.body)));
}

// ---- 7. Small phone + 7-letter word: everything fits without scrolling ----
{
  const { g, m, y } = await newGame();
  await rpc('swd_set_word', { p_game: g, p_token: m, p_word: 'BLANKET', p_hint: 'what we hide under on sundays' });
  const Y = await phone('iPhone SE', g, 'yanni', y);
  await Y.page.getByRole('button', { name: 'Start guessing' }).click();
  await typeGuess(Y.page, 'BLOSSOM');
  await Y.page.waitForTimeout(2500);
  const fit = await Y.page.evaluate(() => {
    const kb = document.querySelector('.keyboard').getBoundingClientRect();
    const board = document.querySelector('.board').getBoundingClientRect();
    return { kbBottom: kb.bottom, vh: innerHeight, boardRight: board.right, vw: innerWidth, scroll: document.documentElement.scrollHeight - innerHeight };
  });
  check('iPhone SE, 7 letters: board + keyboard fit on screen', fit.kbBottom <= fit.vh + 1 && fit.boardRight <= fit.vw && fit.scroll <= 2, JSON.stringify(fit));
  await Y.page.screenshot({ path: `${SHOTS}/60-iphone-se-7-letters.png` });
  await Y.ctx.close();

  // ---- 8. Dark mode + reduced motion still work ----
  const D = await phone('Pixel 7', g, 'yanni', y, { colorScheme: 'dark', reducedMotion: 'reduce' });
  await D.page.getByRole('button', { name: /Keep guessing/ }).click();
  await typeGuess(D.page, 'BRACKET');
  await D.page.waitForTimeout(1200);
  check('Reduced motion: guesses still reveal', (await revealedRows(D.page)) === 2);
  await D.page.screenshot({ path: `${SHOTS}/61-dark-mode.png` });
  await D.page.getByRole('button', { name: 'Back' }).click();
  await D.page.waitForTimeout(400);
  await D.page.screenshot({ path: `${SHOTS}/62-dark-home.png` });
  await D.ctx.close();
}

// ---- 9. Bad links ----
{
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  await p.goto(`${BASE}?g=doesnotexist000000000000`);
  await p.getByText('this game doesn’t exist').waitFor({ timeout: 8000 }).then(() => check('Broken game link shows a friendly message', true), () => check('Broken game link shows a friendly message', false));
  // stale token (e.g. the seat was reset) sends you back to the picker
  const { g } = await newGame();
  await ctx.addInitScript(g => localStorage.setItem('swd:seat:' + g, JSON.stringify({ seat: 'martin', token: 'a'.repeat(64) })), g);
  const p2 = await ctx.newPage();
  await p2.goto(`${BASE}?g=${g}`);
  await p2.getByText('Who’s holding this phone?').waitFor({ timeout: 8000 }).then(() => check('Rejected device token falls back to the name picker', true), () => check('Rejected device token falls back to the name picker', false));
  await ctx.close();
}

const expected = errors.filter(e => /ERR_EMPTY_RESPONSE|ERR_CONNECTION|WebSocket/.test(e));
const unexpected = errors.filter(e => !expected.includes(e));
console.log(`\nConsole errors: ${unexpected.length ? '\n' + unexpected.join('\n') : 'none'} (+${expected.length} expected network errors from the outage tests)`);
check('No unexpected console errors', unexpected.length === 0);
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
