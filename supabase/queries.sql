-- Rocket Projects: saved queries.
-- In Supabase: SQL Editor → New query → paste ONE block → Run, then save it
-- (the "…" menu next to the query's name) so it's in your list next time.
-- Times are UTC. For UAE time, change 'UTC' to 'Asia/Dubai'.


-- ===================== Janggi 5 =====================

-- 1. Win / loss / draw record by level (results are from the player's side).
select level,
       count(*)                                   as games,
       count(*) filter (where result = 'win')     as player_wins,
       count(*) filter (where result = 'loss')    as computer_wins,
       count(*) filter (where result = 'draw')    as draws,
       round(100.0 * count(*) filter (where result = 'loss') / count(*), 1) as computer_win_pct
from public.janggi_games
group by level
order by level;


-- 2. Same record, split by who moved first.
select level,
       case when player_first then 'player first' else 'computer first' end as first_move,
       count(*)                                   as games,
       count(*) filter (where result = 'win')     as player_wins,
       count(*) filter (where result = 'loss')    as computer_wins,
       count(*) filter (where result = 'draw')    as draws,
       round(100.0 * count(*) filter (where result = 'loss') / count(*), 1) as computer_win_pct
from public.janggi_games
group by level, player_first
order by level, first_move;


-- 3. Record by computer version (app_version changes when the computer players change),
--    to check whether a change made Medium or Hard stronger.
select app_version, level, count(*) as games,
       round(100.0 * count(*) filter (where result = 'loss') / count(*), 1) as computer_win_pct,
       round(100.0 * count(*) filter (where result = 'draw') / count(*), 1) as draw_pct
from public.janggi_games
group by app_version, level
order by app_version desc, level;


-- 4. How games end and how long they take (plies = moves by both sides).
select level, result, reason, count(*) as games,
       round(avg(plies), 1)                        as avg_plies,
       min(plies)                                  as fewest_plies,
       round(avg(player_ms) / 1000.0)              as avg_player_seconds
from public.janggi_games
group by level, result, reason
order by level, result, games desc;


-- 5. The 25 most recent games. Copy a game_id into query 6 to replay it.
select created_at at time zone 'UTC' as finished, level, result, reason,
       case when player_first then 'player' else 'computer' end as first,
       plies, round(player_ms / 1000.0) as player_seconds, game_id
from public.janggi_games
order by created_at desc
limit 25;


-- 6. Replay one game move by move. Paste the game_id from query 5.
select n                                           as ply,
       m->>'by'                                    as side,
       m->>'card'                                  as card,
       coalesce((m->>'from') || '→' || (m->>'to'), 'skipped') as move,
       m->>'capture'                               as captured
from public.janggi_games g,
     jsonb_array_elements(g.record->'moves') with ordinality as t(m, n)
where g.game_id = '00000000-0000-0000-0000-000000000000'   -- ← paste here
order by n;


-- 7. Card orders in that game (both sides, every cycle). Same game_id as query 6.
select n                                           as cycle_no,
       o->>'by'                                    as side,
       (o->>'ply')::int                            as after_ply,  -- moves played before this order (0 = start)
       (select string_agg(c, ' → ' order by i)
          from jsonb_array_elements_text(o->'order') with ordinality as x(c, i)) as card_order
from public.janggi_games g,
     jsonb_array_elements(g.record->'orders') with ordinality as t(o, n)
where g.game_id = '00000000-0000-0000-0000-000000000000'   -- ← paste here
order by n;


-- 8. Players' opening card orders: which first orders beat the computer most.
--    (Only orders used in at least 3 games.)
with openings as (
  select g.level, g.result,
         (select string_agg(c, ' → ' order by i)
            from jsonb_array_elements_text(o->'order') with ordinality as x(c, i)) as opening
  from public.janggi_games g
  cross join lateral (
    select o from jsonb_array_elements(g.record->'orders') with ordinality as t(o, n)
    where o->>'by' = 'player' order by n limit 1
  ) first_order
)
select level, opening, count(*) as games,
       count(*) filter (where result = 'win') as player_wins,
       round(100.0 * count(*) filter (where result = 'win') / count(*), 1) as player_win_pct
from openings
group by level, opening
having count(*) >= 3
order by level, player_win_pct desc, games desc;


-- 9. Games the computer lost on Hard: the ones worth replaying to find weaknesses.
select created_at at time zone 'UTC' as finished, reason, plies,
       case when player_first then 'player' else 'computer' end as first, game_id
from public.janggi_games
where level = 'hard' and result = 'win'
order by created_at desc;


-- 10. Janggi 5 top 10s, as shown on the page.
select level, rank() over (partition by level order by ms, created_at) as rank,
       name, round(ms / 1000.0, 1) as seconds, moves, created_at at time zone 'UTC' as set_at, id
from public.janggi_scores
order by level, ms, created_at;


-- ===================== Site =====================

-- 11. Page opens and game clicks per day, last 30 days.
select (created_at at time zone 'UTC')::date                     as day,
       count(*) filter (where kind = 'open')                     as page_opens,
       count(*) filter (where kind = 'open' and page = 'home')   as home_opens,
       count(*) filter (where kind = 'click')                    as game_clicks
from public.site_events
where created_at > now() - interval '30 days'
group by 1
order by 1 desc;


-- 12. Opens per page, last 30 days (includes people arriving straight at a game).
select page, count(*) as opens
from public.site_events
where kind = 'open' and created_at > now() - interval '30 days'
group by page
order by opens desc;


-- 13. Which games get clicked from the home page, last 30 days.
select target as game, count(*) as clicks
from public.site_events
where kind = 'click' and created_at > now() - interval '30 days'
group by target
order by clicks desc;


-- 14. Where visitors come from, and on what kind of device, last 30 days.
select coalesce(referrer, '(direct / unknown)') as came_from, device, count(*) as opens
from public.site_events
where kind = 'open' and created_at > now() - interval '30 days'
group by 1, 2
order by opens desc;


-- 15. Messages to the developer, newest first.
select created_at at time zone 'UTC' as sent, page, message, id
from public.site_comments
order by created_at desc
limit 100;


-- ===================== Tidying up =====================
-- Run these only when needed. Replace the id with the one from query 10 or 15.

-- 16. Delete a spam message.
-- delete from public.site_comments where id = 0;

-- 17. Delete a bad top-10 score.
-- delete from public.janggi_scores where id = 0;


-- ===================== Flags 15 =====================
-- Needs flags-15/supabase-setup.sql to have been run.

-- 18. Average score per round, by version and flash time. Round 1 should score
--     highest and round 3 lowest. If everyone gets 5/5, the flash is too slow.
select app_version, flash_ms, count(*) as games,
       round(avg(score), 2) as avg_total,
       round(avg((select count(*) from jsonb_array_elements_text(record->'rounds'->0->'picks') as p(code)
                  where (record->'rounds'->0->'targets') ? p.code)), 2) as avg_round1,
       round(avg((select count(*) from jsonb_array_elements_text(record->'rounds'->1->'picks') as p(code)
                  where (record->'rounds'->1->'targets') ? p.code)), 2) as avg_round2,
       round(avg((select count(*) from jsonb_array_elements_text(record->'rounds'->2->'picks') as p(code)
                  where (record->'rounds'->2->'targets') ? p.code)), 2) as avg_round3,
       round(avg(ms) / 1000.0, 1) as avg_answer_secs
from public.flags_games
group by app_version, flash_ms
order by app_version, flash_ms;


-- 19. Decoys that fool people most: wrong picks, and the round they were in.
select r.ord as round, p.code as wrong_pick, count(*) as times_picked
from public.flags_games g,
     jsonb_array_elements(g.record->'rounds') with ordinality as r(round, ord),
     jsonb_array_elements_text(r.round->'picks') as p(code)
where not (r.round->'targets') ? p.code
group by r.ord, p.code
order by times_picked desc
limit 30;


-- 20. Target flags people miss most (shown in the sequence, in the grid, not picked).
select t.code as missed_flag, count(*) as times_missed
from public.flags_games g,
     jsonb_array_elements(g.record->'rounds') as r(round),
     jsonb_array_elements_text(r.round->'targets') as t(code)
where not (r.round->'picks') ? t.code
group by t.code
order by times_missed desc
limit 30;


-- 21. Flags 15 top 10, as shown on the page.
select name, score, round(ms / 1000.0, 1) as answer_secs, created_at at time zone 'UTC' as played, id
from public.flags_scores
order by score desc, ms, created_at
limit 10;


-- 22. Delete a bad Flags 15 top-10 score (id from query 21).
-- delete from public.flags_scores where id = 0;
