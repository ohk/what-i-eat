# Water

## Log: `POST /api/water` (owner)

```http
POST /api/water
{ "amount_ml": 250, "logged_at": "2026-12-05T10:15:00-08:00" }
```

`logged_at` is optional (default: now). `tz` and `city` are optional (default:
the owner's location). Returns `201`:

```json
{ "id": "uuid", "logged_at": "2026-12-05T18:15:00.000Z", "amount_ml": 250,
  "tz": "America/Los_Angeles", "city": "Los Angeles",
  "date": "2026-12-05", "timezone": "America/Los_Angeles", "total_ml": 1750 }
```

`date` and `total_ml` are the day in the view zone (`timezone`: the owner's
current zone unless you send `tz`/`X-Timezone`) and its running total, so
you can answer "1.75 L so far, 250 ml to your 2 L goal" straight away.
Typical sizes: glass 250 ml, bottle 500 ml.

## Read

- `GET /api/water/day?date=YYYY-MM-DD` → `{ date, timezone, total_ml }`.
- `GET /api/water?from=…&to=…` → `[{ id, logged_at, amount_ml, tz, city, created_at }]`,
  newest first. `from`/`to` compare against the UTC `logged_at`: send full
  ISO timestamps.
- `GET /api/water/trend` → `[{ date, total_ml }]` for every day with water,
  days in the view zone.
- `DELETE /api/water/:id` (owner).

The week review has per-day totals and the `water_ml` goal status:
`GET /api/reports/week` → `days[].water_ml`, `days[].goals.water_ml`.
