-- Keep every existing rule, feed freshness check, pause and score freeze.
-- Only the custom cashout quote gets the extra minute. New bets still use sports_prices.
DO $$
DECLARE
  definition text := pg_get_viewdef('sports_prices'::regclass, false);
  updated text;
BEGIN
  updated := replace(definition, '>= 5280', '>= 5340');
  IF updated = definition THEN RAISE EXCEPTION 'Unexpected sports_prices cutoff'; END IF;
  EXECUTE 'CREATE OR REPLACE VIEW sports_cashout_prices AS ' || updated;
END $$;
