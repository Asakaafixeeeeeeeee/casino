ALTER TABLE users ADD COLUMN IF NOT EXISTS deposit_failure_count integer NOT NULL DEFAULT 0;
