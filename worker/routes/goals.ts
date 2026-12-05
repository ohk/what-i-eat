import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import { GOAL_BY_KEY, loadGoals, parseGoalTarget, type GoalKey } from "../lib/goals";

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
 * PUT /api/goals { goals: [{ key, target?, enabled? }] }
 * Dietitian or owner. `target` for time goals accepts "20:00" or minutes.
 */
goals.put("/", async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    goals?: Array<{ key?: string; target?: unknown; enabled?: unknown }>;
  } | null;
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
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO goals (key, target, enabled, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET target = excluded.target, enabled = excluded.enabled,
           updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      ).bind(def.key, target, enabled ? 1 : 0, now, role),
    );
  }
  await c.env.DB.batch(stmts);
  return c.json({ goals: await loadGoals(c.env.DB) });
});

export default goals;
