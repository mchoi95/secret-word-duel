#!/usr/bin/env bash
# Runs the whole test suite against a local stand-in for Supabase:
# Postgres (with Supabase-like roles) + PostgREST + a tiny realtime relay.
# Expects Postgres on /tmp:54322 and a postgrest binary on PATH or in $POSTGREST.
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="psql -h /tmp -p 54322 -U postgres -v ON_ERROR_STOP=1 -q"

echo "▶ Resetting the local database and loading supabase/schema.sql from scratch"
$PSQL <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin; create role authenticated nologin;
    create role authenticator login noinherit; grant anon, authenticated to authenticator;
  end if;
end $$;
grant usage on schema public to anon, authenticated, authenticator;
-- Supabase gives the public roles broad default privileges; mimic that so
-- the schema's own lock-down is what's being tested.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
drop table if exists public.swd_ideas, public.swd_rounds, public.swd_games cascade;
drop schema if exists swd_private cascade;
do $$ declare f record; begin
  for f in select oid::regprocedure as sig from pg_proc where proname like 'swd\_%' and pronamespace = 'public'::regnamespace loop
    execute 'drop function ' || f.sig;
  end loop;
end $$;
SQL
$PSQL -f supabase/schema.sql 2>&1 | grep -v NOTICE || true
echo "▶ Database checks"; $PSQL -f tests/db_test.sql

echo "▶ Building the app against the local gateway"
VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=local-test-key npx vite build --logLevel warn

"${POSTGREST:-postgrest}" tests/local-supabase/postgrest.conf > /tmp/swd-postgrest.log 2>&1 & P1=$!
QUIET=1 node tests/local-supabase/gateway.mjs & P2=$!
npx vite preview --port 4173 --strictPort > /tmp/swd-preview.log 2>&1 & P3=$!
trap 'kill $P1 $P2 $P3 2>/dev/null' EXIT
sleep 2
echo "▶ Two-player end-to-end run"; node tests/e2e/duel.mjs
echo "▶ Edge cases"; node tests/e2e/edge.mjs
