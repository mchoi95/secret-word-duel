# Setting up Secret Word Duel 🍵

About 15 minutes, all in the browser. There are three parts: the database
(Supabase), the website (GitHub Pages), and then joining on your phones.
Do one step at a time. Each step ends with **"You should see…"** so you
know it worked.

---

## Part A: The database (Supabase)

### Step 1: Create a Supabase project
1. Go to **https://supabase.com** and sign in. "Continue with GitHub" is easiest.
2. Click **New project**.
3. Fill in:
   - **Name:** `secret-word-duel`
   - **Database password:** click **Generate a password** and save it in your
     password manager. The game never needs it; it's only for emergencies.
   - **Region:** the one closest to you two.
   - Plan: **Free** is plenty.
4. Click **Create new project** and wait about a minute.

**You should see** the project dashboard with "Project is ready" (or "Healthy").

### Step 2: Create the game's tables
1. In the left sidebar, click **SQL Editor** (the `>_` icon).
2. Click **New query** (or the **+**).
3. Open [`supabase/schema.sql`](supabase/schema.sql) from this repo, copy **all** of it, and paste it in.
4. Click **Run** (bottom right). If Supabase warns about "destructive
   operations", that's just the `revoke` lines that lock things down. Click
   **Run this query**.

**You should see** "Success. No rows returned".

> If you check **Advisors → Security Advisor** later, you may see "RLS enabled, no
> policy" notes for the `swd_` tables. That's intentional: nobody can touch the tables
> directly, and the game goes through its own locked-down functions.

### Step 3: Copy your project URL and public key
1. Click **Project Settings** (gear icon, bottom left), then **API Keys**. Or use the **Connect** button at the top.
2. Copy these two things into a note for a minute:
   - **Project URL**: looks like `https://abcdefghijkl.supabase.co`
     (under **Data API**, or shown in the Connect dialog).
   - **Publishable key**: starts with `sb_publishable_…`.
     If you only see the older keys, use the one labelled **anon / public**.

⚠️ **Never** use the **secret** or **service_role** key anywhere. The game doesn't need it.

**You should see** two values copied: a URL and a key.

---

## Part B: The website (GitHub Pages)

### Step 4: Put the code on GitHub
Create a new **public** repository called `secret-word-duel` on your GitHub
account (`mchoi95`). Free GitHub Pages needs a public repo.
(I can push the code there for you if you'd like. Just say so.)

**You should see** the code files (`index.html`, `src/`, `supabase/`…) on the repo page.

### Step 5: Add the two secrets
1. In the repo, go to **Settings → Secrets and variables → Actions**.
2. Click **New repository secret** and add:
   - Name `SUPABASE_URL`, value: the Project URL from Step 3
   - Name `SUPABASE_ANON_KEY`, value: the publishable (or anon) key from Step 3

**You should see** both names listed under "Repository secrets". The values stay hidden.

### Step 6: Turn on GitHub Pages
1. In the repo, go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
   (Your advent calendar used "Deploy from a branch". This one needs a
   build step, so it's different.)

**You should see** "GitHub Actions" selected. No need to pick a branch.

### Step 7: Deploy
1. Go to the repo's **Actions** tab.
2. Click **Deploy to GitHub Pages** on the left, then **Run workflow → Run workflow**.
   (It also runs by itself on every push.)
3. Wait about 1 minute for a green ✓.

**You should see** a green ✓. Your game lives at
**https://mchoi95.github.io/secret-word-duel/**

> A red ✗ that says "Add SUPABASE_URL and SUPABASE_ANON_KEY…" means a secret
> name is misspelled in Step 5.

---

## Part C: Start playing

### Step 8: Martin starts the game
1. On your phone, open **https://mchoi95.github.io/secret-word-duel/**
2. Tap **Start our duel**. You'll get a private game link. Tap **Share** and send it to Yanni.
3. **iPhone:** before you pick your name, tap Share → **Add to Home Screen**, open the
   game from the new icon, and pick **I'm Martin** *there*. Home Screen apps on
   iPhone have their own separate memory from Safari.
   **Android:** just tap **I'm Martin** (you can "Add to Home screen" any time).

**You should see** "Let's begin! ✨" with your score pill at 0.

### Step 9: Yanni joins
1. Yanni opens the link you sent.
2. **iPhone:** Share → **Add to Home Screen** first, open from the icon, then tap **I'm Yanni**.

**You should see** on your phone the "Yanni hasn't joined yet" card disappear within a second.

### Step 10 (recommended): Save your device keys
On each phone, open **⚙️ Settings → Show my device key** and save it in your password manager.
If a phone is ever reset or replaced, open the game link on the new phone, tap your name,
and paste the key to carry on as yourself.

That's it. Whoever's first sets the first word. Have fun! 🐥

---

## Troubleshooting

| What you see | What to do |
|---|---|
| "The game isn't connected to its database yet" | The secrets weren't there when it built. Re-check Step 5, then re-run Step 7. |
| "X already joined on another phone" on your own phone | Paste your device key (Step 10). If nobody has the key, reset that seat in Supabase **SQL Editor**: `update swd_games set yanni_token_hash = null where id = 'GAME-CODE';` (use `martin_token_hash` for Martin; the game code is the part after `?g=` in the link). |
| The little dot next to "Moves sync automatically" is grey | Live updates are off, but the game still checks every ~15 seconds and whenever you open it. In Supabase, open **Realtime → Settings** and, if there is a setting like **"Allow public access"** / "private channels only", make sure public channels are allowed. The game uses public "broadcast" pings that carry no game data. |
| The game is slow to load after a quiet week | Free Supabase projects pause after 7 days of no activity. Open the Supabase dashboard and click **Restore**. |
| No sounds on iPhone | Check the silent switch. iPhones mute web sounds in silent mode. Sounds can also be toggled in ⚙️ Settings. |
