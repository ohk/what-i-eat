import type { MealEntry, MealPhoto, MealWithPhotos, NutritionOverride } from "../types";

const MEAL_COLUMNS =
  "id, eaten_at, meal_type, user_notes, dietitian_notes, ai_analysis, ai_analyzed_at, ai_error, ai_error_code, ai_attempts, ai_last_attempt_at, nutrition_override, hunger_before, fullness_after, location, mood, portion_pct, skipped, share_pct, servings_total, label_items, tz, city, created_by, created_at, updated_at";

type MealRow = Omit<MealEntry, "nutrition_override"> & { nutrition_override: string | null };

export function parseOverride(raw: string | null | undefined): NutritionOverride | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? (v as NutritionOverride) : null;
  } catch {
    return null;
  }
}

function toEntry(row: MealRow): MealEntry {
  return { ...row, nutrition_override: parseOverride(row.nutrition_override) };
}

export interface MealFilters {
  q?: string;
  meal_type?: string;
  from?: string;
  to?: string;
}

/** D1 allows at most 100 bound parameters per query. */
const D1_MAX_PARAMS = 100;

/**
 * Runs `SELECT … WHERE x IN (…)` over any number of values by splitting them
 * into batches under D1's bound-parameter limit, and concatenates the rows.
 */
export async function selectInChunks<T>(
  db: D1Database,
  sql: (placeholders: string) => string,
  values: readonly unknown[],
  chunkSize = D1_MAX_PARAMS - 10,
): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < values.length; i += chunkSize) {
    const chunk = values.slice(i, i + chunkSize);
    const { results } = await db
      .prepare(sql(chunk.map(() => "?").join(",")))
      .bind(...chunk)
      .all<T>();
    rows.push(...(results ?? []));
  }
  return rows;
}

export async function listMeals(
  db: D1Database,
  filters: MealFilters = {},
): Promise<MealWithPhotos[]> {
  const clauses: string[] = [];
  const binds: unknown[] = [];

  const q = filters.q?.trim();
  if (q) {
    const like = `%${q}%`;
    clauses.push(
      "(user_notes LIKE ? OR dietitian_notes LIKE ? OR ai_analysis LIKE ?)",
    );
    binds.push(like, like, like);
  }

  const mealType = filters.meal_type?.trim();
  if (mealType) {
    clauses.push("meal_type = ?");
    binds.push(mealType);
  }

  if (filters.from) {
    clauses.push("eaten_at >= ?");
    binds.push(filters.from);
  }

  if (filters.to) {
    clauses.push("eaten_at <= ?");
    binds.push(filters.to);
  }

  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";

  const { results: entries } = await db
    .prepare(
      `SELECT ${MEAL_COLUMNS} FROM meal_entries${where} ORDER BY eaten_at DESC`,
    )
    .bind(...binds)
    .all<MealRow>();

  if (!entries.length) {
    return [];
  }

  const photos = await selectInChunks<MealPhoto>(
    db,
    (placeholders) =>
      `SELECT id, meal_entry_id, r2_key, photo_taken_at, display_order, rotation FROM meal_photos WHERE meal_entry_id IN (${placeholders}) ORDER BY display_order ASC`,
    entries.map((e) => e.id),
  );
  photos.sort((a, b) => a.display_order - b.display_order);

  const photosByMeal = new Map<string, MealPhoto[]>();
  for (const photo of photos) {
    const list = photosByMeal.get(photo.meal_entry_id) ?? [];
    list.push(photo);
    photosByMeal.set(photo.meal_entry_id, list);
  }

  return entries.map((entry) => ({
    ...toEntry(entry),
    photos: photosByMeal.get(entry.id) ?? [],
  }));
}

export async function getMeal(
  db: D1Database,
  id: string,
): Promise<MealWithPhotos | null> {
  const entry = await db
    .prepare(
      `SELECT ${MEAL_COLUMNS} FROM meal_entries WHERE id = ?`,
    )
    .bind(id)
    .first<MealRow>();

  if (!entry) {
    return null;
  }

  const { results: photos } = await db
    .prepare(
      "SELECT id, meal_entry_id, r2_key, photo_taken_at, display_order, rotation FROM meal_photos WHERE meal_entry_id = ? ORDER BY display_order ASC",
    )
    .bind(id)
    .all<MealPhoto>();

  return { ...toEntry(entry), photos };
}

export async function deleteMealPhotosFromR2(
  photos: R2Bucket,
  photoRows: MealPhoto[],
): Promise<void> {
  await Promise.all(photoRows.map((p) => photos.delete(p.r2_key)));
}
