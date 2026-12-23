CREATE TABLE IF NOT EXISTS practice_edits (
  n integer PRIMARY KEY CHECK (n BETWEEN 1 AND 200),
  home text NOT NULL, away text NOT NULL, league text NOT NULL,
  starts_at timestamptz NOT NULL, published boolean NOT NULL,
  updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
