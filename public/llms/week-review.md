# Week review and trends

The dietitian's main screen, as JSON. It is also the best single call for an
agent that wants "how is today / this week going": meals grouped by local day,
totals, goal status, health data, check-ins and flags in one response.

## `GET /api/reports/week?start=YYYY-MM-DD`

`start` is any day in the wanted week (default: this week). Weeks run
Monday-Sunday in the view zone: `tz=` or `X-Timezone`, else where the owner
is now (see [time rules](/llms/getting-started.md#conventions)).

Top level:

| field | what it is |
| --- | --- |
| `week_start`, `week_end`, `timezone` | the week and zone used |
| `days[]` | 7 days, Monday first (below) |
| `goals[]` | each enabled goal for the week: `target`, `met` / `evaluated` days, the week's average `value`, `in_progress` (weekly goals not settled yet), and last week's `prev` |
| `attention[]` | rule-based flags for the dietitian (below) |
| `summary` | averages over finished days: `avg_kcal`, `avg_protein_g`, `avg_fiber_g`, `avg_veg_meals`, `avg_water_ml`, `avg_steps`, `avg_sleep_h`, `avg_last_meal`, `late_meals`, `workouts`, `checkins{…}`, `context{…}`, `goal_score{met,evaluated,pct}` and more |
| `previous` | last week's `summary` and `body`, for comparisons |
| `top_items` | most eaten foods `[{ name, count }]` |
| `body` | weight change over the week (`start_kg`, `end_kg`, `delta_kg`), waist, latest InBody |
| `review` | `dietitian_note` (the dietitian's weekly feedback), `ai_summary` (`headline`, `wins`, `concerns`, `suggestions`, `questions_for_client`), `client_reflection` |

Each `days[]` entry:

- `date`, `is_today`, `is_future`
- `cities`: where meals and the check-in were logged that day (travel)
- `meals[]`: `id`, `eaten_at` (UTC), `time` (HH:MM in the view zone), `tz`,
  `city`, `local_time` (HH:MM where eaten), `meal_type`, `skipped`, `late`
  (judged on `local_time`),
  `kcal`, `protein_g`, `carb_g`, `fat_g`, `fiber_g`, `sugar_g`, `sodium_mg`,
  `ultra_processed`, `veg_rich`, `description`, `items`, notes, context fields,
  `comment_count`. Nutrition is `null` until the meal is analyzed
  (`analyzed: false`).
- `totals` (`kcal`, `protein_g`, `carb_g`, `fat_g`, `fiber_g`, `sugar_g`,
  `sodium_mg`), `water_ml`, `veg_meals`, `first_meal` and `last_meal` (clock
  where eaten), `eating_window_h`, `late_meals`
- `health` (steps, sleep, energy… for that day), `workouts[]`, `checkin`
- `goals`: `{ "<goal key>": { "value": 96, "met": false } }`. `met` is
  `null` for today (still in progress) and for days without data.

`attention[]` items:

```json
{ "severity": "medium", "category": "nutrition",
  "title": "Protein under 110 g on 3 of 5 days",
  "detail": "Tue 93 g, Wed 50 g, Fri 107 g",
  "dates": ["2026-12-01", "2026-12-02", "2026-12-04"], "meal_ids": [] }
```

`severity`: `high`, `medium`, `info`. `category`: `logging`, `timing`,
`nutrition`, `hydration`, `activity`, `sleep`, `wellbeing`, `body`.
These are what the dietitian will ask about. An agent can bring them up
gently before the dietitian does.

## Owner's weekly reflection: `PUT /api/reports/week/reflection` (owner)

Shown to the dietitian next to the week. Ask on Sunday evening.

```json
{ "start": "2026-11-30",
  "wins": "Hit protein most days, cooked at home 5 nights",
  "struggles": "Late dinners on work days",
  "adherence_self": 4,
  "focus_next": "Dinner before 20:00 on weekdays" }
```

`adherence_self` is 1-5. All text fields are optional; send `null` to clear.

## Dietitian

- `PUT /api/reports/week/note` `{ "start": "YYYY-MM-DD", "note": "…" }`
  (dietitian only): the weekly feedback that shows up in
  `review.dietitian_note`.
- `POST /api/reports/week/summary` `{ "start": "YYYY-MM-DD" }`:
  (re)generates `review.ai_summary`. Takes up to ~30 s.

## Trends: `GET /api/reports/trends?weeks=8`

Weekly aggregates for the last `weeks` weeks (2-26, default 8), ending with
this week (or the week containing `end=YYYY-MM-DD`). Returns
`{ goals, weeks: [ … ] }`; each week has its goal score, average intake,
protein, fiber, veg meals, late meals, steps, sleep, weight and check-in
averages. The current week is partial.

## Older endpoints

- `GET /api/reports/weekly?start=…`: the original simple weekly report (meal
  counts by type, active days, average balance score). Prefer `/week`.
