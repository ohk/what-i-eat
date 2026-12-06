import { Hono } from "hono";
import type { Env, Role } from "../types";
import { actorOf, getAccessKey, validateKey } from "../lib/auth";
import { emitEvent } from "../lib/events";
import {
  deleteMealPhotosFromR2,
  getMeal,
  listMeals,
} from "../lib/db";
import { parseMealType, parseMealTypeFromJson } from "../lib/meal-type";
import { parseInstant } from "../lib/tz";
import { parsePlaceInput, resolvePlace } from "../lib/location";
import { resolveImageMimeType } from "../lib/image-mime";
import { MEAL_VISION_MODEL } from "../lib/meal-analyze";
import { notifyRole, otherRole } from "../lib/reminders";
import {
  analysisStatus,
  analyzeMealById,
  classifyError,
  mealsToReanalyze,
} from "../lib/analysis-queue";
import { contextFromForm, parseMealContext, type MealContext } from "../lib/meal-context";
import { reshareAnalysis } from "../lib/analysis-queue";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const meals = new Hono<AppEnv>();

meals.use("*", async (c, next) => {
  const key = getAccessKey(c);
  if (!key) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const role = await validateKey(c, key);
  if (!role) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  c.set("role", role);
  await next();
});

meals.get("/whoami", (c) => c.json({ role: c.get("role"), actor: actorOf(c) }));

meals.get("/", async (c) => {
  const data = await listMeals(c.env.DB, {
    q: c.req.query("q"),
    meal_type: c.req.query("meal_type"),
    from: c.req.query("from"),
    to: c.req.query("to"),
  });
  return c.json(data);
});

/**
 * GET /api/meals/analysis-status — health of the AI analysis pipeline:
 * counts, last success/failure, errors by code and the unanalyzed meals.
 */
meals.get("/analysis-status", async (c) => c.json(await analysisStatus(c.env)));

/**
 * POST /api/meals/reanalyze?from=&to=&all=&limit= (owner) — analyze meals in
 * bulk. Default: every unanalyzed meal with photos (newest first); `all=1`
 * re-runs analyzed ones too. Works through at most `limit` (default 10,
 * max 25) per call and reports `remaining`, so call again until it is 0.
 */
meals.post("/reanalyze", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const from = c.req.query("from");
  const to = c.req.query("to");
  const fromIso = from ? parseInstant(from) : undefined;
  const toIso = to ? parseInstant(/^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to}T23:59:59.999Z` : to) : undefined;
  if ((from && !fromIso) || (to && !toIso)) {
    return c.json({ error: "from/to must be ISO timestamps or YYYY-MM-DD" }, 400);
  }
  const limit = Math.min(25, Math.max(1, Number(c.req.query("limit")) || 10));
  const all = ["1", "true"].includes(c.req.query("all") ?? "");
  const ids = await mealsToReanalyze(c.env, { from: fromIso ?? undefined, to: toIso ?? undefined, all });
  const batch = ids.slice(0, limit);
  const results: { id: string; ok: boolean; code?: string; error?: string }[] = [];
  for (const id of batch) {
    try {
      await analyzeMealById(c.env, id);
      results.push({ id, ok: true });
    } catch (err) {
      const e = classifyError(err);
      results.push({ id, ok: false, code: e.code, error: e.message });
      if (e.code === "model_unavailable" || e.code === "rate_limited") break;
    }
  }
  const done = results.length;
  return c.json({
    analyzed: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    // Re-running everything: what wasn't reached. Missing only: what is still unanalyzed.
    remaining: all ? ids.length - done : ids.length - results.filter((r) => r.ok).length,
    results,
  });
});

meals.get("/:id", async (c) => {
  const meal = await getMeal(c.env.DB, c.req.param("id"));
  if (!meal) {
    return c.json({ error: "Not found" }, 404);
  }
  return c.json(meal);
});

meals.post("/", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const form = await c.req.formData();
  // Accept any ISO timestamp with an offset; store UTC so string range
  // filters and local-day bucketing stay correct.
  const eatenAt = parseInstant(form.get("eaten_at"));
  if (!eatenAt) {
    return c.json({ error: "eaten_at is required: an ISO timestamp, e.g. 2026-12-05T12:30:00-08:00" }, 400);
  }

  const userNotes = form.get("user_notes");
  let mealType: string;
  let context: Partial<MealContext>;
  let placeInput: { tz?: string; city?: string | null };
  try {
    mealType = parseMealType(form.get("meal_type"));
    context = parseMealContext(contextFromForm(form));
    placeInput = parsePlaceInput(form.get("tz"), form.get("city") ?? undefined);
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "Invalid meal context" }, 400);
  }
  const now = new Date().toISOString();
  const mealId = crypto.randomUUID();
  const place = await resolvePlace(c.env, placeInput, eatenAt);

  await c.env.DB.prepare(
    `INSERT INTO meal_entries (id, eaten_at, meal_type, user_notes, dietitian_notes,
       hunger_before, fullness_after, location, mood, portion_pct, skipped, share_pct, servings_total, tz, city, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      mealId,
      eatenAt,
      mealType,
      typeof userNotes === "string" ? userNotes : null,
      context.hunger_before ?? null,
      context.fullness_after ?? null,
      context.location ?? null,
      context.mood ?? null,
      context.portion_pct ?? null,
      context.skipped ?? 0,
      context.share_pct ?? null,
      context.servings_total ?? null,
      place?.tz ?? null,
      place?.city ?? null,
      actorOf(c),
      now,
      now,
    )
    .run();

  const photoEntries = form.getAll("photos");
  const photoTimestamps = form.getAll("photo_taken_at").map(String);

  for (let i = 0; i < photoEntries.length; i++) {
    const entry = photoEntries[i];
    if (typeof entry === "string") continue;
    const file = entry as File;
    const photoId = crypto.randomUUID();
    const r2Key = `meals/${mealId}/${photoId}`;
    const takenAt = parseInstant(photoTimestamps[i]) ?? new Date().toISOString();

    await c.env.PHOTOS.put(r2Key, file.stream(), {
      httpMetadata: { contentType: resolveImageMimeType(file) },
    });

    await c.env.DB.prepare(
      "INSERT INTO meal_photos (id, meal_entry_id, r2_key, photo_taken_at, display_order) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(photoId, mealId, r2Key, takenAt, i)
      .run();
  }

  const meal = await getMeal(c.env.DB, mealId);
  await emitEvent(c.env, "meal.created", {
    actor: actorOf(c),
    meal_id: mealId,
    data: { meal_type: mealType, eaten_at: eatenAt, photos: meal?.photos.length ?? 0 },
  });
  return c.json(meal, 201);
});

meals.patch("/:id", async (c) => {
  const role = c.get("role");
  const mealId = c.req.param("id");
  const existing = await getMeal(c.env.DB, mealId);
  if (!existing) {
    return c.json({ error: "Not found" }, 404);
  }

  const body = await c.req.json<{
    eaten_at?: string;
    meal_type?: string;
    user_notes?: string | null;
    dietitian_notes?: string | null;
  } & Record<string, unknown>>();

  let context: Partial<MealContext>;
  try {
    context = parseMealContext(body);
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "Invalid meal context" }, 400);
  }
  const contextKeys = Object.keys(context) as (keyof MealContext)[];
  let placeInput: { tz?: string; city?: string | null };
  try {
    placeInput = parsePlaceInput(body.tz, body.city);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  const placeChanged = placeInput.tz !== undefined || placeInput.city !== undefined;

  if (role === "dietitian") {
    if (
      body.eaten_at !== undefined ||
      body.user_notes !== undefined ||
      body.meal_type !== undefined ||
      contextKeys.length > 0 ||
      placeChanged
    ) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const now = new Date().toISOString();
    await c.env.DB.prepare(
      "UPDATE meal_entries SET dietitian_notes = ?, updated_at = ? WHERE id = ?",
    )
      .bind(body.dietitian_notes ?? null, now, mealId)
      .run();
  } else {
    const now = new Date().toISOString();
    let eatenAt = existing.eaten_at;
    if (body.eaten_at !== undefined) {
      const parsed = parseInstant(body.eaten_at);
      if (!parsed) {
        return c.json({ error: "eaten_at must be an ISO timestamp, e.g. 2026-12-05T12:30:00-08:00" }, 400);
      }
      eatenAt = parsed;
    }
    let mealType: string;
    try {
      mealType =
        body.meal_type !== undefined
          ? parseMealTypeFromJson(body.meal_type, existing.meal_type)
          : existing.meal_type;
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Invalid meal_type" }, 400);
    }
    await c.env.DB.prepare(
      "UPDATE meal_entries SET eaten_at = ?, meal_type = ?, user_notes = ?, dietitian_notes = ?, updated_at = ? WHERE id = ?",
    )
      .bind(
        eatenAt,
        mealType,
        body.user_notes !== undefined ? body.user_notes : existing.user_notes,
        body.dietitian_notes !== undefined
          ? body.dietitian_notes
          : existing.dietitian_notes,
        now,
        mealId,
      )
      .run();
    if (placeChanged) {
      // A new tz without a city derives the city from the zone.
      const tz = placeInput.tz ?? existing.tz;
      const city =
        placeInput.city !== undefined
          ? placeInput.city
          : placeInput.tz
            ? (await resolvePlace(c.env, { tz: placeInput.tz }, eatenAt))?.city ?? null
            : existing.city;
      await c.env.DB.prepare("UPDATE meal_entries SET tz = ?, city = ? WHERE id = ?")
        .bind(tz, city, mealId)
        .run();
    }
    if (contextKeys.length) {
      // Column names come from the fixed MEAL_CONTEXT_FIELDS whitelist.
      await c.env.DB.prepare(
        `UPDATE meal_entries SET ${contextKeys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`,
      )
        .bind(...contextKeys.map((k) => context[k] ?? null), mealId)
        .run();
      if (contextKeys.includes("share_pct") || contextKeys.includes("servings_total")) {
        await reshareAnalysis(c.env, mealId);
      }
    }
  }

  const meal = await getMeal(c.env.DB, mealId);
  await emitEvent(c.env, "meal.updated", {
    actor: actorOf(c),
    meal_id: mealId,
    data: { fields: Object.keys(body).filter((k) => body[k] !== undefined) },
  });
  return c.json(meal);
});

meals.delete("/:id", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const mealId = c.req.param("id");
  const existing = await getMeal(c.env.DB, mealId);
  if (!existing) {
    return c.json({ error: "Not found" }, 404);
  }

  await deleteMealPhotosFromR2(c.env.PHOTOS, existing.photos);
  await c.env.DB.prepare("DELETE FROM meal_entries WHERE id = ?")
    .bind(mealId)
    .run();
  await emitEvent(c.env, "meal.deleted", {
    actor: actorOf(c),
    meal_id: mealId,
    data: { meal_type: existing.meal_type, eaten_at: existing.eaten_at, created_by: existing.created_by },
  });

  return c.json({ ok: true });
});

meals.post("/:id/photos", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const mealId = c.req.param("id");
  const existing = await getMeal(c.env.DB, mealId);
  if (!existing) {
    return c.json({ error: "Not found" }, 404);
  }

  const form = await c.req.formData();
  const photoEntries = form.getAll("photos");
  const photoTimestamps = form.getAll("photo_taken_at").map(String);
  let order = existing.photos.length;

  for (let i = 0; i < photoEntries.length; i++) {
    const entry = photoEntries[i];
    if (typeof entry === "string") continue;
    const file = entry as File;
    const photoId = crypto.randomUUID();
    const r2Key = `meals/${mealId}/${photoId}`;
    const takenAt = parseInstant(photoTimestamps[i]) ?? new Date().toISOString();

    await c.env.PHOTOS.put(r2Key, file.stream(), {
      httpMetadata: { contentType: resolveImageMimeType(file) },
    });

    await c.env.DB.prepare(
      "INSERT INTO meal_photos (id, meal_entry_id, r2_key, photo_taken_at, display_order) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(photoId, mealId, r2Key, takenAt, order++)
      .run();
  }
  // A text-only estimate is superseded once photos exist: re-analyze from them.
  await c.env.DB.prepare(
    `UPDATE meal_entries SET ai_analysis = NULL, ai_analyzed_at = NULL, ai_attempts = 0, ai_error = NULL, ai_error_code = NULL
     WHERE id = ? AND json_extract(ai_analysis, '$.source') = 'text'`,
  )
    .bind(mealId)
    .run();

  const meal = await getMeal(c.env.DB, mealId);
  return c.json(meal, 201);
});

meals.get("/:id/comments", async (c) => {
  const mealId = c.req.param("id");
  const { results } = await c.env.DB.prepare(
    "SELECT id, meal_entry_id, author_role, body, created_at FROM meal_comments WHERE meal_entry_id = ? ORDER BY created_at ASC",
  )
    .bind(mealId)
    .all();
  return c.json(results ?? []);
});

meals.post("/:id/comments", async (c) => {
  const mealId = c.req.param("id");
  const existing = await getMeal(c.env.DB, mealId);
  if (!existing) {
    return c.json({ error: "Not found" }, 404);
  }

  const body = await c.req.json<{ body?: string }>();
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text) {
    return c.json({ error: "Comment cannot be empty" }, 400);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const authorRole = c.get("role");

  await c.env.DB.prepare(
    "INSERT INTO meal_comments (id, meal_entry_id, author_role, body, created_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(id, mealId, authorRole, text, now)
    .run();

  await emitEvent(c.env, "comment.added", {
    actor: actorOf(c),
    meal_id: mealId,
    ref_id: id,
    data: { author_role: authorRole, body: text.slice(0, 500), meal_type: existing.meal_type },
  });
  const to = otherRole(authorRole);
  if (to) {
    c.executionCtx.waitUntil(
      notifyRole(c.env, to, {
        title: `${authorRole === "dietitian" ? "Dietitian" : "Client"} commented on ${existing.meal_type}`,
        body: text.slice(0, 160),
        url: `/review?tab=diary&meal=${mealId}`,
      }),
    );
  }
  return c.json(
    {
      id,
      meal_entry_id: mealId,
      author_role: authorRole,
      body: text,
      created_at: now,
    },
    201,
  );
});

/**
 * POST /api/meals/:id/analyze (owner) — run (or re-run) the AI estimate.
 * On failure answers 422 with { error, code, retryable, attempts } and the
 * error is stored on the meal (ai_error / ai_error_code) for later reads.
 */
meals.post("/:id/analyze", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }
  const mealId = c.req.param("id");
  const existing = await getMeal(c.env.DB, mealId);
  if (!existing) return c.json({ error: "Not found" }, 404);
  try {
    await analyzeMealById(c.env, mealId);
    return c.json(await getMeal(c.env.DB, mealId));
  } catch (err) {
    const e = classifyError(err);
    const status = e.code === "no_photos" || e.code === "photos_missing" ? 400 : 422;
    return c.json(
      {
        error: e.message,
        code: e.code,
        retryable: e.retryable,
        attempts: (existing.ai_attempts ?? 0) + 1,
        model: MEAL_VISION_MODEL,
      },
      status,
    );
  }
});

/**
 * POST /api/meals/:id/nutrition (dietitian or owner) — correct the AI's
 * numbers. Body: { kcal?, protein_g?, carb_g?, fat_g?, fiber_g?, note? }; at
 * least one number. kcal defaults to 4·carb + 4·protein + 9·fat when all
 * three grams are given. Totals and goals use the correction; the AI
 * estimate stays in ai_analysis. DELETE removes the correction.
 */
meals.post("/:id/nutrition", async (c) => {
  const role = c.get("role");
  if (role !== "owner" && role !== "dietitian") return c.json({ error: "Forbidden" }, 403);
  const mealId = c.req.param("id");
  if (!(await getMeal(c.env.DB, mealId))) return c.json({ error: "Not found" }, 404);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  const limits: Record<string, number> = { kcal: 6000, protein_g: 400, carb_g: 800, fat_g: 400, fiber_g: 150 };
  const out: Record<string, number | string | null> = {};
  for (const [key, max] of Object.entries(limits)) {
    const v = body[key];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max) {
      return c.json({ error: `${key} must be a number between 0 and ${max}` }, 400);
    }
    out[key] = Math.round(n);
  }
  if (!Object.keys(out).length) {
    return c.json({ error: "Provide at least one of kcal, protein_g, carb_g, fat_g, fiber_g" }, 400);
  }
  if (out.kcal == null && out.carb_g != null && out.protein_g != null && out.fat_g != null) {
    out.kcal = Math.round((out.carb_g as number) * 4 + (out.protein_g as number) * 4 + (out.fat_g as number) * 9);
  }
  out.note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;
  out.by = role;
  out.at = new Date().toISOString();
  await c.env.DB.prepare("UPDATE meal_entries SET nutrition_override = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(out), out.at, mealId)
    .run();
  await emitEvent(c.env, "meal.nutrition_corrected", { actor: actorOf(c), meal_id: mealId, data: out });
  const to = otherRole(role);
  if (to) {
    c.executionCtx.waitUntil(
      notifyRole(c.env, to, {
        title: "Meal nutrition corrected",
        body: [out.kcal != null ? `${out.kcal} kcal` : null, out.protein_g != null ? `${out.protein_g} g protein` : null, out.note]
          .filter(Boolean)
          .join(" · "),
        url: `/review?tab=diary&meal=${mealId}`,
      }),
    );
  }
  return c.json(await getMeal(c.env.DB, mealId));
});

meals.delete("/:id/nutrition", async (c) => {
  const role = c.get("role");
  if (role !== "owner" && role !== "dietitian") return c.json({ error: "Forbidden" }, 403);
  const mealId = c.req.param("id");
  if (!(await getMeal(c.env.DB, mealId))) return c.json({ error: "Not found" }, 404);
  await c.env.DB.prepare("UPDATE meal_entries SET nutrition_override = NULL, updated_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), mealId)
    .run();
  return c.json(await getMeal(c.env.DB, mealId));
});

export default meals;
