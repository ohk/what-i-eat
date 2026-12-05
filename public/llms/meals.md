# Meals

A meal is a time, a type, optional notes and context, zero or more photos,
and (after analysis) an AI nutrition estimate.

## Log a meal: `POST /api/meals` (owner, multipart)

Send `multipart/form-data`:

| field | required | value |
| --- | --- | --- |
| `eaten_at` | yes | ISO timestamp with offset, e.g. `2026-12-05T12:30:00-08:00`. Stored as UTC |
| `meal_type` | no | Free text up to 50 chars. The UI uses `Breakfast`, `Lunch`, `Dinner`, `Snack`, `Dessert`, `Drink`, `Other`. Default `Other` |
| `user_notes` | no | What the owner said about it ("half portion, extra olive oil"). The AI analysis reads it |
| `photos` | no | Image file; repeat the field for several photos. JPEG, PNG, WebP or HEIC |
| `photo_taken_at` | no | One per photo, same order; ISO timestamp. Default: now |
| `hunger_before` | no | 1 not hungry … 5 starving |
| `fullness_after` | no | 1 still hungry … 5 overfull |
| `location` | no | `home`, `work`, `restaurant`, `takeout`, `on_the_go`, `social`, `other` |
| `mood` | no | Short free text, e.g. `stressed` |
| `portion_pct` | no | Share of the served plate actually eaten, 0-100 |
| `skipped` | no | `true` = the meal was intentionally skipped. Send no photo. It shows as "Skipped" instead of a logging gap |
| `tz` | no | IANA zone where it was eaten, e.g. `Asia/Tokyo`. Default: the owner's location at `eaten_at` (see [Travel](/llms/getting-started.md#travel)) |
| `city` | no | City name. Default: from the location, or derived from `tz` |

```bash
curl -X POST "$BASE/api/meals" -H "X-Access-Key: $KEY" \
  -F eaten_at=2026-12-05T12:30:00-08:00 -F meal_type=Lunch \
  -F user_notes="chicken salad, no dressing" \
  -F hunger_before=4 -F location=work \
  -F photos=@lunch.jpg
```

Returns `201` with the meal (shape below). Then analyze it.

## AI analysis: `POST /api/meals/:id/analyze` (owner)

No body. Reads the meal's photos and `user_notes` and stores an estimate.
Takes 5-20 s. Returns the updated meal. Errors come back as `422` with a
message; retrying once is fine. A meal without photos returns `400`.

`ai_analysis` on the meal is a **JSON string**; parse it:

```json
{
  "description": "Grilled chicken salad with mixed greens and chickpeas",
  "items": ["grilled chicken", "mixed greens", "chickpeas", "cherry tomatoes"],
  "plate": { "veggie": 45, "protein": 30, "grain": 0, "other": 25 },
  "macros": { "carb": 30, "protein": 45, "fat": 25 },
  "macros_grams": { "carb": 32, "protein": 48, "fat": 12 },
  "calories_kcal": 428,
  "fiber_g": 9, "sugar_g": 6, "sodium_mg": 620, "ultra_processed": false,
  "dominant_macro": "protein",
  "balance": "Well balanced, high protein, plenty of vegetables.",
  "balance_score": 5,
  "recommendations": ["Add a whole grain to stay full longer."]
}
```

- `plate` and `macros` are percentages (each sums to about 100).
  `plate.veggie` ≥ 25 counts as a "veg-rich" meal for the `veg_meals` goal.
- `calories_kcal`, `macros_grams` and the nutrient fields can be missing on
  older meals. Re-run `/analyze` to fill them.
- These are estimates from a photo. Say so when you report them.

## Meal shape

```json
{
  "id": "uuid", "eaten_at": "2026-12-05T20:30:00.000Z", "meal_type": "Lunch",
  "user_notes": "chicken salad, no dressing", "dietitian_notes": null,
  "ai_analysis": "{…}", "ai_analyzed_at": "2026-12-05T20:31:02.000Z",
  "hunger_before": 4, "fullness_after": null, "location": "work",
  "mood": null, "portion_pct": null, "skipped": 0,
  "tz": "America/Los_Angeles", "city": "Los Angeles",
  "created_at": "…", "updated_at": "…",
  "photos": [
    { "id": "uuid", "meal_entry_id": "uuid", "photo_taken_at": "…",
      "display_order": 0, "rotation": 0, "r2_key": "…" }
  ]
}
```

## Read

- `GET /api/meals` → array of meals, newest first. Query (all optional):
  - `from`, `to`: compared to the UTC `eaten_at` string, so send **full ISO
    timestamps** (`to=2026-12-05T23:59:59Z`). A bare date in `to` cuts off
    that whole day.
  - `meal_type`: exact match.
  - `q`: text search in notes and AI analysis.
- `GET /api/meals/:id` → one meal.
- `GET /api/photos/:id` → the image bytes (needs the key header too).

For "what did I eat today and how am I doing", `GET /api/reports/week` is
usually better: it already groups meals by local day with totals and goal
status (see [Week review](/llms/week-review.md)).

## Edit: `PATCH /api/meals/:id` (JSON)

Owner: any of `eaten_at`, `meal_type`, `user_notes`, the context fields
above (`skipped` as a boolean), `tz`, `city`, and `dietitian_notes`.
Dietitian: only `dietitian_notes` (other fields → `403`).

```http
PATCH /api/meals/<id>
{ "fullness_after": 3, "portion_pct": 75 }
```

Changing notes does not re-run the analysis; call `/analyze` again if the
notes change what was eaten.

## Photos

- `POST /api/meals/:id/photos` (owner, multipart): add `photos` (+ optional
  `photo_taken_at`) to an existing meal.
- `PATCH /api/photos/:id` (owner): `{ "rotation": 90, "photo_taken_at": "…", "display_order": 1 }`.
  Rotation snaps to 0/90/180/270.
- `DELETE /api/photos/:id` (owner).

## Delete: `DELETE /api/meals/:id` (owner)

Deletes the meal and its photos. Permanent; only when the owner asks.

## Comments (owner ↔ dietitian thread on a meal)

- `GET /api/meals/:id/comments` → `[{ id, author_role, body, created_at }]`
- `POST /api/meals/:id/comments` `{ "body": "text" }` → posts as the key's role.
- `DELETE /api/comments/:id` — only the role that wrote it.

The dietitian often asks questions here. Check for new dietitian comments and
relay them to the owner.
