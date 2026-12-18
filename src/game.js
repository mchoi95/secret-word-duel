// Pure helpers that work out "whose turn is it and what happens next"
// from the server state. No DOM here, so it's easy to test.
import { other } from './config.js';

export function derive(state) {
  const me = state.me;
  const partner = other(me);
  const rounds = state.rounds || [];
  const latest = rounds[rounds.length - 1] || null;

  let phase;
  if (!latest) phase = 'first';                                   // nobody has set a word yet
  else if (latest.status === 'active') phase = latest.setter === me ? 'wait-solve' : 'solve';
  else phase = latest.setter === me ? 'wait-set' : 'set';

  const myTurn = phase === 'first' || phase === 'solve' || phase === 'set';
  const turnOf = phase === 'first' ? null : myTurn ? me : partner;

  // The most recent finished round that I set — "how did my word do?"
  let myLastWord = null;
  for (let i = rounds.length - 1; i >= 0; i--) {
    const r = rounds[i];
    if (r.setter === me && r.status !== 'active') { myLastWord = r; break; }
  }
  const news = myLastWord && !myLastWord.replay_seen ? myLastWord : null;

  // The round I just finished guessing (shown right before I set a word).
  const justFinished = phase === 'set' ? latest : null;

  return { me, partner, phase, myTurn, turnOf, latest, rounds, myLastWord, news, justFinished };
}

export function describeResult(r) {
  const n = r.guesses.length;
  if (r.status === 'won') return `Solved in ${n} · +${r.points} ${r.points === 1 ? 'pt' : 'pts'}`;
  if (r.status === 'lost') return 'Not solved · 0 pts';
  return `In progress · ${n}/6`;
}

export function rowSummary({ r }) {
  const g = [...r].filter(c => c === 'g').length;
  const y = [...r].filter(c => c === 'y').length;
  if (g === r.length) return 'Got it! 🎉';
  const bits = [];
  if (g) bits.push(`${g} in the right spot`);
  if (y) bits.push(`${y} in the word`);
  return bits.length ? bits.join(', ') : 'No matching letters';
}
