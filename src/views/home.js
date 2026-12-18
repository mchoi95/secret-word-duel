// Home: whose turn it is, what to do next, and news about your last word.
import { h, toast, fill } from '../dom.js';
import { app, go, myName, partnerName, gameLink, moved } from '../app.js';
import { api } from '../api.js';
import { scoreBar, teacup, miniTiles, bubble, shareLink, copyText, hiddenTiles } from '../ui.js';
import { REACTIONS } from '../config.js';
import { describeResult } from '../game.js';
import { sfx } from '../sound.js';

export function homeView() {
  const el = h('main', { class: 'screen home' });

  function render() {
    const d = app.d, s = app.state;
    if (!d) return;
    const partner = partnerName();
    fill(el, 
      h('header', { class: 'home-head' },
        h('div', { class: 'brand-row' }, teacup('small'), h('h1', { class: 'brand small' }, 'Secret Word Duel')),
        h('button', { class: 'icon-btn', 'aria-label': 'Settings', onclick: () => go('settings') }, '⚙️')),
      scoreBar(),
      turnBanner(d, partner),
      !s.joined[d.partner] ? inviteCard(partner) : null,
      newsCard(d, partner),
      reactionCard(d, partner),
      h('nav', { class: 'home-nav' },
        h('button', { class: 'nav-btn', onclick: () => go('history') }, h('span', null, '📜'), 'Our history'),
        h('button', { class: 'nav-btn', onclick: () => go('ideas') }, h('span', null, '💡'), 'My word ideas')),
      h('p', { class: 'live-note muted small' }, h('i', { class: 'live-dot' }), ' Moves sync automatically'),
    );
  }

  render();
  return { el, onState: render };
}

function turnBanner(d, partner) {
  const me = myName();
  const r = d.latest;
  const yours = d.myTurn;
  let title, sub, action = null, extra = null;

  switch (d.phase) {
    case 'first':
      title = 'Let’s begin! ✨';
      sub = 'Nobody has set a word yet. Whoever goes first picks the very first secret word.';
      action = h('button', { class: 'btn primary big', onclick: () => go('set') }, `Set the first word for ${partner}`);
      break;
    case 'solve': {
      const n = r.guesses.length;
      title = `Your turn, ${me}!`;
      sub = `${partner} sent you a ${r.len}-letter word${r.has_hint ? ', with a secret hint 💡' : ''}.`;
      extra = h('div', { class: 'banner-tiles' }, hiddenTiles(r.len));
      action = h('button', { class: 'btn primary big', onclick: () => go('solve', { id: r.id }) },
        n ? `Keep guessing (${n}/6)` : 'Start guessing');
      break;
    }
    case 'set':
      title = `Your turn, ${me}!`;
      sub = `Now send ${partner} a new secret word.`;
      action = h('button', { class: 'btn primary big', onclick: () => go('set') }, `Choose a word for ${partner}`);
      break;
    case 'wait-solve': {
      const n = r.guesses.length;
      title = `${partner}’s turn`;
      sub = n ? `${partner} is working on your word… ${n}/6 guesses so far.` : `${partner} hasn’t started on your word yet.`;
      extra = h('div', { class: 'banner-tiles' }, miniTiles(r.word));
      if (n) action = h('button', { class: 'btn ghost', onclick: () => go('replay', { id: r.id }) }, 'Peek at their guesses so far');
      break;
    }
    case 'wait-set':
      title = `${partner}’s turn`;
      sub = `${partner} is picking a secret word for you…`;
      break;
  }

  return h('section', { class: 'turn-banner ' + (yours ? 'mine' : 'theirs'), 'aria-live': 'polite' },
    h('div', { class: 'turn-label' }, yours ? 'YOUR TURN' : 'WAITING'),
    h('h2', null, title),
    h('p', null, sub),
    !yours ? h('div', { class: 'waiting-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')) : null,
    extra,
    action);
}

function inviteCard(partner) {
  return h('section', { class: 'card soft' },
    h('h3', null, `${partner} hasn’t joined yet`),
    h('p', { class: 'muted small' }, 'Send them the private game link:'),
    h('div', { class: 'row gap' },
      h('button', { class: 'btn', onclick: () => copyText(gameLink(), 'Link copied 💌') }, 'Copy link'),
      h('button', { class: 'btn primary', onclick: () => shareLink(gameLink(), 'Come play Secret Word Duel with me 🐥') }, 'Share')));
}

// "How did my word do?" until I've watched the replay.
function newsCard(d, partner) {
  const r = d.news;
  if (!r) return null;
  const won = r.status === 'won';
  return h('section', { class: 'card news ' + (won ? 'won' : 'lost') },
    h('div', { class: 'news-head' },
      h('span', { class: 'news-emoji' }, won ? '🎉' : '😈'),
      h('div', null,
        h('h3', null, won ? `${partner} solved your word!` : `Your word stumped ${partner}!`),
        h('p', { class: 'muted small' }, describeResult(r) + (r.hint_revealed ? ' · peeked at hint' : '')))),
    miniTiles(r.word),
    r.reaction ? bubble(r.reaction, d.partner) : null,
    h('button', { class: 'btn primary', onclick: () => go('replay', { id: r.id }) }, '▶ Watch the replay'));
}

// If I finished a word but didn't send a reaction yet, offer it here too.
function reactionCard(d, partner) {
  const r = d.justFinished;
  if (!r || r.reaction) return null;
  const send = async text => {
    try {
      await api.react(app.gameId, app.token, r.id, text);
      sfx.pop();
      toast(`Sent to ${partner} 💛`);
      moved('react');
    } catch (e) { toast(e.message, { kind: 'warn' }); }
  };
  return h('section', { class: 'card soft' },
    h('p', { class: 'small' }, `Send ${partner} a reaction about `, h('b', null, r.word), '?'),
    h('div', { class: 'emoji-row' }, REACTIONS.slice(0, 6).map(e => h('button', { class: 'emoji-btn', onclick: () => send(e), 'aria-label': `React ${e}` }, e))));
}
