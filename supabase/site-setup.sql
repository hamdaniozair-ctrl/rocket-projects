-- Rocket Projects: site events and messages to the developer.
-- Run this once in Supabase: SQL Editor → New query → paste → Run.
-- Same project as the games' leaderboards; their tables are not touched.
--
-- Visitors' browsers can add rows to both tables but never read them:
-- only you can, from the Supabase dashboard (see supabase/queries.sql).
-- No visitor ID, IP address or cookie is stored.

-- ---------- Events: page opens and game clicks ----------

create table if not exists public.site_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('open', 'click')),
  page text not null check (length(page) <= 60),          -- 'home', 'janggi-5/', …
  target text check (length(target) <= 60),               -- for clicks: the game clicked
  referrer text check (length(referrer) <= 100),          -- the other website a visitor came from, if any
  device text check (device in ('phone', 'tablet', 'desktop')),
  created_at timestamptz not null default now()
);

create index if not exists site_events_created_idx on public.site_events (created_at);

alter table public.site_events enable row level security;

drop policy if exists "Anyone can add an event" on public.site_events;
create policy "Anyone can add an event" on public.site_events
  for insert to anon, authenticated with check (true);

revoke all on public.site_events from anon, authenticated;
grant insert (kind, page, target, referrer, device) on public.site_events to anon, authenticated;

-- ---------- Messages to the developer ----------

create table if not exists public.site_comments (
  id bigint generated always as identity primary key,
  page text not null check (length(page) <= 60),
  message text not null check (length(btrim(message)) between 1 and 100),
  created_at timestamptz not null default now()
);

create index if not exists site_comments_created_idx on public.site_comments (created_at);

alter table public.site_comments enable row level security;

drop policy if exists "Anyone can send a comment" on public.site_comments;
create policy "Anyone can send a comment" on public.site_comments
  for insert to anon, authenticated with check (true);

revoke all on public.site_comments from anon, authenticated;
grant insert (page, message) on public.site_comments to anon, authenticated;
