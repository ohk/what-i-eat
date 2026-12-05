import { isDateString, localDate, parseInstant } from "./tz";

/**
 * Catalog of daily health metrics the app understands. Each metric has one
 * canonical unit; incoming values in other common units are converted.
 *
 * `agg` describes how a day's value should be summarised across a week:
 * "sum"-type metrics (steps, energy) are averaged per day; "avg" metrics
 * (heart rate, sleep) are averaged; "last" metrics (weight) use the latest.
 */
export interface MetricDef {
  key: string;
  label: string;
  unit: string;
  agg: "sum" | "avg" | "last";
  aliases: string[];
}

export const HEALTH_METRICS: MetricDef[] = [
  {
    key: "steps",
    label: "Steps",
    unit: "count",
    agg: "sum",
    aliases: ["step_count", "stepcount", "steps_count"],
  },
  {
    key: "active_energy_kcal",
    label: "Active energy",
    unit: "kcal",
    agg: "sum",
    aliases: ["active_energy", "active_energy_burned", "active_calories"],
  },
  {
    key: "resting_energy_kcal",
    label: "Resting energy",
    unit: "kcal",
    agg: "sum",
    aliases: [
      "resting_energy",
      "basal_energy_burned",
      "basal_energy",
      "bmr",
    ],
  },
  {
    key: "exercise_minutes",
    label: "Exercise",
    unit: "min",
    agg: "sum",
    aliases: ["apple_exercise_time", "exercise_time", "exercise_min"],
  },
  {
    key: "distance_km",
    label: "Distance",
    unit: "km",
    agg: "sum",
    aliases: ["walking_running_distance", "distance", "distance_walking_running"],
  },
  {
    key: "sleep_hours",
    label: "Sleep",
    unit: "h",
    agg: "avg",
    aliases: ["sleep", "sleep_analysis", "time_asleep", "sleep_duration"],
  },
  {
    key: "resting_hr_bpm",
    label: "Resting HR",
    unit: "bpm",
    agg: "avg",
    aliases: ["resting_heart_rate", "resting_hr"],
  },
  {
    key: "hrv_ms",
    label: "HRV",
    unit: "ms",
    agg: "avg",
    aliases: ["heart_rate_variability", "hrv", "heart_rate_variability_sdnn"],
  },
  {
    key: "weight_kg",
    label: "Weight",
    unit: "kg",
    agg: "last",
    aliases: ["weight", "weight_body_mass", "body_mass"],
  },
  {
    key: "body_fat_percent",
    label: "Body fat",
    unit: "%",
    agg: "last",
    aliases: ["body_fat_percentage", "body_fat"],
  },
  {
    key: "waist_cm",
    label: "Waist",
    unit: "cm",
    agg: "last",
    aliases: ["waist", "waist_circumference"],
  },
  {
    key: "hip_cm",
    label: "Hip",
    unit: "cm",
    agg: "last",
    aliases: ["hip", "hip_circumference"],
  },
  {
    key: "blood_glucose_mg_dl",
    label: "Glucose",
    unit: "mg/dL",
    agg: "avg",
    aliases: ["blood_glucose", "glucose"],
  },
];

const METRIC_BY_NAME = new Map<string, MetricDef>();
for (const def of HEALTH_METRICS) {
  METRIC_BY_NAME.set(def.key, def);
  for (const alias of def.aliases) METRIC_BY_NAME.set(alias, def);
}

export function resolveMetric(name: unknown): MetricDef | null {
  if (typeof name !== "string") return null;
  const normalized = name.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return METRIC_BY_NAME.get(normalized) ?? null;
}

function normUnit(unit: unknown): string {
  return typeof unit === "string" ? unit.trim().toLowerCase() : "";
}

/**
 * Converts `value` in `unit` to the metric's canonical unit. Returns null if
 * the unit is known to be incompatible. A missing unit means "already
 * canonical".
 */
export function toCanonical(
  def: MetricDef,
  value: number,
  unit: unknown,
): number | null {
  const u = normUnit(unit);
  if (!u || u === def.unit.toLowerCase()) return value;

  switch (def.unit) {
    case "kcal":
      if (u === "kj") return value / 4.184;
      if (u === "cal" || u === "kcal" || u === "calories") return value;
      return null;
    case "kg":
      if (u === "lb" || u === "lbs") return value * 0.45359237;
      if (u === "g") return value / 1000;
      return null;
    case "km":
      if (u === "mi" || u === "miles") return value * 1.609344;
      if (u === "m") return value / 1000;
      return null;
    case "h":
      if (u === "hr" || u === "hours" || u === "hrs") return value;
      if (u === "min" || u === "minutes") return value / 60;
      if (u === "s" || u === "sec") return value / 3600;
      return null;
    case "min":
      if (u === "minutes") return value;
      if (u === "h" || u === "hr" || u === "hours") return value * 60;
      if (u === "s" || u === "sec") return value / 60;
      return null;
    case "count":
      if (u === "steps" || u === "count") return value;
      return null;
    case "bpm":
      if (u === "count/min" || u === "beats/min") return value;
      return null;
    case "%":
      if (u === "percent" || u === "%") return value;
      return null;
    case "cm":
      if (u === "in" || u === "inch" || u === "inches") return value * 2.54;
      if (u === "mm") return value / 10;
      if (u === "m") return value * 100;
      return null;
    case "mg/dL":
      if (u === "mmol/l" || u === "mmol") return value * 18.0182;
      if (u === "mg/dl") return value;
      return null;
    default:
      return null;
  }
}

export interface NormalizedMetric {
  metric: string;
  date: string;
  value: number;
  unit: string;
  source: string;
}

export interface NormalizedWorkout {
  started_at: string;
  ended_at: string | null;
  type: string;
  duration_min: number | null;
  energy_kcal: number | null;
  distance_km: number | null;
  avg_hr_bpm: number | null;
  source: string;
}

export interface IngestError {
  index: number;
  kind: "metric" | "workout";
  error: string;
}

function pickSource(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) {
    return value.trim().slice(0, 64);
  }
  return fallback;
}

function finiteOrNull(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Resolves a metric's calendar day from `date` (YYYY-MM-DD or a timestamp). */
function resolveDay(value: unknown, tz: string): string | null {
  if (isDateString(value)) return value;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}[ T]/.test(value)) {
    // A timestamp with an explicit offset already carries the local day the
    // phone recorded it on; prefer that over re-deriving it in `tz`.
    if (/[+-]\d{2}:?\d{2}$/.test(value.trim())) return value.slice(0, 10);
    const instant = parseInstant(value);
    return instant ? localDate(instant, tz) : null;
  }
  return null;
}

export function normalizeMetric(
  raw: unknown,
  index: number,
  defaultSource: string,
  tz: string,
): NormalizedMetric | IngestError {
  if (!raw || typeof raw !== "object") {
    return { index, kind: "metric", error: "Not an object" };
  }
  const r = raw as Record<string, unknown>;
  const def = resolveMetric(r.metric ?? r.name ?? r.type);
  if (!def) {
    return {
      index,
      kind: "metric",
      error: `Unknown metric "${String(r.metric ?? r.name ?? r.type)}"`,
    };
  }
  const date = resolveDay(r.date, tz);
  if (!date) {
    return { index, kind: "metric", error: "date must be YYYY-MM-DD" };
  }
  const rawValue = finiteOrNull(r.value ?? r.qty);
  if (rawValue == null || rawValue < 0) {
    return { index, kind: "metric", error: "value must be a non-negative number" };
  }
  const converted = toCanonical(def, rawValue, r.unit ?? r.units);
  if (converted == null) {
    return {
      index,
      kind: "metric",
      error: `Unit "${String(r.unit ?? r.units)}" not supported for ${def.key} (expected ${def.unit})`,
    };
  }
  return {
    metric: def.key,
    date,
    value: Math.round(converted * 100) / 100,
    unit: def.unit,
    source: pickSource(r.source, defaultSource),
  };
}

export function normalizeWorkout(
  raw: unknown,
  index: number,
  defaultSource: string,
): NormalizedWorkout | IngestError {
  if (!raw || typeof raw !== "object") {
    return { index, kind: "workout", error: "Not an object" };
  }
  const r = raw as Record<string, unknown>;
  const startedAt = parseInstant(r.start ?? r.started_at);
  if (!startedAt) {
    return { index, kind: "workout", error: "start must be an ISO timestamp" };
  }
  const endedAt = parseInstant(r.end ?? r.ended_at);
  const type =
    typeof (r.type ?? r.name) === "string" && String(r.type ?? r.name).trim()
      ? String(r.type ?? r.name).trim().slice(0, 64)
      : "Workout";

  let duration = finiteOrNull(r.duration_min);
  if (duration == null && endedAt) {
    duration =
      (new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 60000;
  }

  return {
    started_at: startedAt,
    ended_at: endedAt,
    type,
    duration_min: duration != null ? Math.round(duration) : null,
    energy_kcal: finiteOrNull(r.energy_kcal ?? r.active_energy_kcal),
    distance_km: finiteOrNull(r.distance_km),
    avg_hr_bpm: finiteOrNull(r.avg_hr_bpm),
    source: pickSource(r.source, defaultSource),
  };
}

export function isIngestError(
  v: NormalizedMetric | NormalizedWorkout | IngestError,
): v is IngestError {
  return "error" in v;
}

export interface DailyHealth {
  [metric: string]: number;
}

/**
 * Loads metrics for an inclusive date range, collapsed to one value per
 * (date, metric). When several sources report the same metric on the same day
 * (e.g. phone + watch), the largest value wins for sum-type metrics (the
 * sources usually overlap rather than add up) and the mean is used otherwise.
 */
export async function loadDailyHealth(
  db: D1Database,
  from: string,
  to: string,
): Promise<Map<string, DailyHealth>> {
  const { results } = await db
    .prepare(
      "SELECT metric, date, value FROM health_metrics WHERE date >= ? AND date <= ? ORDER BY date ASC",
    )
    .bind(from, to)
    .all<{ metric: string; date: string; value: number }>();

  const grouped = new Map<string, Map<string, number[]>>();
  for (const row of results ?? []) {
    const day = grouped.get(row.date) ?? new Map<string, number[]>();
    const list = day.get(row.metric) ?? [];
    list.push(row.value);
    day.set(row.metric, list);
    grouped.set(row.date, day);
  }

  const out = new Map<string, DailyHealth>();
  for (const [date, metrics] of grouped) {
    const day: DailyHealth = {};
    for (const [metric, values] of metrics) {
      const def = METRIC_BY_NAME.get(metric);
      day[metric] =
        def?.agg === "sum"
          ? Math.max(...values)
          : values.reduce((a, b) => a + b, 0) / values.length;
    }
    out.set(date, day);
  }
  return out;
}
