-- Replays are display content, never football fixtures or market selections.
CREATE TABLE IF NOT EXISTS scripted_replays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL,
  schedule jsonb NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS scripted_replays_kickoff
  ON scripted_replays (starts_at, (schedule->>'home'), (schedule->>'away'));
