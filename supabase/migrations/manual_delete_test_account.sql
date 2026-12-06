-- Delete ONE test account by exact name (picks, XP, results, war power rows go with it via ON DELETE CASCADE).
-- 1) First run only the SELECT and check it shows exactly 1 row — the test account.
SELECT id, display_name, faction, created_at FROM public.players WHERE display_name = 'zz_test';

-- 2) Then run the DELETE.
-- DELETE FROM public.players WHERE display_name = 'zz_test';
