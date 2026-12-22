ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS promotions boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_promo_at timestamptz;
CREATE TABLE IF NOT EXISTS push_identity (
  singleton boolean PRIMARY KEY CHECK (singleton),
  public_key text NOT NULL,
  private_key text NOT NULL
);
REVOKE ALL ON push_identity FROM PUBLIC;
