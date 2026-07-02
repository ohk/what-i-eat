CREATE TABLE IF NOT EXISTS water_entries (
  id TEXT PRIMARY KEY,
  logged_at TEXT NOT NULL,
  amount_ml INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_water_entries_logged_at ON water_entries(logged_at DESC);
