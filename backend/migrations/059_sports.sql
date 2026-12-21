ALTER TABLE football_settings DROP CONSTRAINT IF EXISTS football_settings_wagering_enabled_check;
ALTER TABLE football_leagues ADD COLUMN IF NOT EXISTS logo text;
ALTER TABLE football_fixtures
 ADD COLUMN IF NOT EXISTS extra integer NOT NULL DEFAULT 0 CHECK (extra BETWEEN 0 AND 60),
 ADD COLUMN IF NOT EXISTS automatic boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS elapsed integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS freeze_until timestamptz,
 ADD COLUMN IF NOT EXISTS feed_at timestamptz;
ALTER TABLE football_markets DROP CONSTRAINT IF EXISTS football_markets_source_check;
ALTER TABLE football_markets ADD COLUMN IF NOT EXISTS locked boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS visible boolean NOT NULL DEFAULT true,
 ADD COLUMN IF NOT EXISTS manual numeric(10,4) CHECK (manual>1),
 ADD COLUMN IF NOT EXISTS drift numeric(6,3) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS tick_at timestamptz DEFAULT now(),
 ADD COLUMN IF NOT EXISTS result text CHECK(result IN ('WIN','LOSS','VOID','HALF_WIN','HALF_LOSS'));
CREATE UNIQUE INDEX IF NOT EXISTS sports_line ON football_markets(fixture_id,market_key,selection);
CREATE TABLE IF NOT EXISTS sports_rules(
 scope text NOT NULL, market text NOT NULL, visible boolean NOT NULL DEFAULT true,
 locked boolean NOT NULL DEFAULT false, PRIMARY KEY(scope,market)
);
CREATE TABLE IF NOT EXISTS sports_slips(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 request_id uuid NOT NULL, stake numeric(14,2) NOT NULL CHECK(stake>0),
 potential numeric(14,2) NOT NULL, payout numeric(14,2), status text NOT NULL DEFAULT 'OPEN'
 CHECK(status IN ('OPEN','WIN','LOST','VOID','CASHED_OUT')),
 created_at timestamptz NOT NULL DEFAULT now(), settled_at timestamptz, acknowledged timestamptz,
 UNIQUE(user_id,request_id)
);
CREATE INDEX IF NOT EXISTS sports_owner ON sports_slips(user_id,status,created_at);
CREATE TABLE IF NOT EXISTS sports_legs(
 slip uuid REFERENCES sports_slips(id), line uuid REFERENCES football_markets(id),
 odds numeric(10,4) NOT NULL, PRIMARY KEY(slip,line)
);
CREATE INDEX IF NOT EXISTS sports_leg_line ON sports_legs(line);
CREATE OR REPLACE VIEW sports_prices AS
SELECT m.id,m.fixture_id,m.market_key AS key,m.selection AS name,coalesce(m.manual,m.odds) AS odds,
 m.visible AND coalesce(lr.visible,true) AND coalesce(fr.visible,true) AND coalesce(gr.visible,true) AS visible,
 (m.suspended OR m.locked OR m.result IS NOT NULL OR coalesce(lr.locked,false) OR coalesce(fr.locked,false)
 OR coalesce(gr.locked,false) OR NOT f.published OR NOT l.enabled OR f.status NOT IN ('LIVE','SCHEDULED')
 OR coalesce(f.freeze_until>clock_timestamp(),false)
 OR (f.status='SCHEDULED' AND f.starts_at<=clock_timestamp())
 OR (f.source='provider' AND (f.feed_at IS NULL OR f.feed_at < clock_timestamp()-interval '35 seconds'))
 OR (f.status='LIVE' AND (CASE WHEN f.automatic THEN extract(epoch FROM clock_timestamp()-f.starts_at) ELSE f.elapsed END)>=5280)
 ) AS locked
FROM football_markets m JOIN football_fixtures f ON f.id=m.fixture_id JOIN football_leagues l ON l.id=f.league_id
LEFT JOIN sports_rules lr ON lr.scope=l.id::text AND lr.market=m.market_key
LEFT JOIN sports_rules fr ON fr.scope=f.id::text AND fr.market=m.market_key
LEFT JOIN sports_rules gr ON gr.scope='global' AND gr.market=m.market_key;
