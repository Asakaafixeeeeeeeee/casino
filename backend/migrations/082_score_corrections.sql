CREATE TABLE IF NOT EXISTS score_corrections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 fixture uuid NOT NULL REFERENCES football_fixtures(id),
 old_home int NOT NULL, old_away int NOT NULL,
 new_home int NOT NULL CHECK(new_home BETWEEN 0 AND 99),
 new_away int NOT NULL CHECK(new_away BETWEEN 0 AND 99),
 reason text NOT NULL, evidence text NOT NULL,
 proposer text NOT NULL, reviewer text, decision_note text,
 state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','APPROVED','REJECTED')),
 created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz,
 CHECK (reviewer IS NULL OR reviewer<>proposer)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_score_review ON score_corrections(fixture) WHERE state='PENDING';
CREATE TABLE IF NOT EXISTS score_correction_tickets (
 correction uuid REFERENCES score_corrections(id), slip uuid REFERENCES sports_slips(id),
 before_state jsonb NOT NULL, after_state jsonb NOT NULL,
 credited numeric(14,2) NOT NULL, paid_total numeric(14,2) NOT NULL, excess numeric(14,2) NOT NULL,
 PRIMARY KEY(correction,slip)
);
CREATE INDEX IF NOT EXISTS score_correction_slip ON score_correction_tickets(slip);
