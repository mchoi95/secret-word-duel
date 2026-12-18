// Scroll back through every round, and replay any of them guess by guess.
import { h, fmtDate, sleep, reducedMotion, fill } from '../dom.js';
import { api } from '../api.js';
import { app, go, emojiOf, refresh } from '../app.js';
import { nameOf, MAX_GUESSES } from '../config.js';
import { topBar, miniTiles, hiddenTiles, miniGrid, bubble } from '../ui.js';
import { createBoard } from '../board.js';
import { describeResult, rowSummary } from '../game.js';
import { sfx } from '../sound.js';

export function historyView() {
  const list = h('div', { class: 'history-list' });
  const el = h('main', { class: 'screen history' }, topBar('Our history'), list);

  function render() {
    const rounds = [...(app.state?.rounds || [])].reverse();
    const s = app.state;
    if (!rounds.length) {
      fill(list, h('div', { class: 'empty card soft' }, h('p', null, 'No words yet. Your story starts with the first one ✨')));
      return;
    }
    const stats = statsFor(rounds);
    fill(list, 
      h('div', { class: 'stats card soft' },
        ['martin', 'yanni'].map(seat => h('div', { class: 'stat' },
          h('div', { class: 'stat-who' }, emojiOf(seat), ' ', nameOf(seat)),
          h('div', { class: 'stat-big' }, s.scores[seat], h('small', null, ' pts')),
          h('div', { class: 'muted small' }, `${stats[seat].solved}/${stats[seat].played} solved${stats[seat].avg ? ` · avg ${stats[seat].avg}` : ''}`)))),
      ...rounds.map(roundCard));
  }

  function roundCard(r) {
    const canSeeWord = r.word != null;
    const mine = r.setter === app.seat;
    return h('button', { class: `round-card ${r.status}`, onclick: () => go('replay', { id: r.id }) },
      h('div', { class: 'round-top' },
        h('span', { class: 'round-who' }, emojiOf(r.setter), ' ', nameOf(r.setter), ' → ', emojiOf(r.guesser), ' ', nameOf(r.guesser)),
        h('span', { class: 'muted small' }, fmtDate(r.created_at))),
      h('div', { class: 'round-mid' },
        canSeeWord ? miniTiles(r.word, { cls: r.status === 'lost' ? 'lost' : '' }) : hiddenTiles(r.len),
        miniGrid(r.guesses)),
      h('div', { class: 'round-result' },
        h('span', { class: 'pill ' + r.status }, describeResult(r)),
        r.hint_revealed ? h('span', { class: 'pill soft' }, '💡 peeked') : null,
        !canSeeWord ? h('span', { class: 'pill soft' }, 'your turn!') : null),
      r.hint && (r.status !== 'active' || mine) ? h('p', { class: 'round-hint small' }, '💡 ', r.hint) : null,
      r.reaction ? bubble(r.reaction, r.guesser) : null);
  }

  render();
  return { el, onState: render };
}

function statsFor(rounds) {
  const out = { martin: { played: 0, solved: 0, total: 0 }, yanni: { played: 0, solved: 0, total: 0 } };
  for (const r of rounds) {
    if (r.status === 'active') continue;
    const s = out[r.guesser];
    s.played++;
    if (r.status === 'won') { s.solved++; s.total += r.guesses.length; }
  }
  for (const s of Object.values(out)) s.avg = s.solved ? (s.total / s.solved).toFixed(1) : null;
  return out;
}

// -------------------------------------------------------------------------
export function replayView({ id }) {
  const r = app.state?.rounds.find(x => x.id === id);
  if (!r) { queueMicrotask(() => go('home', {}, { replace: true })); return { el: h('div') }; }
  if (r.status === 'active' && r.setter !== app.seat) { queueMicrotask(() => go('solve', { id }, { replace: true })); return { el: h('div') }; }

  const mine = r.setter === app.seat;
  const guesser = nameOf(r.guesser);
  let token = 0;               // cancels a running replay when restarted
  let board;
  const boardWrap = h('div', { class: 'board-wrap' });
  const caption = h('p', { class: 'replay-caption', 'aria-live': 'polite' });
  const hintNote = h('div', { class: 'replay-hint' });
  const result = h('div', { class: 'replay-result' });
  const playBtn = h('button', { class: 'btn primary', onclick: () => play() }, '↺ Replay');
  const skipBtn = h('button', { class: 'btn ghost', onclick: () => skip() }, 'Skip to end');

  const title = mine ? `${guesser} vs. your word` : `Your guesses`;
  const el = h('main', { class: 'screen replay' },
    topBar(title),
    h('div', { class: 'replay-word' },
      h('span', { class: 'muted small' }, mine ? 'Your secret word' : `${nameOf(r.setter)}’s word`),
      miniTiles(r.word),
      r.hint ? h('p', { class: 'small muted' }, '💡 Hint: ', r.hint) : h('p', { class: 'small muted' }, 'No hint')),
    hintNote,
    boardWrap,
    caption,
    result,
    h('div', { class: 'row gap center' }, playBtn, skipBtn));

  function reset() {
    board = createBoard(r.len, { rows: MAX_GUESSES });
    fill(boardWrap, board.el);
    caption.textContent = '';
    fill(hintNote);
    fill(result);
  }

  function hintMoment(i) {
    if (r.hint_revealed && r.hint_revealed_after === i) {
      fill(hintNote, h('div', { class: 'hint-card revealed flipin small' }, h('span', { class: 'hint-icon' }, '💡'), `${guesser} peeked at the hint here`));
      sfx.hint();
    }
  }

  function showResult() {
    const n = r.guesses.length;
    fill(result, 
      r.status === 'won' ? h('div', { class: 'replay-banner won' }, `🎉 ${guesser} got it in ${n}! +${r.points}`)
      : r.status === 'lost' ? h('div', { class: 'replay-banner lost' }, `😈 Your word survived all 6 guesses!`)
      : h('div', { class: 'replay-banner' }, `${n}/6 guesses so far…`),
      r.reaction ? bubble(r.reaction, r.guesser) : null);
    if (mine && r.status !== 'active' && !r.replay_seen) {
      api.markReplaySeen(app.gameId, app.token, r.id).then(() => { r.replay_seen = true; refresh(); }).catch(() => {});
    }
  }

  async function play() {
    const my = ++token;
    reset();
    const fast = reducedMotion();
    await sleep(500);
    for (let i = 0; i < r.guesses.length; i++) {
      if (my !== token) return;
      hintMoment(i);
      const g = r.guesses[i];
      caption.textContent = `Guess ${i + 1}…`;
      // Type the letters in, like watching over their shoulder.
      for (let c = 1; c <= g.w.length; c++) {
        if (my !== token) return;
        board.setDraft(i, g.w.slice(0, c));
        sfx.key();
        await sleep(fast ? 30 : 110);
      }
      await sleep(fast ? 100 : 350);
      if (my !== token) return;
      await board.revealRow(i, g.w, g.r);
      caption.textContent = `Guess ${i + 1}: ${rowSummary(g)}`;
      await sleep(fast ? 300 : 900);
    }
    if (my !== token) return;
    hintMoment(r.guesses.length);
    if (r.status === 'won') { board.dance(r.guesses.length - 1); sfx.win(); }
    else if (r.status === 'lost') sfx.lose();
    showResult();
  }

  function skip() {
    token++;
    reset();
    r.guesses.forEach((g, i) => board.paintRow(i, g.w, g.r));
    if (r.hint_revealed) hintMoment(r.hint_revealed_after);
    caption.textContent = '';
    showResult();
  }

  reset();
  play();
  return { el, destroy() { token++; } };
}
