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
| `share_pct`, `servings_total` | no | Shared family dish, see [below](#shared-family-style-dishes) |
| `label_items` | no | JSON list of packaged foods by barcode: `[{"barcode":"5449000000996","grams":330}]`. Exact label numbers, added to the estimate. See [Foods](/llms/foods.md#adding-packaged-items-to-a-meal) |

```bash
curl -X POST "$BASE/api/meals" -H "X-Access-Key: $KEY" \
  -F eaten_at=2026-12-05T12:30:00-08:00 -F meal_type=Lunch \
  -F user_notes="chicken salad, no dressing" \
  -F hunger_before=4 -F location=work \
  -F photos=@lunch.jpg
```

Returns `201` with the meal (shape below). Then analyze it.

## Draft meals: ask before logging (owner role: owner or agent)

When the agent isn't sure (half or whole wrap? whose plate?), it can park
the meal as a **draft** instead of logging a guess. Drafts are invisible
to the dietitian and don't count anywhere until confirmed; the owner sees
them at the top of the Meals screen ("Log it" / discard). They expire after
24 hours.

- `POST /api/meals/drafts`: multipart, the same fields as `POST /api/meals`
  (`eaten_at` optional, default now) plus `question` (≤ 300 chars, what
  you are waiting on). → `201`
  `{ id, meal: {…fields}, photos: [{ id, url, photo_taken_at }], question, created_by, created_at, updated_at, expires_at }`
- `GET /api/meals/drafts` → `{ drafts: [...] }`; `GET /api/meals/drafts/:id`;
  `GET /api/meals/drafts/:id/photos/:photoId` → the image.
- `PATCH /api/meals/drafts/:id` (JSON): change any meal field or the
  `question` once the owner answers.
- `POST /api/meals/drafts/:id/confirm` with optional JSON edits (e.g. the
  answer: `{ "portion_pct": 50 }`) → `201` with the real meal. It emits
  `meal.created` (with `data.from_draft`) and starts the analysis; no need
  to call `/analyze`.
- `DELETE /api/meals/drafts/:id`: discard. This is the one delete the
  agent key may do.

Use drafts for real uncertainty only. A rough estimate on a logged meal
is still better than a draft nobody confirms.

## AI analysis: `POST /api/meals/:id/analyze` (owner)

No body. Reads the meal's photos and `user_notes` and stores an estimate.
Takes 5-20 s. Returns the updated meal.

**No photo?** If the meal has no photos but `user_notes` describes it, the
estimate is made from the text: `ai_analysis.source` is `"text"` and
`confidence` is always `"low"`. The hourly job does this on its own for
photo-less meals with a description (30 min after logging, in case photos
are still coming). Adding photos later discards the text estimate and
re-analyzes from the photos.

Every estimate (0.24+) also carries:

- `portions`: `[{ "item": "pilav", "grams": 180 }, …]` — the assumed eaten
  grams per item; the macros follow from these. This is what to correct when
  the total is off ("the pilav was ~300 g").
- `assumptions`: one sentence on the portion assumption.
- `confidence`: `low` / `medium` / `high`. Low = unclear portion or dish
  (shared pots, stews, partly hidden food). Say so when reporting the numbers.
- `source`: `photo`, `text`, or `barcode` (packaged foods only; exact
  label values, `confidence: "high"`).
- `personal_portions`: names from the dietitian-approved [portion
  library](/llms/foods.md#portion-library-personal-food-model) the estimate
  started from, when any matched.
- `labels`: packaged items added from their labels, when the meal has
  `label_items`.

On failure the answer is `422` (or `400` for a meal with nothing to analyze):

```json
{ "error": "Model @cf/… is unavailable: …", "code": "model_unavailable",
  "retryable": true, "attempts": 2, "model": "@cf/google/gemma-4-26b-a4b-it" }
```

`code` is one of `no_photos` (no photos and no description), `photos_missing`, `unsupported_image` (HEIC
only; upload a JPEG), `model_license`, `model_unavailable`, `rate_limited`,
`timeout`, `empty_response`, `unparseable_response`, `unknown`. The error is
also stored on the meal (`ai_error`, `ai_error_code`, `ai_attempts`,
`ai_last_attempt_at`) and cleared on success.

**You don't have to retry by hand.** An hourly job re-analyzes every meal
that has photos and no analysis — including meals you never called
`/analyze` on — with backoff (≈30 min, 1 h, 3 h, 6 h, 12 h; up to 6
attempts; permanent errors like `unsupported_image` are not retried). Tell
the owner when an analysis failed and that it will retry.

### Pipeline status: `GET /api/meals/analysis-status`

```json
{ "model": "@cf/google/gemma-4-26b-a4b-it", "meals_with_photos": 179,
  "analyzed": 169, "unanalyzed": 10, "failing": 3, "auto_retrying": 7,
  "needs_attention": 3, "last_success_at": "…", "last_failure_at": "…",
  "errors_by_code": { "unsupported_image": 3 },
  "pending": [{ "id": "…", "eaten_at": "…", "meal_type": "Dinner",
                "ai_attempts": 2, "ai_error_code": "timeout", "ai_error": "…" }] }
```

Check it in the daily routine. `failing` > 0 with one code across many
meals means the model or quota is down, not the photos.

### Bulk: `POST /api/meals/reanalyze?from=&to=&all=&limit=` (owner)

Analyzes unanalyzed meals with photos, newest first; `all=1` re-runs ones
already analyzed. `from`/`to` are ISO timestamps or `YYYY-MM-DD` (a bare `to`
date includes that whole UTC day). Handles at most `limit` meals per call
(default 10, max 25) and stops early if the model is down:

```json
{ "analyzed": 9, "failed": 1, "remaining": 4,
  "results": [{ "id": "…", "ok": false, "code": "timeout", "error": "…" }] }
```

Call again until `remaining` is 0.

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

## Shared (family-style) dishes

When the photo shows the whole pot, tray or platter rather than the owner's
plate, send `share_pct` (the % of the dish the owner ate, e.g. `25`) and/or
`servings_total` (how many people it served; share = 1/servings when
`share_pct` is empty) with the meal — multipart on create, JSON on `PATCH`.
`/analyze` then estimates the **whole dish** and scales every amount to the
share. `ai_analysis.shared` = `{ share_pct, servings_total, whole: {
calories_kcal, macros_grams, fiber_g, … } }` keeps the whole-dish estimate,
so changing the share later rescales without a new AI call. Turning a normal
meal into a shared one (or back) clears the estimate so it is re-run: call
`/analyze` again. Ask "about how much of the pot was yours?" when a photo
shows a shared dish.

## Correcting the numbers: `POST /api/meals/:id/nutrition` (dietitian or owner)

When the AI is wrong (portion, hidden oil, the plate wasn't finished), store a
correction instead of re-analyzing:

```json
{ "kcal": 700, "protein_g": 40, "carb_g": 70, "fat_g": 25, "fiber_g": 8,
  "note": "Full plate of rice, not half" }
```

Any subset of the five numbers. When `kcal` is left out and you send
carb, protein and fat, kcal = 4·carb + 4·protein + 9·fat. The meal gets
`nutrition_override` = those numbers plus `note`, `by` (role) and `at`.
Week totals, goals and calorie trends use the correction; `ai_analysis` is
kept as it was, for audit. `DELETE /api/meals/:id/nutrition` goes back to the
AI estimate. The other side is notified.

Only correct numbers the owner or dietitian actually gave you; don't
"correct" with your own guess.

## Meal shape

```json
{
  "id": "uuid", "eaten_at": "2026-12-05T20:30:00.000Z", "meal_type": "Lunch",
  "user_notes": "chicken salad, no dressing", "dietitian_notes": null,
  "ai_analysis": "{…}", "ai_analyzed_at": "2026-12-05T20:31:02.000Z",
  "ai_error": null, "ai_error_code": null, "ai_attempts": 1,
  "ai_last_attempt_at": "2026-12-05T20:31:02.000Z",
  "nutrition_override": null,
  "hunger_before": 4, "fullness_after": null, "location": "work",
  "mood": null, "portion_pct": null, "skipped": 0,
  "tz": "America/Los_Angeles", "city": "Los Angeles",
  "share_pct": null, "servings_total": null, "label_items": null,
  "created_by": "agent",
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
The agent key can't delete meals. In the app, a meal the agent logged shows
an "Undo agent log" button (owner only, tap twice) in the meal detail.

## Comments (owner ↔ dietitian thread on a meal)

- `GET /api/meals/:id/comments` → `[{ id, author_role, body, created_at }]`
- `POST /api/meals/:id/comments` `{ "body": "text" }` → posts as the key's role.
- `DELETE /api/comments/:id` — only the role that wrote it.

The dietitian often asks questions here. Check for new dietitian comments and
relay them to the owner.
