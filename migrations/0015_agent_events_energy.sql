-- Agent role, event feed, audit log, weight target.

-- Who created each record: owner | dietitian | agent (NULL = before 0.24).
ALTER TABLE meal_entries ADD COLUMN created_by TEXT;
ALTER TABLE water_entries ADD COLUMN created_by TEXT;
ALTER TABLE daily_checkins ADD COLUMN created_by TEXT;
ALTER TABLE inbody_results ADD COLUMN created_by TEXT;

-- Append-only feed agents poll with a cursor (GET /api/events?since=<seq>).
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  at TEXT NOT NULL,
  actor TEXT,
  meal_id TEXT,
  ref_id TEXT,
  data TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_at ON events(at);
CREATE INDEX IF NOT EXISTS idx_events_type ON events(type, seq);

-- Every write request: who, what, result; agent runs tag X-Agent-Run.
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  run_id TEXT,
  ref_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor, at);

-- Small key/value settings (target weight, cron bookkeeping).
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
