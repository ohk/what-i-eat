-- Daily health metrics pushed from the phone (Apple Health / Health Connect)
-- via POST /api/health/ingest. One value per (metric, date, source); re-sending
-- the same day overwrites it, so senders can safely retry or resend.
CREATE TABLE IF NOT EXISTS health_metrics (
  id TEXT PRIMARY KEY,
  metric TEXT NOT NULL,
  date TEXT NOT NULL,            -- local calendar day, YYYY-MM-DD
  value REAL NOT NULL,
  unit TEXT NOT NULL,            -- canonical unit for the metric
  source TEXT NOT NULL DEFAULT 'api',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (metric, date, source)
);

CREATE INDEX IF NOT EXISTS idx_health_metrics_date ON health_metrics(date, metric);

CREATE TABLE IF NOT EXISTS health_workouts (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,      -- ISO 8601 UTC
  ended_at TEXT,
  type TEXT NOT NULL,
  duration_min REAL,
  energy_kcal REAL,
  distance_km REAL,
  avg_hr_bpm REAL,
  source TEXT NOT NULL DEFAULT 'api',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (started_at, source)
);

CREATE INDEX IF NOT EXISTS idx_health_workouts_started_at ON health_workouts(started_at);

-- Per-week dietitian feedback and cached AI summary for the Week review page.
CREATE TABLE IF NOT EXISTS weekly_reviews (
  week_start TEXT PRIMARY KEY,   -- Monday, YYYY-MM-DD (owner's local calendar)
  dietitian_note TEXT,
  dietitian_note_updated_at TEXT,
  ai_summary TEXT,
  ai_summary_at TEXT
);
