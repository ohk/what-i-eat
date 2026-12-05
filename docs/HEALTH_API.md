# Health, goals & week review API

Phone health data (Apple Health / Health Connect) and the dietitian's weekly
review are available over the same API your agent already uses.

All requests authenticate with a header — either `X-Access-Key: <key>` or
`Authorization: Bearer <key>`.

| Key | Can do |
| --- | --- |
| `OWNER_ACCESS_KEY` | everything (your agent) |
| `DIETITIAN_ACCESS_KEY` | read everything, write dietitian notes |
| `HEALTH_INGEST_KEY` | **only** `POST /api/health/ingest` — use this one on the phone |

The ingest key is write-only on purpose: it lives inside Shortcuts or an export
app on your phone, so if it ever leaks it can't read or delete your data.

```bash
wrangler secret put HEALTH_INGEST_KEY      # e.g. openssl rand -base64 32
```

## Timezone

Days are bucketed in the owner's local calendar. Set it once:

```jsonc
// wrangler.jsonc
"vars": { "USER_TIMEZONE": "America/Los_Angeles" }
```

Without it the server falls back to the viewer's browser timezone (and UTC for
ingest timestamps without an offset).

## `POST /api/health/ingest`

Idempotent: one value per `(metric, date, source)` and one workout per
`(start, source)`. Re-sending a day overwrites it, so a daily automation can
simply resend "today" and "yesterday" every run.

```json
{
  "source": "iphone",
  "metrics": [
    { "metric": "steps",               "date": "2026-12-05", "value": 8421 },
    { "metric": "active_energy_kcal",  "date": "2026-12-05", "value": 512 },
    { "metric": "resting_energy_kcal", "date": "2026-12-05", "value": 1710 },
    { "metric": "sleep_hours",         "date": "2026-12-05", "value": 7.2 },
    { "metric": "weight_kg",           "date": "2026-12-05", "value": 181.4, "unit": "lb" }
  ],
  "workouts": [
    { "start": "2026-12-05T18:30:00-08:00", "end": "2026-12-05T19:15:00-08:00",
      "type": "Strength training", "energy_kcal": 310, "avg_hr_bpm": 128 }
  ]
}
```

Response: `{ "ok": true, "metrics_upserted": 5, "workouts_upserted": 1, "errors": [] }`.
Invalid records are skipped and listed in `errors` (with their index); valid
ones in the same request are still saved. Max 5000 records per request.

- `date` — `YYYY-MM-DD`, or a timestamp such as `2026-12-05 07:00:00 -0800`
  (Health Auto Export format; the local date part is used).
- `value` — the day's total for sum metrics (steps, energy, distance,
  exercise), or the day's value/average for the others.
- `unit` — optional; converted to the canonical unit when it's a known
  alternative (kJ→kcal, lb→kg, mi→km, min→h, mmol/L→mg/dL…).
- `source` — optional per record; defaults to the top-level `source` or `api`.
  When phone and watch both report steps for a day, the larger value is shown.

### Metrics

`GET /api/health/metrics` returns this list with all accepted aliases.

| metric | unit | common aliases |
| --- | --- | --- |
| `steps` | count | `step_count` |
| `active_energy_kcal` | kcal | `active_energy` |
| `resting_energy_kcal` | kcal | `basal_energy_burned`, `resting_energy` |
| `exercise_minutes` | min | `apple_exercise_time` |
| `distance_km` | km | `walking_running_distance` |
| `sleep_hours` | h | `sleep_analysis`, `sleep` |
| `resting_hr_bpm` | bpm | `resting_heart_rate` |
| `hrv_ms` | ms | `heart_rate_variability` |
| `weight_kg` | kg | `weight_body_mass`, `weight` |
| `body_fat_percent` | % | `body_fat_percentage` |
| `waist_cm` | cm | `waist`, `waist_circumference` (in → cm) |
| `hip_cm` | cm | `hip`, `hip_circumference` |
| `blood_glucose_mg_dl` | mg/dL | `blood_glucose` |

### Reading it back

- `GET /api/health/daily?from=YYYY-MM-DD&to=YYYY-MM-DD` → one object per day
- `GET /api/health/workouts?from=…&to=…`
- `DELETE /api/health/metrics?metric=steps&date=YYYY-MM-DD[&source=…]` (owner)

## iPhone: Shortcuts automation

Shortcuts app → Automation → **Time of Day** (e.g. 23:30, daily, Run
Immediately):

1. **Find Health Samples** — Type *Steps*, Start Date *is today*, Group by
   *Day* → **Calculate Statistics** *Sum*. Repeat for Active Energy, Resting
   Energy, and (start date *is yesterday*) Sleep. Use *Latest* for Weight.
2. **Dictionary** → build the JSON body above with those values and today's
   date (**Format Date** `yyyy-MM-dd`).
3. **Get Contents of URL** — `https://<your-app>/api/health/ingest`, Method
   *POST*, Header `Authorization: Bearer <HEALTH_INGEST_KEY>`, Request Body
   *JSON* → the dictionary.

Apps like *Health Auto Export* can POST on a schedule too; point them at the
same URL with the same header. Its metric names (`step_count`,
`active_energy`, `basal_energy_burned`, `weight_body_mass`…) are accepted as
aliases, but its nested payload shape is not — send records in the
`metrics` array format above.

## Goals (set by the dietitian, read by your agent)

`GET /api/goals` returns every goal with its current target and whether it's
enabled. The dietitian edits them in the web UI (Week review → Goals); the
owner key can also `PUT`. Use them to coach during the day ("60 g protein so
far, 50 to go").

| key | meaning | default |
| --- | --- | --- |
| `protein_g` | daily protein ≥ target | 110 g |
| `kcal_max` | daily calories ≤ target | off (2000) |
| `fiber_g` | daily fiber ≥ target | 25 g |
| `veg_meals` | meals with ≥25 % vegetables per day | 2 |
| `last_meal_by` | last meal before (minutes after midnight; PUT accepts `"20:00"`) | 20:00 |
| `water_ml` | logged water per day | 2000 ml |
| `steps` / `sleep_h` | from health ingest | 8000 / 7 h |
| `meals_logged` | meals logged per day (skipped meals count) | 3 |
| `workouts_week` | workouts per week | 3 |
| `alcohol_week` | drinks per week ≤ target (from check-ins) | off (4) |

```http
PUT /api/goals
{ "goals": [ { "key": "protein_g", "target": 120 }, { "key": "kcal_max", "enabled": true, "target": 2100 } ] }
```

## Meal context (send when logging a meal)

`POST /api/meals` (multipart) and `PATCH /api/meals/:id` (JSON) accept these
optional fields. Ask them in one line after a photo, e.g. *"How hungry were you
before (1-5), how full after, and where did you eat?"*

| field | values |
| --- | --- |
| `hunger_before` | 1 not hungry … 5 starving |
| `fullness_after` | 1 still hungry … 5 overfull |
| `location` | `home`, `work`, `restaurant`, `takeout`, `on_the_go`, `social`, `other` |
| `mood` | free text, e.g. `"stressed"` |
| `portion_pct` | share of the served plate eaten, 0-100 |
| `skipped` | `true` = meal intentionally skipped (send with no photo) — shows as "Skipped" instead of a logging gap |

Meal analysis now also estimates `fiber_g`, `sugar_g`, `sodium_mg` and
`ultra_processed` (re-run analysis on older meals to backfill).

## Daily check-in

```http
PUT /api/checkins/2026-12-05        (owner; only the fields you send change)
{
  "energy": 4, "mood": 4, "stress": 2, "hunger": 3, "cravings": 2,
  "digestion": 4, "sleep_quality": 4,          // all 1-5
  "alcohol_drinks": 1, "caffeine_mg": 190,
  "supplements": ["vitamin d", "creatine"],
  "symptoms": ["bloating"],
  "note": "Long day, snacked at the office."
}
```

`GET /api/checkins?from=…&to=…` reads them back; `DELETE /api/checkins/:date`
removes one. A good routine: the agent asks 3-4 of these each evening.

## Week review (for the dietitian, and readable by your agent)

- `GET /api/reports/week?start=YYYY-MM-DD` — a rolling window: the 7 days from
  `start` (default: 7 days before today) plus today when it follows. Stats use
  the 7 complete days; today shows progress. Returns:
  - `goals[]` — each enabled goal with `met`/`evaluated` days, the window's
    average `value`, and the previous 7 days in `prev`.
  - `days[].goals` — per-day `{ value, met }` (met is `null` for today/no data).
  - `attention[]` — rule-based flags (`severity`, `category`, `title`,
    `detail`, `dates`, `meal_ids`): logging gaps, late meals, missed goals,
    symptoms, alcohol, intake spikes, weight changes.
  - `summary` — averages (kcal, macros, fiber, veg meals, water, steps, sleep,
    last-meal time…), `checkins`, meal `context`, and `goal_score`.
  - `previous` — the previous 7 days' summary for comparisons.
  - `review.dietitian_note` — the dietitian's latest feedback (act on it).
- `PUT /api/reports/week/note` `{ "start", "note" }` — dietitian only.
- `PUT /api/reports/week/reflection` (owner) — the client's own weekly
  reflection on the last 7 days, shown to the dietitian (`start` optional):
  `{ "wins": "…", "struggles": "…", "adherence_self": 4, "focus_next": "…" }`
- `POST /api/reports/week/summary` `{ "start" }` — regenerates the AI summary.
- `GET /api/reports/trends?weeks=8` — aggregates for the last N 7-day windows
  (goal %, intake, protein, fiber, late meals, steps, sleep, weight, check-ins).
