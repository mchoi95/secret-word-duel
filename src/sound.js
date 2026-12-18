// Soft, synthesized sounds (no audio files). Think kalimba + wooden blocks.
import { store } from './store.js';

let ctx = null;
let master = null;
let enabled = store.get('sound', true);

export const soundOn = () => enabled;
export function setSound(on) { enabled = on; store.set('sound', on); if (on) unlock(); }

// Browsers (especially iOS) only allow audio after a user gesture.
export function unlock() {
  if (!enabled) return;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch {}
}
['pointerdown', 'keydown', 'touchend'].forEach(ev => window.addEventListener(ev, unlock, { passive: true }));

function ready() { return enabled && ctx && master && ctx.state === 'running'; }

// A plucked, warm tone.
function pluck(freq, { at = 0, dur = 0.55, vol = 0.25, type = 'sine', bright = 0.35 } = {}) {
  if (!ready()) return;
  const t = ctx.currentTime + at;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(freq * 6, t);
  lp.frequency.exponentialRampToValueAtTime(freq * 1.5, t + dur);
  g.connect(lp).connect(master);
  const o1 = ctx.createOscillator();
  o1.type = type; o1.frequency.value = freq;
  o1.connect(g);
  const o2 = ctx.createOscillator();
  const g2 = ctx.createGain();
  o2.type = 'sine'; o2.frequency.value = freq * 2.01; g2.gain.value = bright;
  o2.connect(g2).connect(g);
  [o1, o2].forEach(o => { o.start(t); o.stop(t + dur + 0.05); });
}

function thump(freq = 160, { at = 0, vol = 0.22, dur = 0.16 } = {}) {
  if (!ready()) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(freq * 1.6, t);
  o.frequency.exponentialRampToValueAtTime(freq, t + 0.05);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function glide(from, to, { at = 0, dur = 0.5, vol = 0.18 } = {}) {
  if (!ready()) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.1);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.15);
}

// C major pentatonic, rising across the row: every guess plays a tiny tune.
const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];

export const sfx = {
  key: () => thump(520, { vol: 0.06, dur: 0.06 }),
  del: () => thump(300, { vol: 0.06, dur: 0.07 }),
  tile(i, color) {
    const f = SCALE[i % SCALE.length];
    if (color === 'g') pluck(f, { vol: 0.24, bright: 0.45 });
    else if (color === 'y') pluck(f * 0.75, { vol: 0.18, bright: 0.2, dur: 0.45 });
    else thump(150 + i * 6, { vol: 0.16 });
  },
  invalid() { thump(200, { vol: 0.14 }); thump(170, { at: 0.09, vol: 0.12 }); },
  win() {
    [0, 2, 4, 5, 6].forEach((n, i) => pluck(SCALE[n] * (n > 4 ? 1 : 1), { at: i * 0.11, vol: 0.22, dur: 0.9 }));
    [2093, 2637, 3136].forEach((f, i) => pluck(f, { at: 0.6 + i * 0.07, vol: 0.06, dur: 0.6, bright: 0 }));
  },
  lose() {
    pluck(392.0, { vol: 0.16, dur: 0.6 });
    pluck(329.63, { at: 0.28, vol: 0.15, dur: 0.6 });
    glide(293.66, 246.94, { at: 0.56, dur: 0.7, vol: 0.14 });
  },
  send() { glide(440, 880, { dur: 0.22, vol: 0.12 }); pluck(1046.5, { at: 0.2, vol: 0.14 }); },
  hint() { [1318.5, 1568, 2093].forEach((f, i) => pluck(f, { at: i * 0.07, vol: 0.08, dur: 0.5, bright: 0 })); },
  ding() { pluck(880, { vol: 0.14, dur: 0.8 }); pluck(1318.5, { at: 0.12, vol: 0.12, dur: 0.9 }); },
  pop: () => pluck(700, { vol: 0.1, dur: 0.2, bright: 0 }),
};
