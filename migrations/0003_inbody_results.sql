CREATE TABLE IF NOT EXISTS inbody_results (
  id TEXT PRIMARY KEY,
  measured_at TEXT NOT NULL,
  weight_kg REAL NOT NULL,
  skeletal_muscle_mass_kg REAL,
  body_fat_mass_kg REAL,
  body_fat_percent REAL,
  visceral_fat_level REAL,
  inbody_score INTEGER,
  bmi REAL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_inbody_results_measured_at ON inbody_results(measured_at DESC);
