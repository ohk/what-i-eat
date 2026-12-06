import type { Actor, Env } from "../types";
import { parseMealType, parseMealTypeFromJson } from "./meal-type";
import { parseInstant } from "./tz";
import { parsePlaceInput, resolvePlace } from "./location";
import { resolveImageMimeType } from "./image-mime";
import { contextFromForm, parseMealContext, type MealContext } from "./meal-context";
import { resolveLabelItems, type LabelItem } from "./barcode";

/** A validated new meal (from multipart create, a draft, or JSON). */
export interface MealInput {
  eaten_at: string;
  meal_type: string;
  user_notes: string | null;
  context: Partial<MealContext>;
  place: { tz?: string; city?: string | null };
  /** Raw [{ barcode, grams | servings }] — resolved on insert. */
  label_items?: unknown;
}

export class InputError extends Error {}

function fail(e: unknown): never {
  throw new InputError(e instanceof Error ? e.message : String(e));
}

/** Parses a multipart create form (POST /api/meals, POST /api/meals/drafts). */
export function mealInputFromForm(form: FormData, opts: { requireTime: boolean } = { requireTime: true }): MealInput {
  const raw = form.get("eaten_at");
  const eaten = parseInstant(raw);
  if (!eaten && (opts.requireTime || raw)) {
    throw new InputError("eaten_at is required: an ISO timestamp, e.g. 2026-12-05T12:30:00-08:00");
  }
  const notes = form.get("user_notes");
  let labels: unknown;
  const rawLabels = form.get("label_items");
  if (typeof rawLabels === "string" && rawLabels.trim()) {
    try {
      labels = JSON.parse(rawLabels);
    } catch {
      throw new InputError("label_items must be JSON: [{ \"barcode\": \"…\", \"grams\": 40 }]");
    }
  }
  try {
    return {
      eaten_at: eaten ?? new Date().toISOString(),
      meal_type: parseMealType(form.get("meal_type")),
      user_notes: typeof notes === "string" && notes.trim() ? notes : null,
      context: parseMealContext(contextFromForm(form)),
      place: parsePlaceInput(form.get("tz"), form.get("city") ?? undefined),
      label_items: labels,
    };
  } catch (e) {
    fail(e);
  }
}

/** Applies a JSON patch (draft edits / confirm) on top of an input. */
export function patchMealInput(base: MealInput, body: Record<string, unknown>): MealInput {
  const next: MealInput = { ...base, context: { ...base.context } };
  try {
    if (body.eaten_at !== undefined) {
      const t = parseInstant(body.eaten_at);
      if (!t) throw new Error("eaten_at must be an ISO timestamp with offset");
      next.eaten_at = t;
    }
    if (body.meal_type !== undefined) next.meal_type = parseMealTypeFromJson(body.meal_type, base.meal_type);
    if (body.user_notes !== undefined) next.user_notes = typeof body.user_notes === "string" && body.user_notes.trim() ? body.user_notes : null;
    Object.assign(next.context, parseMealContext(body));
    if (body.tz !== undefined || body.city !== undefined) next.place = parsePlaceInput(body.tz ?? base.place.tz, body.city ?? base.place.city);
    if (body.label_items !== undefined) next.label_items = body.label_items;
  } catch (e) {
    fail(e);
  }
  return next;
}

/** Inserts the meal row; returns the id and resolved label items. */
export async function insertMeal(env: Env, input: MealInput, actor: Actor): Promise<{ id: string; labels: LabelItem[] }> {
  let labels: LabelItem[] = [];
  if (input.label_items !== undefined && input.label_items !== null && !(Array.isArray(input.label_items) && !input.label_items.length)) {
    try {
      labels = await resolveLabelItems(env, input.label_items);
    } catch (e) {
      fail(e);
    }
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const place = await resolvePlace(env, input.place, input.eaten_at);
  const c = input.context;
  await env.DB.prepare(
    `INSERT INTO meal_entries (id, eaten_at, meal_type, user_notes, dietitian_notes,
       hunger_before, fullness_after, location, mood, portion_pct, skipped, share_pct, servings_total, label_items,
       tz, city, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.eaten_at,
      input.meal_type,
      input.user_notes,
      c.hunger_before ?? null,
      c.fullness_after ?? null,
      c.location ?? null,
      c.mood ?? null,
      c.portion_pct ?? null,
      c.skipped ?? 0,
      c.share_pct ?? null,
      c.servings_total ?? null,
      labels.length ? JSON.stringify(labels) : null,
      place?.tz ?? null,
      place?.city ?? null,
      actor,
      now,
      now,
    )
    .run();
  return { id, labels };
}

export interface StoredPhoto {
  id: string;
  r2_key: string;
  photo_taken_at: string;
}

/** Uploads multipart `photos` (with optional `photo_taken_at`) under `prefix`. */
export async function uploadPhotos(env: Env, form: FormData, prefix: string): Promise<StoredPhoto[]> {
  const files = form.getAll("photos");
  const stamps = form.getAll("photo_taken_at").map(String);
  const out: StoredPhoto[] = [];
  for (let i = 0; i < files.length; i++) {
    const entry = files[i];
    if (typeof entry === "string") continue;
    const file = entry as File;
    const id = crypto.randomUUID();
    const r2_key = `${prefix}/${id}`;
    await env.PHOTOS.put(r2_key, file.stream(), { httpMetadata: { contentType: resolveImageMimeType(file) } });
    out.push({ id, r2_key, photo_taken_at: parseInstant(stamps[i]) ?? new Date().toISOString() });
  }
  return out;
}

export async function attachPhotos(env: Env, mealId: string, photos: StoredPhoto[], startOrder = 0): Promise<void> {
  let order = startOrder;
  for (const p of photos) {
    await env.DB.prepare("INSERT INTO meal_photos (id, meal_entry_id, r2_key, photo_taken_at, display_order) VALUES (?, ?, ?, ?, ?)")
      .bind(p.id, mealId, p.r2_key, p.photo_taken_at, order++)
      .run();
  }
}
