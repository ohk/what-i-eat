# Getting started

What I Eat is a single-user tracker. One **owner** (the person being tracked)
and one **dietitian** share it. There are no user accounts, only access keys.

## Base URL and auth

All endpoints live under `/api` on the origin that served this file.

Send the key on every request, in either form:

```http
X-Access-Key: <key>
Authorization: Bearer <key>
```

| Key | Role | Can do |
| --- | --- | --- |
| Owner key | `owner` | Everything: log, edit and delete meals, water, check-ins, health data and InBody; set goals; write the weekly reflection |
| Dietitian key | `dietitian` | Read everything; write dietitian notes on meals, weekly feedback and comments; set goals |
| Health ingest key | — | **Only** `POST /api/health/ingest`. Meant for a phone automation |

An agent working for the owner uses the owner key. Check which role a key has:

```http
GET /api/meals/whoami          → { "role": "owner" }
```

Never put a key in a URL, a log or a message to anyone else.

## Conventions

- **Bodies.** JSON, except where a page says multipart (meal photos, InBody
  scans). Send `Content-Type: application/json` with JSON bodies.
- **Errors.** A non-2xx status with `{ "error": "message" }`. 400 = invalid
  input (the message says which field), 401 = missing or wrong key,
  403 = this role may not do it, 404 = unknown id.
- **IDs.** UUID strings.
- **Timestamps are UTC.** Every instant (`eaten_at`, `logged_at`,
  `measured_at`, …) is stored and returned as UTC ISO 8601
  (`2026-12-05T20:30:00.000Z`). Send them with an offset or `Z`
  (`2026-12-05T12:30:00-08:00`); the server converts. A timestamp without an
  offset is rejected (400), except in health ingest.
- **Every record keeps where it was logged.** Meals, water, check-ins and
  InBody results store `tz` (IANA zone, e.g. `Asia/Tokyo`) and `city`. Send
  them, or set the owner's location once (see Travel below) and they default
  to it.
- **Views convert to the viewer's zone.** Endpoints that group by day or show
  clock times (week review, trends, water day totals) use, in order: the `tz`
  query parameter, the `X-Timezone` request header, else **where the owner is
  now** (their current location), else the home zone. An agent normally sends
  nothing and gets the owner's local view.
- **Clock rules follow the place.** "Last meal by 20:00" and late-meal flags
  use the local time where the meal was eaten, so a 21:30 dinner in Tokyo is
  late no matter where the dietitian reads it. Week review meals carry both
  `time` (viewer's clock) and `local_time` (clock where eaten).
- **Dates** (`YYYY-MM-DD`) are calendar days. For check-ins and health daily
  totals, use the owner's local date where they were that day.
- **"Week" means the last 7 days**, not Monday to Sunday: reviews are a
  rolling window of the 7 days before today plus today in progress.
- **Units** are metric everywhere in the API (g, ml, kg, km, kcal, cm). The UI
  converts for display.
- **Partial updates.** `PATCH` and `PUT /api/checkins/:date` change only the
  fields you send.

## Travel

The owner moves around. When they arrive somewhere new, record it:

```http
PUT /api/location
{ "tz": "Asia/Tokyo", "city": "Tokyo", "country": "Japan",
  "since": "2026-12-08T15:20:00+09:00" }
```

`since` (optional, default now) is when they got there, e.g. landing time.
From then on, records without a `tz` are tagged with Tokyo and the agent's
default view is Tokyo days. `GET /api/location` returns `{ current, tz,
home_tz, history }`. `DELETE /api/location/:id` removes a wrong entry. Ask
"Are you still in Tokyo?" if the owner mentions flying, or if their messages
start to arrive at odd local hours.

You can also pass `tz` (and `city`) on any single record instead, e.g. a meal
logged after the fact from a place they've left.

## A good daily routine for an agent

1. **Morning:** `GET /api/goals` to know today's targets. Optionally read
   yesterday's `GET /api/reports/week` → `days[]` to recap.
2. **Each meal:** the owner sends a photo. `POST /api/meals` with the photo,
   `eaten_at`, `meal_type` and any notes. Ask one short question for context
   (hunger before 1-5, fullness after 1-5, where) and send those fields with
   it. Then `POST /api/meals/:id/analyze` to get calories, macros and
   nutrients, and tell the owner where they stand against the goals
   ("85 g protein so far, 25 to go").
3. **Skipped meal:** log it with `skipped=true` and no photo, so it doesn't
   look like a logging gap.
4. **Water:** `POST /api/water` whenever the owner mentions drinking.
5. **Evening:** ask 3-4 check-in questions (energy, stress, digestion,
   alcohol) and `PUT /api/checkins/<today>`.
6. **Once a week:** ask for the reflection on the last 7 days and
   `PUT /api/reports/week/reflection`. Read the dietitian's feedback in
   `GET /api/reports/week` → `review.dietitian_note` and help the owner act
   on it.

Health data (steps, sleep, weight, workouts) usually arrives from a phone
automation; the agent only needs to read it.

## Don't

- Don't invent nutrition numbers. Use the AI analysis from `/analyze`, or
  leave them out.
- Don't delete data unless the owner asks for that specific item.
- Don't send the dietitian's notes or the owner's data anywhere else.
