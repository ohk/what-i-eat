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
