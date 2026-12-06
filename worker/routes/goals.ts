import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import { emitEvent } from "../lib/events";
import { notifyRole, otherRole } from "../lib/reminders";
import { formatGoalValue, GOAL_BY_KEY, loadGoals, parseGoalTarget, type GoalKey } from "../lib/goals";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const goals = new Hono<AppEnv>();

goals.use("*", async (c, next) => {
  const key = getAccessKey(c);
  const role = key ? await validateKey(c, key) : null;
  if (!role) return c.json({ error: "Unauthorized" }, 401);
  c.set("role", role);
  await next();
});

/** GET /api/goals — every goal with its current target (defaults included). */
goals.get("/", async (c) => c.json({ goals: await loadGoals(c.env.DB) }));

/**
 * GET /api/goals/history?key=&limit= — every goal change, newest first:
 * old → new target/enabled, who, when and why.
 */
goals.get("/history", async (c) => {
  const key = c.req.query("key");
  const limit = Math.min(500, Math.max(1, Number(c.req.query("limit")) || 100));
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM goal_changes ${key ? "WHERE goal_key = ?" : ""} ORDER BY changed_at DESC LIMIT ?`,
  )
    .bind(...(key ? [key, limit] : [limit]))
    .all<{
      id: string;
      goal_key: string;
      old_target: number | null;
      new_target: number;
      old_enabled: number | null;
      new_enabled: number;
      reason: string | null;
      changed_by: string;
      changed_at: string;
    }>();
  return c.json({
    changes: (results ?? []).map((r) => {
      const def = GOAL_BY_KEY.get(r.goal_key as GoalKey);
      return {
        ...r,
        old_enabled: r.old_enabled == null ? null : r.old_enabled === 1,
        new_enabled: r.new_enabled === 1,
        label: def?.label ?? r.goal_key,
        old_display: def && r.old_target != null ? formatGoalValue(def, r.old_target) : null,
        new_display: def ? formatGoalValue(def, r.new_target) : String(r.new_target),
      };
    }),
  });
});

/**
 * PUT /api/goals { goals: [{ key, target?, enabled?, reason? }], reason? }
 * Dietitian or owner. `target` for time goals accepts "20:00" or minutes.
 * Each actual change is logged (GET /api/goals/history) with the reason.
 */
goals.put("/", async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    goals?: Array<{ key?: string; target?: unknown; enabled?: unknown; reason?: unknown }>;
    reason?: unknown;
  } | null;
  const cleanReason = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 500) : null);
  if (!body || !Array.isArray(body.goals) || !body.goals.length) {
    return c.json({ error: "Provide goals: [{ key, target?, enabled? }]" }, 400);
  }
  const current = new Map((await loadGoals(c.env.DB)).map((g) => [g.key, g]));
  const now = new Date().toISOString();
  const role = c.get("role");
  const stmts: D1PreparedStatement[] = [];
  for (const item of body.goals) {
    const def = GOAL_BY_KEY.get(item.key as GoalKey);
    if (!def) return c.json({ error: `Unknown goal: ${item.key}` }, 400);
    const existing = current.get(def.key)!;
    let target = existing.target;
    if (item.target !== undefined) {
      const parsed = parseGoalTarget(def, item.target);
      if (parsed == null) {
        return c.json(
          { error: `${def.key}: target must be between ${def.min} and ${def.max}${def.format === "time" ? " (minutes) or HH:MM" : ""}` },
          400,
        );
      }
      target = parsed;
    }
    const enabled = item.enabled === undefined ? existing.enabled : Boolean(item.enabled);
    if (target !== existing.target || enabled !== existing.enabled) {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO goal_changes (id, goal_key, old_target, new_target, old_enabled, new_enabled, reason, changed_by, changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          crypto.randomUUID(),
          def.key,
          existing.target,
          target,
          existing.enabled ? 1 : 0,
          enabled ? 1 : 0,
          cleanReason(item.reason) ?? cleanReason(body.reason),
          role,
          now,
        ),
      );
    }
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO goals (key, target, enabled, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET target = excluded.target, enabled = excluded.enabled,
           updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      ).bind(def.key, target, enabled ? 1 : 0, now, role),
    );
  }
  await c.env.DB.batch(stmts);
  const changed = stmts.length > body.goals.length;
  if (changed) {
    await emitEvent(c.env, "goal.changed", {
      actor: role,
      data: { reason: cleanReason(body.reason), keys: body.goals.map((g: { key?: unknown }) => g.key) },
    });
  }
  const to = otherRole(role);
  if (changed && to) {
    c.executionCtx.waitUntil(
      notifyRole(c.env, to, {
        title: "Goals updated",
        body: cleanReason(body.reason) ?? "Open the Goals tab to see what changed.",
        url: "/review?tab=goals",
      }),
    );
  }
  return c.json({ goals: await loadGoals(c.env.DB) });
});

export default goals;
