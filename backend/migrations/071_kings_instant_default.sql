-- Keep the regular preference intact when entering or leaving Kings Mode.
ALTER TABLE users ADD COLUMN kings_withdraw_mode text NOT NULL DEFAULT 'instant'
  CHECK (kings_withdraw_mode IN ('instant', 'manual'));
