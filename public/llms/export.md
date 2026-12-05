# Export and misc

## Export

- `GET /api/export` → everything as one JSON document (meals with analysis,
  photos metadata, InBody, water, comments, and so on). Use for backups or
  long-range analysis.
- `GET /api/export?format=csv&table=meals` → one table as CSV. `table`:
  `meals`, `photos`, `inbody`, `water`, `comments`.

## Travel history

`GET /api/location` → `{ current, tz, home_tz, history }`; see
[Getting started → Travel](/llms/getting-started.md#travel).

## Who am I

`GET /api/meals/whoami` → `{ "role": "owner" | "dietitian" }`.

## Analytics

- `GET /api/analytics?period=week|month|all` → meal counts, balance and macro
  averages over the period, days in the view zone. `GET /api/analytics/sync`
  returns all three periods at once. Older and simpler than the
  [week review](/llms/week-review.md); prefer that.

## Push notifications (web app only)

`/api/push/public-key`, `/api/push/subscribe`, `/api/push/unsubscribe` are used
by the installed web app for meal reminders. Agents don't need them.
