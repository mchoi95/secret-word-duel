import '@fontsource/fredoka/500.css';
import '@fontsource/fredoka/600.css';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/700.css';
import './style.css';

import { h, fill } from './dom.js';
import { hasConfig } from './api.js';
import { app, registerView, show, loadIdentity, saveIdentity, refresh, startSync } from './app.js';
import { store } from './store.js';
import { loading } from './ui.js';
import { homeView } from './views/home.js';
import { solveView, setView } from './views/play.js';
import { historyView, replayView } from './views/history.js';
import { ideasView } from './views/ideas.js';
import { settingsView } from './views/settings.js';
import { welcomeView, joinView, setupNeededView } from './views/onboard.js';

registerView('home', homeView);
registerView('solve', solveView);
registerView('set', setView);
registerView('history', historyView);
registerView('replay', replayView);
registerView('ideas', ideasView);
registerView('settings', settingsView);
registerView('welcome', welcomeView);
registerView('join', joinView);
registerView('setup', setupNeededView);

async function boot() {
  const root = document.getElementById('app');
  if (!hasConfig()) return show('setup');

  const params = new URLSearchParams(location.search);
  let gameId = params.get('g') || store.get('lastGame');
  if (!gameId) return show('welcome');
  gameId = gameId.replace(/[^a-z0-9]/gi, '');

  // Keep the game code in the address bar so "Add to Home Screen" remembers it.
  if (params.get('g') !== gameId) history.replaceState(null, '', `${location.pathname}?g=${gameId}`);
  loadIdentity(gameId);

  // A device key link (…#key=martin.abc123) moves you onto this device.
  const m = /#key=(martin|yanni)\.([a-f0-9]{32,})/i.exec(location.hash);
  if (m) {
    saveIdentity(m[1].toLowerCase(), m[2]);
    history.replaceState(null, '', `${location.pathname}?g=${gameId}`);
  }

  if (!app.token) return show('join');

  fill(root, loading());
  const s = await refresh({ quiet: false });
  if (!s) {
    if (!app.token) return; // identity was rejected; join screen is showing
    fill(root, h('main', { class: 'screen center' }, loading('Can’t reach the game right now…'),
      h('button', { class: 'btn primary', onclick: () => location.reload() }, 'Try again')));
    return;
  }
  startSync();
  history.replaceState({ v: 'home', p: {} }, '', location.pathname + location.search);
  show('home');
}

boot();
