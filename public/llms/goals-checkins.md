# Goals and daily check-ins

## Goals

The dietitian sets the targets in the web UI. The agent's job is to coach
toward them during the day.

`GET /api/goals` → `{ "goals": [ … ] }`, one entry per goal:

```json
{
  "key": "protein_g", "label": "Protein", "short": "Protein", "unit": "g",
  "period": "day", "direction": "min", "format": "number",
  "target": 110, "enabled": true,
  "description": "Daily protein from analyzed meals.",
  "min": 20, "max": 400, "default_target": 110, "default_enabled": true,
  "updated_at": "2026-12-01T17:02:11.000Z", "updated_by": "dietitian"
}
```

- `direction`: `min` = reach at least `target`; `max` = stay at or under it.
- `period`: `day` goals are checked each local day; `week` goals over the 7 complete days of the review window.
- `format: "time"`: `target` is minutes after local midnight (1200 = 20:00).
- Ignore goals with `enabled: false`.

| key | meaning | default |
| --- | --- | --- |
| `protein_g` | daily protein ≥ target (from meal analysis) | 110 g |
| `kcal_max` | daily calories ≤ target | off (2000) |
| `fiber_g` | daily fiber ≥ target | 25 g |
| `veg_meals` | meals per day with ≥ 25 % vegetables on the plate | 2 |
| `last_meal_by` | last meal of the day before this time | 20:00 |
| `water_ml` | water per day | 2000 ml |
| `steps` | steps per day (health data) | 8000 |
| `sleep_h` | hours of sleep (health data) | 7 h |
| `meals_logged` | meals logged per day (skipped meals count) | 3 |
| `workouts_week` | workouts per 7 days | 3 |
| `alcohol_week` | drinks per 7 days ≤ target (from check-ins) | off (4) |

Where the owner stands **today** against every goal:
`GET /api/reports/week` → the entry in `days[]` with `is_today: true` →
`goals.<key>.value` (`met` stays `null` until the day is over).

Changing goals: `PUT /api/goals` (owner or dietitian). Only do this when the
owner explicitly asks; the targets normally belong to the dietitian.

```http
PUT /api/goals
{ "goals": [ { "key": "protein_g", "target": 120 },
             { "key": "last_meal_by", "target": "20:30" },
             { "key": "kcal_max", "enabled": true, "target": 2100 } ] }
```

Returns the full goal list.

### Goal history

Every change through `PUT /api/goals` is logged. Send a reason with it:
`{ "goals": [{ "key": "protein_g", "target": 130 }], "reason": "Muscle dropped on the last two scans" }`
(a per-item `reason` also works).

`GET /api/goals/history?key=&limit=` → `{ "changes": [{ "goal_key",
"label", "old_target", "new_target", "old_display": "110 g",
"new_display": "130 g", "old_enabled", "new_enabled", "reason",
"changed_by", "changed_at" }] }`, newest first. When a target moved, tell the
owner what changed and why rather than letting it look like a bug.

## Daily check-in

One record per local day. The dietitian sees these next to the food diary,
and they feed the "How the days felt" panel and attention flags.

`PUT /api/checkins/YYYY-MM-DD` (owner). Only the fields you send change;
send `null` to clear one.

```json
{
  "energy": 4, "mood": 4, "stress": 2, "hunger": 3, "cravings": 2,
  "digestion": 4, "sleep_quality": 4,
  "alcohol_drinks": 1, "caffeine_mg": 190,
  "supplements": ["vitamin d", "creatine"],
  "symptoms": ["bloating"],
  "note": "Long day, snacked at the office."
}
```

| field | values |
| --- | --- |
| `energy`, `mood`, `digestion`, `sleep_quality` | 1 very poor … 5 great |
| `stress`, `hunger`, `cravings` | 1 none … 5 very high |
| `alcohol_drinks` | standard drinks that day |
| `caffeine_mg` | ~95 per coffee, ~60 per espresso, ~45 per black tea |
| `supplements`, `symptoms` | arrays of short strings |
| `note` | free text |
| `tz`, `city` | where the owner is that day; default: their current location |

- `GET /api/checkins?from=YYYY-MM-DD&to=YYYY-MM-DD` → array of check-ins
  (default: last 30 days).
- `DELETE /api/checkins/YYYY-MM-DD` (owner).

Ask 3-4 of these in the evening, in one friendly message, rather than all of
them.
