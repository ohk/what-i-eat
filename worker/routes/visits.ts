import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import { localDate, parseInstant } from "../lib/tz";
import { ownerTimeZone } from "../lib/location";
import { notifyRole, otherRole } from "../lib/reminders";
import { emitEvent } from "../lib/events";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const visits = new Hono<AppEnv>();

visits.use("*", async (c, next) => {
  const key = getAccessKey(c);
  const role = key ? await validateKey(c, key) : null;
  if (!role) return c.json({ error: "Unauthorized" }, 401);
  c.set("role", role);
  await next();
});

export interface VisitRow {
  id: string;
  visited_at: string;
  date: string;
  weight_kg: number | null;
  inbody_result_id: string | null;
  notes: string | null;
  next_steps: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/** Health-metric source for visit weigh-ins (kept apart from phone data). */
const VISIT_SOURCE = "visit";

function text(v: unknown, max = 4000): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

async function parseBody(env: Env, body: Record<string, unknown>, partial: boolean) {
  const out: Partial<Omit<VisitRow, "id" | "created_by" | "created_at" | "updated_at">> = {};
  if (body.visited_at !== undefined || !partial) {
    const at = body.visited_at == null ? new Date().toISOString() : parseInstant(body.visited_at);
    if (!at) throw new Error("visited_at must be an ISO timestamp");
    out.visited_at = at;
    out.date = localDate(at, await ownerTimeZone(env));
  }
  if (body.weight_kg !== undefined) {
    if (body.weight_kg === null) out.weight_kg = null;
    else {
      const w = Number(body.weight_kg);
      if (!Number.isFinite(w) || w < 20 || w > 400) throw new Error("weight_kg must be between 20 and 400");
      out.weight_kg = Math.round(w * 10) / 10;
    }
  }
  if (body.inbody_result_id !== undefined) {
    if (body.inbody_result_id === null) out.inbody_result_id = null;
    else {
      const id = String(body.inbody_result_id);
      const row = await env.DB.prepare("SELECT id FROM inbody_results WHERE id = ?").bind(id).first();
      if (!row) throw new Error("inbody_result_id not found");
      out.inbody_result_id = id;
    }
  }
  const notes = text(body.notes);
  if (notes !== undefined) out.notes = notes;
  const next = text(body.next_steps);
  if (next !== undefined) out.next_steps = next;
  return out;
}

/** Writes the visit weigh-in into health_metrics so trends and the week review pick it up. */
function weightStmt(env: Env, date: string, weight: number | null, now: string): D1PreparedStatement {
  if (weight == null) {
    return env.DB.prepare("DELETE FROM health_metrics WHERE metric = 'weight_kg' AND date = ? AND source = ?").bind(
      date,
      VISIT_SOURCE,
    );
  }
  return env.DB.prepare(
    `INSERT INTO health_metrics (id, metric, date, value, unit, source, created_at, updated_at)
     VALUES (?, 'weight_kg', ?, ?, 'kg', ?, ?, ?)
     ON CONFLICT (metric, date, source) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).bind(crypto.randomUUID(), date, weight, VISIT_SOURCE, now, now);
}

async function withInBody(env: Env, rows: VisitRow[]) {
  const ids = rows.map((r) => r.inbody_result_id).filter((x): x is string => !!x);
  const byId = new Map<string, Record<string, unknown>>();
  for (const id of ids) {
    const r = await env.DB.prepare(
      "SELECT id, measured_at, weight_kg, skeletal_muscle_mass_kg, body_fat_mass_kg, body_fat_percent, visceral_fat_level, inbody_score FROM inbody_results WHERE id = ?",
    )
      .bind(id)
      .first<Record<string, unknown>>()
      .catch(() => null);
    if (r) byId.set(id, r);
  }
  return rows.map((r) => ({ ...r, inbody: r.inbody_result_id ? (byId.get(r.inbody_result_id) ?? null) : null }));
}

/** GET /api/visits?from=&to= — visits, newest first (dates are YYYY-MM-DD, inclusive). */
visits.get("/", async (c) => {
  const from = c.req.query("from");
  const to = c.req.query("to");
  const where: string[] = [];
  const binds: string[] = [];
  if (from) {
    where.push("date >= ?");
    binds.push(from);
  }
  if (to) {
    where.push("date <= ?");
    binds.push(to);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM visits ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY visited_at DESC LIMIT 200`,
  )
    .bind(...binds)
    .all<VisitRow>();
  return c.json({ visits: await withInBody(c.env, results ?? []) });
});

/**
 * POST /api/visits { visited_at?, weight_kg?, inbody_result_id?, notes?, next_steps? }
 * (dietitian or owner). The weigh-in is stored as that day's weight (source
 * "visit"); attach an InBody scan by creating it first (POST /api/inbody).
 */
visits.post("/", async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let v;
  try {
    v = await parseBody(c.env, body, false);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  if (v.weight_kg == null && !v.inbody_result_id && !v.notes && !v.next_steps) {
    return c.json({ error: "Provide at least one of weight_kg, inbody_result_id, notes, next_steps" }, 400);
  }
  const now = new Date().toISOString();
  const row: VisitRow = {
    id: crypto.randomUUID(),
    visited_at: v.visited_at!,
    date: v.date!,
    weight_kg: v.weight_kg ?? null,
    inbody_result_id: v.inbody_result_id ?? null,
    notes: v.notes ?? null,
    next_steps: v.next_steps ?? null,
    created_by: c.get("role"),
    created_at: now,
    updated_at: now,
  };
  const stmts = [
    c.env.DB.prepare(
      `INSERT INTO visits (id, visited_at, date, weight_kg, inbody_result_id, notes, next_steps, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(row.id, row.visited_at, row.date, row.weight_kg, row.inbody_result_id, row.notes, row.next_steps, row.created_by, now, now),
  ];
  if (row.weight_kg != null) stmts.push(weightStmt(c.env, row.date, row.weight_kg, now));
  await c.env.DB.batch(stmts);
  await emitEvent(c.env, "visit.added", {
    actor: row.created_by as Role,
    ref_id: row.id,
    data: { date: row.date, weight_kg: row.weight_kg, inbody_result_id: row.inbody_result_id, next_steps: row.next_steps },
  });
  const to = otherRole(row.created_by);
  if (to) {
    c.executionCtx.waitUntil(
      notifyRole(c.env, to, {
        title: `Visit logged · ${row.date}`,
        body: [row.weight_kg != null ? `${row.weight_kg} kg` : null, row.next_steps].filter(Boolean).join(" · ") || "New visit notes",
        url: "/review",
      }),
    );
  }
  return c.json((await withInBody(c.env, [row]))[0], 201);
});

/** PATCH /api/visits/:id — change any field (same body as POST). */
visits.patch("/:id", async (c) => {
  const existing = await c.env.DB.prepare("SELECT * FROM visits WHERE id = ?").bind(c.req.param("id")).first<VisitRow>();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let v;
  try {
    v = await parseBody(c.env, body, true);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  const now = new Date().toISOString();
  const row: VisitRow = { ...existing, ...v, updated_at: now } as VisitRow;
  const stmts = [
    c.env.DB.prepare(
      `UPDATE visits SET visited_at = ?, date = ?, weight_kg = ?, inbody_result_id = ?, notes = ?, next_steps = ?, updated_at = ? WHERE id = ?`,
    ).bind(row.visited_at, row.date, row.weight_kg, row.inbody_result_id, row.notes, row.next_steps, now, row.id),
  ];
  if (existing.date !== row.date || existing.weight_kg !== row.weight_kg) {
    if (existing.weight_kg != null) stmts.push(weightStmt(c.env, existing.date, null, now));
    if (row.weight_kg != null) stmts.push(weightStmt(c.env, row.date, row.weight_kg, now));
  }
  await c.env.DB.batch(stmts);
  return c.json((await withInBody(c.env, [row]))[0]);
});

/** DELETE /api/visits/:id — removes the visit and its weigh-in (not the InBody scan). */
visits.delete("/:id", async (c) => {
  const existing = await c.env.DB.prepare("SELECT * FROM visits WHERE id = ?").bind(c.req.param("id")).first<VisitRow>();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const now = new Date().toISOString();
  const stmts = [c.env.DB.prepare("DELETE FROM visits WHERE id = ?").bind(existing.id)];
  if (existing.weight_kg != null) stmts.push(weightStmt(c.env, existing.date, null, now));
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

export default visits;
