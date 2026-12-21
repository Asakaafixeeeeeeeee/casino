-- Custom match engine: halves with a half-time break, pause, events, per-leg results, stake/payout caps, team logo URLs.
ALTER TABLE football_fixtures
 ADD COLUMN IF NOT EXISTS half smallint NOT NULL DEFAULT 1 CHECK (half IN (1,2)),
 ADD COLUMN IF NOT EXISTS clock_base integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS clock_at timestamptz,
 ADD COLUMN IF NOT EXISTS extra1 integer NOT NULL DEFAULT 0 CHECK (extra1 BETWEEN 0 AND 30),
 ADD COLUMN IF NOT EXISTS ht_minutes integer NOT NULL DEFAULT 15 CHECK (ht_minutes BETWEEN 0 AND 60),
 ADD COLUMN IF NOT EXISTS ht_until timestamptz,
 ADD COLUMN IF NOT EXISTS ht_home integer,
 ADD COLUMN IF NOT EXISTS ht_away integer,
 ADD COLUMN IF NOT EXISTS max_stake numeric(14,2) CHECK (max_stake > 0),
 ADD COLUMN IF NOT EXISTS max_payout numeric(14,2) CHECK (max_payout > 0);
ALTER TABLE football_markets
 ADD COLUMN IF NOT EXISTS max_stake numeric(14,2) CHECK (max_stake > 0),
 ADD COLUMN IF NOT EXISTS max_payout numeric(14,2) CHECK (max_payout > 0);
ALTER TABLE football_teams ADD COLUMN IF NOT EXISTS logo_url text;
ALTER TABLE sports_legs ADD COLUMN IF NOT EXISTS result text CHECK (result IN ('WIN','LOSS','VOID','HALF_WIN','HALF_LOSS'));

CREATE TABLE IF NOT EXISTS sports_events(
 id bigserial PRIMARY KEY,
 fixture_id uuid NOT NULL REFERENCES football_fixtures(id) ON DELETE CASCADE,
 kind text NOT NULL,
 team text CHECK (team IN ('home','away')),
 player text,
 minute integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sports_events_fixture ON sports_events(fixture_id, id);

-- Live custom matches started under the old clock continue from their kickoff time.
UPDATE football_fixtures SET clock_at = starts_at,
  half = CASE WHEN now() - starts_at >= interval '45 minutes' THEN 2 ELSE 1 END
 WHERE automatic AND status = 'LIVE' AND clock_at IS NULL;

CREATE OR REPLACE FUNCTION sports_seconds(f football_fixtures) RETURNS integer LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN f.automatic THEN
   greatest(0, least(f.clock_base + coalesce(floor(extract(epoch FROM clock_timestamp() - f.clock_at))::int, 0),
     CASE WHEN f.half = 1 THEN (45 + f.extra1) * 60 ELSE (90 + f.extra) * 60 END))
 ELSE f.elapsed END
$$;

CREATE OR REPLACE VIEW sports_prices AS
SELECT m.id,m.fixture_id,m.market_key AS key,m.selection AS name,coalesce(m.manual,m.odds) AS odds,
  m.visible AND coalesce(lr.visible,true) AND coalesce(fr.visible,true) AND coalesce(gr.visible,true) AS visible,
  (m.suspended OR m.locked OR m.result IS NOT NULL OR coalesce(lr.locked,false) OR coalesce(fr.locked,false)
  OR coalesce(gr.locked,false) OR NOT f.published OR NOT l.enabled OR f.status NOT IN ('LIVE','SCHEDULED')
  OR coalesce(f.freeze_until>clock_timestamp(),false)
  OR (f.status='SCHEDULED' AND f.starts_at<=clock_timestamp())
  OR (f.source='provider' AND (f.feed_at IS NULL OR f.feed_at < clock_timestamp()-interval '35 seconds'))
  OR (f.status='LIVE' AND f.automatic AND (f.clock_at IS NULL
      OR (f.half=1 AND sports_seconds(f)>=2640) OR (f.half=2 AND sports_seconds(f)<2760)))
  OR (f.status='LIVE' AND sports_seconds(f)>=5280)
  ) AS locked
FROM football_markets m JOIN football_fixtures f ON f.id=m.fixture_id JOIN football_leagues l ON l.id=f.league_id
LEFT JOIN sports_rules lr ON lr.scope=l.id::text AND lr.market=m.market_key
LEFT JOIN sports_rules fr ON fr.scope=f.id::text AND fr.market=m.market_key
LEFT JOIN sports_rules gr ON gr.scope='global' AND gr.market=m.market_key;
