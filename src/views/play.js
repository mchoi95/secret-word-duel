// Solving your partner's word, and setting a new one.
import { h, toast, sheet, confirmSheet, cleanWord, sleep, fill } from '../dom.js';
import { api } from '../api.js';
import { app, go, partnerName, moved, refresh } from '../app.js';
import { createBoard, createKeyboard, letterStates } from '../board.js';
import { topBar, miniTiles } from '../ui.js';
import { showWin, showLose, sendAnimation } from '../fx.js';
import { sfx } from '../sound.js';
import { store, guessDraftKey, setDraftKey } from '../store.js';
import { MAX_GUESSES, MIN_LEN, MAX_LEN, REACTIONS, pointsFor } from '../config.js';

function replaceRound(r) {
  const s = app.state;
  if (!s) return;
  const clean = { ...r }; delete clean.stale;
  const i = s.rounds.findIndex(x => x.id === r.id);
  if (i >= 0) s.rounds[i] = clean;
}

// =========================================================================
//  SOLVE
// =========================================================================
export function solveView({ id }) {
  const find = () => app.state?.rounds.find(r => r.id === id);
  let r = find();
  if (!r || r.setter === app.seat) { queueMicrotask(() => go('home', {}, { replace: true })); return { el: h('div') }; }

  const partner = partnerName();
  const draftKey = guessDraftKey(app.gameId, id);
  let shown = 0;                    // rows already painted
  let typed = store.get(draftKey, '') || '';
  let busy = false;
  let finished = false;

  const board = createBoard(r.len);
  const kb = createKeyboard(onKey);
  const counter = h('span', { class: 'counter' });
  const hintArea = h('div', { class: 'hint-area' });
  const msg = h('p', { class: 'board-msg', 'aria-live': 'polite' });
  const bottom = h('div', { class: 'solve-bottom' }, kb.el);

  const el = h('main', { class: 'screen solve' },
    topBar(`${partner}’s word`, { onBack: () => go('home', {}, { replace: true }), right: counter }),
    hintArea,
    h('div', { class: 'board-wrap' }, board.el),
    msg,
    bottom);

  // Paint what already happened (e.g. reopening mid-turn).
  r.guesses.forEach((g, i) => board.paintRow(i, g.w, g.r));
  shown = r.guesses.length;
  kb.color(letterStates(r.guesses));
  renderHint();
  updateCounter();
  if (r.status === 'active') {
    typed = typed.slice(0, r.len);
    board.setDraft(shown, typed);
  } else {
    finished = true;
    queueMicrotask(() => showAfter(r, { animate: false }));
  }

  function updateCounter() {
    const n = Math.min(shown + (r.status === 'active' ? 1 : 0), MAX_GUESSES);
    counter.textContent = r.status === 'active' ? `${n}/${MAX_GUESSES}` : '';
  }

  function renderHint() {
    if (!r.has_hint) {
      fill(hintArea, h('p', { class: 'hint-none muted small' }, 'No hint this time. You’re on your own 🐥'));
    } else if (r.hint_revealed || r.hint) {
      fill(hintArea, h('div', { class: 'hint-card revealed' }, h('span', { class: 'hint-icon' }, '💡'), h('span', null, r.hint)));
    } else {
      fill(hintArea, h('button', { class: 'hint-card closed', onclick: peek },
        h('span', { class: 'hint-icon' }, '💡'),
        h('span', null, `${partner} left a hint`),
        h('span', { class: 'hint-cost' }, 'Peek · −1 pt')));
    }
  }

  async function peek() {
    const ok = await confirmSheet({
      emoji: '💡', title: 'Peek at the hint?',
      body: `It costs 1 point if you solve it. ${partner} will see that you peeked.`,
      yes: 'Show me', no: 'Not yet',
    });
    if (!ok) return;
    try {
      const res = await api.revealHint(app.gameId, app.token, r.id);
      r = res; replaceRound(res);
      sfx.hint();
      renderHint();
      hintArea.firstChild?.classList.add('flipin');
      moved('hint');
    } catch (e) { toast(e.message, { kind: 'warn' }); }
  }

  function onKey(k) {
    if (busy || finished) return;
    if (k === 'enter') return submit();
    if (k === 'back') {
      if (!typed) return;
      typed = typed.slice(0, -1); sfx.del();
    } else {
      if (typed.length >= r.len) return;
      typed += k; sfx.key();
    }
    store.set(draftKey, typed);
    board.setDraft(shown, typed);
    msg.textContent = '';
  }

  function onPhysicalKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.sheet-backdrop, .fx-overlay')) return;
    if (e.key === 'Enter') { e.preventDefault(); onKey('enter'); }
    else if (e.key === 'Backspace') { e.preventDefault(); onKey('back'); }
    else if (/^[a-z]$/i.test(e.key)) onKey(e.key.toUpperCase());
  }
  document.addEventListener('keydown', onPhysicalKey);

  async function submit() {
    if (typed.length < r.len) {
      sfx.invalid();
      msg.textContent = `Needs ${r.len} letters`;
      board.shake(shown);
      return;
    }
    busy = true; kb.setDisabled(true);
    msg.textContent = '';
    const guessing = typed;
    let res;
    try {
      res = await api.guess(app.gameId, app.token, r.id, guessing, shown);
    } catch (e) {
      busy = false; kb.setDisabled(false);
      if (e.network) {
        msg.textContent = 'Couldn’t send. Your guess is saved, tap Enter to try again.';
        board.shake(shown);
      } else {
        toast(e.message, { kind: 'warn' });
        if (e.code === 'not_your_turn' || e.code === 'round_not_found') { await refresh(); go('home', {}, { replace: true }); }
      }
      return;
    }
    // A "stale" reply means this guess (or one from another device) was
    // already recorded — e.g. the first attempt went through but the reply got lost.
    if (!res.stale || res.guesses[res.guesses.length - 1]?.w === guessing) { typed = ''; store.del(draftKey); }
    r = res; replaceRound(res);
    moved('guess');   // tell the partner right away, while the tiles flip
    await revealNew();
    busy = false; if (!finished) kb.setDisabled(false);
  }

  // Animate any guesses we haven't shown yet (ours, or from another device).
  async function revealNew() {
    while (shown < r.guesses.length) {
      const g = r.guesses[shown];
      await board.revealRow(shown, g.w, g.r);
      shown++;
      kb.color(letterStates(r.guesses.slice(0, shown)));
    }
    updateCounter();
    if (r.status === 'active') {
      if (typed.length > r.len) typed = '';
      board.setDraft(shown, typed);
    } else if (!finished) {
      finished = true;
      if (r.status === 'won') await board.dance(shown - 1);
      else await sleep(300);
      store.del(draftKey);
      await showAfter(r, { animate: true });
    }
  }

  // Win / lose celebration, then reaction + "now set a word".
  async function showAfter(round, { animate }) {
    kb.setDisabled(true);
    if (animate) {
      if (round.status === 'won') await showWin({ guesses: round.guesses.length, points: round.points ?? pointsFor(true, round.guesses.length, round.hint_revealed), hintUsed: round.hint_revealed, word: round.word });
      else await showLose({ word: round.word });
    }
    renderHint();
    fill(bottom, afterPanel(round));
    counter.textContent = '';
  }

  function afterPanel(round) {
    const won = round.status === 'won';
    const rounds = app.state?.rounds || [];
    const canSet = rounds[rounds.length - 1]?.id === round.id && round.setter !== app.seat;
    const reactBox = round.reaction
      ? h('p', { class: 'muted small' }, 'You reacted: ', h('b', null, round.reaction))
      : reactionPicker(round);
    return h('div', { class: 'after-panel card' },
      h('h3', null, won ? `Solved! +${round.points}` : `The word was ${round.word}`),
      reactBox,
      canSet ? h('button', { class: 'btn primary big', onclick: () => go('set', {}, { replace: true }) }, `Now pick a word for ${partner} →`)
             : h('button', { class: 'btn', onclick: () => go('home', {}, { replace: true }) }, 'Back home'));
  }

  function reactionPicker(round) {
    const input = h('input', { class: 'input', maxlength: 80, placeholder: 'or write a little note…', 'aria-label': 'Reaction message' });
    const wrap = h('div', { class: 'react-box' },
      h('p', { class: 'small' }, `Send ${partner} a reaction:`),
      h('div', { class: 'emoji-row' }, REACTIONS.map(e => h('button', { class: 'emoji-btn', 'aria-label': `React ${e}`, onclick: () => send(e) }, e))),
      h('div', { class: 'row gap' }, input, h('button', { class: 'btn', onclick: () => send(input.value) }, 'Send')));
    async function send(text) {
      text = (text || '').trim();
      if (!text) return;
      try {
        const res = await api.react(app.gameId, app.token, round.id, text);
        replaceRound(res);
        sfx.pop();
        wrap.replaceWith(h('p', { class: 'muted small sent-note' }, `Sent to ${partner}: `, h('b', null, text), ' 💛'));
        moved('react');
      } catch (e) { toast(e.message, { kind: 'warn' }); }
    }
    return wrap;
  }

  return {
    el,
    onState() {
      const fresh = find();
      if (!fresh || busy) return;
      const hadHint = r.hint;
      r = fresh;
      if (r.hint && !hadHint) renderHint();
      if (!finished && r.guesses.length > shown) {
        busy = true; kb.setDisabled(true);
        revealNew().finally(() => { busy = false; if (!finished) kb.setDisabled(false); });
      }
    },
    destroy() { document.removeEventListener('keydown', onPhysicalKey); },
  };
}

// =========================================================================
//  SET A WORD
// =========================================================================
export function setView() {
  const d = app.d;
  if (!d || !(d.phase === 'set' || d.phase === 'first')) {
    queueMicrotask(() => go('home', {}, { replace: true }));
    return { el: h('div') };
  }
  const partner = partnerName();
  const dkey = setDraftKey(app.gameId);
  const draft = store.get(dkey, { word: '', hint: '' });
  let sending = false;

  const word = h('input', {
    class: 'input word-input', value: draft.word || '', maxlength: 12, autocomplete: 'off', autocorrect: 'off',
    autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'next', placeholder: 'Type a secret word',
    'aria-label': 'Secret word',
  });
  const hint = h('textarea', { class: 'input hint-input', maxlength: 120, rows: 2, placeholder: 'e.g. where we had our first date', 'aria-label': 'Optional hint' });
  hint.value = draft.hint || '';
  const preview = h('div', { class: 'set-preview', 'aria-hidden': 'true' });
  const status = h('p', { class: 'set-status small' });
  const hintCount = h('span', { class: 'count small muted' });
  const sendBtn = h('button', { class: 'btn primary big', onclick: send }, `Send to ${partner} 💌`);

  function sync() {
    const w = cleanWord(word.value);
    if (word.value !== w) word.value = w;
    fill(preview, ...Array.from({ length: Math.max(MIN_LEN, Math.min(MAX_LEN, w.length + (w.length < MAX_LEN ? 1 : 0))) }, (_, i) =>
      h('span', { class: 'tile small' + (w[i] ? ' filled' : '') + (i === w.length - 1 ? ' pop' : '') }, h('span', { class: 'tile-inner' }, w[i] || ''))));
    const ok = w.length >= MIN_LEN && w.length <= MAX_LEN;
    status.textContent = !w.length ? `${MIN_LEN}–${MAX_LEN} letters. Names and made-up words are welcome.`
      : ok ? `${w.length} letters ✓` : `${MIN_LEN - w.length} more letter${MIN_LEN - w.length === 1 ? '' : 's'}…`;
    status.classList.toggle('ok', ok);
    sendBtn.disabled = !ok;
    hintCount.textContent = `${hint.value.length}/120`;
    store.set(dkey, { word: w, hint: hint.value });
  }
  word.addEventListener('input', () => { sync(); sfx.key(); });
  hint.addEventListener('input', sync);
  word.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); hint.focus(); } });

  async function openIdeas() {
    const ideas = app.state.ideas || [];
    const chosen = await sheet(close => h('div', { class: 'ideas-sheet' },
      h('h3', null, '💡 My word ideas'),
      h('p', { class: 'muted small' }, `Only you can see these. ${partner} can’t 🔒`),
      ideas.length ? h('ul', { class: 'idea-pick' }, ideas.map(i => h('li', null,
        h('button', { class: 'idea-pick-btn' + (i.used_at ? ' used' : ''), onclick: () => close(i) },
          miniTiles(i.word, { cls: 'sm' }),
          i.note ? h('span', { class: 'idea-note' }, i.note) : null,
          i.used_at ? h('span', { class: 'used-tag' }, 'sent before') : null))))
        : h('p', { class: 'empty' }, 'No ideas yet. Save words here whenever inspiration strikes ✨'),
      h('button', { class: 'btn ghost', onclick: () => { close(null); go('ideas'); } }, 'Manage my ideas')));
    if (chosen) {
      word.value = chosen.word;
      if (chosen.note && !hint.value.trim()) hint.value = chosen.note;
      sync(); sfx.pop();
    }
  }

  async function saveAsIdea() {
    const w = cleanWord(word.value);
    if (w.length < MIN_LEN) return toast(`Type a ${MIN_LEN}–${MAX_LEN} letter word first`);
    try {
      await api.saveIdea(app.gameId, app.token, null, w, hint.value);
      toast('Saved to your ideas 💡');
      refresh();
    } catch (e) { toast(e.message, { kind: 'warn' }); }
  }

  async function send() {
    if (sending) return;
    const w = cleanWord(word.value);
    const hv = hint.value.trim();
    if (w.length < MIN_LEN || w.length > MAX_LEN) return;
    const ok = await confirmSheet({
      emoji: '💌', title: `Send ${w} to ${partner}?`,
      body: hv ? `Hint (hidden unless they peek): “${hv}”` : 'No hint. Bold choice!',
      yes: 'Send it', no: 'Wait',
    });
    if (!ok) return;
    sending = true; sendBtn.disabled = true; sendBtn.textContent = 'Sending…';
    try {
      await api.setWord(app.gameId, app.token, w, hv);
    } catch (e) {
      // If the connection dropped after the server saved it, that's a success.
      const s = await refresh();
      const last = s?.rounds?.[s.rounds.length - 1];
      if (!(last && last.setter === app.seat && last.word === w && last.status === 'active')) {
        sending = false; sendBtn.disabled = false; sendBtn.textContent = `Send to ${partner} 💌`;
        toast(e.message, { kind: 'warn' });
        if (e.code === 'not_your_turn') go('home', {}, { replace: true });
        return;
      }
    }
    store.del(dkey);
    await sendAnimation(`On its way to ${partner}!`);
    await moved('set');
    go('home', {}, { replace: true });
  }

  const just = d.justFinished;
  const el = h('main', { class: 'screen set' },
    topBar(`A word for ${partner}`, { onBack: () => go('home', {}, { replace: true }) }),
    just ? h('p', { class: 'muted small center-text' }, just.status === 'won' ? `Nice solve on ${just.word}! Your turn to stump ${partner} 😏` : `Your turn to stump ${partner} 😏`) : null,
    h('section', { class: 'card' },
      h('label', { class: 'field-label' }, 'Secret word'),
      preview,
      word,
      status,
      h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn soft', onclick: openIdeas }, '💡 Word ideas'),
        h('button', { class: 'btn ghost small', onclick: saveAsIdea }, '☆ Save as idea'))),
    h('section', { class: 'card' },
      h('label', { class: 'field-label' }, 'Hint ', h('span', { class: 'muted small' }, '(optional)'), hintCount),
      hint,
      h('p', { class: 'muted small' }, `Hidden at first. ${partner} can peek for −1 point.`)),
    sendBtn);

  sync();
  return {
    el,
    onState(_, nd) {
      // Someone (e.g. you on another phone) already set the word.
      if (!sending && !(nd.phase === 'set' || nd.phase === 'first')) {
        toast('A word was already sent 💌');
        go('home', {}, { replace: true });
      }
    },
  };
}
