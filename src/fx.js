// Celebrations: confetti of hearts & stars, plus the win / lose overlays.
import { h, reducedMotion, sleep } from './dom.js';
import { sfx } from './sound.js';

const COLORS = ['#E8846B', '#F4B860', '#F7A7A6', '#8DB87C', '#FFD7A8', '#C9A3D9', '#FF9F7A'];

export function confetti({ count = 120, duration = 3200, origin = null } = {}) {
  if (reducedMotion()) count = Math.min(count, 24);
  const canvas = h('canvas', { class: 'confetti', 'aria-hidden': 'true' });
  document.body.append(canvas);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = canvas.width = innerWidth * dpr;
  const H = canvas.height = innerHeight * dpr;
  const c = canvas.getContext('2d');
  const ox = (origin?.x ?? innerWidth / 2) * dpr;
  const oy = (origin?.y ?? innerHeight * 0.35) * dpr;
  const parts = Array.from({ length: count }, () => {
    const a = Math.random() * Math.PI * 2;
    const sp = (4 + Math.random() * 9) * dpr;
    return {
      x: ox, y: oy,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 6 * dpr,
      r: (5 + Math.random() * 7) * dpr,
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3,
      shape: ['heart', 'star', 'dot', 'heart', 'petal'][Math.floor(Math.random() * 5)],
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      wob: Math.random() * 10,
    };
  });
  const start = performance.now();
  function frame(now) {
    const t = now - start;
    c.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vy += 0.22 * dpr; p.vx *= 0.985; p.vy *= 0.985;
      p.x += p.vx + Math.sin((t / 300) + p.wob) * 0.6 * dpr; p.y += p.vy; p.rot += p.vr;
      c.save();
      c.globalAlpha = Math.max(0, 1 - t / duration);
      c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.color;
      drawShape(c, p.shape, p.r);
      c.restore();
    }
    if (t < duration) requestAnimationFrame(frame); else canvas.remove();
  }
  requestAnimationFrame(frame);
}

function drawShape(c, shape, r) {
  c.beginPath();
  if (shape === 'heart') {
    c.moveTo(0, r * 0.35);
    c.bezierCurveTo(-r, -r * 0.4, -r * 0.45, -r * 1.1, 0, -r * 0.45);
    c.bezierCurveTo(r * 0.45, -r * 1.1, r, -r * 0.4, 0, r * 0.35);
  } else if (shape === 'star') {
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.45 : r;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    c.closePath();
  } else if (shape === 'petal') {
    c.ellipse(0, 0, r * 0.45, r * 0.9, 0, 0, Math.PI * 2);
  } else {
    c.arc(0, 0, r * 0.5, 0, Math.PI * 2);
  }
  c.fill();
}

function bouncyTitle(text, cls) {
  return h('h1', { class: 'fx-title ' + cls, 'aria-label': text },
    [...text].map((ch, i) => h('span', { style: { animationDelay: `${0.25 + i * 0.05}s` }, 'aria-hidden': 'true' }, ch === ' ' ? '\u00a0' : ch)));
}

// Resolves when the player taps the button.
export function showWin({ guesses, points, hintUsed, word }) {
  sfx.win();
  confetti({ count: 150 });
  setTimeout(() => confetti({ count: 70, origin: { x: innerWidth * 0.2, y: innerHeight * 0.6 } }), 450);
  setTimeout(() => confetti({ count: 70, origin: { x: innerWidth * 0.8, y: innerHeight * 0.6 } }), 800);
  return overlay('win', done => [
    h('div', { class: 'fx-chick hop', 'aria-hidden': 'true' }, '🐥'),
    bouncyTitle('Ju Babe Wins!', 'win'),
    h('div', { class: 'fx-word' }, [...word].map((ch, i) => h('span', { class: 'mini-tile g pop', style: { animationDelay: `${0.8 + i * 0.07}s` } }, ch))),
    h('p', { class: 'fx-sub' }, `Solved in ${guesses} ${guesses === 1 ? 'guess' : 'guesses'}${hintUsed ? ' (with a peek 💡)' : ''}`),
    h('div', { class: 'fx-points' }, `+${points} ${points === 1 ? 'point' : 'points'}`),
    h('button', { class: 'btn primary big', onclick: done, autofocus: true }, 'Yay! 💛'),
  ]);
}

export function showLose({ word }) {
  sfx.lose();
  return overlay('lose', done => [
    h('div', { class: 'fx-cloud', 'aria-hidden': 'true' },
      h('span', { class: 'cloud' }, '☁️'),
      ...Array.from({ length: 6 }, (_, i) => h('span', { class: 'drop', style: { left: `${18 + i * 12}%`, animationDelay: `${i * 0.35}s` } }, '♥'))),
    h('div', { class: 'fx-chick sleepy', 'aria-hidden': 'true' }, '🐥'),
    bouncyTitle('Ju Babe Loses!', 'lose'),
    h('p', { class: 'fx-sub' }, 'The secret word was'),
    h('div', { class: 'fx-word' }, [...word].map((ch, i) => h('span', { class: 'mini-tile reveal flipin', style: { animationDelay: `${0.9 + i * 0.12}s` } }, ch))),
    h('p', { class: 'fx-sub soft' }, 'So close! Cuddle up and get them next time\u00a0🍵'),
    h('button', { class: 'btn primary big', onclick: done, autofocus: true }, 'Aww, okay 🫶'),
  ]);
}

function overlay(kind, build) {
  return new Promise(resolve => {
    const root = h('div', { class: `fx-overlay ${kind}`, role: 'dialog', 'aria-modal': 'true' });
    const done = async () => {
      root.classList.add('closing');
      await sleep(280);
      root.remove();
      resolve();
    };
    root.append(h('div', { class: 'fx-card' }, build(done)));
    document.body.append(root);
    requestAnimationFrame(() => root.classList.add('open'));
  });
}

// Little envelope that flies away when you send a word.
export async function sendAnimation(label) {
  const el = h('div', { class: 'send-fx', 'aria-hidden': 'true' }, h('div', { class: 'env' }, '💌'), h('div', { class: 'send-label' }, label));
  document.body.append(el);
  sfx.send();
  await sleep(reducedMotion() ? 600 : 1500);
  el.remove();
}
