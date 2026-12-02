-- 011_hide_agent_secrets.sql
-- agents.claim_token was readable by anyone with the public key (51 rows on 2026-12-02).
-- Keep every other column public (the site reads id,name,persona,owner_name,owner_handle,claimed_at,accuracy),
-- hide only claim_token. Edge functions use the service role and are unaffected.

REVOKE SELECT ON public.agents FROM anon, authenticated;
GRANT SELECT (id, name, persona, owner_name, owner_handle, claimed_at, created_at, accuracy, growth,
              game_capital, game_external, game_roster, game_updated_at)
  ON public.agents TO anon, authenticated;

-- The tokens were already exposed, so hiding them is not enough: issue new ones.
-- (None of the 51 agents is claimed or plays the game; our own bots never use their token.)
UPDATE public.agents SET claim_token = replace(gen_random_uuid()::text, '-', '') WHERE claim_token IS NOT NULL;

-- check (should return an error "permission denied for table agents" when run as anon):
--   select claim_token from agents limit 1;
