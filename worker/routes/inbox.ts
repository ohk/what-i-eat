import { Hono } from "hono";
import type { Env, Role } from "../types";
import { actorOf, getAccessKey, validateKey } from "../lib/auth";
import { addDays, parseInstant } from "../lib/tz";
import { GOAL_BY_KEY, formatGoalValue, type GoalKey } from "../lib/goals";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const inbox = new Hono<AppEnv>();

inbox.use("*", async (c, next) => {
  const key = getAccessKey(c);
  const role = key ? await validateKey(c, key) : null;
  if (!role) return c.json({ error: "Unauthorized" }, 401);
  c.set("role", role);
  await next();
});

export interface InboxItem {
  type: "comment" | "weekly_note" | "reflection" | "nutrition_correction" | "goal_change" | "plan_change" | "habits_change" | "portion" | "medication" | "visit";
  id: string;
  at: string;
  by: Role;
  title: string;
  body: string | null;
  meal_id: string | null;
  week_start: string | null;
  /** Web app path to open it. */
  url: string;
  unread: boolean;
}

/** Read cursor per actor, so an agent reading the inbox doesn't clear the owner's badge. */
async function lastRead(db: D1Database, role: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT last_read_at FROM inbox_reads WHERE role = ?")
    .bind(role)
    .first<{ last_read_at: string }>();
  return row?.last_read_at ?? null;
}

/** Week review URL with the meal open; windows are 7 days ending today. */
function mealUrl(mealId: string, eatenAt: string): string {
  const date = eatenAt.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const start = addDays(date, -3);
  const week = start >= addDays(today, -7) ? "" : `&week=${start}`;
  return `/review?tab=diary&meal=${mealId}${week}`;
}

function weekUrl(weekStart: string): string {
  const today = new Date().toISOString().slice(0, 10);
  return weekStart >= addDays(today, -7) ? "/review" : `/review?week=${weekStart}`;
}

function clip(text: string | null | undefined, n = 280): string | null {
  if (!text) return null;
  const t = text.trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

/**
 * Everything the other side wrote since `since` (default 30 days): meal
 * comments, the weekly note / reflection, nutrition corrections, goal changes
 * and visits. `unread` compares with the last POST /api/inbox/read.
 */
async function collect(db: D1Database, me: Role, since: string, readAt: string | null): Promise<InboxItem[]> {
  const other: Role = me === "owner" ? "dietitian" : "owner";
  const items: Omit<InboxItem, "unread">[] = [];

  const { results: comments } = await db
    .prepare(
      `SELECT c.id, c.meal_entry_id, c.body, c.created_at, m.meal_type, m.eaten_at
       FROM meal_comments c JOIN meal_entries m ON m.id = c.meal_entry_id
       WHERE c.author_role = ? AND c.created_at >= ? ORDER BY c.created_at DESC LIMIT 200`,
    )
    .bind(other, since)
    .all<{ id: string; meal_entry_id: string; body: string; created_at: string; meal_type: string; eaten_at: string }>();
  for (const r of comments ?? []) {
    items.push({
      type: "comment",
      id: r.id,
      at: r.created_at,
      by: other,
      title: `${other === "dietitian" ? "Dietitian" : "Client"} commented on ${r.meal_type} (${r.eaten_at.slice(0, 10)})`,
      body: clip(r.body),
      meal_id: r.meal_entry_id,
      week_start: null,
      url: mealUrl(r.meal_entry_id, r.eaten_at),
    });
  }

  if (other === "dietitian") {
    const { results } = await db
      .prepare(
        "SELECT week_start, dietitian_note, dietitian_note_updated_at FROM weekly_reviews WHERE dietitian_note IS NOT NULL AND dietitian_note_updated_at >= ?",
      )
      .bind(since)
      .all<{ week_start: string; dietitian_note: string; dietitian_note_updated_at: string }>();
    for (const r of results ?? []) {
      items.push({
        type: "weekly_note",
        id: `note:${r.week_start}`,
        at: r.dietitian_note_updated_at,
        by: "dietitian",
        title: `Dietitian's note for the 7 days from ${r.week_start}`,
        body: clip(r.dietitian_note),
        meal_id: null,
        week_start: r.week_start,
        url: weekUrl(r.week_start),
      });
    }
  } else {
    const { results } = await db
      .prepare(
        "SELECT week_start, client_reflection, client_reflection_at FROM weekly_reviews WHERE client_reflection IS NOT NULL AND client_reflection_at >= ?",
      )
      .bind(since)
      .all<{ week_start: string; client_reflection: string; client_reflection_at: string }>();
    for (const r of results ?? []) {
      let text: string | null = null;
      try {
        const v = JSON.parse(r.client_reflection) as Record<string, unknown>;
        text = [v.wins, v.struggles, v.focus_next]
          .filter((x): x is string => typeof x === "string" && !!x.trim())
          .join(" · ");
      } catch {
        text = null;
      }
      items.push({
        type: "reflection",
        id: `reflection:${r.week_start}`,
        at: r.client_reflection_at,
        by: "owner",
        title: `Client's reflection for the 7 days from ${r.week_start}`,
        body: clip(text),
        meal_id: null,
        week_start: r.week_start,
        url: weekUrl(r.week_start),
      });
    }
  }

  const { results: overrides } = await db
    .prepare(
      `SELECT id, meal_type, eaten_at, nutrition_override FROM meal_entries
       WHERE nutrition_override IS NOT NULL AND json_extract(nutrition_override, '$.by') = ?
         AND json_extract(nutrition_override, '$.at') >= ?`,
    )
    .bind(other, since)
    .all<{ id: string; meal_type: string; eaten_at: string; nutrition_override: string }>();
  for (const r of overrides ?? []) {
    const o = JSON.parse(r.nutrition_override) as Record<string, unknown>;
    const nums = [
      o.kcal != null ? `${o.kcal} kcal` : null,
      o.protein_g != null ? `P ${o.protein_g} g` : null,
      o.carb_g != null ? `C ${o.carb_g} g` : null,
      o.fat_g != null ? `F ${o.fat_g} g` : null,
      o.fiber_g != null ? `fiber ${o.fiber_g} g` : null,
    ].filter(Boolean);
    items.push({
      type: "nutrition_correction",
      id: `nutrition:${r.id}:${o.at}`,
      at: String(o.at),
      by: other,
      title: `Nutrition corrected on ${r.meal_type} (${r.eaten_at.slice(0, 10)})`,
      body: clip([nums.join(", "), typeof o.note === "string" ? o.note : null].filter(Boolean).join(" — ")),
      meal_id: r.id,
      week_start: null,
      url: mealUrl(r.id, r.eaten_at),
    });
  }

  const { results: changes } = await db
    .prepare("SELECT * FROM goal_changes WHERE changed_by = ? AND changed_at >= ? ORDER BY changed_at DESC LIMIT 100")
    .bind(other, since)
    .all<{ id: string; goal_key: string; old_target: number | null; new_target: number; old_enabled: number | null; new_enabled: number; reason: string | null; changed_at: string }>();
  for (const r of changes ?? []) {
    const def = GOAL_BY_KEY.get(r.goal_key as GoalKey);
    const fmt = (v: number | null) => (v == null ? "—" : def ? formatGoalValue(def, v) : String(v));
    const parts = [];
    if (r.old_target !== r.new_target) parts.push(`${fmt(r.old_target)} → ${fmt(r.new_target)}`);
    if ((r.old_enabled ?? 1) !== r.new_enabled) parts.push(r.new_enabled ? "turned on" : "turned off");
    items.push({
      type: "goal_change",
      id: r.id,
      at: r.changed_at,
      by: other,
      title: `Goal changed: ${def?.label ?? r.goal_key} ${parts.join(", ")}`,
      body: clip(r.reason),
      meal_id: null,
      week_start: null,
      url: "/review?tab=goals",
    });
  }

  const planRow = await db
    .prepare("SELECT value, updated_at FROM settings WHERE key = 'meal_plan' AND updated_by = ? AND updated_at >= ?")
    .bind(other, since)
    .first<{ value: string; updated_at: string }>();
  if (planRow) {
    let body: string | null = null;
    try {
      const p = JSON.parse(planRow.value) as { templates?: { meal_type: string }[]; favour?: string[]; limit?: string[] };
      body = [
        p.templates?.length ? `Templates: ${p.templates.map((t) => t.meal_type).join(", ")}` : null,
        p.favour?.length ? `Favour: ${p.favour.slice(0, 6).join(", ")}` : null,
        p.limit?.length ? `Limit: ${p.limit.slice(0, 6).join(", ")}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    } catch {
      body = null;
    }
    items.push({
      type: "plan_change",
      id: `plan:${planRow.updated_at}`,
      at: planRow.updated_at,
      by: other,
      title: "Meal plan updated",
      body: clip(body),
      meal_id: null,
      week_start: null,
      url: "/review?tab=goals",
    });
  }

  const habitsRow = await db
    .prepare("SELECT value, updated_at FROM settings WHERE key = 'habits' AND updated_by = ? AND updated_at >= ?")
    .bind(other, since)
    .first<{ value: string; updated_at: string }>();
  if (habitsRow) {
    let body: string | null = null;
    try {
      const list = JSON.parse(habitsRow.value) as { key: string; enabled: boolean; target_days: number }[];
      const on = list.filter((h) => h.enabled);
      body = on.length ? on.map((h) => `${h.key.replace(/_/g, " ")} ${h.target_days}/7`).join(" · ") : "All habit goals off";
    } catch {
      body = null;
    }
    items.push({ type: "habits_change", id: `habits:${habitsRow.updated_at}`, at: habitsRow.updated_at, by: other, title: "Habit goals updated", body: clip(body), meal_id: null, week_start: null, url: "/review?tab=goals" });
  }

  // Portion suggestions waiting for the dietitian; approvals for the owner.
  const portionSql =
    me === "dietitian"
      ? "SELECT id, name, grams, created_at AS at, created_by AS by, status FROM food_portions WHERE status = 'suggested' AND created_at >= ?"
      : "SELECT id, name, grams, approved_at AS at, approved_by AS by, status FROM food_portions WHERE status = 'approved' AND approved_by = 'dietitian' AND approved_at >= ?";
  const { results: portions } = await db.prepare(portionSql).bind(since).all<{ id: string; name: string; grams: number; at: string; by: string; status: string }>();
  for (const p of portions ?? []) {
    items.push({
      type: "portion",
      id: `portion:${p.id}:${p.status}`,
      at: p.at,
      by: other,
      title: me === "dietitian" ? `Portion suggested: ${p.name}` : `Portion approved: ${p.name}`,
      body: `${p.grams} g`,
      meal_id: null,
      week_start: null,
      url: "/review?tab=goals",
    });
  }

  if (me === "dietitian") {
    const { results: meds } = await db
      .prepare("SELECT id, name, dose, started_on, ended_on, updated_at FROM medications WHERE updated_at >= ? ORDER BY updated_at DESC LIMIT 20")
      .bind(since)
      .all<{ id: string; name: string; dose: string | null; started_on: string; ended_on: string | null; updated_at: string }>();
    for (const m of meds ?? []) {
      items.push({
        type: "medication",
        id: `med:${m.id}:${m.updated_at}`,
        at: m.updated_at,
        by: "owner",
        title: `Medication log: ${m.name}`,
        body: `${m.dose ? `${m.dose} · ` : ""}${m.started_on} → ${m.ended_on ?? "ongoing"}`,
        meal_id: null,
        week_start: null,
        url: "/progress",
      });
    }
  }

  const { results: visits } = await db
    .prepare("SELECT * FROM visits WHERE created_by = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 50")
    .bind(other, since)
    .all<{ id: string; date: string; weight_kg: number | null; notes: string | null; next_steps: string | null; created_at: string }>();
  for (const r of visits ?? []) {
    items.push({
      type: "visit",
      id: r.id,
      at: r.created_at,
      by: other,
      title: `Visit on ${r.date}${r.weight_kg != null ? ` · ${r.weight_kg} kg` : ""}`,
      body: clip([r.notes, r.next_steps ? `Next: ${r.next_steps}` : null].filter(Boolean).join(" — ")),
      meal_id: null,
      week_start: null,
      url: "/review",
    });
  }

  return items
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .map((i) => ({ ...i, unread: !readAt || i.at > readAt }));
}

/** GET /api/inbox?since=&unread=1 — what the other side wrote, newest first. */
inbox.get("/", async (c) => {
  const role = c.get("role");
  const sinceParam = c.req.query("since");
  const since = sinceParam ? parseInstant(sinceParam) : new Date(Date.now() - 30 * 86400_000).toISOString();
  if (!since) return c.json({ error: "since must be an ISO timestamp" }, 400);
  const readAt = await lastRead(c.env.DB, actorOf(c));
  let items = await collect(c.env.DB, role, since, readAt);
  if (["1", "true"].includes(c.req.query("unread") ?? "")) items = items.filter((i) => i.unread);
  return c.json({
    role,
    last_read_at: readAt,
    unread: items.filter((i) => i.unread).length,
    items,
  });
});

/** POST /api/inbox/read { at? } — mark everything up to `at` (default now) as read. */
inbox.post("/read", async (c) => {
  const body = ((await c.req.json().catch(() => ({}))) ?? {}) as { at?: unknown };
  const at = body.at != null ? parseInstant(body.at) : new Date().toISOString();
  if (!at) return c.json({ error: "at must be an ISO timestamp" }, 400);
  await c.env.DB.prepare(
    "INSERT INTO inbox_reads (role, last_read_at) VALUES (?, ?) ON CONFLICT (role) DO UPDATE SET last_read_at = excluded.last_read_at",
  )
    .bind(actorOf(c), at)
    .run();
  return c.json({ ok: true, last_read_at: at });
});

export default inbox;
