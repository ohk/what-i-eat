# Export and misc

## Export

- `GET /api/export` → everything as one JSON document: meals (with analysis
  and photo metadata), InBody, water, comments, daily check-ins, health
  metrics, workouts, goals, goal history, visits, weekly reviews (notes,
  summaries, reflections), medications, the portion library, packaged
  foods, location history and settings. Use for long-range analysis.
- `GET /api/export?format=csv&table=meals` → one table as CSV. `table`:
  `meals`, `photos`, `inbody`, `water`, `comments`, `checkins`, `health`,
  `workouts`, `goals`, `goal_changes`, `visits`, `weekly_reviews`,
  `medications`, `food_portions`, `food_products`, `locations`, `settings`.

## Automatic backups: `/api/backups` (owner role)

Every night at 03:00 (owner's zone) the same JSON export is stored gzipped
as `YYYY-MM-DD.json.gz`. Kept: the last 14 days plus the first backup of
each month for 12 months. Photos stay in storage and are not in the file.

- `GET /api/backups` → `{ backups: [{ name, date, bytes, uploaded }] }`,
  newest first.
- `POST /api/backups` → makes one now (replaces today's) → `201`
  `{ name, date, bytes, uploaded }`.
- `GET /api/backups/:name` → the `.json.gz` file.

Backups live on the same Cloudflare account as the app, so they protect
against mistakes, not against losing the account. Remind the owner to
download one now and then (Settings → Automatic backups).

## Travel history

`GET /api/location` → `{ current, tz, home_tz, history }`; see
[Getting started → Travel](/llms/getting-started.md#travel).

## Who am I

`GET /api/meals/whoami` → `{ "role": "owner" | "dietitian", "actor": "owner" | "dietitian" | "agent" }`.

## Analytics

- `GET /api/analytics?period=week|month|all` → meal counts, balance and macro
  averages over the period, days in the view zone. `GET /api/analytics/sync`
  returns all three periods at once. Older and simpler than the
  [week review](/llms/week-review.md); prefer that.

## Push notifications (web app only)

`/api/push/public-key`, `/api/push/subscribe`, `/api/push/unsubscribe` are used
by the installed web app for meal reminders. Agents don't need them.
