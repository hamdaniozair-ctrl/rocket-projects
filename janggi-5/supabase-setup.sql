-- Janggi 5: game records (private) and a top 10 per level (public).
-- Run this once in Supabase: SQL Editor → New query → paste → Run.
-- Same project as Cipher 26 and Loop 12; their tables are not touched.

-- ---------- Every finished game ----------
-- One row per finished game vs the computer. Visitors' browsers can add a row
-- but never read one: only you can, from the Supabase dashboard.
-- `record` holds who went first, every card order and every move, for replaying games.

create table if not exists public.janggi_games (
  id bigint generated always as identity primary key,
  game_id uuid not null unique,
  level text not null check (level in ('medium', 'hard')),
  result text not null check (result in ('win', 'loss', 'draw')), -- from the player's side
  reason text not null check (reason in ('king-captured', 'reached-start', 'move-limit')),
  player_first boolean not null,
  plies smallint not null check (plies between 1 and 200),          -- moves by both sides
  player_ms integer not null check (player_ms between 0 and 86400000), -- player's thinking time
  record jsonb not null check (pg_column_size(record) <= 16000),
  app_version text not null check (length(app_version) <= 20),
  created_at timestamptz not null default now()
);

create index if not exists janggi_games_created_idx on public.janggi_games (created_at);

alter table public.janggi_games enable row level security;

drop policy if exists "Anyone can add a janggi game" on public.janggi_games;
create policy "Anyone can add a janggi game" on public.janggi_games
  for insert to anon, authenticated with check (true);

revoke all on public.janggi_games from anon, authenticated;
grant insert (game_id, level, result, reason, player_first, plies, player_ms, record, app_version)
  on public.janggi_games to anon, authenticated;

-- ---------- Top 10 per level ----------
-- Wins only, ranked by the player's own thinking time (the computer's time doesn't count).
-- Anyone can read scores and add one. Nobody can edit or delete through the API.

create table if not exists public.janggi_scores (
  id bigint generated always as identity primary key,
  game_id uuid not null unique,
  level text not null check (level in ('medium', 'hard')),
  name text not null check (name ~ '^[A-Z]{3}$'),
  ms integer not null check (ms between 1000 and 10800000), -- 1 second to 3 hours
  moves smallint not null check (moves between 1 and 100),  -- the player's own moves
  created_at timestamptz not null default now()
);

create index if not exists janggi_scores_level_ms_idx on public.janggi_scores (level, ms, created_at);

alter table public.janggi_scores enable row level security;

drop policy if exists "Anyone can read janggi scores" on public.janggi_scores;
create policy "Anyone can read janggi scores" on public.janggi_scores
  for select to anon, authenticated using (true);

drop policy if exists "Anyone can add a janggi score" on public.janggi_scores;
create policy "Anyone can add a janggi score" on public.janggi_scores
  for insert to anon, authenticated with check (true);

revoke all on public.janggi_scores from anon, authenticated;
grant select (id, level, name, ms, moves, created_at) on public.janggi_scores to anon, authenticated;
grant insert (game_id, level, name, ms, moves) on public.janggi_scores to anon, authenticated;
