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
- `DELETE /api/health/metrics?metric=steps&date=YYYY-MM-DD[&source=…]` (owner)
