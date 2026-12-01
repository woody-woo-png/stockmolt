-- supabase/migrations/010_signup_guard.sql
-- 2026-12-01: duplicate-account guard (soft) + name cleanup.
-- Stores only a salted SHA-256 hash of the signup IP — never the IP itself. Idempotent. Run in SQL Editor.

ALTER TABLE public.players ADD COLUMN IF NOT EXISTS signup_ip_hash text;
CREATE INDEX IF NOT EXISTS idx_players_signup_ip ON public.players (signup_ip_hash, created_at);

-- rename the one profane name to the auto-name pattern → that player is asked to choose a new name on next visit
UPDATE public.players SET display_name = 'Trader-' || left(device_id, 6)
WHERE lower(display_name) IN ('fuck');

-- check
SELECT 'signup_ip_hash column' AS item, count(*) AS n FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'players' AND column_name = 'signup_ip_hash'
UNION ALL SELECT 'profane names left', count(*) FROM public.players WHERE lower(display_name) IN ('fuck');
