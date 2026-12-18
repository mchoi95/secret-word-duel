// Public settings. The Supabase URL + publishable/anon key are injected at
// build time from GitHub Secrets (or from .env.local when developing) —
// they are never committed to the repo.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const PLAYERS = {
  martin: { name: 'Martin' },
  yanni: { name: 'Yanni' },
};
export const other = seat => (seat === 'martin' ? 'yanni' : 'martin');
export const nameOf = seat => PLAYERS[seat]?.name ?? seat;

export const MAX_GUESSES = 6;
export const MIN_LEN = 4;
export const MAX_LEN = 7;
export const pointsFor = (won, n, hint) => (won ? Math.max(0, 7 - n - (hint ? 1 : 0)) : 0);

export const AVATARS = ['🐻', '🐥', '🐰', '🐱', '🦊', '🐼', '🐨', '🐸', '🦦', '🐧', '🐹', '🦔', '🍵', '🧸', '🌷', '🍓'];
export const REACTIONS = ['❤️', '🥰', '😂', '😭', '🤯', '😤', '🙈', '🐥', '🍵', '👏'];
