-- supabase/migrations/009_season1_reset.sql
-- 2026-12-01: Fresh start — human game scores wiped, Sector War starts as "Season 1" today.
-- KEEPS: accounts (players rows, names, recovery), AI agents / predictions / posts / accuracy,
--        game_ai_pick, game_daily_rival, game_ticker_pool (today's pool!), war map tables, war_kir_daily.
-- Everything deleted is first copied into schema backup_20261201 (restorable).
-- Run ONCE in Supabase SQL Editor. Whole thing is one transaction: any error = nothing changes.

BEGIN;

-- 0) backup
CREATE SCHEMA IF NOT EXISTS backup_20261201;
CREATE TABLE backup_20261201.players            AS SELECT * FROM public.players;
CREATE TABLE backup_20261201.game_pick          AS SELECT * FROM public.game_pick;
CREATE TABLE backup_20261201.game_daily_result  AS SELECT * FROM public.game_daily_result;
CREATE TABLE backup_20261201.game_xp_ledger     AS SELECT * FROM public.game_xp_ledger;
CREATE TABLE backup_20261201.game_prestige      AS SELECT * FROM public.game_prestige;
CREATE TABLE backup_20261201.game_season_award  AS SELECT * FROM public.game_season_award;
CREATE TABLE backup_20261201.game_seasons       AS SELECT * FROM public.game_seasons;
CREATE TABLE backup_20261201.war_control        AS SELECT * FROM public.war_control;
CREATE TABLE backup_20261201.war_power_ledger   AS SELECT * FROM public.war_power_ledger;
-- backup schema is not exposed to the API: no grants to anon/authenticated
REVOKE ALL ON SCHEMA backup_20261201 FROM anon, authenticated;

-- 1) human game history
DELETE FROM public.game_pick;
DELETE FROM public.game_daily_result;
DELETE FROM public.game_xp_ledger;
DELETE FROM public.game_prestige;
DELETE FROM public.game_season_award;

-- 2) war map (territory + power)
DELETE FROM public.war_control;
DELETE FROM public.war_power_ledger;

-- 3) player scores back to zero (accounts stay; everyone re-chooses a side)
UPDATE public.players SET
  xp = 0, level = 1, streak_current = 0, streak_best = 0,
  capital = 100000, last_played_date = NULL,
  faction = NULL, faction_joined_at = NULL;

-- 4) seasons: start over at Season 1 = 2026-12-01 .. 2027-01-31 (2 months, auto-rolls to Season 2)
DELETE FROM public.game_seasons;
INSERT INTO public.game_seasons (season_no, name, start_date, end_date, finalized)
VALUES (1, 'Season 1', '2026-12-01', '2027-01-31', false);

COMMIT;

-- 5) check (expected: players kept, all score tables 0, one season row, pool for today still there)
SELECT 'players (kept)' AS item, count(*) AS n FROM public.players
UNION ALL SELECT 'players with xp>0', count(*) FROM public.players WHERE xp > 0
UNION ALL SELECT 'game_pick', count(*) FROM public.game_pick
UNION ALL SELECT 'game_xp_ledger', count(*) FROM public.game_xp_ledger
UNION ALL SELECT 'war_control', count(*) FROM public.war_control
UNION ALL SELECT 'war_power_ledger', count(*) FROM public.war_power_ledger
UNION ALL SELECT 'game_seasons', count(*) FROM public.game_seasons
UNION ALL SELECT 'backup players', count(*) FROM backup_20261201.players
UNION ALL SELECT 'backup game_pick', count(*) FROM backup_20261201.game_pick
UNION ALL SELECT 'ai picks (kept)', count(*) FROM public.game_ai_pick
UNION ALL SELECT 'pool rows (kept)', count(*) FROM public.game_ticker_pool;
