-- Flags 15: game records (private) and a top 10 (public).
-- Run this once in Supabase: SQL Editor → New query → paste → Run.
-- Same project as the other games; their tables are not touched.

-- ---------- Every finished game ----------
-- One row per finished game. Visitors' browsers can add a row but never read one:
-- only you can, from the Supabase dashboard (see ../supabase/queries.sql).
-- `record` holds each round's shown flags, targets, grid and the player's picks,
-- so you can see which flags fool people and tune the timing.

create table if not exists public.flags_games (
  id bigint generated always as identity primary key,
  game_id uuid not null unique,
  score smallint not null check (score between 0 and 15),
  ms integer not null check (ms between 0 and 120000),       -- total answer time, 3 × 30s max
  seed text not null check (length(seed) <= 40),
  flash_ms smallint not null check (flash_ms between 100 and 5000),
  record jsonb not null check (pg_column_size(record) <= 16000),
  app_version text not null check (length(app_version) <= 20),
  created_at timestamptz not null default now()
);

create index if not exists flags_games_created_idx on public.flags_games (created_at);

alter table public.flags_games enable row level security;

drop policy if exists "Anyone can add a flags game" on public.flags_games;
create policy "Anyone can add a flags game" on public.flags_games
  for insert to anon, authenticated with check (true);

revoke all on public.flags_games from anon, authenticated;
grant insert (game_id, score, ms, seed, flash_ms, record, app_version)
  on public.flags_games to anon, authenticated;

-- ---------- Top 10 ----------
-- Most flags found, then fastest total answer time.
-- Anyone can read scores and add one. Nobody can edit or delete through the API.

create table if not exists public.flags_scores (
  id bigint generated always as identity primary key,
  game_id uuid not null unique,
  name text not null check (name ~ '^[A-Z]{3}$'),
  score smallint not null check (score between 1 and 15),
  ms integer not null check (ms between 0 and 120000),
  created_at timestamptz not null default now()
);

create index if not exists flags_scores_rank_idx on public.flags_scores (score desc, ms, created_at);

alter table public.flags_scores enable row level security;

drop policy if exists "Anyone can read flags scores" on public.flags_scores;
create policy "Anyone can read flags scores" on public.flags_scores
  for select to anon, authenticated using (true);

drop policy if exists "Anyone can add a flags score" on public.flags_scores;
create policy "Anyone can add a flags score" on public.flags_scores
  for insert to anon, authenticated with check (true);

revoke all on public.flags_scores from anon, authenticated;
grant select on public.flags_scores to anon, authenticated;
grant insert (game_id, name, score, ms) on public.flags_scores to anon, authenticated;
