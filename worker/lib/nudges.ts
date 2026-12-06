import type { Env } from "../types";
import { emitEvent, getSetting, setSetting } from "./events";
import { healthSyncStatus } from "./data-status";
import { addDays, localDate, localParts } from "./tz";
import { notifyRole } from "./reminders";

/**
 * Server-side nudge rules: checked by the hourly cron in the owner's zone.
 * When a rule's time has passed and its condition holds, the owner gets a
 * push and the agent gets a `nudge.fired` event — the same moment.
 */
export type NudgeKind = "no_meal_by" | "water_below_by" | "no_weigh_in" | "no_checkin_by";

export interface NudgeRule {
  kind: NudgeKind;
  enabled: boolean;
  /** Local time the rule is checked ("HH:MM"; the hourly cron checks at the next full hour). */
  time: string;
  /** water_below_by: fire when less than this many ml. */
  ml?: number;
  /** no_weigh_in: fire when the last weight is at least this many days old. */
  days?: number;
}

export const NUDGE_DEFAULTS: NudgeRule[] = [
  { kind: "no_meal_by", enabled: false, time: "13:00" },
  { kind: "water_below_by", enabled: false, time: "18:00", ml: 1000 },
  { kind: "no_weigh_in", enabled: false, time: "09:00", days: 7 },
  { kind: "no_checkin_by", enabled: false, time: "21:00" },
];

export function nudgeLabel(r: NudgeRule): string {
  switch (r.kind) {
    case "no_meal_by":
      return `No meal logged by ${r.time}`;
    case "water_below_by":
      return `Under ${r.ml ?? 1000} ml water by ${r.time}`;
    case "no_weigh_in":
      return `No weigh-in for ${r.days ?? 7} days (checked at ${r.time})`;
    case "no_checkin_by":
      return `No check-in by ${r.time}`;
  }
}

export async function loadNudges(db: D1Database): Promise<NudgeRule[]> {
  let saved: NudgeRule[] = [];
  try {
    saved = JSON.parse((await getSetting(db, "nudge_rules")) ?? "[]") as NudgeRule[];
  } catch {
    saved = [];
  }
  return NUDGE_DEFAULTS.map((d) => ({ ...d, ...(saved.find((r) => r.kind === d.kind) ?? {}) }));
}

export function parseNudges(body: unknown): NudgeRule[] {
  const list = (body as { rules?: unknown })?.rules;
  if (!Array.isArray(list)) throw new Error("rules must be an array");
  return list.map((raw) => {
    const r = raw as Record<string, unknown>;
    const def = NUDGE_DEFAULTS.find((d) => d.kind === r.kind);
    if (!def) throw new Error(`Unknown nudge kind "${String(r.kind)}". Use: ${NUDGE_DEFAULTS.map((d) => d.kind).join(", ")}`);
    const time = r.time ?? def.time;
    if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error(`${def.kind}: time must be HH:MM`);
    const out: NudgeRule = { kind: def.kind, enabled: !!r.enabled, time };
    if (def.ml != null) {
      const ml = Number(r.ml ?? def.ml);
      if (!Number.isFinite(ml) || ml < 100 || ml > 5000) throw new Error(`${def.kind}: ml must be 100-5000`);
      out.ml = Math.round(ml);
    }
    if (def.days != null) {
      const days = Number(r.days ?? def.days);
      if (!Number.isInteger(days) || days < 1 || days > 60) throw new Error(`${def.kind}: days must be 1-60`);
      out.days = days;
    }
    return out;
  });
}

export async function saveNudges(db: D1Database, rules: NudgeRule[], by: string): Promise<void> {
  await setSetting(db, "nudge_rules", JSON.stringify(rules), by);
}

/** Returns the message when the rule's condition holds today, else null. */
async function evaluate(env: Env, r: NudgeRule, tz: string, today: string, nowIso: string): Promise<string | null> {
  const from = `${addDays(today, -1)}T00:00:00Z`;
  const to = `${addDays(today, 2)}T00:00:00Z`;
  switch (r.kind) {
    case "no_meal_by": {
      const { results } = await env.DB.prepare("SELECT eaten_at FROM meal_entries WHERE eaten_at >= ? AND eaten_at < ?").bind(from, to).all<{ eaten_at: string }>();
      const n = (results ?? []).filter((m) => localDate(m.eaten_at, tz) === today && m.eaten_at <= nowIso).length;
      return n === 0 ? `Nothing logged yet today. What did you have so far?` : null;
    }
    case "water_below_by": {
      const { results } = await env.DB.prepare("SELECT logged_at, amount_ml FROM water_entries WHERE logged_at >= ? AND logged_at < ?").bind(from, to).all<{ logged_at: string; amount_ml: number }>();
      const ml = (results ?? []).filter((w) => localDate(w.logged_at, tz) === today).reduce((s, w) => s + w.amount_ml, 0);
      return ml < (r.ml ?? 1000) ? `${ml} ml of water logged so far today (aim: ${r.ml ?? 1000} ml by ${r.time}).` : null;
    }
    case "no_weigh_in": {
      const w = (await healthSyncStatus(env)).weight;
      const days = w.days_since;
      return days == null || days >= (r.days ?? 7) ? (days == null ? "No weight on record yet. Step on the scale?" : `Last weigh-in was ${days} days ago. Step on the scale?`) : null;
    }
    case "no_checkin_by": {
      const row = await env.DB.prepare("SELECT date FROM daily_checkins WHERE date = ?").bind(today).first();
      return row ? null : "Today's check-in is still open: energy, hunger, sleep, how you feel.";
    }
  }
}

/** Hourly: fires each enabled rule at most once per local day, at or after its time. */
export async function runNudges(env: Env, tz: string): Promise<void> {
  const rules = (await loadNudges(env.DB)).filter((r) => r.enabled);
  if (!rules.length) return;
  const nowIso = new Date().toISOString();
  const now = localParts(nowIso, tz);
  for (const r of rules) {
    const [h, m] = r.time.split(":").map(Number);
    if (now.minutes < h * 60 + m) continue;
    const key = `cron:nudge:${r.kind}`;
    if ((await getSetting(env.DB, key)) === now.date) continue;
    await setSetting(env.DB, key, now.date, "system");
    const message = await evaluate(env, r, tz, now.date, nowIso).catch(() => null);
    if (!message) continue;
    const title = nudgeLabel(r);
    await notifyRole(env, "owner", { title, body: message, url: r.kind === "no_checkin_by" ? "/meals?checkin=1" : r.kind === "water_below_by" ? "/meals" : r.kind === "no_weigh_in" ? "/inbody" : "/meals/new" });
    await emitEvent(env, "nudge.fired", { actor: "system", ref_id: now.date, data: { kind: r.kind, title, message, date: now.date } });
  }
}
