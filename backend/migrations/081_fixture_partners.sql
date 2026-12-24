CREATE TABLE fixture_invite (
  id int PRIMARY KEY CHECK(id=1),
  token uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO fixture_invite(id) VALUES(1);
CREATE TABLE fixture_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text UNIQUE NOT NULL,
  pin_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','blocked')),
  session_hash text UNIQUE, expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE fixture_attempts (
  phone text PRIMARY KEY, attempts int NOT NULL, until_at timestamptz NOT NULL
);
CREATE TABLE partner_schedule (
  fixture_id uuid PRIMARY KEY REFERENCES football_fixtures(id) ON DELETE CASCADE,
  partner_id uuid NOT NULL REFERENCES fixture_partners(id),
  review jsonb, approved_by text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_schedule_owner ON partner_schedule(partner_id);
