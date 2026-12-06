import { Hono } from "hono";
import type { Env, Role } from "../types";
import { actorOf, getAccessKey, validateKey } from "../lib/auth";
import { emitEvent } from "../lib/events";
import { addDays, isDateString, localDate, parseInstant } from "../lib/tz";
import { parsePlaceInput, resolvePlace, viewerTimeZone } from "../lib/location";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const water = new Hono<AppEnv>();

/** Water total for a local calendar day (padded UTC window, then bucketed). */
async function localDayTotal(env: Env, date: string, tz: string): Promise<number> {
  const { results } = await env.DB.prepare(
    "SELECT logged_at, amount_ml FROM water_entries WHERE logged_at >= ? AND logged_at < ?",
  )
    .bind(`${addDays(date, -1)}T00:00:00.000Z`, `${addDays(date, 2)}T00:00:00.000Z`)
    .all<{ logged_at: string; amount_ml: number }>();
  return (results ?? [])
    .filter((r) => localDate(r.logged_at, tz) === date)
    .reduce((sum, r) => sum + r.amount_ml, 0);
}

water.use("*", async (c, next) => {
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

/** GET /api/water/trend — daily totals, days in the viewer's zone. */
water.get("/trend", async (c) => {
  const tz = await viewerTimeZone(c.env, c.req);
  const { results } = await c.env.DB.prepare(
    "SELECT logged_at, amount_ml FROM water_entries ORDER BY logged_at ASC",
  ).all<{ logged_at: string; amount_ml: number }>();
  const byDay = new Map<string, number>();
  for (const r of results ?? []) {
    const d = localDate(r.logged_at, tz);
    byDay.set(d, (byDay.get(d) ?? 0) + r.amount_ml);
  }
  return c.json([...byDay].map(([date, total_ml]) => ({ date, total_ml })));
});

water.get("/day", async (c) => {
  const date = c.req.query("date");
  if (!date) {
    return c.json({ error: "date is required" }, 400);
  }
  if (!isDateString(date)) {
    return c.json({ error: "date must be YYYY-MM-DD" }, 400);
  }
  const tz = await viewerTimeZone(c.env, c.req);
  return c.json({ date, timezone: tz, total_ml: await localDayTotal(c.env, date, tz) });
});

water.get("/", async (c) => {
  const from = c.req.query("from");
  const to = c.req.query("to");
  const clauses: string[] = [];
  const binds: unknown[] = [];
  if (from) {
    clauses.push("logged_at >= ?");
    binds.push(from);
  }
  if (to) {
    clauses.push("logged_at <= ?");
    binds.push(to);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  const { results } = await c.env.DB.prepare(
    `SELECT id, logged_at, amount_ml, tz, city, created_at FROM water_entries${where} ORDER BY logged_at DESC`,
  )
    .bind(...binds)
    .all();
  return c.json(results ?? []);
});

water.post("/", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const body = await c.req.json<{ amount_ml?: number; logged_at?: string; tz?: string; city?: string }>();
  let placeInput: { tz?: string; city?: string | null };
  try {
    placeInput = parsePlaceInput(body.tz, body.city);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  const amount = Number(body.amount_ml);
  if (!Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: "amount_ml must be a positive number" }, 400);
  }

  const now = new Date().toISOString();
  let loggedAt = now;
  if (body.logged_at !== undefined && body.logged_at !== null && body.logged_at !== "") {
    const parsed = parseInstant(body.logged_at);
    if (!parsed) {
      return c.json({ error: "logged_at must be an ISO timestamp, e.g. 2026-12-05T10:15:00-08:00" }, 400);
    }
    loggedAt = parsed;
  }
  const id = crypto.randomUUID();
  const place = await resolvePlace(c.env, placeInput, loggedAt);

  await c.env.DB.prepare(
    "INSERT INTO water_entries (id, logged_at, amount_ml, tz, city, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, loggedAt, Math.round(amount), place?.tz ?? null, place?.city ?? null, actorOf(c), now)
    .run();
  await emitEvent(c.env, "water.logged", { actor: actorOf(c), ref_id: id, data: { amount_ml: Math.round(amount), logged_at: loggedAt } });

  // Running total for the day in the viewer's zone (the owner's current
  // zone for agents that send no tz hint).
  const viewTz = await viewerTimeZone(c.env, c.req);
  const date = localDate(loggedAt, viewTz);
  const total = await localDayTotal(c.env, date, viewTz);

  return c.json(
    {
      id,
      logged_at: loggedAt,
      amount_ml: Math.round(amount),
      tz: place?.tz ?? null,
      city: place?.city ?? null,
      date,
      timezone: viewTz,
      total_ml: total,
    },
    201,
  );
});

water.delete("/:id", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }
  const id = c.req.param("id");
  await c.env.DB.prepare("DELETE FROM water_entries WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

export default water;
