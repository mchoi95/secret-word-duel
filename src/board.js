// The guess grid (with tile-flip animations) and the on-screen keyboard.
import { h, sleep, reducedMotion } from './dom.js';
import { sfx } from './sound.js';
import { MAX_GUESSES } from './config.js';

export const FLIP_MS = 520;
export const STAGGER_MS = 260;

export function createBoard(len, { rows = MAX_GUESSES } = {}) {
  const el = h('div', { class: 'board', style: { '--len': len }, role: 'grid', 'aria-label': `${len}-letter guess board` });
  const tiles = [];
  for (let r = 0; r < rows; r++) {
    const row = h('div', { class: 'board-row', role: 'row' });
    tiles.push([]);
    for (let c = 0; c < len; c++) {
      const t = h('div', { class: 'tile', role: 'gridcell' }, h('span', { class: 'tile-inner' }));
      tiles[r].push(t);
      row.append(t);
    }
    el.append(row);
  }

  const rowEl = r => el.children[r];

  function setLetter(r, c, ch) {
    const t = tiles[r]?.[c];
    if (!t) return;
    const prev = t.dataset.letter || '';
    t.firstChild.textContent = ch || '';
    t.dataset.letter = ch || '';
    t.classList.toggle('filled', !!ch);
    if (ch && ch !== prev && !reducedMotion()) {
      t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop');
    }
  }

  // Show what's being typed on the current row.
  function setDraft(r, letters) {
    for (let c = 0; c < len; c++) setLetter(r, c, letters[c] || '');
    tiles.forEach((row, i) => rowEl(i)?.classList.toggle('current', i === r));
  }

  // Instantly paint a finished row (no animation), e.g. when reopening the game.
  function paintRow(r, word, result) {
    for (let c = 0; c < len; c++) {
      const t = tiles[r][c];
      setLetter(r, c, word[c]);
      t.classList.remove('pop');
      t.classList.add('revealed', result[c]);
      t.setAttribute('aria-label', `${word[c]} ${label(result[c])}`);
    }
  }

  // Flip tiles one by one, playing a note for each.
  async function revealRow(r, word, result, { sound = true } = {}) {
    rowEl(r)?.classList.remove('current');
    const fast = reducedMotion();
    for (let c = 0; c < len; c++) setLetter(r, c, word[c]);
    const jobs = [];
    for (let c = 0; c < len; c++) {
      const t = tiles[r][c];
      jobs.push((async () => {
        await sleep(c * (fast ? 60 : STAGGER_MS));
        t.classList.remove('pop');
        if (fast) {
          t.classList.add('revealed', result[c]);
        } else {
          t.classList.add('flipping');
          await sleep(FLIP_MS / 2);
          t.classList.add('revealed', result[c]);
          await sleep(FLIP_MS / 2);
          t.classList.remove('flipping');
        }
        t.setAttribute('aria-label', `${word[c]} ${label(result[c])}`);
        if (sound) sfx.tile(c, result[c]);
      })());
    }
    await Promise.all(jobs);
  }

  async function shake(r) {
    const row = rowEl(r);
    if (!row) return;
    row.classList.remove('shake'); void row.offsetWidth; row.classList.add('shake');
    await sleep(450);
    row.classList.remove('shake');
  }

  async function dance(r) {
    if (reducedMotion()) return;
    tiles[r].forEach((t, c) => { t.style.animationDelay = `${c * 90}ms`; t.classList.add('dance'); });
    await sleep(600 + len * 90);
    tiles[r].forEach(t => { t.classList.remove('dance'); t.style.animationDelay = ''; });
  }

  return { el, len, setDraft, paintRow, revealRow, shake, dance, rowEl };
}

const label = r => (r === 'g' ? 'correct spot' : r === 'y' ? 'in the word, wrong spot' : 'not in the word');

// --- keyboard ------------------------------------------------------------
const ROWS = ['QWERTYUIOP', 'ASDFGHJKL', '⏎ZXCVBNM⌫'];
const RANK = { x: 1, y: 2, g: 3 };

export function letterStates(guesses) {
  const best = {};
  for (const { w, r } of guesses) {
    [...w].forEach((ch, i) => { if (!best[ch] || RANK[r[i]] > RANK[best[ch]]) best[ch] = r[i]; });
  }
  return best;
}

export function createKeyboard(onKey) {
  const keys = {};
  const el = h('div', { class: 'keyboard', 'aria-label': 'Keyboard' },
    ROWS.map(row => h('div', { class: 'kb-row' }, [...row].map(ch => {
      const special = ch === '⏎' ? 'enter' : ch === '⌫' ? 'back' : null;
      const b = h('button', {
        class: 'key' + (special ? ' wide ' + special : ''),
        type: 'button',
        'aria-label': special === 'enter' ? 'Enter guess' : special === 'back' ? 'Delete letter' : ch,
        onpointerdown: e => { e.preventDefault(); press(b, special || ch); },
        onclick: e => { if (e.detail === 0) press(b, special || ch); }, // keyboard / screen-reader activation
      }, special === 'enter' ? 'Enter' : ch);
      if (!special) keys[ch] = b;
      return b;
    }))));

  function press(b, k) {
    b.classList.remove('pressed'); void b.offsetWidth; b.classList.add('pressed');
    onKey(k);
  }

  function color(states) {
    for (const [ch, b] of Object.entries(keys)) {
      b.classList.remove('g', 'y', 'x');
      if (states[ch]) b.classList.add(states[ch]);
    }
  }

  function setDisabled(on) { el.classList.toggle('disabled', on); }

  return { el, color, setDisabled };
}
