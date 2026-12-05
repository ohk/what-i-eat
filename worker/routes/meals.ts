import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import {
  deleteMealPhotosFromR2,
  getMeal,
  listMeals,
} from "../lib/db";
import { parseMealType, parseMealTypeFromJson } from "../lib/meal-type";
import { parseInstant } from "../lib/tz";
import { parsePlaceInput, resolvePlace } from "../lib/location";
import { resolveImageMimeType } from "../lib/image-mime";
import { analyzeMealPhotos } from "../lib/meal-analyze";
import { contextFromForm, parseMealContext, type MealContext } from "../lib/meal-context";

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

meals.get("/whoami", (c) => c.json({ role: c.get("role") }));

meals.get("/", async (c) => {
  const data = await listMeals(c.env.DB, {
    q: c.req.query("q"),
    meal_type: c.req.query("meal_type"),
    from: c.req.query("from"),
    to: c.req.query("to"),
  });
  return c.json(data);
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
       hunger_before, fullness_after, location, mood, portion_pct, skipped, tz, city, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      place?.tz ?? null,
      place?.city ?? null,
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
    }
  }

  const meal = await getMeal(c.env.DB, mealId);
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

meals.post("/:id/analyze", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const mealId = c.req.param("id");
  const existing = await getMeal(c.env.DB, mealId);
  if (!existing) {
    return c.json({ error: "Not found" }, 404);
  }

  if (!existing.photos.length) {
    return c.json({ error: "This meal has no photos to analyze." }, 400);
  }

  try {
    const images = [];
    for (const photo of existing.photos) {
      const object = await c.env.PHOTOS.get(photo.r2_key);
      if (!object) continue;
      images.push({
        bytes: new Uint8Array(await object.arrayBuffer()),
        mimeType: object.httpMetadata?.contentType ?? "image/jpeg",
      });
    }

    if (!images.length) {
      return c.json({ error: "Could not load any photos for this meal." }, 400);
    }

    const analysis = await analyzeMealPhotos(
      c.env.AI,
      images,
      existing.user_notes,
    );
    const now = new Date().toISOString();

    await c.env.DB.prepare(
      "UPDATE meal_entries SET ai_analysis = ?, ai_analyzed_at = ?, updated_at = ? WHERE id = ?",
    )
      .bind(JSON.stringify(analysis), now, now, mealId)
      .run();

    const meal = await getMeal(c.env.DB, mealId);
    return c.json(meal);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("agree")) {
      return c.json(
        {
          error:
            "Workers AI needs a one-time model license acceptance. Retry in a few seconds.",
        },
        422,
      );
    }
    return c.json(
      { error: message || "AI analysis failed. Try again." },
      422,
    );
  }
});

export default meals;
