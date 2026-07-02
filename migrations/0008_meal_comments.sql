CREATE TABLE IF NOT EXISTS meal_comments (
  id TEXT PRIMARY KEY,
  meal_entry_id TEXT NOT NULL REFERENCES meal_entries(id) ON DELETE CASCADE,
  author_role TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meal_comments_meal_entry_id ON meal_comments(meal_entry_id, created_at ASC);
