import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import { cityFromTz, locationAt, ownerTimeZone, parsePlaceInput, type LocationRow } from "../lib/location";
import { parseInstant } from "../lib/tz";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const location = new Hono<AppEnv>();

location.use("*", async (c, next) => {
  const key = getAccessKey(c);
  const role = key ? await validateKey(c, key) : null;
  if (!role) return c.json({ error: "Unauthorized" }, 401);
  c.set("role", role);
  await next();
});

/**
 * GET /api/location — where the owner is now, plus the travel history
 * (newest first). `current` is null until a location is set; the home zone
 * from config is reported as `home_tz`.
 */
location.get("/", async (c) => {
  const now = new Date().toISOString();
  const current = await locationAt(c.env.DB, now);
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM locations ORDER BY started_at DESC LIMIT 200",
  ).all<LocationRow>();
  return c.json({
    current,
    tz: await ownerTimeZone(c.env),
    home_tz: c.env.USER_TIMEZONE ?? null,
    history: results ?? [],
  });
});

/**
 * PUT /api/location { tz, city?, country?, since? } (owner) — "I'm in Tokyo
 * now". `since` (ISO instant, default now) backdates the move, e.g. to the
 * landing time. Records sent afterwards without a tz use this place.
 */
location.put("/", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let place: { tz?: string; city?: string | null };
  try {
    place = parsePlaceInput(body.tz, body.city);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  if (!place.tz) return c.json({ error: "tz is required, e.g. Asia/Tokyo" }, 400);
  const now = new Date().toISOString();
  const since = body.since === undefined || body.since === null ? now : parseInstant(body.since);
  if (!since) return c.json({ error: "since must be an ISO timestamp" }, 400);
  const country =
    typeof body.country === "string" && body.country.trim() ? body.country.trim().slice(0, 80) : null;
  const row: LocationRow = {
    id: crypto.randomUUID(),
    started_at: since,
    tz: place.tz,
    city: place.city ?? cityFromTz(place.tz),
    country,
    created_at: now,
  };
  await c.env.DB.prepare(
    "INSERT INTO locations (id, started_at, tz, city, country, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(row.id, row.started_at, row.tz, row.city, row.country, row.created_at)
    .run();
  return c.json(row, 201);
});

/** DELETE /api/location/:id (owner) — remove a wrong entry from the history. */
location.delete("/:id", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const res = await c.env.DB.prepare("DELETE FROM locations WHERE id = ?").bind(c.req.param("id")).run();
  if (!res.meta.changes) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

export default location;
