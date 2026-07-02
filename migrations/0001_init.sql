CREATE TABLE IF NOT EXISTS meal_entries (
  id TEXT PRIMARY KEY,
  eaten_at TEXT NOT NULL,
  user_notes TEXT,
  dietitian_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meal_photos (
  id TEXT PRIMARY KEY,
  meal_entry_id TEXT NOT NULL REFERENCES meal_entries(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL,
  photo_taken_at TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_meal_entries_eaten_at ON meal_entries(eaten_at DESC);
