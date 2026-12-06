-- 0.26: portion library, packaged foods (barcode), draft meals, medications,
-- webhooks and the dietitian's AI draft note.

-- Personal portion library ("his mantı portion ≈ 350 g"), fed into meal analysis.
-- Suggestions (agent/owner) only count once the dietitian or owner approves them.
CREATE TABLE IF NOT EXISTS food_portions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  aliases TEXT,                 -- JSON array of other names ("manti", "Kayseri mantısı")
  grams REAL NOT NULL,
  kcal REAL,
  protein_g REAL,
  carb_g REAL,
  fat_g REAL,
  fiber_g REAL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'suggested',   -- suggested | approved
  source_meal_id TEXT,
  created_by TEXT,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Packaged products by barcode: Open Food Facts lookups (cached) or label values typed in.
CREATE TABLE IF NOT EXISTS food_products (
  barcode TEXT PRIMARY KEY,
  name TEXT,
  brand TEXT,
  per_100g TEXT NOT NULL,       -- JSON { kcal, protein_g, carb_g, fat_g, fiber_g, sugar_g, sodium_mg }
  serving_g REAL,
  quantity TEXT,
  image_url TEXT,
  source TEXT NOT NULL,         -- openfoodfacts | manual
  fetched_at TEXT NOT NULL,
  updated_by TEXT
);

-- Draft meals: never shown to the dietitian or counted; confirmed into meal_entries or expire after 24 h.
CREATE TABLE IF NOT EXISTS meal_drafts (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,        -- JSON: eaten_at, meal_type, user_notes, context fields, tz, city
  photos TEXT NOT NULL DEFAULT '[]',
  question TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Medication / supplement courses (log only).
CREATE TABLE IF NOT EXISTS medications (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'medication',    -- medication | supplement
  dose TEXT,
  schedule TEXT,
  started_on TEXT NOT NULL,     -- YYYY-MM-DD
  ended_on TEXT,                -- YYYY-MM-DD, null = ongoing
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_medications_started ON medications (started_on);

-- Webhooks: the event feed pushed to a URL, HMAC-signed, at-least-once.
CREATE TABLE IF NOT EXISTS webhooks (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  events TEXT,                  -- JSON array of event types; null = all
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  last_seq INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  last_status INTEGER,
  last_error TEXT,
  last_attempt_at TEXT,
  last_success_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);

-- The dietitian's AI-drafted weekly note (she edits and saves it as dietitian_note).
ALTER TABLE weekly_reviews ADD COLUMN note_draft TEXT;
ALTER TABLE weekly_reviews ADD COLUMN note_draft_at TEXT;

-- Packaged foods on a meal, from barcodes: JSON [{ barcode, name, grams, kcal, protein_g, … }].
ALTER TABLE meal_entries ADD COLUMN label_items TEXT;
