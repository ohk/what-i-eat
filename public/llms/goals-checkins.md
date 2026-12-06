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

## Meal plan: `GET /api/plan`, `PUT /api/plan` (dietitian or owner)

Beyond daily numbers, the dietitian can prescribe the day: a template per
meal type, foods to favour and to limit, and a sample day.

```json
PUT /api/plan
{ "templates": [
    { "meal_type": "Breakfast", "title": "Protein breakfast", "min_protein_g": 30, "max_kcal": 550,
      "min_fiber_g": null, "veg_rich": false, "notes": "2 eggs + white cheese + tomato/cucumber" },
    { "meal_type": "Dinner", "max_kcal": 750, "veg_rich": true }
  ],
  "favour": ["lentils", "çoban salad", "yogurt"],
  "limit": ["börek", "simit", "cola"],
  "sample_day": "Breakfast: … · Lunch: … · Dinner: …",
  "reason": "Starting a protein-first breakfast" }
```

The whole plan is replaced. Each template needs at least one target
(`min_protein_g`, `max_kcal`, `min_fiber_g`, `veg_rich`). The agent key can't
change it. Changes go to the other side's inbox and the `plan.changed` event.

The week review's `plan` reports adherence over the 7 finished days:
per template `hit` / `judged` days (all meals of that type that day
together), `no_meal` and `not_analyzed` days, and per day the `misses`
("protein 18 g < 30 g"); plus `favour` / `limit` foods found in meal items,
descriptions and notes (`[{ term, count, meal_ids }]`, accent-insensitive).
A template hit on under 60% of 3+ judged days, and limit-list foods 3+ times,
become `attention[]` flags. Coach toward the template at the meal itself:
"breakfast plan is ≥ 30 g protein — add the eggs?"

## Habit goals (streaks): `GET /api/habits`, `PUT /api/habits`

Habits are yes/no each day with a target number of days out of 7 and a
running streak: "protein at breakfast, 5 of 7 days". The dietitian (or
owner) turns them on; the agent coaches the streak. Six habits exist:

| key | done on a day when | settings |
| --- | --- | --- |
| `protein_breakfast` | breakfast meals add up to ≥ `grams` protein (needs an estimate) | `grams` 5-150 |
| `no_food_after` | no meal or snack after `time` (clock where eaten) | `time` HH:MM |
| `water_before_noon` | ≥ `ml` water logged before 12:00 | `ml` 50-3000 |
| `veg_lunch_dinner` | every lunch and dinner is at least a quarter vegetables | — |
| `no_dessert` | no meal logged as `Dessert` (after `time`, if set) | `time` HH:MM or `null` |
| `daily_checkin` | the daily check-in was filled in | — |

`GET /api/habits?days=28` (7-56) →

```json
{ "habits": [{ "key": "protein_breakfast", "enabled": true, "target_days": 5, "grams": 25 }, …],
  "updated_at": "…", "updated_by": "dietitian",
  "definitions": [{ "key": "…", "description": "…", "defaults": {…} }],
  "last_7_days": [{ "key": "protein_breakfast", "label": "Protein at breakfast ≥ 25 g",
                    "target_days": 5, "hits": 4, "misses": 3, "no_data": 0, "met": false,
                    "days": [{ "date": "2026-11-29", "done": true }, …],
                    "streak": 2, "streak_open_ended": false }] }
```

`done` is `null` for a day that can't be judged (no estimate yet, today
still open). `met` is `null` while the window is in progress and the
target is still reachable. The same `habits` list is in the week review.

`PUT /api/habits` `{ "habits": [{ "key": "no_food_after", "enabled": true, "target_days": 5, "time": "20:30" }], "reason": "…" }`
changes only the habits sent (dietitian or owner; the agent key can't).
The other side is notified and a `habits.changed` event is emitted.

Coach the streak, not the misses: "3 days in a row with protein at
breakfast; one more and you beat last week".

## Medications and supplements: `/api/medications`

Some medicines change appetite and weight (GLP-1s, steroids, some
antidepressants), so the dietitian reads the food log against them.

- `GET /api/medications` → `{ medications: [{ id, name, kind, dose, schedule, started_on, ended_on, notes, created_by, created_at, updated_at }] }`, newest start first.
- `POST /api/medications` (owner or agent):

```json
{ "name": "Mounjaro", "kind": "medication", "dose": "5 mg", "schedule": "weekly",
  "started_on": "2026-09-01", "ended_on": "2026-11-14", "notes": "appetite much lower" }
```

  `kind` is `medication` or `supplement` (default `medication`);
  `ended_on: null` = still taking it. The dietitian is notified.
- `PATCH /api/medications/:id` (e.g. `{ "ended_on": "2026-12-06" }` when
  stopped), `DELETE /api/medications/:id` (owner; not the agent key).

Week review days carry `medications` (names active that day) and the
review lists the courses that overlap it. Log what the owner mentions;
don't advise on medicines.

## Nudge rules: `GET /api/nudges`, `PUT /api/nudges`

Server-side reminders, checked every hour in the owner's zone. Each fires
at most once a day after its time: the owner's devices get a push and a
`nudge.fired` event goes out (so an agent listening on a webhook can follow
up in its own words). **All are off by default.**

| kind | fires when, after `time` | extra |
| --- | --- | --- |
| `no_meal_by` | no meal logged today | — |
| `water_below_by` | water today is under `ml` | `ml` 100-5000 |
| `no_weigh_in` | no weigh-in for `days` days | `days` 1-60 |
| `no_checkin_by` | no check-in today | — |

`GET` → `{ rules: [{ kind, enabled, time, ml?, days?, label }] }`.
`PUT` `{ "rules": [{ "kind": "water_below_by", "enabled": true, "time": "16:00", "ml": 1200 }] }`
changes only the rules sent (owner or dietitian; the agent key can't).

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

### Check-in trends: `GET /api/checkins/trends?days=28`

Each day of the last `days` (14-90, ending yesterday) with the check-in
answers beside phone `sleep_h` and `steps`, `intake_kcal` (+
`intake_complete`), `protein_g` and `late_meals`; plus:

- `patterns`: pairs with ≥ 7 days of data and |r| ≥ 0.3, strongest first, e.g.
  "Days with longer sleep went with lower cravings (r = −0.52, 18 days)". Pairs
  checked: sleep → cravings, hunger, energy, calories; sleep quality →
  cravings; stress → calories, cravings; protein → next-day hunger; late
  meals → next-night sleep quality; alcohol → next-day energy; steps → mood.
- `repeated_symptoms`: symptoms on 3+ days (`name`, `days`, `dates`); a
  symptom on 3+ days in a review window is also an attention flag.

- `medications`: courses overlapping the period (`name`, `kind`, `dose`,
  `started_on`, `ended_on`); each day also lists the ones active then.
  Read appetite and cravings against these dates.

These are hints to ask about, not causes. Mention one at most, as a question.
