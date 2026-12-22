CREATE TABLE IF NOT EXISTS sports_bookings (
  code varchar(6) PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{6}$'),
  selections jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
