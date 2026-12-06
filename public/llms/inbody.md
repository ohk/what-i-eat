# Body composition (InBody)

InBody scans give weight, skeletal muscle mass, body fat and segmental lean
mass. The dietitian compares them over time.

## Read

- `GET /api/inbody` → all results, newest first.
- `GET /api/inbody/:id` → one result.
- `GET /api/inbody/:id/scan` → the uploaded scan image, if any.

Result fields (kg unless noted): `measured_at`, `weight_kg`,
`skeletal_muscle_mass_kg`, `body_fat_mass_kg`, `body_fat_percent` (%),
`visceral_fat_level`, `inbody_score`, `bmi`, `intracellular_water_kg`,
`extracellular_water_kg`, `dry_lean_mass_kg`, `ecw_tbw` (ratio),
`segmental_lean_right_arm_kg`, `segmental_lean_left_arm_kg`,
`segmental_lean_trunk_kg`, `segmental_lean_right_leg_kg`,
`segmental_lean_left_leg_kg`, `notes`, `tz`, `city`.
`measured_at` is UTC.

## Muscle vs fat: `GET /api/inbody/composition`

What the weight change is made of, over all scans:

```json
{ "scans": 9,
  "latest": { "measured_at": "…", "weight_kg": 138.3, "muscle_kg": 41.0, "fat_kg": 67.3, "fat_pct": 48.6 },
  "since_previous": { "from": "…", "to": "…", "days": 21, "weight_kg": -1.0, "muscle_kg": 1.0, "fat_kg": -2.6, "lean_kg": 1.6, "lean_share_pct": null },
  "over_90_days": { …, "lean_share_pct": 21 },
  "alerts": [ { "code": "muscle_down_streak", "severity": "high", "title": "Skeletal muscle down two scans in a row (−2.7 kg)", "detail": "…" } ] }
```

`lean_kg` = weight change − fat change (muscle, water, glycogen). `lean_share_pct`
= share of the weight lost that was lean (only when ≥ 1 kg was lost); under
~25% is the usual aim. Alert codes:

- `muscle_down_streak` (high): skeletal muscle fell on two scan-to-scan comparisons in a row (each > 0.2 kg)
- `lean_share_high` (medium, high at ≥ 50%): ≥ 35% of the weight lost over ~90 days (else since the previous scan) was lean mass
- `fat_stalled` (medium): weight down ≥ 1 kg but body fat not down
- `visceral_up` (info), `ecw_tbw_high` (info, > 0.390: fluid can distort readings)

The same alerts appear in the week review's `attention[]` (category `body`)
while the latest scan is ≤ 60 days old, in the `inbody.added` event, and on
the Progress page. Raise them with the owner gently and suggest asking the
dietitian; don't prescribe.

## Add a result (owner or dietitian)

From a photo of the printout, two steps:

1. `POST /api/inbody/extract` (multipart, field `scan` = the image) →
   the extracted metrics. Show them to the owner to confirm; OCR can misread.
   `GET /api/inbody/extract/models` lists the available extraction models
   (`?model=` picks one).
2. `POST /api/inbody` (multipart) with `measured_at` (ISO with offset),
   optional `tz`/`city`, the metric fields,
   optional `notes`, and optional `scan` (the image, kept for reference).

Or as JSON when you already have the numbers:

```http
POST /api/inbody
{ "measured_at": "2026-12-01T08:00:00-08:00", "weight_kg": 83.6,
  "skeletal_muscle_mass_kg": 35.0, "body_fat_percent": 25.4 }
```

- `PATCH /api/inbody/:id` (owner or dietitian): correct fields.
- `DELETE /api/inbody/:id` (owner).

For a quick weight from a home scale, use
[health data](/llms/health.md) (`weight_kg`) instead.
