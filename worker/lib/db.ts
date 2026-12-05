import type { MealEntry, MealPhoto, MealWithPhotos } from "../types";

export interface MealFilters {
  q?: string;
  meal_type?: string;
  from?: string;
  to?: string;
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
      `SELECT id, eaten_at, meal_type, user_notes, dietitian_notes, ai_analysis, ai_analyzed_at, hunger_before, fullness_after, location, mood, portion_pct, skipped, tz, city, created_at, updated_at FROM meal_entries${where} ORDER BY eaten_at DESC`,
    )
    .bind(...binds)
    .all<MealEntry>();

  if (!entries.length) {
    return [];
  }

  const ids = entries.map((e) => e.id);
  const placeholders = ids.map(() => "?").join(",");
  const { results: photos } = await db
    .prepare(
      `SELECT id, meal_entry_id, r2_key, photo_taken_at, display_order, rotation FROM meal_photos WHERE meal_entry_id IN (${placeholders}) ORDER BY display_order ASC`,
    )
    .bind(...ids)
    .all<MealPhoto>();

  const photosByMeal = new Map<string, MealPhoto[]>();
  for (const photo of photos) {
    const list = photosByMeal.get(photo.meal_entry_id) ?? [];
    list.push(photo);
    photosByMeal.set(photo.meal_entry_id, list);
  }

  return entries.map((entry) => ({
    ...entry,
    photos: photosByMeal.get(entry.id) ?? [],
  }));
}

export async function getMeal(
  db: D1Database,
  id: string,
): Promise<MealWithPhotos | null> {
  const entry = await db
    .prepare(
      "SELECT id, eaten_at, meal_type, user_notes, dietitian_notes, ai_analysis, ai_analyzed_at, hunger_before, fullness_after, location, mood, portion_pct, skipped, tz, city, created_at, updated_at FROM meal_entries WHERE id = ?",
    )
    .bind(id)
    .first<MealEntry>();

  if (!entry) {
    return null;
  }

  const { results: photos } = await db
    .prepare(
      "SELECT id, meal_entry_id, r2_key, photo_taken_at, display_order, rotation FROM meal_photos WHERE meal_entry_id = ? ORDER BY display_order ASC",
    )
    .bind(id)
    .all<MealPhoto>();

  return { ...entry, photos };
}

export async function deleteMealPhotosFromR2(
  photos: R2Bucket,
  photoRows: MealPhoto[],
): Promise<void> {
  await Promise.all(photoRows.map((p) => photos.delete(p.r2_key)));
}
