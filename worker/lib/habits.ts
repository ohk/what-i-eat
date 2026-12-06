import type { DayReview } from "./week-review";
import { getSetting, setSetting } from "./events";

/**
 * Habit (streak) goals: a yes/no rule per day and a target number of days
 * out of 7, e.g. "protein at breakfast ≥ 30 g, 5 of 7 days". Set by the
 * dietitian (or owner); stored as one JSON setting.
 */
export type HabitKey =
  | "protein_breakfast"
  | "no_food_after"
  | "water_before_noon"
  | "veg_lunch_dinner"
  | "no_dessert"
  | "daily_checkin";

export interface Habit {
  key: HabitKey;
  enabled: boolean;
  /** Days out of 7 that count as success. */
  target_days: number;
  /** protein_breakfast: grams. */
  grams?: number;
  /** no_food_after / no_dessert: "HH:MM" (no_dessert: after this time; null = all day). */
  time?: string | null;
  /** water_before_noon: ml. */
  ml?: number;
}

export interface HabitDef {
  key: HabitKey;
  label: (h: Habit) => string;
  description: string;
  defaults: Omit<Habit, "key" | "enabled">;
}

export const HABIT_DEFS: HabitDef[] = [
  {
    key: "protein_breakfast",
    label: (h) => `Protein at breakfast ≥ ${h.grams ?? 30} g`,
    description: "Breakfast meals that day add up to the protein target (needs an estimate).",
    defaults: { target_days: 5, grams: 30 },
  },
  {
    key: "no_food_after",
    label: (h) => `Nothing after ${h.time ?? "20:00"}`,
    description: "No meal or snack after this time (local clock where it was eaten).",
    defaults: { target_days: 5, time: "20:00" },
  },
  {
    key: "water_before_noon",
    label: (h) => `${h.ml ?? 500} ml water before noon`,
    description: "Water logged before 12:00.",
    defaults: { target_days: 5, ml: 500 },
  },
  {
    key: "veg_lunch_dinner",
    label: () => "Vegetable-rich lunch and dinner",
    description: "Every lunch and dinner that day is at least a quarter vegetables.",
    defaults: { target_days: 4 },
  },
  {
    key: "no_dessert",
    label: (h) => (h.time ? `No dessert after ${h.time}` : "No dessert"),
    description: "No meal logged as Dessert (after the time, if set).",
    defaults: { target_days: 6, time: "20:00" },
  },
  {
    key: "daily_checkin",
    label: () => "Daily check-in",
    description: "The daily check-in was filled in.",
    defaults: { target_days: 6 },
  },
];

const DEF = new Map(HABIT_DEFS.map((d) => [d.key, d]));

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export async function loadHabits(db: D1Database): Promise<{ habits: Habit[]; updated_at: string | null; updated_by: string | null }> {
  const raw = await getSetting(db, "habits");
  const row = raw ? await db.prepare("SELECT updated_at, updated_by FROM settings WHERE key = 'habits'").first<{ updated_at: string; updated_by: string }>() : null;
  let saved: Habit[] = [];
  try {
    saved = raw ? (JSON.parse(raw) as Habit[]) : [];
  } catch {
    saved = [];
  }
  const habits = HABIT_DEFS.map((d) => ({ key: d.key, enabled: false, ...d.defaults, ...(saved.find((h) => h.key === d.key) ?? {}) }));
  return { habits, updated_at: row?.updated_at ?? null, updated_by: row?.updated_by ?? null };
}

export function parseHabits(body: unknown): Habit[] {
  const list = (body as { habits?: unknown })?.habits;
  if (!Array.isArray(list)) throw new Error("habits must be an array");
  return list.map((raw) => {
    const h = raw as Record<string, unknown>;
    const def = DEF.get(h.key as HabitKey);
    if (!def) throw new Error(`Unknown habit "${String(h.key)}". Use one of: ${HABIT_DEFS.map((d) => d.key).join(", ")}`);
    const target = Number(h.target_days ?? def.defaults.target_days);
    if (!Number.isInteger(target) || target < 1 || target > 7) throw new Error(`${def.key}: target_days must be 1-7`);
    const out: Habit = { key: def.key, enabled: !!h.enabled, target_days: target };
    if ("grams" in def.defaults) {
      const g = Number(h.grams ?? def.defaults.grams);
      if (!Number.isFinite(g) || g < 5 || g > 150) throw new Error(`${def.key}: grams must be 5-150`);
      out.grams = Math.round(g);
    }
    if ("ml" in def.defaults) {
      const ml = Number(h.ml ?? def.defaults.ml);
      if (!Number.isFinite(ml) || ml < 50 || ml > 3000) throw new Error(`${def.key}: ml must be 50-3000`);
      out.ml = Math.round(ml);
    }
    if ("time" in def.defaults) {
      const t = h.time === undefined ? def.defaults.time : h.time;
      if (t !== null && (typeof t !== "string" || !TIME_RE.test(t))) throw new Error(`${def.key}: time must be HH:MM${def.key === "no_dessert" ? " or null" : ""}`);
      if (t === null && def.key !== "no_dessert") throw new Error(`${def.key}: time is required`);
      out.time = t as string | null;
    }
    return out;
  });
}

export async function saveHabits(db: D1Database, habits: Habit[], by: string): Promise<void> {
  await setSetting(db, "habits", JSON.stringify(habits), by);
}

/** One day: true = done, false = missed, null = can't tell (no data / in progress). */
export function judgeHabit(h: Habit, d: DayReview): boolean | null {
  if (d.is_future) return null;
  const eaten = d.meals.filter((m) => !m.skipped);
  switch (h.key) {
    case "protein_breakfast": {
      const bf = d.meals.filter((m) => m.meal_type === "Breakfast");
      if (!bf.length) return d.is_today ? null : d.meals.length ? false : null;
      const p = bf.filter((m) => !m.skipped);
      if (!p.length) return false;
      if (p.some((m) => m.protein_g == null)) return null;
      return p.reduce((s, m) => s + (m.protein_g ?? 0), 0) >= (h.grams ?? 30);
    }
    case "no_food_after": {
      const cut = minutesOf(h.time ?? "20:00");
      if (eaten.some((m) => m.minutes > cut)) return false;
      if (d.is_today || !d.meals.length) return null;
      return true;
    }
    case "water_before_noon": {
      if (d.water_by_noon_ml != null && d.water_by_noon_ml >= (h.ml ?? 500)) return true;
      if (d.is_today || d.water_ml == null) return null;
      return false;
    }
    case "veg_lunch_dinner": {
      const ld = eaten.filter((m) => m.meal_type === "Lunch" || m.meal_type === "Dinner");
      if (ld.some((m) => m.veg_rich === false)) return false;
      if (d.is_today || !ld.length || ld.some((m) => m.veg_rich == null)) return null;
      return true;
    }
    case "no_dessert": {
      const cut = h.time ? minutesOf(h.time) : -1;
      if (eaten.some((m) => m.meal_type === "Dessert" && m.minutes > cut)) return false;
      if (d.is_today || !d.meals.length) return null;
      return true;
    }
    case "daily_checkin":
      if (d.checkin) return true;
      return d.is_today ? null : false;
  }
}

export interface HabitWeek {
  key: HabitKey;
  label: string;
  description: string;
  target_days: number;
  hits: number;
  misses: number;
  no_data: number;
  /** null while still reachable/at risk in an in-progress window. */
  met: boolean | null;
  days: { date: string; done: boolean | null }[];
  /** Consecutive done days up to the latest judged day (today counts once done). */
  streak: number;
  /** True when the streak reaches the start of the data given (it may be longer). */
  streak_open_ended: boolean;
}

/**
 * `days` = the review window (complete days + today in progress);
 * `history` = earlier days, oldest first, used only to extend the streak.
 */
export function reviewHabits(habits: Habit[], days: DayReview[], history: DayReview[] = []): HabitWeek[] {
  return habits
    .filter((h) => h.enabled)
    .map((h) => {
      const def = DEF.get(h.key)!;
      const window = days.filter((d) => !d.is_future);
      const judged = window.map((d) => ({ date: d.date, done: judgeHabit(h, d) }));
      const complete = judged.filter((_, i) => !window[i].is_today);
      const hits = complete.filter((x) => x.done === true).length;
      const misses = complete.filter((x) => x.done === false).length;
      const noData = complete.filter((x) => x.done === null).length;
      const all = [...history.filter((d) => !d.is_future).map((d) => ({ date: d.date, done: judgeHabit(h, d), today: d.is_today })), ...judged.map((x, i) => ({ ...x, today: window[i].is_today }))];
      let streak = 0;
      let i = all.length - 1;
      if (i >= 0 && all[i].today && all[i].done !== true) i -= 1; // today not done yet doesn't break it
      for (; i >= 0 && all[i].done === true; i--) streak += 1;
      const remaining = 7 - complete.length;
      return {
        key: h.key,
        label: def.label(h),
        description: def.description,
        target_days: h.target_days,
        hits,
        misses,
        no_data: noData,
        met: hits >= h.target_days ? true : hits + noData + remaining < h.target_days ? false : complete.length >= 7 ? false : null,
        days: judged,
        streak,
        streak_open_ended: i < 0 && streak > 0,
      };
    });
}
