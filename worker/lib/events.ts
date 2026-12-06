import type { Actor, Env } from "../types";

/** Event types agents can subscribe to (GET /api/events). */
export type EventType =
  | "meal.created"
  | "meal.updated"
  | "meal.deleted"
  | "meal.analyzed"
  | "meal.analysis_failed"
  | "meal.nutrition_corrected"
  | "comment.added"
  | "water.logged"
  | "checkin.saved"
  | "checkin.missing"
  | "goal.changed"
  | "plan.changed"
  | "weight_target.changed"
  | "inbody.added"
  | "visit.added"
  | "week.note"
  | "week.reflection"
  | "week.summary_ready"
  | "attention.raised"
  | "habits.changed"
  | "nudge.fired"
  | "medication.changed"
  | "food_portion.changed"
  | "backup.created"
  | "week.note_draft_ready"
  | "webhook.test";

export const EVENT_TYPES: EventType[] = [
  "meal.created", "meal.updated", "meal.deleted", "meal.analyzed", "meal.analysis_failed",
  "meal.nutrition_corrected", "comment.added", "water.logged", "checkin.saved", "checkin.missing",
  "goal.changed", "plan.changed", "weight_target.changed", "inbody.added", "visit.added", "week.note",
  "week.reflection", "week.summary_ready", "attention.raised", "habits.changed", "nudge.fired",
  "medication.changed", "food_portion.changed", "backup.created", "week.note_draft_ready", "webhook.test",
];

export interface AppEvent {
  seq: number;
  type: EventType;
  at: string;
  actor: Actor | "system" | null;
  meal_id: string | null;
  ref_id: string | null;
  data: Record<string, unknown> | null;
}

/** Appends to the feed. Never throws: an event must not fail the write it describes. */
export async function emitEvent(
  env: Env,
  type: EventType,
  opts: { actor?: Actor | "system" | null; meal_id?: string | null; ref_id?: string | null; data?: Record<string, unknown> } = {},
): Promise<void> {
  try {
    await env.DB.prepare("INSERT INTO events (type, at, actor, meal_id, ref_id, data) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(
        type,
        new Date().toISOString(),
        opts.actor ?? null,
        opts.meal_id ?? null,
        opts.ref_id ?? null,
        opts.data ? JSON.stringify(opts.data) : null,
      )
      .run();
  } catch (e) {
    console.error("emitEvent failed", type, e);
  }
}

export async function listEvents(
  db: D1Database,
  opts: { since?: number; types?: string[]; limit: number },
): Promise<AppEvent[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (opts.since != null) {
    where.push("seq > ?");
    binds.push(opts.since);
  }
  if (opts.types?.length) {
    where.push(`type IN (${opts.types.map(() => "?").join(", ")})`);
    binds.push(...opts.types);
  }
  // Without a cursor, return the latest events (still oldest → newest).
  const order = opts.since != null ? "ASC" : "DESC";
  const { results } = await db
    .prepare(`SELECT * FROM events ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY seq ${order} LIMIT ?`)
    .bind(...binds, opts.limit)
    .all<Omit<AppEvent, "data"> & { data: string | null }>();
  const rows = (results ?? []).map((r) => ({ ...r, data: r.data ? (JSON.parse(r.data) as Record<string, unknown>) : null }));
  return order === "DESC" ? rows.reverse() : rows;
}

/** Cron housekeeping: events and audit rows older than 180 days. */
export async function pruneEvents(env: Env): Promise<void> {
  const cutoff = new Date(Date.now() - 180 * 86400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM events WHERE at < ?").bind(cutoff),
    env.DB.prepare("DELETE FROM audit_log WHERE at < ?").bind(cutoff),
  ]);
}

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setSetting(db: D1Database, key: string, value: string, by: string | null): Promise<void> {
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    )
    .bind(key, value, new Date().toISOString(), by)
    .run();
}
