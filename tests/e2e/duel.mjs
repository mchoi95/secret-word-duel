// End-to-end: Martin and Yanni play several turns on separate "phones"
// (separate browser contexts = separate storage), including closing and
// reopening mid-turn, going offline, and checking privacy.
//
//   BASE=http://localhost:4173/ GW=http://localhost:54321 node tests/e2e/duel.mjs
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE || 'http://localhost:4173/';
const GW = process.env.GW || 'http://localhost:54321';
const SHOTS = process.env.SHOTS || '/tmp/swd-shots';
const results = [];
const errors = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`); };
const ctl = (path) => fetch(GW + '/__ctl/' + path).then(r => r.json());

const browser = await chromium.launch();
async function phone(dev, who) {
  const ctx = await browser.newContext({ ...devices[dev], deviceScaleFactor: 1 });
  const watch = p => {
    p.on('console', m => { if (m.type() === 'error') errors.push(`[${who}] ${m.text()}`); });
    p.on('pageerror', e => errors.push(`[${who}] pageerror: ${e.message}`));
  };
  const page = await ctx.newPage(); watch(page);
  return { ctx, page, who, watch };
}
const shot = async (P, name) => { await P.page.waitForTimeout(450); await P.page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const bannerText = P => P.page.locator('.turn-banner').innerText();
async function waitForText(P, sel, re, ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const txt = await P.page.locator(sel).first().innerText().catch(() => '');
    if (re.test(txt)) return Date.now() - t0;
    await P.page.waitForTimeout(100);
  }
  return -1;
}
async function typeGuess(P, word) {
  for (const ch of word) await P.page.getByRole('button', { name: ch, exact: true }).click();
  await P.page.getByRole('button', { name: 'Enter guess' }).click();
}
async function waitRows(P, n) { // wait until n rows are revealed
  await P.page.waitForFunction(n => document.querySelectorAll('.board-row').length &&
    [...document.querySelectorAll('.board-row')].filter(r => r.querySelector('.tile.revealed')).length >= n &&
    !document.querySelector('.tile.flipping'), n, { timeout: 10000 });
}
async function setWord(P, word, hint, partner) {
  await P.page.locator('.word-input').fill(word);
  if (hint != null) await P.page.locator('.hint-input').fill(hint);
  await P.page.getByRole('button', { name: `Send to ${partner} 💌` }).click();
  await P.page.getByRole('button', { name: 'Send it' }).click();
  await P.page.locator('.turn-banner').waitFor({ timeout: 8000 });
}
const token = async P => P.page.evaluate(() => {
  const k = Object.keys(localStorage).find(k => k.startsWith('swd:seat:'));
  return { game: k.slice(9), ...JSON.parse(localStorage.getItem(k)) };
});
const rpc = (fn, args) => fetch(`${GW}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));

// Watch everything the guesser's phone receives: the secret must never leak early.
function leakWatch(P, secretRef) {
  const leaks = [];
  const hook = page => page.on('response', async res => {
    if (!res.url().includes('/rest/v1/rpc/')) return;
    const txt = await res.text().catch(() => '');
    const s = secretRef.current;
    if (s.word && txt.includes(`"${s.word}"`) && !s.allowed) leaks.push(`${res.url().split('/').pop()} leaked ${s.word}`);
    if (s.hint && txt.includes(s.hint) && !s.hintAllowed) leaks.push(`${res.url().split('/').pop()} leaked hint`);
  });
  hook(P.page);
  return { leaks, hook };
}

// =====================================================================
const M = await phone('iPhone 13', 'martin');
const Y = await phone('Pixel 7', 'yanni');

// --- Setup ------------------------------------------------------------
await M.page.goto(BASE);
await M.page.getByRole('button', { name: 'Start our duel' }).click();
await M.page.getByText('Who’s holding this phone?').waitFor();
const link = (await M.page.locator('.linkbox').first().innerText()).trim();
check('Game link created', /\?g=[a-f0-9]{24}$/.test(link), link);
await M.page.getByRole('button', { name: /I’m Martin/ }).click();
await M.page.locator('.turn-banner').waitFor();

const ySecret = { current: {} };
const yWatch = leakWatch(Y, ySecret);
await Y.page.goto(link);
await Y.page.getByRole('button', { name: /I’m Yanni/ }).waitFor();
check('Martin shows as taken on Yanni’s join screen', /joined on another phone/.test(await Y.page.locator('.seat-btn').first().innerText()));
await Y.page.getByRole('button', { name: /I’m Yanni/ }).click();
await Y.page.locator('.turn-banner').waitFor();
const tJoin = await waitForText(M, '.screen.home', /^(?![\s\S]*hasn’t joined yet)/, 5000);
check('Martin’s invite card disappears when Yanni joins (live)', tJoin >= 0, `${tJoin}ms`);
check('Both see "Let’s begin" first', /Let’s begin/.test(await bannerText(M)) && /Let’s begin/.test(await bannerText(Y)));

// --- Round 1: Martin sets CHAI with a hint ------------------------------
ySecret.current = { word: 'CHAI', hint: 'what we drink every night' };
await M.page.getByRole('button', { name: /Set the first word/ }).click();
await shot(M, '10-set-word-empty');
await M.page.locator('.word-input').fill('chai');
await M.page.locator('.hint-input').fill('what we drink every night');
await shot(M, '11-set-word-filled');
await M.page.getByRole('button', { name: 'Send to Yanni 💌' }).click();
await M.page.getByRole('button', { name: 'Send it' }).click();
await M.page.locator('.turn-banner').waitFor({ timeout: 8000 });
check('Martin now waits for Yanni', /Yanni’s turn/.test(await bannerText(M)));
const t1 = await waitForText(Y, '.turn-banner', /Your turn, Yanni/, 6000);
check('Yanni’s phone flips to "Your turn" live, without reloading', t1 >= 0 && t1 < 5000, `${t1}ms`);
check('Yanni sees letter count + hint badge', /4-letter word, with a secret hint/.test(await bannerText(Y)));
await shot(Y, '12-yanni-your-turn');

// Yanni starts solving, makes 2 guesses, then closes the app mid-turn.
await Y.page.getByRole('button', { name: 'Start guessing' }).click();
await Y.page.locator('.board').waitFor();
await typeGuess(Y, 'TEAS'); await waitRows(Y, 1);
await Y.page.keyboard.type('chat'); await Y.page.keyboard.press('Enter'); await waitRows(Y, 2);
const row2 = await Y.page.locator('.board-row').nth(1).locator('.tile').evaluateAll(ts => ts.map(t => ['g', 'y', 'x'].find(c => t.classList.contains(c))).join(''));
check('CHAT vs CHAI scores ggg-x', row2 === 'gggx', row2);
await Y.page.getByRole('button', { name: 'C', exact: true }).click();
await Y.page.getByRole('button', { name: 'H', exact: true }).click();
await shot(Y, '13-solve-midway');
await Y.page.close();                                   // <- close mid-turn
Y.page = await Y.ctx.newPage(); Y.watch(Y.page); yWatch.hook(Y.page);
await Y.page.goto(BASE);                                // reopen from the bare URL (like a home-screen icon)
await Y.page.locator('.turn-banner').waitFor();
check('After reopening, Yanni’s home says "Keep guessing (2/6)"', /Keep guessing \(2\/6\)/.test(await bannerText(Y)));
await Y.page.getByRole('button', { name: /Keep guessing/ }).click();
await Y.page.locator('.board').waitFor();
const restored = await Y.page.locator('.tile.revealed').count();
const draft = await Y.page.locator('.board-row').nth(2).innerText();
check('Previous guesses restored after reopening', restored === 8, `${restored} tiles`);
check('Half-typed guess restored after reopening', draft.replace(/\s/g, '') === 'CH', JSON.stringify(draft));

// Peek at the hint (costs a point)
await Y.page.getByRole('button', { name: /left a hint/ }).click();
await Y.page.getByRole('button', { name: 'Show me' }).click();
ySecret.current.hintAllowed = true;
await Y.page.getByText('what we drink every night').waitFor();
check('Hint revealed after confirming', true);
await Y.page.getByRole('button', { name: 'A', exact: true }).click();
await Y.page.getByRole('button', { name: 'I', exact: true }).click();
ySecret.current.allowed = true; ySecret.current.hintAllowed = true; // finished rounds may show both // the winning response may include the word
await Y.page.getByRole('button', { name: 'Enter guess' }).click();
await Y.page.getByText('Ju Babe Wins!').waitFor({ timeout: 10000 });
await shot(Y, '14-ju-babe-wins');
check('"Ju Babe Wins!" shown on solve', true);
check('Points shown: 3 (solved in 3, −1 hint)', /\+3 points/.test(await Y.page.locator('.fx-card').innerText()));
await Y.page.getByRole('button', { name: 'Yay! 💛' }).click();
await Y.page.getByRole('button', { name: 'React 🥰' }).click();
await Y.page.getByText(/Sent to Martin/).waitFor();
check('Reaction sent', true);
await shot(Y, '15-after-win');
await Y.page.getByRole('button', { name: /Now pick a word for Martin/ }).click();

// Yanni sets MANGO (no hint)
await setWord(Y, 'MANGO', '', 'Martin');
check('Yanni now waits for Martin', /Martin’s turn/.test(await bannerText(Y)));

// --- Martin sees the news + replay ----------------------------------------
const t2 = await waitForText(M, '.turn-banner', /Your turn, Martin/, 6000);
check('Martin’s phone flips to “Your turn” live', t2 >= 0, `${t2}ms`);
const news = await M.page.locator('.news').innerText().catch(() => '');
check('Martin sees "Yanni solved your word" news with reaction', /Yanni solved your word/.test(news) && news.includes('🥰'), news.replace(/\n/g, ' | '));
await shot(M, '20-martin-news');
await M.page.getByRole('button', { name: /Watch the replay/ }).click();
await M.page.locator('.replay-banner').waitFor({ timeout: 15000 });
await shot(M, '21-replay-done');
const replayRows = await M.page.locator('.board-row').filter({ has: M.page.locator('.tile.revealed') }).count();
check('Replay shows all 3 of Yanni’s guesses', replayRows === 3, `${replayRows}`);
check('Replay marks the hint peek', /peeked at the hint/.test(await M.page.locator('.replay-hint').innerText()));
await M.page.getByRole('button', { name: 'Back' }).click();
await M.page.locator('.turn-banner').waitFor();
await M.page.waitForTimeout(600);
check('News card cleared after watching replay', (await M.page.locator('.news').count()) === 0);

// --- Round 2: Martin fails MANGO (lose animation) ---------------------------
const mSecret = { current: { word: 'MANGO' } };
const mWatch = leakWatch(M, mSecret);
await M.page.getByRole('button', { name: 'Start guessing' }).click();
check('No-hint message shown', /No hint this time/.test(await M.page.locator('.hint-area').innerText()));
// invalid (too short) guess shakes, doesn't submit
await M.page.getByRole('button', { name: 'B', exact: true }).click();
await M.page.getByRole('button', { name: 'Enter guess' }).click();
check('Too-short guess is rejected', /Needs 5 letters/.test(await M.page.locator('.board-msg').innerText()));
await M.page.getByRole('button', { name: 'Delete letter' }).click();
const wrong = ['BREAD', 'TOAST', 'LEMON', 'MOUNT', 'XYZZY'];
for (let i = 0; i < wrong.length; i++) { await typeGuess(M, wrong[i]); await waitRows(M, i + 1); }
// close + reopen mid-turn with 5 guesses used
await M.page.reload();
await M.page.locator('.turn-banner').waitFor();
check('Martin’s banner after reload: Keep guessing (5/6)', /Keep guessing \(5\/6\)/.test(await bannerText(M)));
await M.page.getByRole('button', { name: /Keep guessing/ }).click();
mSecret.current.allowed = true; mSecret.current.hintAllowed = true; // finished rounds may show both
await typeGuess(M, 'MANGA');
await M.page.getByText('Ju Babe Loses!').waitFor({ timeout: 10000 });
await M.page.waitForTimeout(1600);
await shot(M, '22-ju-babe-loses');
check('"Ju Babe Loses!" shown with the word', /MANGO|M\s*A\s*N\s*G\s*O/.test(await M.page.locator('.fx-card').innerText()));
await M.page.getByRole('button', { name: 'Aww, okay 🫶' }).click();
await M.page.locator('.react-box input').fill('argh so close!!');
await M.page.locator('.react-box').getByRole('button', { name: 'Send' }).click();
await M.page.getByText(/Sent to Yanni/).waitFor();
await M.page.getByRole('button', { name: /Now pick a word for Yanni/ }).click();

// Martin starts typing a word, closes the app before sending, reopens.
ySecret.current = { word: 'YANNI', hint: 'the cutest name I know' };
await M.page.locator('.word-input').fill('Yanni');
await M.page.locator('.hint-input').fill('the cutest name I know');
await M.page.close();
M.page = await M.ctx.newPage(); M.watch(M.page); mWatch.hook(M.page);
await M.page.goto(link);
await M.page.locator('.turn-banner').waitFor();
check('Martin’s banner: choose a word for Yanni', /Choose a word for Yanni/.test(await bannerText(M)));
await M.page.getByRole('button', { name: /Choose a word for Yanni/ }).click();
check('Unsent word draft restored', (await M.page.locator('.word-input').inputValue()) === 'YANNI');
check('Unsent hint draft restored', (await M.page.locator('.hint-input').inputValue()) === 'the cutest name I know');
await M.page.getByRole('button', { name: 'Send to Yanni 💌' }).click();
await M.page.getByRole('button', { name: 'Send it' }).click();
await M.page.locator('.turn-banner').waitFor({ timeout: 8000 });

// --- Round 3: Yanni solves YANNI (a name, not a dictionary word) ---------
const t3 = await waitForText(Y, '.turn-banner', /Your turn, Yanni/, 6000);
check('Yanni’s phone flips to “Your turn” live', t3 >= 0, `${t3}ms`);
const yNews = await Y.page.locator('.news').innerText().catch(() => '');
check('Yanni sees "Your word stumped Martin!" + Martin’s note', /stumped Martin/.test(yNews) && /argh so close/.test(yNews));
await Y.page.getByRole('button', { name: 'Start guessing' }).click();
await typeGuess(Y, 'NANNY'); await waitRows(Y, 1);
const nanny = await Y.page.locator('.board-row').nth(0).locator('.tile').evaluateAll(ts => ts.map(t => ['g', 'y', 'x'].find(c => t.classList.contains(c))).join(''));
check('Repeated letters scored right (NANNY vs YANNI = xgggy)', nanny === 'xgggy', nanny);
ySecret.current.allowed = true; ySecret.current.hintAllowed = true; // finished rounds may show both
await typeGuess(Y, 'YANNI');
await Y.page.getByText('Ju Babe Wins!').waitFor({ timeout: 10000 });
check('5 points for a 2-guess solve', /\+5 points/.test(await Y.page.locator('.fx-card').innerText()));
await Y.page.getByRole('button', { name: 'Yay! 💛' }).click();
// Skip the reaction this time; go straight to setting.
await Y.page.getByRole('button', { name: /Now pick a word for Martin/ }).click();
// Use the word ideas list
await Y.page.locator('.word-input').fill('snug');
await Y.page.getByRole('button', { name: '☆ Save as idea' }).click();
await Y.page.getByText('Saved to your ideas 💡').waitFor();
await Y.page.locator('.word-input').fill('');
await Y.page.getByRole('button', { name: '💡 Word ideas' }).click();
await Y.page.locator('.idea-pick-btn').first().waitFor();
await shot(Y, '30-ideas-sheet');
await Y.page.locator('.idea-pick-btn').first().click();
check('Picking an idea fills the word', (await Y.page.locator('.word-input').inputValue()) === 'SNUG');
await Y.page.locator('.hint-input').fill('how I feel under our blanket');
mSecret.current = { word: 'SNUG', hint: 'how I feel under our blanket' };
await Y.page.getByRole('button', { name: 'Send to Martin 💌' }).click();
await Y.page.getByRole('button', { name: 'Send it' }).click();
await Y.page.locator('.turn-banner').waitFor({ timeout: 8000 });

// --- Round 4: Martin solves SNUG through an offline blip -------------------
await waitForText(M, '.turn-banner', /Your turn, Martin/, 6000);
await M.page.getByRole('button', { name: 'Start guessing' }).click();
await typeGuess(M, 'SNAP'); await waitRows(M, 1);
await ctl('offline?on=1');
await typeGuess(M, 'SNUB');
await M.page.waitForFunction(() => /Couldn’t send/.test(document.querySelector('.board-msg')?.textContent || ''), null, { timeout: 15000 });
check('Offline guess shows a friendly retry message and keeps letters', (await M.page.locator('.board-row').nth(1).innerText()).replace(/\s/g, '') === 'SNUB');
await ctl('offline?on=0');
await M.page.getByRole('button', { name: 'Enter guess' }).click();
await waitRows(M, 2);
check('Retry after reconnecting records the guess once', (await M.page.locator('.tile.revealed').count()) === 8);
mSecret.current.allowed = true; mSecret.current.hintAllowed = true; // finished rounds may show both
await typeGuess(M, 'SNUG');
await M.page.getByText('Ju Babe Wins!').waitFor({ timeout: 10000 });
await M.page.getByRole('button', { name: 'Yay! 💛' }).click();
await M.page.getByRole('button', { name: 'React ❤️' }).click();
await M.page.getByText(/Sent to Yanni/).waitFor();
await M.page.getByRole('button', { name: /Now pick a word for Yanni/ }).click();
await setWord(M, 'COCOA', 'cozy drink, not tea', 'Yanni');

// --- Scores, history, ideas privacy ---------------------------------------
await M.page.waitForTimeout(800);
const mScores = await M.page.locator('.scorebar').innerText();
const yScores = await Y.page.locator('.scorebar').innerText();
// Yanni: CHAI 3 + YANNI 5 = 8. Martin: MANGO 0 + SNUG (3 guesses, no hint) 4 = 4.
check('Scores: Martin 4, Yanni 8 on both phones', /Martin[\s\S]*4[\s\S]*Yanni[\s\S]*8/.test(mScores) && /Martin[\s\S]*4[\s\S]*Yanni[\s\S]*8/.test(yScores), mScores.replace(/\n/g, ' ') + ' / ' + yScores.replace(/\n/g, ' '));
await M.page.getByRole('button', { name: /Our history/ }).click();
const cards = await M.page.locator('.round-card').count();
check('History lists all 5 rounds', cards === 5, `${cards}`);
const histTxt = await M.page.locator('.history-list').innerText();
check('History includes reactions + hints', histTxt.includes('🥰') && histTxt.includes('argh so close') && histTxt.includes('what we drink every night'));
await shot(M, '40-history');
await M.page.locator('.round-card').last().click();       // oldest = CHAI
await M.page.locator('.replay-banner').waitFor({ timeout: 15000 });
check('Replay from history works', /got it in 3/.test(await M.page.locator('.replay-banner').innerText()));
await M.page.getByRole('button', { name: 'Back' }).click();
await M.page.getByRole('button', { name: 'Back' }).click();

// Ideas: add, edit, delete on Martin's phone
await M.page.getByRole('button', { name: /My word ideas/ }).click();
await M.page.getByRole('button', { name: '+ Add a word idea' }).click();
await M.page.locator('.idea-form .word-input').fill('picnic');
await M.page.locator('.idea-form input').nth(1).fill('our spot by the lake');
await M.page.getByRole('button', { name: 'Add idea' }).click();
await M.page.getByRole('button', { name: '+ Add a word idea' }).click();
await M.page.locator('.idea-form .word-input').fill('ramen');
await M.page.getByRole('button', { name: 'Add idea' }).click();
await M.page.getByRole('button', { name: 'Edit RAMEN' }).click();
await M.page.locator('.idea-form .word-input').fill('udon');
await M.page.getByRole('button', { name: 'Save' }).click();
await M.page.getByRole('button', { name: 'Delete PICNIC' }).click();
await M.page.getByRole('button', { name: 'Delete', exact: true }).click();
await M.page.waitForTimeout(800);
const ideaTxt = await M.page.locator('.idea-list').innerText();
check('Ideas: add → edit → delete works', ideaTxt.includes('U\nD\nO\nN') || /U\s*D\s*O\s*N/.test(ideaTxt) && !/P\s*I\s*C\s*N\s*I\s*C/.test(ideaTxt), ideaTxt.replace(/\n/g, ''));
await shot(M, '41-ideas');
const yTok = await token(Y);
const yState = await rpc('swd_state', { p_game: yTok.game, p_token: yTok.token });
const yIdeas = JSON.stringify(yState.body.ideas);
check('Yanni’s data never includes Martin’s ideas', !yIdeas.includes('UDON') && yIdeas.includes('SNUG'), yIdeas);
const active = yState.body.rounds.at(-1);
check('Yanni’s state hides the active word + hint (COCOA)', active.word === null && active.hint === null && active.len === 5);

// Privacy over the network during play
check('Guesser never received a secret word or hint early (network check)', yWatch.leaks.length + mWatch.leaks.length === 0, [...yWatch.leaks, ...mWatch.leaks].join('; '));

// Direct table access with the public key is refused
const direct = await fetch(`${GW}/rest/v1/swd_rounds?select=word`).then(r => r.status);
check('Reading tables directly is refused', direct === 401 || direct === 403, `HTTP ${direct}`);
const forged = await rpc('swd_state', { p_game: yTok.game, p_token: 'f'.repeat(64) });
check('A made-up token is rejected', forged.status >= 400 && /not_authorized/.test(JSON.stringify(forged.body)));

// Third device can't claim a taken seat, but can move over with the device key
const Z = await phone('iPhone SE', 'martin-ipad');
await Z.page.goto(link);
await Z.page.getByRole('button', { name: /I’m Martin/ }).click();
await Z.page.locator('.keybox input').waitFor();
const mTok = await token(M);
await Z.page.locator('.keybox input').fill(mTok.token);
await Z.page.getByRole('button', { name: 'Use' }).click();
await Z.page.locator('.turn-banner').waitFor();
check('Device key moves Martin onto a new device', /Yanni’s turn/.test(await bannerText(Z)));
await Z.ctx.close();

// Turn rule enforcement on the server
const ySetAgain = await rpc('swd_set_word', { p_game: yTok.game, p_token: yTok.token, p_word: 'HELLO', p_hint: null });
check('Server refuses setting a word out of turn', /not_your_turn/.test(JSON.stringify(ySetAgain.body)));

await shot(Y, '50-yanni-final-home');
await shot(M, '51-martin-final-home');

const expected = errors.filter(e => /ERR_EMPTY_RESPONSE|ERR_CONNECTION/.test(e));
const unexpected = errors.filter(e => !expected.includes(e));
console.log(`\nConsole errors: ${unexpected.length ? '\n' + unexpected.join('\n') : 'none'} (+${expected.length} expected network errors from the offline test)`);
check('No unexpected console errors', unexpected.length === 0);
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
