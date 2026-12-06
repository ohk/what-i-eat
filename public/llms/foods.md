# Foods: portion library, packaged foods (barcodes), menu advice

Three ways to make estimates less of a guess.

## Portion library (personal food model)

The owner's usual portions of recurring foods, e.g. "his mantı ≈ 330 g,
664 kcal". **Approved** entries are given to the meal analyzer as a
starting point: when a photo or description matches a name or alias, the
estimate starts from that portion instead of a generic one. Such estimates
list the entry in `ai_analysis.personal_portions` (`["mantı"]`) and the
week review shows it as `personal_portions` on the meal.

- `GET /api/foods/portions?status=approved|suggested` → `{ portions: [...] }`
- `POST /api/foods/portions` → `201` with the entry:

```json
{ "name": "mantı", "aliases": ["manti"], "grams": 330,
  "protein_g": 28, "carb_g": 75, "fat_g": 28, "fiber_g": 4,
  "notes": "with garlic yogurt and butter sauce" }
```

  `name` and `grams` (the eaten portion) are required; `kcal` is computed
  from protein, carb and fat when left out. Created by the **dietitian** it
  is `approved` right away. Created by the owner or the agent it is a
  `suggested` entry: the dietitian gets it in the inbox and approves it.
  Only approved entries reach the analyzer. Suggest one when the owner
  says the same thing twice ("my usual bowl of lentil soup is about
  400 g").
- `PATCH /api/foods/portions/:id` (dietitian or owner): any field, or
  `{ "status": "approved" }`. `DELETE /api/foods/portions/:id`. The agent
  key can't do either.

Shape: `{ id, name, aliases, grams, kcal, protein_g, carb_g, fat_g,
fiber_g, notes, status, source_meal_id, created_by, approved_by,
approved_at, created_at, updated_at }`.

## Packaged foods: `GET /api/foods/barcode/:code`

Barcodes are 6-14 digits (EAN-13, UPC…). The lookup checks the local
cache, then [Open Food Facts](https://world.openfoodfacts.org); found
products are cached for 30 days.

```json
{ "barcode": "5449000000996", "name": "Coca-Cola", "brand": "Coca-Cola",
  "per_100g": { "kcal": 42, "protein_g": 0, "carb_g": 10.6, "fat_g": 0,
                "fiber_g": null, "sugar_g": 10.6, "sodium_mg": 0, "nova_group": 4 },
  "serving_g": 330, "quantity": "330 ml", "image_url": "…",
  "source": "openfoodfacts", "fetched_at": "…" }
```

`404` with `code: "not_found"` when nobody knows it. Then ask the owner for
the label (or a photo of it) and save it:

`PUT /api/foods/barcode/:code`

```json
{ "name": "Ayran", "brand": "Sütaş", "serving_g": 200, "quantity": "200 ml",
  "per_100g": { "kcal": 36, "protein_g": 1.7, "carb_g": 2.6, "fat_g": 2,
                "sodium_mg": 300 } }
```

`per_100g.kcal` is computed from protein, carb and fat when missing. A
manual entry always wins over Open Food Facts. `GET /api/foods/products`
lists everything known.

### Adding packaged items to a meal

Label numbers are exact, so they are **added to** the AI estimate rather
than guessed from the photo.

- On create: `POST /api/meals` with a `label_items` field holding JSON:
  `[{ "barcode": "5449000000996", "grams": 330 }, { "barcode": "8690000000001", "servings": 1 }]`
  (grams, or servings × `serving_g`; at most 10 items).
- Later: `PUT /api/meals/:id/labels` `{ "items": [ … ] }` replaces the list;
  `{ "items": [] }` clears it.

What happens to the estimate:

- **No photos** (a can of cola, a protein bar): the meal is the labels
  only. `ai_analysis.source` is `"barcode"`, `confidence` is `"high"`, and
  no AI call is made.
- **With photos**: the photo is analyzed with a note that these packaged
  items are counted separately, then the label numbers are added on top.
  `ai_analysis.labels` lists each item (`barcode`, `name`, `grams`, `kcal`,
  macros, `ultra_processed` from the NOVA group).
- Changing the labels later swaps the label part without re-running the
  AI.

The meal's `label_items` column keeps what was sent.

## What to order: `POST /api/meals/menu-advice` (multipart)

Send 1-3 photos of a restaurant menu as `photos`, plus optional `notes`
("not very hungry", "no pork") and `meal_type`. The answer reads the menu
against today's goals, what was already eaten today, the meal-plan
template for that meal and the foods to favour or limit:

```json
{ "restaurant": "Hacı Abdullah",
  "pick": { "name": "Izgara tavuk", "why": "High protein, fits the 40 g still to go", "tweak": "Salad instead of rice" },
  "dishes": [ { "name": "Izgara tavuk", "translation": "Grilled chicken",
                "est_kcal": 520, "est_protein_g": 45, "veg_rich": true,
                "heavy": false, "fit": "good", "why": "…" } ],
  "avoid": ["İskender", "Mantı"],
  "caveats": "Estimates from a menu, not a plate.",
  "context": { "local_time": "13:10", "meal_type": "Lunch",
               "eaten_today": { "kcal": 610, "protein_g": 38, "meals": 2 },
               "targets": ["Protein per day: at least 110 g", …] } }
```

Nothing is logged. Takes 10-30 s; `422` with `error` when the model fails.
Give the owner the pick and one alternative; log the meal afterwards as
usual. In the web app this is the open-book icon on the Meals screen
(`/menu`).
