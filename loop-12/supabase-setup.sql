-- Loop 12 shared leaderboard: one table, one top 10 per level.
-- Run this once in Supabase: SQL Editor → New query → paste → Run.
-- Same project as Cipher 26; that game's "scores" table is not touched.

create table if not exists public.loop_scores (
  id bigint generated always as identity primary key,
  level text not null check (level in ('easy', 'medium', 'hard')),
  name text not null check (name ~ '^[A-Z]{3}$'),
  ms integer not null check (ms between 1000 and 10800000), -- 1 second to 3 hours
  created_at timestamptz not null default now()
);

create index if not exists loop_scores_level_ms_idx on public.loop_scores (level, ms, created_at);

-- Row level security: anyone can read scores and add a score. Nobody can edit or delete through the API.
alter table public.loop_scores enable row level security;

drop policy if exists "Anyone can read loop scores" on public.loop_scores;
create policy "Anyone can read loop scores" on public.loop_scores
  for select to anon, authenticated using (true);

drop policy if exists "Anyone can add a loop score" on public.loop_scores;
create policy "Anyone can add a loop score" on public.loop_scores
  for insert to anon, authenticated with check (true);

-- Only these columns can be written; id and created_at are set by the database.
revoke all on public.loop_scores from anon, authenticated;
grant select on public.loop_scores to anon, authenticated;
grant insert (level, name, ms) on public.loop_scores to anon, authenticated;
