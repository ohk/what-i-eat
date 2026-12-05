-- Travel support: every timestamp stays UTC; records also keep the IANA time
-- zone and city they were logged in, so views can convert to the viewer's
-- zone and still show "12:30 in Tokyo".

ALTER TABLE meal_entries ADD COLUMN tz TEXT;
ALTER TABLE meal_entries ADD COLUMN city TEXT;
ALTER TABLE water_entries ADD COLUMN tz TEXT;
ALTER TABLE water_entries ADD COLUMN city TEXT;
ALTER TABLE daily_checkins ADD COLUMN tz TEXT;
ALTER TABLE daily_checkins ADD COLUMN city TEXT;
ALTER TABLE inbody_results ADD COLUMN tz TEXT;
ALTER TABLE inbody_results ADD COLUMN city TEXT;

-- Where the owner is, over time. The newest row with started_at <= an instant
-- is the place for that instant; records sent without a tz default to it.
CREATE TABLE IF NOT EXISTS locations (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  tz TEXT NOT NULL,
  city TEXT,
  country TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_locations_started_at ON locations (started_at);
