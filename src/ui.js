// Small shared UI pieces.
import { h, toast } from './dom.js';
import { app, back, emojiOf } from './app.js';
import { nameOf } from './config.js';

export function topBar(title, { onBack = () => back(), right = null } = {}) {
  return h('header', { class: 'topbar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Back', onclick: onBack }, h('span', { class: 'chev' }, '‹')),
    h('h2', null, title),
    right || h('span', { class: 'icon-spacer' }));
}

export function scoreBar() {
  const s = app.state, d = app.d;
  const pill = seat => h('div', { class: 'score-pill' + (d?.turnOf === seat ? ' turn' : '') + (seat === app.seat ? ' me' : '') },
    h('span', { class: 'avatar' }, emojiOf(seat)),
    h('span', { class: 'score-name' }, nameOf(seat), seat === app.seat ? h('small', null, ' (you)') : null),
    h('span', { class: 'score-num', 'aria-label': `${s?.scores?.[seat] ?? 0} points` }, s?.scores?.[seat] ?? 0));
  return h('div', { class: 'scorebar' }, pill('martin'), h('span', { class: 'score-heart', 'aria-hidden': 'true' }, '♥'), pill('yanni'));
}

export function miniTiles(word, { colors = null, cls = '' } = {}) {
  return h('div', { class: 'mini-tiles ' + cls, 'aria-label': word },
    [...word].map((ch, i) => h('span', { class: 'mini-tile ' + (colors ? colors[i] : 'g') }, ch)));
}

export function hiddenTiles(len) {
  return h('div', { class: 'mini-tiles', 'aria-label': `${len} hidden letters` },
    Array.from({ length: len }, () => h('span', { class: 'mini-tile hidden' }, '?')));
}

export function miniGrid(guesses) {
  return h('div', { class: 'mini-grid', 'aria-hidden': 'true' },
    guesses.map(g => h('div', { class: 'mini-grid-row' }, [...g.r].map(c => h('i', { class: c })))));
}

export function bubble(text, from) {
  return h('div', { class: 'bubble' }, h('span', { class: 'bubble-from' }, emojiOf(from)), h('span', { class: 'bubble-text' }, text));
}

const CUP_SVG = `<svg viewBox="0 0 512 470" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <g class="steam" fill="none" stroke="#d9a58f" stroke-width="16" stroke-linecap="round">
    <path d="M196 120c-14-22 14-34 0-58"/><path d="M256 112c-14-22 14-34 0-58"/><path d="M316 120c-14-22 14-34 0-58"/>
  </g>
  <ellipse cx="256" cy="418" rx="170" ry="30" fill="#f3b9a3"/>
  <path d="M120 170h272v90c0 82-61 140-136 140S120 342 120 260z" fill="#fffaf3" stroke="#f0c6b2" stroke-width="6"/>
  <path d="M392 200c60 0 60 96 0 96" fill="none" stroke="#f6d2c0" stroke-width="26"/>
  <rect x="150" y="212" width="62" height="62" rx="16" fill="#7fb069"/>
  <rect x="225" y="212" width="62" height="62" rx="16" fill="#edb944"/>
  <rect x="300" y="212" width="62" height="62" rx="16" fill="#e7836a"/>
  <path class="cup-heart" d="M256 352c-26-18-44-30-44-48a20 20 0 0 1 44-6 20 20 0 0 1 44 6c0 18-18 30-44 48z" fill="#e7836a"/>
</svg>`;

export function teacup(cls = '') {
  return h('div', { class: 'teacup ' + cls, 'aria-hidden': 'true', html: CUP_SVG });
}

export async function copyText(text, msg = 'Copied!') {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    // Fallback for older browsers / insecure contexts.
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast(msg); } catch { toast('Could not copy. Press and hold to copy instead.'); }
    ta.remove();
  }
}

export async function shareLink(url, text) {
  if (navigator.share) {
    try { await navigator.share({ title: 'Secret Word Duel', text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  copyText(url, 'Link copied! Send it to your partner 💌');
}

export function loading(msg = 'Brewing tea…') {
  return h('div', { class: 'loading' }, teacup('big'), h('p', null, msg));
}
