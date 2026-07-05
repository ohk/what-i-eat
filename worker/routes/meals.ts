import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import {
  deleteMealPhotosFromR2,
  getMeal,
  listMeals,
} from "../lib/db";
import { parseMealType, parseMealTypeFromJson } from "../lib/meal-type";
import { resolveImageMimeType } from "../lib/image-mime";
import { analyzeMealPhotos } from "../lib/meal-analyze";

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
  const eatenAt = form.get("eaten_at");
  if (typeof eatenAt !== "string" || !eatenAt) {
    return c.json({ error: "eaten_at is required" }, 400);
  }

  const userNotes = form.get("user_notes");
  const mealType = parseMealType(form.get("meal_type"));
  const now = new Date().toISOString();
  const mealId = crypto.randomUUID();

  await c.env.DB.prepare(
    "INSERT INTO meal_entries (id, eaten_at, meal_type, user_notes, dietitian_notes, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)",
  )
    .bind(
      mealId,
      eatenAt,
      mealType,
      typeof userNotes === "string" ? userNotes : null,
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
    const takenAt =
      photoTimestamps[i] || new Date().toISOString();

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
  }>();

  if (role === "dietitian") {
    if (
      body.eaten_at !== undefined ||
      body.user_notes !== undefined ||
      body.meal_type !== undefined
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
    const mealType =
      body.meal_type !== undefined
        ? parseMealTypeFromJson(body.meal_type, existing.meal_type)
        : existing.meal_type;
    await c.env.DB.prepare(
      "UPDATE meal_entries SET eaten_at = ?, meal_type = ?, user_notes = ?, dietitian_notes = ?, updated_at = ? WHERE id = ?",
    )
      .bind(
        body.eaten_at ?? existing.eaten_at,
        mealType,
        body.user_notes !== undefined ? body.user_notes : existing.user_notes,
        body.dietitian_notes !== undefined
          ? body.dietitian_notes
          : existing.dietitian_notes,
        now,
        mealId,
      )
      .run();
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
    const takenAt = photoTimestamps[i] || new Date().toISOString();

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
