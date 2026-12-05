import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import { cityFromTz, locationAt, ownerTimeZone, parsePlaceInput, type LocationRow } from "../lib/location";
import { isValidTimeZone, parseInstant } from "../lib/tz";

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

/**
 * POST /api/location/backfill { dry_run?, overwrite?, from?, to? } (owner) —
 * tag existing meals, water and InBody results with the place they were
 * logged in, using the location history (and the home zone before the first
 * entry). Only rows without a tz are touched unless overwrite is true. Add
 * past moves first with PUT /api/location { tz, since }.
 */
location.post("/backfill", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const body = ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  const dryRun = body.dry_run === true;
  const overwrite = body.overwrite === true;
  const from = body.from != null ? parseInstant(body.from) : null;
  const to = body.to != null ? parseInstant(body.to) : null;
  if ((body.from != null && !from) || (body.to != null && !to)) {
    return c.json({ error: "from/to must be ISO timestamps" }, 400);
  }
  const { results: locs } = await c.env.DB.prepare(
    "SELECT * FROM locations ORDER BY started_at ASC",
  ).all<LocationRow>();
  const history = locs ?? [];
  const home = isValidTimeZone(c.env.USER_TIMEZONE) ? c.env.USER_TIMEZONE : null;
  const placeAt = (instant: string): { tz: string; city: string | null } | null => {
    let hit: LocationRow | null = null;
    for (const l of history) {
      if (l.started_at <= instant) hit = l;
      else break;
    }
    if (hit) return { tz: hit.tz, city: hit.city ?? cityFromTz(hit.tz) };
    return home ? { tz: home, city: cityFromTz(home) } : null;
  };

  const tables = [
    { table: "meal_entries", at: "eaten_at" },
    { table: "water_entries", at: "logged_at" },
    { table: "inbody_results", at: "measured_at" },
  ] as const;
  const report: Record<string, { updated: number; skipped_no_place: number; by_tz: Record<string, number> }> = {};
  const stmts: D1PreparedStatement[] = [];
  for (const { table, at } of tables) {
    const where = [overwrite ? "1 = 1" : "tz IS NULL"];
    const binds: string[] = [];
    if (from) {
      where.push(`${at} >= ?`);
      binds.push(from);
    }
    if (to) {
      where.push(`${at} <= ?`);
      binds.push(to);
    }
    const { results } = await c.env.DB.prepare(
      `SELECT id, ${at} AS at FROM ${table} WHERE ${where.join(" AND ")}`,
    )
      .bind(...binds)
      .all<{ id: string; at: string }>();
    const r = { updated: 0, skipped_no_place: 0, by_tz: {} as Record<string, number> };
    for (const row of results ?? []) {
      const instant = parseInstant(row.at) ?? row.at;
      const place = placeAt(instant);
      if (!place) {
        r.skipped_no_place += 1;
        continue;
      }
      r.updated += 1;
      r.by_tz[place.tz] = (r.by_tz[place.tz] ?? 0) + 1;
      stmts.push(
        c.env.DB.prepare(`UPDATE ${table} SET tz = ?, city = ? WHERE id = ?`).bind(place.tz, place.city, row.id),
      );
    }
    report[table] = r;
  }
  if (!dryRun) {
    for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  }
  return c.json({
    dry_run: dryRun,
    home_tz: home,
    locations: history.length,
    tables: report,
    hint: history.length
      ? undefined
      : "No location history yet: add past moves with PUT /api/location { tz, since } first, or set the home zone.",
  });
});

/** DELETE /api/location/:id (owner) — remove a wrong entry from the history. */
location.delete("/:id", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const res = await c.env.DB.prepare("DELETE FROM locations WHERE id = ?").bind(c.req.param("id")).run();
  if (!res.meta.changes) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

export default location;
