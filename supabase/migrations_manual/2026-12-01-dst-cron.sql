-- DST fix (2026-12-01) — run in Supabase SQL Editor.
-- Functions now compute 09:30/16:00 ET automatically (EDT/EST). Crons must run after the close in BOTH seasons.
--   resolve    : 21:30 UTC weekdays  (EDT close 20:00, EST close 21:00)
--   live-prices: every 2 min, 13:00-21:59 UTC weekdays (covers both sessions)
--   pool       : 10:30 UTC weekdays  (unchanged, pre-market in both seasons)

-- STEP A: confirm job names
select jobid, jobname, schedule, active from cron.job order by jobid;

-- STEP B: reschedule
select cron.alter_job((select jobid from cron.job where jobname = 'game-resolve-daily'), schedule => '30 21 * * 1-5');
select cron.alter_job((select jobid from cron.job where jobname = 'game-live-prices'),   schedule => '*/2 13-21 * * 1-5');

-- STEP C: verify (expected: game-pool-daily 30 10 * * 1-5 / game-resolve-daily 30 21 * * 1-5 / game-live-prices */2 13-21 * * 1-5)
select jobname, schedule, active from cron.job order by jobid;
