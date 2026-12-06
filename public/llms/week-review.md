# Week review and trends

The dietitian's main screen, as JSON. It is also the best single call for an
agent that wants "how are today and the last 7 days going": meals grouped by local day,
totals, goal status, health data, check-ins and flags in one response.

## `GET /api/reports/week?start=YYYY-MM-DD`

The review is a **rolling window**, not a calendar week. `start` is its first
day; the default is 7 days before today. The window holds the 7 days from
`start`, **plus today** when `start` + 7 is today. Looking on Wednesday Dec 9
gives Wed Dec 2 … Tue Dec 8 (7 complete days) and Wed Dec 9 (today, in
progress). Averages, goal results and the goal score use the 7 complete days
only; today shows progress so far. `previous` is the 7 days before `start`.
Days are in the view zone: `tz=` or `X-Timezone`, else where the owner is now
(see [time rules](/llms/getting-started.md#conventions)).

Top level:

| field | what it is |
| --- | --- |
| `week_start`, `week_end`, `timezone` | first and last day of the window, and the zone used |
| `days[]` | 7 or 8 days, oldest first (below) |
| `goals[]` | each enabled goal over the window: `target`, `met` / `evaluated` days, `no_data` (complete days with no input to judge), average `value`, `in_progress` (7-day goals not settled yet), and the previous 7 days in `prev` |
| `attention[]` | rule-based flags for the dietitian (below) |
| `summary` | averages over finished days: `avg_kcal`, `avg_protein_g`, `avg_fiber_g`, `avg_veg_meals`, `avg_water_ml` (only days with water logged; `water_days_logged` says how many), `avg_steps`, `avg_sleep_h`, `avg_last_meal`, `late_meals`, `workouts`, `checkins{…}`, `context{…}`, `goal_score{met,evaluated,no_data,pct}`, `meals_unanalyzed`, `avg_energy_balance_kcal`, `kcal_cap`, `logging` (below) and more |
| `previous` | the previous 7 days' `summary` and `body`, for comparisons |
| `top_items` | most eaten foods `[{ name, count }]` |
| `body` | weight change over the window (`start_kg`, `end_kg`, `delta_kg`), waist, latest InBody, `last_weight` (`date`, `kg`, `source`) and `weight_age_days` |
| `review` | `dietitian_note` (the dietitian's latest feedback), `ai_summary` (`headline`, `wins`, `concerns`, `suggestions`, `questions_for_client`), `client_reflection`; for the dietitian only, `note_draft` / `note_draft_at` (an AI draft of her note, below) |
| `habits[]` | each enabled [habit](/llms/goals-checkins.md#habit-goals-streaks-get-apihabits-put-apihabits) over the window: `label`, `target_days`, `hits`, `misses`, `no_data`, `met`, `days[{date, done}]`, `streak` |
| `medications[]` | medication / supplement courses overlapping the window (`name`, `kind`, `dose`, `schedule`, `started_on`, `ended_on`, `notes`) |
| `plan` | meal-plan template adherence (see [Meal plan](/llms/goals-checkins.md#meal-plan-get-apiplan-put-apiplan-dietitian-or-owner)) |

Each `days[]` entry:

- `date`, `is_today`, `is_future`
- `cities`: where meals and the check-in were logged that day (travel)
- `meals[]`: `id`, `eaten_at` (UTC), `time` (HH:MM in the view zone), `tz`,
  `city`, `local_time` (HH:MM where eaten), `meal_type`, `skipped`, `late`
  (judged on `local_time`),
  `kcal`, `protein_g`, `carb_g`, `fat_g`, `fiber_g`, `sugar_g`, `sodium_mg`,
  `ultra_processed`, `veg_rich`, `description`, `items`, notes, context fields,
  `comment_count`. Nutrition is `null` until the meal is analyzed
  (`analyzed: false`). `nutrition_source` is `ai`, `dietitian` or `owner`
  (hand-corrected); corrected meals also carry `ai_estimate` (the AI's
  numbers) and `override_note`. `estimate_source` (`photo`/`text`/`barcode`),
  `confidence`, `portions` (assumed grams per item), `assumptions`,
  `labels` (packaged items from their labels) and `personal_portions`
  (portion-library entries used) come from the estimate; `created_by` is
  `owner`, `dietitian` or `agent`.
- `totals` (`kcal`, `protein_g`, `carb_g`, `fat_g`, `fiber_g`, `sugar_g`,
  `sodium_mg`), `intake_complete` (at least the meals-logged target, all
  analyzed; when `false`, `totals.kcal` is a floor, not a full day — the UI
  shows it as "≥ 1,200"), `water_ml` (**`null` = nothing logged**, not 0 ml),
  `water_by_noon_ml`, `veg_meals`, `first_meal` and `last_meal` (clock
  where eaten), `eating_window_h`, `late_meals`
- `health` (steps, sleep, energy… for that day), `workouts[]`, `checkin`,
  `medications` (names active that day)
- `goals`: `{ "<goal key>": { "value": 96, "met": false } }`. `met` is
  `null` for today (still in progress) and for days without data.

`attention[]` items:

```json
{ "severity": "medium", "category": "nutrition",
  "title": "Protein under 110 g on 3 of 5 days",
  "detail": "Tue 93 g, Wed 50 g, Fri 107 g",
  "dates": ["2026-12-01", "2026-12-02", "2026-12-04"], "meal_ids": [] }
```

**No data is not a miss.** `goal_score.pct` is met ÷ evaluated; goal-days
without input (no health sync, no analysis, nothing logged) are counted in
`no_data` and left out. Report "39% of the 18 goal-days that could be judged;
45 had no data" rather than "39%". When meals were logged but none analyzed,
a `high` logging flag says so.

**Missing is not zero, everywhere.** A day with no water entries has
`water_ml: null`, is left out of `avg_water_ml` and the water goal, and gets
a logging flag ("No water logged on Tue, Fri") instead of a hydration flag.
The same goes for check-ins ("No check-in on …"), phone health data ("No
phone health data synced") and weight ("No weigh-in for 9 days", after 7 days
without a reading from the phone, a visit or an InBody scan).

**Logging adherence.** `summary.logging` =
`{ expected_per_day, days, expected, logged, skipped, missing, pct, by_day[{date, logged, skipped, missing}] }`
over the complete days: expected = the `meals_logged` goal target (default
3) × days; a skipped meal counts as logged. Under 75% over 3+ days is a
`medium` logging flag (`high` under 50%), because every other number in the
review is only as good as the logging.

**Habits** missed in a finished window get an `info` flag ("Habit: protein
at breakfast 4 of 5 days").

**Calorie cap while the goal is off.** `summary.kcal_cap` =
`{ target, enabled, days_over, days_judged }` is filled even when `kcal_max`
is disabled, so the daily estimate can be read against the reference cap.

**Printable report.** The web app's `/review/print?week=YYYY-MM-DD` page is
the week as a printable document (Print → Save as PDF): summary, goals by
day, meal plan, flags, check-ins, notes and every meal with its photo.
There's no PDF endpoint; send the owner or dietitian that link.

**The AI summary refreshes itself** every morning at 05:00 in the owner's
zone (when anything was logged), so `review.ai_summary` is ready when the
dietitian opens the review; `POST /api/reports/week/summary` still
regenerates on demand.

`severity`: `high`, `medium`, `info`. `category`: `logging`, `timing`,
`nutrition`, `hydration`, `activity`, `sleep`, `wellbeing`, `body`.
These are what the dietitian will ask about. An agent can bring them up
gently before the dietitian does.

## Owner's weekly reflection: `PUT /api/reports/week/reflection` (owner)

Shown to the dietitian next to the review. Ask about once a week; `start` is
optional and defaults to the current window (the 7 days before today).

```json
{ "wins": "Hit protein most days, cooked at home 5 nights",
  "struggles": "Late dinners on work days",
  "adherence_self": 4,
  "focus_next": "Dinner before 20:00 on weekdays" }
```

`adherence_self` is 1-5. All text fields are optional; send `null` to clear.

## Dietitian

- `PUT /api/reports/week/note` `{ "start"?: "YYYY-MM-DD", "note": "…" }`
  (dietitian only): feedback that shows up in `review.dietitian_note`.
- `POST /api/reports/week/summary` `{ "start": "YYYY-MM-DD" }`:
  (re)generates `review.ai_summary`. Takes up to ~30 s.
- `POST /api/reports/week/note-draft` `{ "start"?: "YYYY-MM-DD" }`
  (dietitian only): an AI draft of the weekly note (90-160 words, in her
  voice and the language of her previous notes), stored as
  `review.note_draft`. It is **never sent**: she edits it and saves it with
  `PUT /api/reports/week/note`. The 05:00 job also drafts one when her note
  is older than the window and the last draft is 3+ days old
  (`week.note_draft_ready` event). The owner and agent never see drafts.

Notes, AI summaries and reflections are stored under the window `start` they
were written for. Because windows move every day, a review shows the most
recent of each written for any window starting within 6 days of its own.

## Trends: `GET /api/reports/trends?weeks=8`

Aggregates for the last `weeks` consecutive 7-day windows (2-26, default 8),
the newest being the current review window (or the one seen on
`end=YYYY-MM-DD`). Returns `{ goals, weeks: [ … ] }`, oldest first; each
window (`week_start`) has its goal score, average intake,
protein, fiber, veg meals, late meals, steps, sleep, weight and check-in
averages. A window with `days_elapsed` under 7 is still in progress.

## Older endpoints

- `GET /api/reports/weekly?start=…`: the original simple weekly report (meal
  counts by type, active days, average balance score). Prefer `/week`.
