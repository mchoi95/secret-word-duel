import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const hasConfig = () => Boolean(SUPABASE_URL && SUPABASE_KEY);

let sb = null;
function client() {
  if (!sb) {
    sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: fetchWithTimeout },
    });
  }
  return sb;
}

// Never let a request hang forever on a flaky phone connection.
function fetchWithTimeout(input, init = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  if (init.signal) init.signal.addEventListener('abort', () => ctrl.abort());
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(t));
}

export class ApiError extends Error {
  constructor(code, message, { network = false } = {}) {
    super(message || code);
    this.code = code;
    this.network = network;
  }
}

const FRIENDLY = {
  not_authorized: "This phone isn't recognised for this game anymore.",
  game_not_found: "We couldn't find that game. Double-check the link?",
  seat_taken: 'That name is already taken on another phone.',
  not_your_turn: "It's not your turn for that right now.",
  bad_word: 'Words need 4–7 letters (A–Z only).',
  bad_guess: "That guess doesn't fit the word length.",
  hint_too_long: 'Hints can be up to 120 characters.',
  bad_reaction: 'Reactions can be up to 80 characters.',
  round_not_found: 'That round has gone missing.',
  no_hint: 'There is no hint for this word.',
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Calls one of the swd_* database functions.
// `retry` should only be true for calls that are safe to repeat.
async function call(fn, args, { retry = false } = {}) {
  const attempts = retry ? 3 : 1;
  let last;
  for (let i = 0; i < attempts; i++) {
    if (i) await sleep(500 * 2 ** (i - 1));
    const { data, error, status } = await client().rpc(fn, args);
    if (!error) return data;
    const network = !status || status >= 500;
    const code = network ? 'network' : (error.message || 'unknown').trim();
    last = new ApiError(code, network ? "Couldn't reach the game server. Check your connection?" : (FRIENDLY[code] || error.message), { network });
    if (!network) break;
  }
  throw last;
}

export const api = {
  createGame: () => call('swd_create_game', {}),
  lobby: game => call('swd_lobby', { p_game: game }, { retry: true }),
  join: (game, seat) => call('swd_join', { p_game: game, p_seat: seat }),
  state: (game, token) => call('swd_state', { p_game: game, p_token: token }, { retry: true }),
  setWord: (game, token, word, hint) => call('swd_set_word', { p_game: game, p_token: token, p_word: word, p_hint: hint || null }),
  // Safe to retry: the server ignores a guess if the count doesn't match.
  guess: (game, token, round, guess, expected) =>
    call('swd_guess', { p_game: game, p_token: token, p_round: round, p_guess: guess, p_expected: expected }, { retry: true }),
  revealHint: (game, token, round) => call('swd_reveal_hint', { p_game: game, p_token: token, p_round: round }, { retry: true }),
  react: (game, token, round, text) => call('swd_react', { p_game: game, p_token: token, p_round: round, p_reaction: text }, { retry: true }),
  markReplaySeen: (game, token, round) => call('swd_mark_replay_seen', { p_game: game, p_token: token, p_round: round }, { retry: true }),
  setEmoji: (game, token, emoji) => call('swd_set_emoji', { p_game: game, p_token: token, p_emoji: emoji }, { retry: true }),
  saveIdea: (game, token, id, word, note) => call('swd_save_idea', { p_game: game, p_token: token, p_id: id ?? null, p_word: word, p_note: note || null }),
  deleteIdea: (game, token, id) => call('swd_delete_idea', { p_game: game, p_token: token, p_id: id }, { retry: true }),
};

// ---------------------------------------------------------------------
// Live sync. After any move we send a tiny "something changed" ping on a
// broadcast channel; the partner's phone then re-fetches its own view.
// The ping carries no game data. Polling + refresh-on-focus back this up,
// so a missed ping only delays things by a few seconds.
// ---------------------------------------------------------------------
let channel = null;
let channelReady = false;
let pending = null;   // a ping made before the channel finished connecting

async function topicFor(game) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('swd:' + game));
    return 'swd-' + [...new Uint8Array(buf)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return 'swd-' + game;
  }
}

export async function subscribe(game, onPing, onStatus) {
  unsubscribe();
  const topic = await topicFor(game);
  channel = client().channel(topic, { config: { broadcast: { self: false, ack: false } } });
  channel
    .on('broadcast', { event: 'changed' }, msg => onPing?.(msg.payload || {}))
    .subscribe(status => {
      channelReady = status === 'SUBSCRIBED';
      if (channelReady && pending) { const k = pending; pending = null; ping(k); }
      onStatus?.(status);
    });
}

export function unsubscribe() {
  if (channel) { try { client().removeChannel(channel); } catch {} }
  channel = null;
  channelReady = false;
}

export function ping(kind) {
  if (!channel || !channelReady) { pending = kind; return; }
  try {
    channel.send({ type: 'broadcast', event: 'changed', payload: { kind, at: Date.now() } });
  } catch {}
}

export const realtimeConnected = () => channelReady;
