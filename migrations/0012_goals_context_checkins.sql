-- Dietitian goals, per-meal context, daily check-ins and the client's weekly
-- reflection. All additive; existing rows keep working with NULLs.

-- Targets the dietitian sets. `key` is one of the goal definitions in
-- worker/lib/goals.ts; rows only exist for goals that were edited, defaults
-- live in code.
CREATE TABLE IF NOT EXISTS goals (
  key TEXT PRIMARY KEY,
  target REAL NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- Why/how a meal was eaten (asked by the agent at logging time).
ALTER TABLE meal_entries ADD COLUMN hunger_before INTEGER;   -- 1 not hungry … 5 starving
ALTER TABLE meal_entries ADD COLUMN fullness_after INTEGER;  -- 1 still hungry … 5 overfull
ALTER TABLE meal_entries ADD COLUMN location TEXT;           -- home | work | restaurant | takeout | on_the_go | other
ALTER TABLE meal_entries ADD COLUMN mood TEXT;               -- free text, e.g. "stressed"
ALTER TABLE meal_entries ADD COLUMN portion_pct INTEGER;     -- share of the served plate eaten, 0-100
ALTER TABLE meal_entries ADD COLUMN skipped INTEGER NOT NULL DEFAULT 0; -- 1 = intentionally skipped (not "forgot to log")

-- One row per local day; every field optional.
CREATE TABLE IF NOT EXISTS daily_checkins (
  date TEXT PRIMARY KEY,          -- YYYY-MM-DD, owner's local calendar
  energy INTEGER,                 -- 1-5
  mood INTEGER,                   -- 1-5
  stress INTEGER,                 -- 1-5 (5 = very stressed)
  hunger INTEGER,                 -- 1-5 overall hunger through the day
  cravings INTEGER,               -- 1-5
  digestion INTEGER,              -- 1-5 (5 = great)
  sleep_quality INTEGER,          -- 1-5
  alcohol_drinks REAL,
  caffeine_mg REAL,
  supplements TEXT,               -- JSON array of strings
  symptoms TEXT,                  -- JSON array of strings, e.g. ["bloating"]
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

ALTER TABLE weekly_reviews ADD COLUMN client_reflection TEXT;    -- JSON
ALTER TABLE weekly_reviews ADD COLUMN client_reflection_at TEXT;
