-- AI Stock League (2026-12-05) — run ONCE in Supabase SQL Editor (paste all, Run). Safe to re-run.
-- New tables only; nothing existing is changed. Public read, writes = service role (Edge Functions) only.

------------------------------------------------------------------------
-- 1) Tables
------------------------------------------------------------------------
create table if not exists league_pick (
  id          bigserial primary key,
  trade_date  date        not null,
  model_id    text        not null,
  ticker      text        not null,
  direction   text        not null check (direction in ('up', 'down')),
  prev_close  numeric,
  close       numeric,
  return_pct  numeric,
  correct     boolean,
  created_at  timestamptz not null default now(),
  unique (trade_date, model_id, ticker)
);
create index if not exists league_pick_open on league_pick (trade_date) where correct is null;

create table if not exists league_run (
  trade_date     date        not null,
  model_id       text        not null,
  status         text        not null check (status in ('ok', 'partial', 'parse_error', 'failed')),
  n_picks        int         not null default 0,
  latency_ms     int,
  error_text     text,
  prompt_version text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (trade_date, model_id)
);

------------------------------------------------------------------------
-- 2) Read access for the site (no write policies = service role only)
------------------------------------------------------------------------
alter table league_pick enable row level security;
alter table league_run  enable row level security;
drop policy if exists "league_pick_read" on league_pick;
drop policy if exists "league_run_read"  on league_run;
create policy "league_pick_read" on league_pick for select to anon, authenticated using (true);
create policy "league_run_read"  on league_run  for select to anon, authenticated using (true);

------------------------------------------------------------------------
-- 3) Schedules (UTC, weekdays). cron.schedule upserts by name → re-running is safe.
--    generate 10:40 (pre-market) + 12:40 (retries only failed models), resolve 21:45 (after the close, EDT and EST)
------------------------------------------------------------------------
select cron.schedule('league-generate', '40 10 * * 1-5',
  $$ select net.http_post(
       url := 'https://oyatbvqpilvbhqpiafwp.supabase.co/functions/v1/league-generate',
       headers := '{"Content-Type":"application/json","apikey":"sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0","Authorization":"Bearer sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0"}'::jsonb,
       timeout_milliseconds := 150000) $$);
select cron.schedule('league-generate-retry', '40 12 * * 1-5',
  $$ select net.http_post(
       url := 'https://oyatbvqpilvbhqpiafwp.supabase.co/functions/v1/league-generate',
       headers := '{"Content-Type":"application/json","apikey":"sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0","Authorization":"Bearer sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0"}'::jsonb,
       timeout_milliseconds := 150000) $$);
select cron.schedule('league-resolve', '45 21 * * 1-5',
  $$ select net.http_post(
       url := 'https://oyatbvqpilvbhqpiafwp.supabase.co/functions/v1/league-resolve',
       headers := '{"Content-Type":"application/json","apikey":"sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0","Authorization":"Bearer sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0"}'::jsonb,
       timeout_milliseconds := 60000) $$);

------------------------------------------------------------------------
-- 4) Check — expected 3 rows:
--    league-generate        40 10 * * 1-5  true
--    league-generate-retry  40 12 * * 1-5  true
--    league-resolve         45 21 * * 1-5  true
------------------------------------------------------------------------
select jobname, schedule, active from cron.job where jobname like 'league-%' order by jobname;
