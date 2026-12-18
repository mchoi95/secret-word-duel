-- =====================================================================
--  Secret Word Duel — database schema
--  Paste this whole file into Supabase → SQL Editor → "Run".
--  It is safe to run again later (it only creates what's missing and
--  replaces the functions).
--
--  Security model (no accounts):
--   * The tables are locked: Row Level Security is ON with NO policies,
--     and the public "anon" role has no table privileges. Nobody can
--     read or write rows directly with the public key.
--   * The app talks to the database only through the swd_* functions
--     below. Each one needs the game code (from the private link) AND
--     the player's secret device token (created when you tap
--     "I'm Martin" / "I'm Yanni"). Only a hash of the token is stored.
--   * Guesses are checked on the server, so the guesser's phone never
--     receives the secret word or the hidden hint until it's allowed to.
--   * Word ideas are only ever returned to their owner.
-- =====================================================================

create schema if not exists swd_private;
revoke all on schema swd_private from public;

-- ---------------------------------------------------------------------
--  Tables
-- ---------------------------------------------------------------------
create table if not exists public.swd_games (
  id                text primary key,
  created_at        timestamptz not null default now(),
  martin_token_hash text,
  yanni_token_hash  text,
  martin_joined_at  timestamptz,
  yanni_joined_at   timestamptz,
  martin_emoji      text not null default '🐻',
  yanni_emoji       text not null default '🐥'
);

create table if not exists public.swd_rounds (
  id                  bigint generated always as identity primary key,
  game_id             text not null references public.swd_games(id) on delete cascade,
  num                 int  not null,
  setter              text not null check (setter in ('martin','yanni')),
  word                text not null check (word ~ '^[A-Z]{4,7}$'),
  hint                text check (hint is null or char_length(hint) between 1 and 120),
  status              text not null default 'active' check (status in ('active','won','lost')),
  guesses             jsonb not null default '[]'::jsonb,   -- [{ "w": "CHAI", "r": "gyxx", "at": "..." }]
  hint_revealed_at    timestamptz,
  hint_revealed_after int,          -- how many guesses had been made when the hint was opened
  points              int,
  reaction            text check (reaction is null or char_length(reaction) between 1 and 80),
  reaction_at         timestamptz,
  replay_seen_at      timestamptz,
  created_at          timestamptz not null default now(),
  finished_at         timestamptz,
  unique (game_id, num)
);
create index if not exists swd_rounds_game_idx on public.swd_rounds (game_id, num desc);

create table if not exists public.swd_ideas (
  id         bigint generated always as identity primary key,
  game_id    text not null references public.swd_games(id) on delete cascade,
  owner      text not null check (owner in ('martin','yanni')),
  word       text not null check (word ~ '^[A-Z]{4,7}$'),
  note       text check (note is null or char_length(note) <= 120),
  used_at    timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists swd_ideas_owner_idx on public.swd_ideas (game_id, owner);

-- Lock the tables down completely for the public roles.
alter table public.swd_games  enable row level security;
alter table public.swd_rounds enable row level security;
alter table public.swd_ideas  enable row level security;
revoke all on public.swd_games, public.swd_rounds, public.swd_ideas from public, anon, authenticated;

-- ---------------------------------------------------------------------
--  Private helpers (not callable from the app)
-- ---------------------------------------------------------------------
create or replace function swd_private.hash_token(p_token text)
returns text language sql immutable set search_path = pg_catalog as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
$$;

-- Returns 'martin' or 'yanni' for a valid (game, token) pair, otherwise raises.
create or replace function swd_private.seat_for(p_game text, p_token text)
returns text language plpgsql stable set search_path = pg_catalog, public, swd_private as $$
declare
  g public.swd_games;
  h text := swd_private.hash_token(p_token);
begin
  if p_token is null or length(p_token) < 32 then
    raise exception 'not_authorized' using errcode = '28000';
  end if;
  select * into g from public.swd_games where id = p_game;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0002';
  end if;
  if g.martin_token_hash = h then return 'martin'; end if;
  if g.yanni_token_hash  = h then return 'yanni';  end if;
  raise exception 'not_authorized' using errcode = '28000';
end $$;

-- Wordle-style scoring with correct handling of repeated letters.
-- Returns one char per letter: g = right spot, y = in word, x = not in word.
create or replace function swd_private.score_guess(p_secret text, p_guess text)
returns text language plpgsql immutable set search_path = pg_catalog as $$
declare
  n      int := length(p_secret);
  res    text[] := array_fill('x'::text, array[n]);
  counts jsonb := '{}'::jsonb;
  ch     text;
  c      int;
begin
  for i in 1..n loop
    if substr(p_guess, i, 1) = substr(p_secret, i, 1) then
      res[i] := 'g';
    else
      ch := substr(p_secret, i, 1);
      counts := jsonb_set(counts, array[ch], to_jsonb(coalesce((counts->>ch)::int, 0) + 1));
    end if;
  end loop;
  for i in 1..n loop
    if res[i] <> 'g' then
      ch := substr(p_guess, i, 1);
      c := coalesce((counts->>ch)::int, 0);
      if c > 0 then
        res[i] := 'y';
        counts := jsonb_set(counts, array[ch], to_jsonb(c - 1));
      end if;
    end if;
  end loop;
  return array_to_string(res, '');
end $$;

-- Points for a finished round: 6 for a first-guess solve down to 1 for a
-- sixth-guess solve, minus 1 if the hint was opened, never below 0.
create or replace function swd_private.points_for(p_won boolean, p_guesses int, p_hint boolean)
returns int language sql immutable set search_path = pg_catalog as $$
  select case when not p_won then 0
              else greatest(0, (7 - p_guesses) - case when p_hint then 1 else 0 end) end
$$;

-- What a given seat is allowed to see of one round.
create or replace function swd_private.round_view(r public.swd_rounds, p_seat text)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object(
    'id', r.id,
    'num', r.num,
    'setter', r.setter,
    'guesser', case when r.setter = 'martin' then 'yanni' else 'martin' end,
    'len', length(r.word),
    'word', case when r.setter = p_seat or r.status <> 'active' then r.word end,
    'has_hint', r.hint is not null,
    'hint', case when r.setter = p_seat or r.status <> 'active' or r.hint_revealed_at is not null
                 then r.hint end,
    'hint_revealed', r.hint_revealed_at is not null,
    'hint_revealed_after', r.hint_revealed_after,
    'status', r.status,
    'guesses', r.guesses,
    'points', r.points,
    'reaction', r.reaction,
    'reaction_at', r.reaction_at,
    'replay_seen', r.replay_seen_at is not null,
    'created_at', r.created_at,
    'finished_at', r.finished_at
  )
$$;

revoke all on all functions in schema swd_private from public, anon, authenticated;

-- ---------------------------------------------------------------------
--  Public API (called by the app with the public key)
-- ---------------------------------------------------------------------

-- Start a brand-new private game. Returns its code.
create or replace function public.swd_create_game()
returns text language plpgsql security definer set search_path = public, swd_private as $$
declare
  v_id text := substr(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 1, 24);
begin
  -- The public key is visible in the website's code, so don't let anyone
  -- flood the database with games.
  if (select count(*) from swd_games where created_at > now() - interval '1 hour') >= 20 then
    raise exception 'slow_down' using errcode = '54000';
  end if;
  insert into swd_games (id) values (v_id);
  return v_id;
end $$;

-- Who has joined this game yet? (Used by the "I'm Martin / I'm Yanni" screen.)
create or replace function public.swd_lobby(p_game text)
returns jsonb language plpgsql stable security definer set search_path = public, swd_private as $$
declare g swd_games;
begin
  select * into g from swd_games where id = p_game;
  if not found then
    return jsonb_build_object('exists', false);
  end if;
  return jsonb_build_object(
    'exists', true,
    'martin', g.martin_token_hash is not null,
    'yanni',  g.yanni_token_hash  is not null
  );
end $$;

-- Claim a seat on this device. Returns the secret device token (store it!).
create or replace function public.swd_join(p_game text, p_seat text)
returns text language plpgsql security definer set search_path = public, swd_private as $$
declare
  g swd_games;
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if p_seat not in ('martin', 'yanni') then
    raise exception 'bad_seat' using errcode = '22023';
  end if;
  select * into g from swd_games where id = p_game for update;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0002';
  end if;
  if p_seat = 'martin' then
    if g.martin_token_hash is not null then raise exception 'seat_taken' using errcode = '23505'; end if;
    update swd_games set martin_token_hash = hash_token(v_token), martin_joined_at = now() where id = p_game;
  else
    if g.yanni_token_hash is not null then raise exception 'seat_taken' using errcode = '23505'; end if;
    update swd_games set yanni_token_hash = hash_token(v_token), yanni_joined_at = now() where id = p_game;
  end if;
  return v_token;
end $$;

-- Everything this player is allowed to see.
create or replace function public.swd_state(p_game text, p_token text)
returns jsonb language plpgsql stable security definer set search_path = public, swd_private as $$
declare
  v_seat text := seat_for(p_game, p_token);
  g swd_games;
begin
  select * into g from swd_games where id = p_game;
  return jsonb_build_object(
    'me', v_seat,
    'server_time', now(),
    'joined', jsonb_build_object('martin', g.martin_token_hash is not null,
                                 'yanni',  g.yanni_token_hash  is not null),
    'emoji', jsonb_build_object('martin', g.martin_emoji, 'yanni', g.yanni_emoji),
    'scores', jsonb_build_object(
      'martin', coalesce((select sum(points) from swd_rounds where game_id = p_game and setter = 'yanni'), 0),
      'yanni',  coalesce((select sum(points) from swd_rounds where game_id = p_game and setter = 'martin'), 0)),
    'rounds', coalesce((select jsonb_agg(round_view(r, v_seat) order by r.num)
                          from swd_rounds r where r.game_id = p_game), '[]'::jsonb),
    'ideas', coalesce((select jsonb_agg(jsonb_build_object(
                                'id', i.id, 'word', i.word, 'note', i.note,
                                'used_at', i.used_at, 'updated_at', i.updated_at)
                              order by i.used_at nulls first, i.created_at desc)
                         from swd_ideas i where i.game_id = p_game and i.owner = v_seat), '[]'::jsonb)
  );
end $$;

-- Set the next secret word for your partner.
create or replace function public.swd_set_word(p_game text, p_token text, p_word text, p_hint text)
returns jsonb language plpgsql security definer set search_path = public, swd_private as $$
declare
  v_seat text := seat_for(p_game, p_token);
  v_word text := upper(trim(coalesce(p_word, '')));
  v_hint text := nullif(trim(coalesce(p_hint, '')), '');
  last swd_rounds;
  r swd_rounds;
begin
  if v_word !~ '^[A-Z]{4,7}$' then
    raise exception 'bad_word' using errcode = '22023';
  end if;
  if v_hint is not null and char_length(v_hint) > 120 then
    raise exception 'hint_too_long' using errcode = '22023';
  end if;
  -- Serialize turn changes for this game.
  perform 1 from swd_games where id = p_game for update;
  select * into last from swd_rounds where game_id = p_game order by num desc limit 1;
  if found then
    -- The exact same word sent twice (a retried request): treat as success.
    if last.setter = v_seat and last.status = 'active' and last.word = v_word
       and coalesce(last.hint, '') = coalesce(v_hint, '') then
      return round_view(last, v_seat);
    end if;
    if last.status = 'active' or last.setter = v_seat then
      raise exception 'not_your_turn' using errcode = 'P0001';
    end if;
  end if;
  insert into swd_rounds (game_id, num, setter, word, hint)
  values (p_game, coalesce(last.num, 0) + 1, v_seat, v_word, v_hint)
  returning * into r;
  update swd_ideas set used_at = now()
   where game_id = p_game and owner = v_seat and word = v_word and used_at is null;
  return round_view(r, v_seat);
end $$;

-- Make a guess. p_expected is how many guesses this device thinks already
-- exist; it makes retries safe (a repeated request can't double-count).
create or replace function public.swd_guess(p_game text, p_token text, p_round bigint, p_guess text, p_expected int)
returns jsonb language plpgsql security definer set search_path = public, swd_private as $$
declare
  v_seat  text := seat_for(p_game, p_token);
  v_guess text := upper(trim(coalesce(p_guess, '')));
  r swd_rounds;
  v_res text;
  v_n int;
  v_status text;
begin
  select * into r from swd_rounds where id = p_round and game_id = p_game for update;
  if not found then raise exception 'round_not_found' using errcode = 'P0002'; end if;
  if r.setter = v_seat then raise exception 'not_your_turn' using errcode = 'P0001'; end if;
  v_n := jsonb_array_length(r.guesses);
  if r.status <> 'active' or (p_expected is not null and p_expected <> v_n) then
    -- Stale device (e.g. a retry of a guess that already went through):
    -- don't record anything, just hand back the current truth.
    return round_view(r, v_seat) || jsonb_build_object('stale', true);
  end if;
  if v_guess !~ '^[A-Z]+$' or length(v_guess) <> length(r.word) then
    raise exception 'bad_guess' using errcode = '22023';
  end if;
  v_res := score_guess(r.word, v_guess);
  v_n := v_n + 1;
  v_status := case when v_guess = r.word then 'won' when v_n >= 6 then 'lost' else 'active' end;
  update swd_rounds set
    guesses     = guesses || jsonb_build_array(jsonb_build_object('w', v_guess, 'r', v_res, 'at', now())),
    status      = v_status,
    points      = case when v_status = 'active' then null
                       else points_for(v_status = 'won', v_n, hint_revealed_at is not null) end,
    finished_at = case when v_status = 'active' then null else now() end
  where id = r.id
  returning * into r;
  return round_view(r, v_seat);
end $$;

-- Open the hint (costs 1 point if you go on to solve).
create or replace function public.swd_reveal_hint(p_game text, p_token text, p_round bigint)
returns jsonb language plpgsql security definer set search_path = public, swd_private as $$
declare
  v_seat text := seat_for(p_game, p_token);
  r swd_rounds;
begin
  select * into r from swd_rounds where id = p_round and game_id = p_game for update;
  if not found then raise exception 'round_not_found' using errcode = 'P0002'; end if;
  if r.setter = v_seat then raise exception 'not_your_turn' using errcode = 'P0001'; end if;
  if r.hint is null then raise exception 'no_hint' using errcode = 'P0002'; end if;
  if r.status = 'active' and r.hint_revealed_at is null then
    update swd_rounds set hint_revealed_at = now(), hint_revealed_after = jsonb_array_length(guesses)
     where id = r.id returning * into r;
  end if;
  return round_view(r, v_seat);
end $$;

-- Send a reaction (emoji or one short line) back to the setter.
create or replace function public.swd_react(p_game text, p_token text, p_round bigint, p_reaction text)
returns jsonb language plpgsql security definer set search_path = public, swd_private as $$
declare
  v_seat text := seat_for(p_game, p_token);
  v_text text := nullif(trim(regexp_replace(coalesce(p_reaction, ''), '\s+', ' ', 'g')), '');
  r swd_rounds;
begin
  if v_text is null or char_length(v_text) > 80 then
    raise exception 'bad_reaction' using errcode = '22023';
  end if;
  select * into r from swd_rounds where id = p_round and game_id = p_game for update;
  if not found then raise exception 'round_not_found' using errcode = 'P0002'; end if;
  if r.setter = v_seat or r.status = 'active' then raise exception 'not_your_turn' using errcode = 'P0001'; end if;
  update swd_rounds set reaction = v_text, reaction_at = now() where id = r.id returning * into r;
  return round_view(r, v_seat);
end $$;

-- The setter watched the replay (so we stop nudging them about it).
create or replace function public.swd_mark_replay_seen(p_game text, p_token text, p_round bigint)
returns void language plpgsql security definer set search_path = public, swd_private as $$
declare v_seat text := seat_for(p_game, p_token);
begin
  update swd_rounds set replay_seen_at = coalesce(replay_seen_at, now())
   where id = p_round and game_id = p_game and setter = v_seat and status <> 'active';
end $$;

-- Pick your little avatar emoji.
create or replace function public.swd_set_emoji(p_game text, p_token text, p_emoji text)
returns void language plpgsql security definer set search_path = public, swd_private as $$
declare v_seat text := seat_for(p_game, p_token);
begin
  if p_emoji is null or char_length(p_emoji) < 1 or char_length(p_emoji) > 16 then
    raise exception 'bad_emoji' using errcode = '22023';
  end if;
  if v_seat = 'martin' then update swd_games set martin_emoji = p_emoji where id = p_game;
  else update swd_games set yanni_emoji = p_emoji where id = p_game; end if;
end $$;

-- Add (p_id null) or edit one of YOUR word ideas.
create or replace function public.swd_save_idea(p_game text, p_token text, p_id bigint, p_word text, p_note text)
returns jsonb language plpgsql security definer set search_path = public, swd_private as $$
declare
  v_seat text := seat_for(p_game, p_token);
  v_word text := upper(trim(coalesce(p_word, '')));
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  i swd_ideas;
begin
  if v_word !~ '^[A-Z]{4,7}$' then raise exception 'bad_word' using errcode = '22023'; end if;
  if v_note is not null and char_length(v_note) > 120 then raise exception 'hint_too_long' using errcode = '22023'; end if;
  if (select count(*) from swd_ideas where game_id = p_game and owner = v_seat) >= 500 and p_id is null then
    raise exception 'too_many_ideas' using errcode = '54000';
  end if;
  if p_id is null then
    insert into swd_ideas (game_id, owner, word, note) values (p_game, v_seat, v_word, v_note) returning * into i;
  else
    update swd_ideas set word = v_word, note = v_note, updated_at = now(),
                         used_at = case when word = v_word then used_at end
     where id = p_id and game_id = p_game and owner = v_seat returning * into i;
    if not found then raise exception 'idea_not_found' using errcode = 'P0002'; end if;
  end if;
  return jsonb_build_object('id', i.id, 'word', i.word, 'note', i.note, 'used_at', i.used_at, 'updated_at', i.updated_at);
end $$;

create or replace function public.swd_delete_idea(p_game text, p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = public, swd_private as $$
declare v_seat text := seat_for(p_game, p_token);
begin
  delete from swd_ideas where id = p_id and game_id = p_game and owner = v_seat;
end $$;

-- Only the swd_* API functions are callable from the app.
revoke all on function public.swd_create_game() from public;
revoke all on function public.swd_lobby(text) from public;
revoke all on function public.swd_join(text, text) from public;
revoke all on function public.swd_state(text, text) from public;
revoke all on function public.swd_set_word(text, text, text, text) from public;
revoke all on function public.swd_guess(text, text, bigint, text, int) from public;
revoke all on function public.swd_reveal_hint(text, text, bigint) from public;
revoke all on function public.swd_react(text, text, bigint, text) from public;
revoke all on function public.swd_mark_replay_seen(text, text, bigint) from public;
revoke all on function public.swd_set_emoji(text, text, text) from public;
revoke all on function public.swd_save_idea(text, text, bigint, text, text) from public;
revoke all on function public.swd_delete_idea(text, text, bigint) from public;

grant execute on function public.swd_create_game() to anon, authenticated;
grant execute on function public.swd_lobby(text) to anon, authenticated;
grant execute on function public.swd_join(text, text) to anon, authenticated;
grant execute on function public.swd_state(text, text) to anon, authenticated;
grant execute on function public.swd_set_word(text, text, text, text) to anon, authenticated;
grant execute on function public.swd_guess(text, text, bigint, text, int) to anon, authenticated;
grant execute on function public.swd_reveal_hint(text, text, bigint) to anon, authenticated;
grant execute on function public.swd_react(text, text, bigint, text) to anon, authenticated;
grant execute on function public.swd_mark_replay_seen(text, text, bigint) to anon, authenticated;
grant execute on function public.swd_set_emoji(text, text, text) to anon, authenticated;
grant execute on function public.swd_save_idea(text, text, bigint, text, text) to anon, authenticated;
grant execute on function public.swd_delete_idea(text, text, bigint) to anon, authenticated;

-- Ask the API layer to pick up the new functions right away.
notify pgrst, 'reload schema';
