// Welcome (start a game), "I'm Martin / I'm Yanni", and setup screens.
import { h, toast, fill } from '../dom.js';
import { api } from '../api.js';
import { app, go, loadIdentity, saveIdentity, refresh, startSync, gameLink } from '../app.js';
import { ping } from '../api.js';
import { PLAYERS, nameOf } from '../config.js';
import { teacup, shareLink, copyText } from '../ui.js';
import { sfx } from '../sound.js';
import { store } from '../store.js';

export function setupNeededView() {
  return {
    el: h('main', { class: 'screen center' },
      teacup('big'),
      h('h1', { class: 'brand' }, 'Secret Word Duel'),
      h('div', { class: 'card' },
        h('p', null, 'The game isn’t connected to its database yet.'),
        h('p', { class: 'muted' }, 'Add the Supabase URL and key as GitHub secrets (see SETUP.md), then re-run the deploy.'))),
  };
}

export function welcomeView() {
  let busy = false;
  const paste = h('input', { class: 'input', placeholder: 'Paste a game link…', autocomplete: 'off', 'aria-label': 'Game link' });
  const start = async () => {
    if (busy) return;
    busy = true; btn.disabled = true; btn.textContent = 'Setting the table…';
    try {
      const id = await api.createGame();
      history.replaceState({ v: 'join', p: {} }, '', `${location.pathname}?g=${id}`);
      loadIdentity(id);
      sfx.pop();
      go('join', { fresh: true }, { replace: true });
    } catch (e) {
      toast(e.message, { kind: 'warn' });
      busy = false; btn.disabled = false; btn.textContent = 'Start our duel';
    }
  };
  const btn = h('button', { class: 'btn primary big', onclick: start }, 'Start our duel');
  const joinPasted = () => {
    const m = /[?&]g=([a-z0-9]+)/i.exec(paste.value) || /^([a-f0-9]{24})$/i.exec(paste.value.trim());
    if (!m) return toast('That doesn’t look like a game link', { kind: 'warn' });
    location.href = `${location.pathname}?g=${m[1]}${/#key=/.test(paste.value) ? paste.value.slice(paste.value.indexOf('#')) : ''}`;
  };
  return {
    el: h('main', { class: 'screen center welcome' },
      teacup('big'),
      h('h1', { class: 'brand' }, 'Secret Word Duel'),
      h('p', { class: 'tagline' }, `A cozy little word game for ${PLAYERS.martin.name} & ${PLAYERS.yanni.name}`),
      h('div', { class: 'card' },
        h('p', null, 'Each turn: solve the word your partner sent, then send one back. Six guesses, a secret hint, and lots of tea.'),
        btn),
      h('details', { class: 'card soft' },
        h('summary', null, 'Already have a game link?'),
        h('div', { class: 'row gap' }, paste, h('button', { class: 'btn', onclick: joinPasted }, 'Open')))),
  };
}

// iPhone home-screen apps have separate storage from Safari, so suggest
// adding to the home screen BEFORE picking a name.
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export function joinView({ fresh } = {}) {
  const el = h('main', { class: 'screen center join' }, teacup('big'), h('p', { class: 'muted' }, 'Checking the guest list…'));
  let lobby = null;

  async function load() {
    try {
      lobby = await api.lobby(app.gameId);
    } catch (e) {
      fill(el, teacup('big'), h('div', { class: 'card' }, h('p', null, e.message), h('button', { class: 'btn primary', onclick: load }, 'Try again')));
      return;
    }
    if (!lobby.exists) {
      fill(el, teacup('big'), h('div', { class: 'card' },
        h('h3', null, 'Hmm, this game doesn’t exist'),
        h('p', { class: 'muted' }, 'The link might be cut off. Ask your partner to send it again.'),
        h('button', { class: 'btn', onclick: () => { store.del('lastGame'); location.href = location.pathname; } }, 'Start a new game instead')));
      return;
    }
    render();
  }

  async function pick(seat) {
    if (lobby[seat]) return askForKey(seat);
    try {
      const token = await api.join(app.gameId, seat);
      saveIdentity(seat, token);
      sfx.ding();
      await enterGame();
    } catch (e) {
      toast(e.message, { kind: 'warn' });
      load();
    }
  }

  function askForKey(seat) {
    const input = h('input', { class: 'input', placeholder: 'Paste your device key', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const box = h('div', { class: 'card soft keybox' },
      h('p', null, `${nameOf(seat)} already joined on another device.`),
      h('p', { class: 'muted small' }, `If that’s you, open Settings ⚙️ on your other device, copy your “device key”, and paste it here.`),
      h('div', { class: 'row gap' }, input, h('button', { class: 'btn primary', onclick: () => tryKey(seat, input.value) }, 'Use')));
    el.querySelector('.keybox')?.remove();
    el.append(box);
    input.focus();
  }

  async function tryKey(seat, raw) {
    const token = (raw || '').trim().replace(/^.*#key=(martin|yanni)\./, '');
    if (token.length < 32) return toast('That key looks too short', { kind: 'warn' });
    try {
      const s = await api.state(app.gameId, token);
      if (s.me !== seat) return toast(`That key belongs to ${nameOf(s.me)}`, { kind: 'warn' });
      saveIdentity(seat, token);
      sfx.ding();
      await enterGame();
    } catch (e) {
      toast(e.code === 'not_authorized' ? 'That key didn’t work' : e.message, { kind: 'warn' });
    }
  }

  function render() {
    const seatBtn = seat => h('button', {
      class: 'seat-btn' + (lobby[seat] ? ' taken' : ''),
      onclick: () => pick(seat),
    }, h('span', { class: 'seat-emoji' }, seat === 'martin' ? '🐻' : '🐥'),
       h('span', { class: 'seat-name' }, `I’m ${nameOf(seat)}`),
       lobby[seat] ? h('small', null, 'joined on another phone') : null);

    fill(el, 
      teacup('big'),
      h('h1', { class: 'brand' }, 'Secret Word Duel'),
      fresh ? h('div', { class: 'card highlight' },
        h('h3', null, 'Your private game is ready ✨'),
        h('p', { class: 'muted small' }, 'Send this link to your partner. Anyone with it can join, so keep it between you two.'),
        h('div', { class: 'linkbox' }, gameLink()),
        h('div', { class: 'row gap' },
          h('button', { class: 'btn', onclick: () => copyText(gameLink(), 'Link copied 💌') }, 'Copy link'),
          h('button', { class: 'btn primary', onclick: () => shareLink(gameLink(), 'Come play Secret Word Duel with me 🐥') }, 'Share'))) : null,
      h('h3', { class: 'who' }, 'Who’s holding this phone?'),
      h('div', { class: 'seats' }, seatBtn('martin'), seatBtn('yanni')),
      h('p', { class: 'muted small center-text' }, 'You only pick once on each phone. The app remembers you after that.'),
      isIOS() && !isStandalone() ? h('div', { class: 'card soft tip' },
        h('p', { class: 'small' }, '📱 Tip for iPhone: tap Share → “Add to Home Screen” first, then open the game from the new icon and pick your name there. (Home Screen apps keep their own memory on iPhone.)')) : null,
    );
  }

  load();
  return { el };
}

export async function enterGame() {
  const s = await refresh({ quiet: false });
  if (!s) return;
  startSync();
  ping('join');   // let the partner's phone know we're here
  go('home', {}, { replace: true });
}
