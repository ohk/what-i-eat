# Health data

Daily phone health data (Apple Health, Health Connect, a watch): steps,
energy, sleep, heart rate, weight, waist and workouts. It feeds the `steps`,
`sleep_h` and `workouts_week` goals and the dietitian's week review.

Usually a phone automation sends it with the write-only **health ingest key**,
which can call nothing else. The owner key can also send it, so an agent can
log a weight or a workout the owner tells it about.

## Send data: `POST /api/health/ingest`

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

- `GET /api/health/daily?from=YYYY-MM-DD&to=YYYY-MM-DD` → one object per local day,
  e.g. `{ "date": "2026-12-05", "steps": 8421, "sleep_hours": 7.2, … }`
  (only the metrics that have data)
- `GET /api/health/workouts?from=…&to=…`
- `GET /api/health/status` → is the automation working? `ingest_key_configured`,
  `last_ingest_at`, `syncing` (anything received in the last 2 days), and per
  metric `last_date`, `last_received_at`, `days_since`, `sources`, `stale`;
  plus `weight` (`last_date`, `days_since`, `stale` after 7 days, counting
  visit weigh-ins and InBody scans). Check this instead of guessing from an
  empty `/daily`.
- `DELETE /api/health/metrics?metric=steps&date=YYYY-MM-DD[&source=…]` (owner)

## iPhone: Shortcuts automation

Nothing arrives until the phone sends it. One-time setup (the owner does this
on the iPhone; the agent can walk them through it):

0. The server needs a health ingest key (`HEALTH_INGEST_KEY`); the person who
   runs the deployment sets it (`npm run setup:keys` or
   `npx wrangler secret put HEALTH_INGEST_KEY`). The owner key also works,
   but a write-only key is safer inside a Shortcut.
1. Shortcuts app → Automation → **New** → **Time of Day**, e.g. 23:30,
   Daily, **Run Immediately**.
2. **Find Health Samples** → Type *Steps*, Start Date *is today* → **Calculate
   Statistics** → *Sum*. Repeat for *Active Energy* and *Resting Energy*
   (Sum), *Sleep* with start date *is yesterday* (Sum of hours, or use
   duration), and *Weight* (Sort by Start Date, Latest First, Limit 1).
3. **Format Date** → current date, custom format `yyyy-MM-dd`.
4. **Dictionary** → `source: iphone` and `metrics`: a list of dictionaries
   `{ metric, date, value }` (`steps`, `active_energy_kcal`,
   `resting_energy_kcal`, `sleep_hours`, `weight_kg` with `unit: lb` if the
   phone uses pounds).
5. **Get Contents of URL** → `https://<this host>/api/health/ingest`, Method
   **POST**, Header `Authorization: Bearer <HEALTH_INGEST_KEY>`, Request Body
   **JSON** → the dictionary.
6. Run it once by hand, then check `GET /api/health/daily?from=<today>&to=<today>`.

Apps such as *Health Auto Export* can POST on a schedule too: use the same
URL and header. Its metric names (`step_count`, `active_energy`,
`basal_energy_burned`, `weight_body_mass`…) are accepted as aliases, but
send records in the `metrics` array format above, not its nested format.

Workouts: add a second automation (or the same one) with **Find Workouts**
(start date is today) and send them in `workouts` with `start`, `end`,
`type`, `energy_kcal`.
