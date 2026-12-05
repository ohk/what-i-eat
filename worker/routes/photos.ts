import { Hono } from "hono";
import type { Env, MealPhoto, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import { parseInstant } from "../lib/tz";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const photos = new Hono<AppEnv>();

photos.use("*", async (c, next) => {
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

async function getPhotoRow(
  db: D1Database,
  id: string,
): Promise<MealPhoto | null> {
  return db
    .prepare(
      "SELECT id, meal_entry_id, r2_key, photo_taken_at, display_order, rotation FROM meal_photos WHERE id = ?",
    )
    .bind(id)
    .first<MealPhoto>();
}

photos.get("/:id", async (c) => {
  const photoId = c.req.param("id");
  const row = await getPhotoRow(c.env.DB, photoId);
  if (!row) {
    return c.json({ error: "Not found" }, 404);
  }

  const object = await c.env.PHOTOS.get(row.r2_key);
  if (!object) {
    return c.json({ error: "Not found" }, 404);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Cache-Control", "private, max-age=3600");

  return new Response(object.body, { headers });
});

photos.patch("/:id", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const photoId = c.req.param("id");
  const row = await getPhotoRow(c.env.DB, photoId);
  if (!row) {
    return c.json({ error: "Not found" }, 404);
  }

  const body = await c.req.json<{
    photo_taken_at?: string;
    display_order?: number;
    rotation?: number;
  }>();

  let takenAt = row.photo_taken_at;
  if (body.photo_taken_at !== undefined) {
    const parsed = parseInstant(body.photo_taken_at);
    if (!parsed) {
      return c.json({ error: "photo_taken_at must be an ISO timestamp" }, 400);
    }
    takenAt = parsed;
  }

  const rotation =
    body.rotation === undefined
      ? row.rotation
      : ((Math.round(body.rotation / 90) * 90) % 360 + 360) % 360;

  await c.env.DB.prepare(
    "UPDATE meal_photos SET photo_taken_at = ?, display_order = ?, rotation = ? WHERE id = ?",
  )
    .bind(
      takenAt,
      body.display_order ?? row.display_order,
      rotation,
      photoId,
    )
    .run();

  const updated = await getPhotoRow(c.env.DB, photoId);
  return c.json(updated);
});

photos.delete("/:id", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const photoId = c.req.param("id");
  const row = await getPhotoRow(c.env.DB, photoId);
  if (!row) {
    return c.json({ error: "Not found" }, 404);
  }

  await c.env.PHOTOS.delete(row.r2_key);
  await c.env.DB.prepare("DELETE FROM meal_photos WHERE id = ?")
    .bind(photoId)
    .run();

  return c.json({ ok: true });
});

export default photos;
