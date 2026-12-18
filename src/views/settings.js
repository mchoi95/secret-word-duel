// Settings: avatar, sound, invite link, moving to another device.
import { h, toast, confirmSheet, fill } from '../dom.js';
import { api } from '../api.js';
import { app, go, myName, partnerName, gameLink, moved, forgetIdentity, emojiOf } from '../app.js';
import { AVATARS } from '../config.js';
import { topBar, copyText, shareLink } from '../ui.js';
import { soundOn, setSound, sfx } from '../sound.js';

export function settingsView() {
  const el = h('main', { class: 'screen settings' });
  let showKey = false;

  function render() {
    const mine = emojiOf(app.seat);
    fill(el, 
      topBar('Settings'),
      h('section', { class: 'card' },
        h('h3', null, `You’re playing as ${myName()} ${mine}`),
        h('p', { class: 'muted small' }, 'Pick your little avatar:'),
        h('div', { class: 'avatar-grid' }, AVATARS.map(a => h('button', {
          class: 'avatar-btn' + (a === mine ? ' on' : ''), 'aria-label': `Avatar ${a}`,
          onclick: async () => {
            try { await api.setEmoji(app.gameId, app.token, a); app.state.emoji[app.seat] = a; sfx.pop(); render(); moved('emoji'); }
            catch (e) { toast(e.message, { kind: 'warn' }); }
          },
        }, a)))),
      h('section', { class: 'card' },
        h('label', { class: 'toggle' },
          h('span', null, '🔔 Sounds'),
          h('input', { type: 'checkbox', checked: soundOn(), onchange: e => { setSound(e.target.checked); if (e.target.checked) sfx.ding(); } }))),
      h('section', { class: 'card' },
        h('h3', null, 'Invite link'),
        h('p', { class: 'muted small' }, `For ${partnerName()}'s phone. Anyone with this link can join, so only send it to them.`),
        h('div', { class: 'linkbox' }, gameLink()),
        h('div', { class: 'row gap' },
          h('button', { class: 'btn', onclick: () => copyText(gameLink(), 'Link copied 💌') }, 'Copy'),
          h('button', { class: 'btn primary', onclick: () => shareLink(gameLink(), 'Come play Secret Word Duel with me 🐥') }, 'Share'))),
      h('section', { class: 'card' },
        h('h3', null, 'Play on another device'),
        h('p', { class: 'muted small' }, `New phone, or added the game to your Home Screen? Open the invite link there, tap “I’m ${myName()}”, and paste this device key. Keep it secret: anyone with it can play as you.`),
        showKey
          ? h('div', null, h('div', { class: 'linkbox mono' }, app.token),
              h('button', { class: 'btn', onclick: () => copyText(app.token, 'Device key copied 🔑') }, 'Copy device key'))
          : h('button', { class: 'btn', onclick: () => { showKey = true; render(); } }, '🔑 Show my device key')),
      h('section', { class: 'card soft' },
        h('button', { class: 'btn ghost danger', onclick: async () => {
          const ok = await confirmSheet({ emoji: '👋', title: 'Forget this phone?', body: 'You’ll need your device key to play as yourself here again. Copy it first!', yes: 'Forget', no: 'Cancel' });
          if (ok) { forgetIdentity(); go('join', {}, { replace: true }); }
        } }, 'Sign this phone out of the game')),
      h('p', { class: 'muted small center-text' }, 'Made with 🍵 for Martin & Yanni'));
  }

  render();
  return { el, onState: render };
}
