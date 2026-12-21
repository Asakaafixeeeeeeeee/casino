ALTER TABLE payment_intents
  ADD COLUMN moolre_verify_phone text,
  ADD COLUMN moolre_verify_attempts smallint NOT NULL DEFAULT 0;
