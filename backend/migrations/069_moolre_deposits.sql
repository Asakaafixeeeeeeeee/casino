ALTER TABLE payment_intents DROP CONSTRAINT payment_intents_gateway;
ALTER TABLE payment_intents ADD CONSTRAINT payment_intents_gateway
  CHECK (gateway IN ('teller','payteller','moolre'));
ALTER TABLE payment_settings ADD COLUMN deposit_provider text
  CHECK (deposit_provider IN ('payteller','moolre'));
