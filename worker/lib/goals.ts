/**
 * Dietitian-set targets. Definitions + defaults live here; the `goals` table
 * only stores overrides (target / enabled) written through PUT /api/goals.
 */

export type GoalKey =
  | "protein_g"
  | "kcal_max"
  | "fiber_g"
  | "veg_meals"
  | "last_meal_by"
  | "water_ml"
  | "steps"
  | "sleep_h"
  | "meals_logged"
  | "workouts_week"
  | "alcohol_week";

export interface GoalDef {
  key: GoalKey;
  label: string;
  /** Short label for tight UI (scorecard rows, diary). */
  short: string;
  unit: string;
  period: "day" | "week";
  /** "min": value must be >= target. "max": value must be <= target. */
  direction: "min" | "max";
  /** "time" targets are minutes after local midnight (1200 = 20:00). */
  format: "number" | "time";
  default_target: number;
  default_enabled: boolean;
  description: string;
  min: number;
  max: number;
}

export const GOAL_DEFS: GoalDef[] = [
  {
    key: "protein_g",
    label: "Protein per day",
    short: "Protein",
    unit: "g",
    period: "day",
    direction: "min",
    format: "number",
    default_target: 110,
    default_enabled: true,
    description: "Daily protein from analyzed meals.",
    min: 20,
    max: 400,
  },
  {
    key: "kcal_max",
    label: "Calories per day (max)",
    short: "Calories",
    unit: "kcal",
    period: "day",
    direction: "max",
    format: "number",
    default_target: 2000,
    default_enabled: false,
    description: "Upper limit on estimated daily intake.",
    min: 800,
    max: 6000,
  },
  {
    key: "fiber_g",
    label: "Fiber per day",
    short: "Fiber",
    unit: "g",
    period: "day",
    direction: "min",
    format: "number",
    default_target: 25,
    default_enabled: true,
    description: "Estimated fiber from meal photos (newer analyses only).",
    min: 5,
    max: 100,
  },
  {
    key: "veg_meals",
    label: "Vegetable-rich meals per day",
    short: "Veg meals",
    unit: "meals",
    period: "day",
    direction: "min",
    format: "number",
    default_target: 2,
    default_enabled: true,
    description: "Meals where vegetables are at least a quarter of the plate.",
    min: 1,
    max: 6,
  },
  {
    key: "last_meal_by",
    label: "Last meal by",
    short: "Done eating by",
    unit: "time",
    period: "day",
    direction: "max",
    format: "time",
    default_target: 20 * 60,
    default_enabled: true,
    description: "Local time of the last meal or snack. Also defines a 'late' meal.",
    min: 17 * 60,
    max: 24 * 60 - 1,
  },
  {
    key: "water_ml",
    label: "Water per day",
    short: "Water",
    unit: "ml",
    period: "day",
    direction: "min",
    format: "number",
    default_target: 2000,
    default_enabled: true,
    description: "Logged water.",
    min: 500,
    max: 6000,
  },
  {
    key: "steps",
    label: "Steps per day",
    short: "Steps",
    unit: "steps",
    period: "day",
    direction: "min",
    format: "number",
    default_target: 8000,
    default_enabled: true,
    description: "From phone / watch health data.",
    min: 1000,
    max: 40000,
  },
  {
    key: "sleep_h",
    label: "Sleep per night",
    short: "Sleep",
    unit: "h",
    period: "day",
    direction: "min",
    format: "number",
    default_target: 7,
    default_enabled: true,
    description: "From phone / watch health data.",
    min: 4,
    max: 12,
  },
  {
    key: "meals_logged",
    label: "Meals logged per day",
    short: "Logged",
    unit: "meals",
    period: "day",
    direction: "min",
    format: "number",
    default_target: 3,
    default_enabled: true,
    description: "Logging completeness. Skipped meals count as logged.",
    min: 1,
    max: 8,
  },
  {
    key: "workouts_week",
    label: "Workouts per 7 days",
    short: "Workouts",
    unit: "workouts",
    period: "week",
    direction: "min",
    format: "number",
    default_target: 3,
    default_enabled: true,
    description: "Workouts recorded by phone / watch.",
    min: 1,
    max: 14,
  },
  {
    key: "alcohol_week",
    label: "Alcoholic drinks per 7 days (max)",
    short: "Alcohol",
    unit: "drinks",
    period: "week",
    direction: "max",
    format: "number",
    default_target: 4,
    default_enabled: false,
    description: "From daily check-ins.",
    min: 0,
    max: 40,
  },
];

export const GOAL_BY_KEY = new Map(GOAL_DEFS.map((g) => [g.key, g]));

export interface Goal extends GoalDef {
  target: number;
  enabled: boolean;
  updated_at: string | null;
  updated_by: string | null;
}

export async function loadGoals(db: D1Database): Promise<Goal[]> {
  const { results } = await db
    .prepare("SELECT key, target, enabled, updated_at, updated_by FROM goals")
    .all<{
      key: string;
      target: number;
      enabled: number;
      updated_at: string;
      updated_by: string;
    }>();
  const rows = new Map((results ?? []).map((r) => [r.key, r]));
  return GOAL_DEFS.map((def) => {
    const row = rows.get(def.key);
    return {
      ...def,
      target: row ? row.target : def.default_target,
      enabled: row ? row.enabled === 1 : def.default_enabled,
      updated_at: row?.updated_at ?? null,
      updated_by: row?.updated_by ?? null,
    };
  });
}

export function isMet(goal: Pick<GoalDef, "direction">, value: number, target: number): boolean {
  return goal.direction === "min" ? value >= target : value <= target;
}

export function formatGoalValue(goal: Pick<GoalDef, "format" | "unit">, value: number): string {
  if (goal.format === "time") {
    const m = Math.round(value);
    return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  }
  return `${Math.round(value * 10) / 10} ${goal.unit}`;
}

/** Parses "20:00" or minutes for time goals; numbers otherwise. */
export function parseGoalTarget(def: GoalDef, raw: unknown): number | null {
  let n: number;
  if (def.format === "time" && typeof raw === "string" && /^\d{1,2}:\d{2}$/.test(raw)) {
    const [h, m] = raw.split(":").map(Number);
    n = h * 60 + m;
  } else {
    n = Number(raw);
  }
  if (!Number.isFinite(n)) return null;
  return n >= def.min && n <= def.max ? n : null;
}
