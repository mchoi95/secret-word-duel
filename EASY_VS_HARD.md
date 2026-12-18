# Easy vs. hard: a build log

An honest record of what went smoothly, what took several fixes, and what would be hard to
make trustworthy if this were a real product rather than a game for two.

How it was tested: I played Martin and Yanni at the same time in **separate browser sessions**
(separate storage, emulated iPhone 13 and Pixel 7, plus iPhone SE, iPad Mini and a dark-mode/
reduced-motion phone). That covered 5+ full rounds with closing and reopening mid-turn, against
a local stand-in for Supabase (real Postgres 16 + real PostgREST 12, the same API layer Supabase
uses, plus a small hand-written realtime relay). Final run: **database checks pass, 48/48
two-player checks, 15/15 edge-case checks, no unexpected console errors.**

---

## ✅ Built reliably (worked on the first real test)

| Feature | Notes |
|---|---|
| Guess scoring (green/yellow/grey) | Runs in the database. Handles repeated letters correctly (e.g. NANNY vs YANNI → ⬜🟩🟩🟩🟨). My own *hand-written test expectations* were wrong twice; the code was right. |
| Turn logic + server-side enforcement | Server refuses out-of-turn moves. Two people setting the first word at the same instant: exactly one wins, the other is told politely. |
| Hint reveal + scoring | 6→1 points by guess count, −1 for peeking, 0 for a miss, never negative. Totals are recalculated from the rounds every time, so they can't drift. |
| Secret word never reaches the guesser early | Verified by inspecting every network response on the guesser's phone during play. |
| Close/reopen mid-turn | Guesses live on the server; the half-typed guess and the unsent word + hint are saved on the phone. All restored correctly. |
| Offline guess | Friendly "Couldn't send, tap Enter to retry" message, letters kept, recorded exactly once on retry. |
| Lost reply on a guess | Server saved it but the phone never heard back. Retries are safe because each guess says "I think there are N guesses already", so it can't double-count. |
| Reactions, replay, history, stats | Straightforward once the data shape was right. |
| Word ideas (private) | Add / edit / delete / pick while setting. Verified the partner's data never contains them. |
| Moving to a new device | Device key paste works. A rejected or stale key falls back to the name picker. |
| Polling fallback | With live sync deliberately killed, the partner still got the move in ~8s. |
| Sub-path hosting | Works under `/secret-word-duel/` like GitHub Pages serves it. |

## 🔧 Needed fixes (bugs I found by testing and fixed)

1. **"nullnull" text on the home screen.** Empty sections (like "no news") were passed to
   `replaceChildren`, which prints `null` as text. Caught in the very first screenshot. Fixed with a helper that skips empties.
2. **Board tiles sized wrong, and the keyboard was pushed off-screen on small phones.** The tile size
   depends on a CSS variable (`--len`), but setting a CSS variable through `style.foo = …`
   silently does nothing, so every board used a fallback size. It *looked* fine on big phones with
   short words, which is why it survived until the iPhone SE + 7-letter test. Fixed, plus a
   tighter layout for short screens.
3. **Partner's phone didn't notice when you joined.** The "I'm here" ping was sent before the live
   connection had finished opening, so it went nowhere. Pings made too early are now queued and sent once connected.
4. **"Watch the replay" card wouldn't go away** after watching, until the next refresh. Now refreshes right after the replay is marked as seen.
5. **Duplicate "set word" request after a dropped connection.** Chrome quietly *re-sends* a request
   when a connection dies mid-way. The app already recovered (it re-checks the server and sees
   the word was sent), but the server answered the duplicate with an error. Sending the exact same
   word twice is now treated as success.
6. Polish found in screenshots: the CSS teacup was too pale (replaced with the app-icon cup and
   animated steam), the word-box placeholder was cut off, the focus outline was a harsh black ring,
   and the 🍵 at the end of the "Ju Babe Loses!" line wrapped onto its own line.

## ⚠️ What would be hard to make trustworthy in a real product

1. **Identity without accounts.** "Who you are" is a random token in the phone's browser storage.
   That's fine for two people, but fragile:
   - iPhone Safari can **wipe a site's storage after ~7 days of not visiting it** (less of a
     problem once it's on the Home Screen, and you play daily).
   - Home Screen apps on iPhone have **separate storage from Safari**, hence the "add to Home
     Screen first" tip.
   - Anyone who gets your device key *is* you, and if both copies are lost the only fix is a manual
     reset in the database. Real products need accounts, recovery and session revocation.
2. **The public key is public.** Every browser app ships its Supabase key to the browser, so
   security rests entirely on the database functions being written correctly. One mistake in a
   `security definer` function is a hole. A real product needs security review, automated
   tests for every permission rule, and proper per-user rate limiting. (Here, game creation is
   capped at 20/hour globally, which a determined spammer could use to block new games. That's fine for two people, too crude for a product.)
3. **"Your turn" while the app is closed.** Live sync only works while the game is open. A real
   turn-based game needs **push notifications**: a service worker, Web Push (on iPhone only
   for Home Screen apps, iOS 16.4+), and a server-side sender such as a Supabase Edge Function.
   That's the biggest missing piece for "trading moves throughout the day".
4. **I didn't test on real phones or real Supabase.** The tests use emulated phones in
   Chromium and a faithful-but-local Supabase stand-in. Untested: real iPhone Safari/WebKit
   (sound unlocking, the on-screen keyboard resizing the page, blur effects), Supabase's hosted
   Realtime service, and patchy mobile networks. The first real game is the real test. Tell me what feels off.
5. **Live sync is "best effort".** Realtime broadcast messages are fire-and-forget. The polling and
   refresh-on-open backup makes it *eventually* right, not *instantly* right. Fine for a cozy
   game, but anything time-sensitive would need guaranteed delivery.
6. **Growth over time.** Each refresh downloads the whole history. That's tiny for months of play, but after
   a couple of years it should be paginated. Also, free Supabase projects pause after 7 quiet days.
7. **Sound and haptics are platform-dependent.** iPhone mutes web audio in silent mode and doesn't
   support vibration from websites. You can't fully control how it "feels" on every device.
