import { Hono } from "hono";
import type { Env, Role } from "../types";
import { actorOf, requireKey } from "../lib/auth";
import { emitEvent, listEvents, setSetting } from "../lib/events";
import { dataStatus, healthSyncStatus } from "../lib/data-status";
import { buildEnergyReport } from "../lib/energy";
import { viewerTimeZone } from "../lib/location";
import { loadPlan, parsePlan, savePlan } from "../lib/meal-plan";
import { notifyRole, otherRole } from "../lib/reminders";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

/** GET /api/events?since=<seq>&types=a,b&limit=100 — the agent's event feed. */
export const events = new Hono<AppEnv>();
events.use("*", requireKey);
events.get("/", async (c) => {
  const sinceRaw = c.req.query("since");
  const since = sinceRaw != null && sinceRaw !== "" ? Number(sinceRaw) : undefined;
  if (since != null && (!Number.isInteger(since) || since < 0)) return c.json({ error: "since must be a cursor (integer seq)" }, 400);
  const limit = Math.min(500, Math.max(1, Number(c.req.query("limit") ?? 100) || 100));
  const types = c.req.query("types")?.split(",").map((t) => t.trim()).filter(Boolean);
  const list = await listEvents(c.env.DB, { since, types, limit });
  const latest = await c.env.DB.prepare("SELECT MAX(seq) AS seq FROM events").first<{ seq: number | null }>();
  const cursor = list.length ? list[list.length - 1].seq : (since ?? latest?.seq ?? 0);
  return c.json({ events: list, cursor, has_more: since != null && list.length === limit });
});

/** GET /api/audit?actor=agent&limit=100 — write requests, newest first (owner/dietitian). */
export const audit = new Hono<AppEnv>();
audit.use("*", requireKey);
audit.get("/", async (c) => {
  if (actorOf(c) === "agent") return c.json({ error: "Forbidden" }, 403);
  const actor = c.req.query("actor");
  const limit = Math.min(500, Math.max(1, Number(c.req.query("limit") ?? 100) || 100));
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM audit_log ${actor ? "WHERE actor = ?" : ""} ORDER BY id DESC LIMIT ?`,
  )
    .bind(...(actor ? [actor, limit] : [limit]))
    .all();
  return c.json({ entries: results ?? [] });
});

/** GET /api/status — data health; GET /api/status/health — phone sync per metric. */
export const status = new Hono<AppEnv>();
status.use("*", requireKey);
status.get("/", async (c) => c.json(await dataStatus(c.env)));
status.get("/health", async (c) => c.json(await healthSyncStatus(c.env)));

/** GET /api/energy?days=28 — daily energy balance + weight trajectory; PUT /target sets the goal weight. */
export const energy = new Hono<AppEnv>();
energy.use("*", requireKey);
energy.get("/", async (c) => {
  const days = Math.min(90, Math.max(7, Number(c.req.query("days") ?? 28) || 28));
  const tz = await viewerTimeZone(c.env, c.req);
  return c.json(await buildEnergyReport(c.env, tz, days));
});
energy.put("/target", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { target_weight_kg?: unknown; reason?: unknown } | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  const kg = body.target_weight_kg === null ? null : Number(body.target_weight_kg);
  if (kg != null && (!Number.isFinite(kg) || kg < 30 || kg > 300)) {
    return c.json({ error: "target_weight_kg must be between 30 and 300 (or null to clear)" }, 400);
  }
  const role = c.get("role");
  if (kg == null) await c.env.DB.prepare("DELETE FROM settings WHERE key = 'target_weight_kg'").run();
  else await setSetting(c.env.DB, "target_weight_kg", String(Math.round(kg * 10) / 10), role);
  await emitEvent(c.env, "weight_target.changed", {
    actor: role,
    data: { target_weight_kg: kg, reason: typeof body.reason === "string" ? body.reason.slice(0, 500) : null },
  });
  return c.json({ target_weight_kg: kg != null ? Math.round(kg * 10) / 10 : null });
});

/** GET /api/plan — the dietitian's meal plan; PUT replaces it (dietitian or owner). */
export const plan = new Hono<AppEnv>();
plan.use("*", requireKey);
plan.get("/", async (c) => c.json(await loadPlan(c.env.DB)));
plan.put("/", async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let parsed;
  try {
    parsed = parsePlan(body);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  const role = c.get("role");
  const saved = await savePlan(c.env.DB, parsed, role);
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 500) : null;
  await emitEvent(c.env, "plan.changed", {
    actor: role,
    data: { templates: saved.templates.map((t) => t.meal_type), favour: saved.favour, limit: saved.limit, reason },
  });
  const to = otherRole(role);
  if (to) {
    c.executionCtx.waitUntil(
      notifyRole(c.env, to, { title: "Meal plan updated", body: reason ?? "Open Goals to see the plan.", url: "/review?tab=goals" }),
    );
  }
  return c.json(saved);
});
