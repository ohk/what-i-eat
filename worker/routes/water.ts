import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const water = new Hono<AppEnv>();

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

water.get("/trend", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT substr(logged_at, 1, 10) AS date, SUM(amount_ml) AS total_ml
     FROM water_entries
     GROUP BY date
     ORDER BY date ASC`,
  ).all<{ date: string; total_ml: number }>();
  return c.json(results ?? []);
});

water.get("/day", async (c) => {
  const date = c.req.query("date");
  if (!date) {
    return c.json({ error: "date is required" }, 400);
  }
  const row = await c.env.DB.prepare(
    `SELECT SUM(amount_ml) AS total_ml FROM water_entries WHERE substr(logged_at, 1, 10) = ?`,
  )
    .bind(date)
    .first<{ total_ml: number | null }>();
  return c.json({ date, total_ml: row?.total_ml ?? 0 });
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
    `SELECT id, logged_at, amount_ml, created_at FROM water_entries${where} ORDER BY logged_at DESC`,
  )
    .bind(...binds)
    .all();
  return c.json(results ?? []);
});

water.post("/", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const body = await c.req.json<{ amount_ml?: number; logged_at?: string }>();
  const amount = Number(body.amount_ml);
  if (!Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: "amount_ml must be a positive number" }, 400);
  }

  const now = new Date().toISOString();
  const loggedAt =
    typeof body.logged_at === "string" && body.logged_at ? body.logged_at : now;
  const id = crypto.randomUUID();

  await c.env.DB.prepare(
    "INSERT INTO water_entries (id, logged_at, amount_ml, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(id, loggedAt, Math.round(amount), now)
    .run();

  const date = loggedAt.slice(0, 10);
  const row = await c.env.DB.prepare(
    `SELECT SUM(amount_ml) AS total_ml FROM water_entries WHERE substr(logged_at, 1, 10) = ?`,
  )
    .bind(date)
    .first<{ total_ml: number | null }>();

  return c.json({ date, total_ml: row?.total_ml ?? 0 }, 201);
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
