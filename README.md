# Secret Word Duel 🍵🐥

A cozy, two-player, turn-based word game for **Martin & Yanni**, played on two phones
throughout the day.

Each turn: **solve** the word your partner sent you (6 guesses, green/yellow/grey tiles),
then **set** a new secret word (4–7 letters, names and made-up words welcome) with an
optional hint. Peeking at the hint costs a point. Solve it and it's **"Ju Babe Wins!"**;
run out of guesses and it's **"Ju Babe Loses!"**. Send a little reaction back, and the
setter can watch a replay of every guess.

👉 **First time? Follow [SETUP.md](SETUP.md)** (step by step, about 15 minutes).

## Features

- Whose turn it is, front and centre the moment the game opens (banner, glowing score pill, tab title, app badge)
- Tile-flip animations with a soft rising note per tile; confetti of hearts & stars on a solve; a gentle raincloud of hearts on a miss
- Scoring: 6 points for a first-guess solve down to 1 for a sixth, −1 for peeking at the hint, 0 for a miss. Running all-time totals for both of you
- Reactions (emoji or one short line) after each round
- Replay of your partner's guesses, letter by letter, including the moment they peeked at the hint
- Scrollable history of every word, guess grid, hint and reaction, with per-player stats
- Private **word ideas** list for each player (add / edit / delete, pick one when setting a word)
- Pick your own avatar emoji; sound toggle; light & cozy-evening dark mode
- Live sync between phones, plus polling and refresh-on-open as a backup
- Close the app mid-turn and come back: guesses, half-typed guesses and unsent words are all kept
- Installable to the Home Screen (PWA manifest + icons)

## How it's built

- **Front end:** plain JavaScript + [Vite](https://vitejs.dev), no framework. Fonts bundled (Fredoka + Nunito), sounds synthesized with Web Audio (no audio files).
- **Back end:** [Supabase](https://supabase.com) Postgres. All game rules live in database functions
  (`supabase/schema.sql`): scoring guesses, whose turn it is, points, and privacy.
- **Hosting:** GitHub Pages, built by GitHub Actions (`.github/workflows/deploy.yml`).

### Keeping keys and secrets safe
- No keys are committed. The Supabase URL and **publishable/anon** key are stored as GitHub
  repository secrets and injected at build time (`.env.local` for local dev is git-ignored).
- To be upfront: a browser app always ships its public key to the browser, so anyone who opens the site
  can find it. That's how Supabase is designed. What keeps the game safe is that the key **can't do
  anything by itself**:
  - The tables have Row Level Security on and **no** policies, and the public role has no table access.
  - The app can only call the `swd_*` functions. Each needs the **game code** (in your private link)
    **and** a **device token** created when you tap "I'm Martin/Yanni" (only its hash is stored).
  - The secret word and unrevealed hint never leave the server until the round is over. Guesses are
    checked server-side. Word ideas are only ever returned to their owner.
  - The **secret/service_role** key is never used anywhere.

## Developing locally

```bash
npm install
cp .env.example .env.local     # fill in your Supabase URL + publishable key
npm run dev                    # http://localhost:5173
```

### Tests
`tests/run-local.sh` runs everything against a local stand-in for Supabase (Postgres 16 with
Supabase-style roles + PostgREST + a tiny realtime relay in `tests/local-supabase/`):

- `tests/db_test.sql`: guess scoring (incl. repeated letters), points, and that tables are locked
- `tests/e2e/duel.mjs`: Martin and Yanni on two emulated phones play 5 rounds, closing and reopening
  mid-turn, peeking at hints, going offline, reacting, replaying, managing ideas, plus privacy checks
  on every network response (48 checks)
- `tests/e2e/edge.mjs`: lost server replies, realtime outage, one player on two devices, both
  players racing to set the first word, back button, tiny screens, dark mode/reduced motion (15 checks)

See [EASY_VS_HARD.md](EASY_VS_HARD.md) for what was straightforward, what needed fixing, and what
would be hard to make trustworthy in a real product.
