CREATE TABLE IF NOT EXISTS player_action_locks (
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK(action IN ('stake','deposit','withdraw')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 240),
  PRIMARY KEY(user_id,action)
);
CREATE TABLE IF NOT EXISTS player_notices (
  id uuid PRIMARY KEY,
  message text NOT NULL,
  destination text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS player_notice_inbox (
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  notice_id uuid REFERENCES player_notices(id) ON DELETE CASCADE,
  shown_at timestamptz,
  PRIMARY KEY(user_id,notice_id)
);
CREATE INDEX IF NOT EXISTS pending_player_notices ON player_notice_inbox(user_id) WHERE shown_at IS NULL;
