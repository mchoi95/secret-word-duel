// App core: who am I, current server state, navigation, live sync.
import { api, subscribe, ping, ApiError } from './api.js';
import { derive } from './game.js';
import { store, seatKey } from './store.js';
import { nameOf } from './config.js';
import { toast, fill } from './dom.js';
import { sfx } from './sound.js';

export const app = {
  gameId: null,
  seat: null,
  token: null,
  state: null,
  d: null,            // derived turn info
  view: null,         // { name, el, onState?(), destroy?() }
  online: true,
};

const views = {};
export const registerView = (name, fn) => { views[name] = fn; };

const root = () => document.getElementById('app');

// ---- navigation ---------------------------------------------------------
export function go(name, params = {}, { replace = false } = {}) {
  const st = { v: name, p: params };
  const url = location.pathname + location.search;
  if (replace) history.replaceState(st, '', url); else history.pushState(st, '', url);
  show(name, params);
}

export function back(fallback = 'home') {
  if (history.state && history.length > 1 && history.state.v !== 'home') history.back();
  else go(fallback, {}, { replace: true });
}

window.addEventListener('popstate', e => {
  const st = e.state || { v: 'home', p: {} };
  show(st.v, st.p || {});
});

export function show(name, params = {}) {
  const make = views[name] || views.home;
  try { app.view?.destroy?.(); } catch {}
  const v = make(params) || {};
  v.name = name;
  app.view = v;
  const r = root();
  fill(r, v.el);
  r.dataset.view = name;
  window.scrollTo(0, 0);
}

// ---- identity -------------------------------------------------------------
export function loadIdentity(gameId) {
  app.gameId = gameId;
  const s = store.get(seatKey(gameId));
  app.seat = s?.seat || null;
  app.token = s?.token || null;
  store.set('lastGame', gameId);
}

export function saveIdentity(seat, token) {
  app.seat = seat; app.token = token;
  store.set(seatKey(app.gameId), { seat, token });
}

export function forgetIdentity() {
  store.del(seatKey(app.gameId));
  app.seat = null; app.token = null; app.state = null; app.d = null;
}

// ---- state sync -----------------------------------------------------------
let inflight = null;
let lastFetch = 0;

export async function refresh({ quiet = true } = {}) {
  if (!app.token) return null;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const s = await api.state(app.gameId, app.token);
      lastFetch = Date.now();
      setOnline(true);
      applyState(s);
      return s;
    } catch (e) {
      if (e instanceof ApiError && e.network) {
        setOnline(false);
        if (!quiet) toast(e.message, { kind: 'warn' });
      } else if (e?.code === 'not_authorized' || e?.code === 'game_not_found') {
        handleLostIdentity(e);
      } else if (!quiet) {
        toast(e.message || 'Something went wrong', { kind: 'warn' });
      }
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

let firstState = true;
export function applyState(s) {
  const prev = app.d;
  app.state = s;
  app.d = derive(s);
  updateChrome();
  if (!firstState && prev) announceChanges(prev, app.d);
  firstState = false;
  try { app.view?.onState?.(app.state, app.d, prev); } catch (e) { console.error(e); }
}

function announceChanges(prev, d) {
  const partner = nameOf(d.partner);
  if (d.phase === 'solve' && prev.phase !== 'solve') {
    sfx.ding();
    toast(`💌 ${partner} sent you a new word!`, { ms: 3500 });
  } else if (d.myLastWord && d.myLastWord.id !== prev.myLastWord?.id) {
    const r = d.myLastWord;
    sfx.ding();
    toast(r.status === 'won'
      ? `${partner} solved ${r.word} in ${r.guesses.length}! 🎉`
      : `${r.word} stumped ${partner}! 😈`, { ms: 3500 });
  } else if (d.myLastWord?.reaction && d.myLastWord.reaction !== prev.myLastWord?.reaction) {
    sfx.pop();
    toast(`${partner} reacted: ${d.myLastWord.reaction}`, { ms: 3500 });
  }
}

// Tab title + home-screen badge show whose turn it is.
function updateChrome() {
  const d = app.d;
  if (!d) return;
  document.title = d.myTurn ? `✨ Your turn · Secret Word Duel` : `Secret Word Duel`;
  try {
    if (d.myTurn && d.phase !== 'first') navigator.setAppBadge?.(1)?.catch?.(() => {});
    else navigator.clearAppBadge?.()?.catch?.(() => {});
  } catch {}
}

function setOnline(on) {
  if (app.online === on) return;
  app.online = on;
  document.body.classList.toggle('offline', !on);
}

function handleLostIdentity(e) {
  forgetIdentity();
  toast(e.message, { kind: 'warn', ms: 4000 });
  go('join', {}, { replace: true });
}

// Call after any successful move: tell the partner's phone, refresh ours.
export function moved(kind) {
  ping(kind);
  return refresh();
}

let syncStarted = false;
export function startSync() {
  if (syncStarted) return;
  syncStarted = true;
  subscribe(app.gameId, () => refresh(), status => {
    document.body.dataset.live = status === 'SUBSCRIBED' ? 'on' : 'off';
    if (status === 'SUBSCRIBED') refresh();
  });
  // Backup plan if a live ping is missed: poll gently while the app is open.
  setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastFetch > 15000) refresh();
  }, 5000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  window.addEventListener('focus', () => refresh());
  window.addEventListener('online', () => refresh());
  window.addEventListener('pageshow', e => { if (e.persisted) refresh(); });
}

export const myName = () => nameOf(app.seat);
export const partnerName = () => nameOf(app.d?.partner || (app.seat === 'martin' ? 'yanni' : 'martin'));
export const emojiOf = seat => app.state?.emoji?.[seat] || (seat === 'martin' ? '🐻' : '🐥');

export function gameLink() {
  return `${location.origin}${location.pathname}?g=${app.gameId}`;
}
