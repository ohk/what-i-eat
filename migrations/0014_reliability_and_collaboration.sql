-- Analysis reliability, dietitian corrections, goal history, inbox and visits.
-- All additive; existing rows keep working with NULLs / defaults.

-- Why the last analysis attempt failed, how many attempts were made and when.
-- A meal with photos and no ai_analysis is retried by the hourly cron until
-- ai_attempts reaches the retry limit (see worker/lib/analysis-queue.ts).
ALTER TABLE meal_entries ADD COLUMN ai_error TEXT;
ALTER TABLE meal_entries ADD COLUMN ai_error_code TEXT;
ALTER TABLE meal_entries ADD COLUMN ai_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE meal_entries ADD COLUMN ai_last_attempt_at TEXT;

-- Dietitian (or owner) correction of the AI's numbers. JSON:
-- { kcal, protein_g, carb_g, fat_g, fiber_g, note, by, at }. The AI estimate in
-- ai_analysis stays untouched for audit; totals prefer this when present.
ALTER TABLE meal_entries ADD COLUMN nutrition_override TEXT;

-- Which role a push subscription belongs to, so notes/comments notify the
-- other side. Old rows (NULL) only get meal reminders.
ALTER TABLE push_subscriptions ADD COLUMN role TEXT;

-- Every goal change, with who, when and why.
CREATE TABLE IF NOT EXISTS goal_changes (
  id TEXT PRIMARY KEY,
  goal_key TEXT NOT NULL,
  old_target REAL,
  new_target REAL NOT NULL,
  old_enabled INTEGER,
  new_enabled INTEGER NOT NULL,
  reason TEXT,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_goal_changes_at ON goal_changes(changed_at);

-- Last time each role read its inbox (comments, notes, reflections, visits).
CREATE TABLE IF NOT EXISTS inbox_reads (
  role TEXT PRIMARY KEY,
  last_read_at TEXT NOT NULL
);

-- In-person dietitian visits: weigh-in, optional InBody scan, notes, next steps.
CREATE TABLE IF NOT EXISTS visits (
  id TEXT PRIMARY KEY,
  visited_at TEXT NOT NULL,       -- ISO 8601 UTC
  date TEXT NOT NULL,             -- local calendar day of the visit
  weight_kg REAL,
  inbody_result_id TEXT,
  notes TEXT,
  next_steps TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_visits_at ON visits(visited_at);
CREATE INDEX IF NOT EXISTS idx_comments_created ON meal_comments(created_at);
