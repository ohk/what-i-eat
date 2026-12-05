import { localDate } from "./tz";
import { parseOverride } from "./db";
import type {
  AnalyticsPeriod,
  AnalyticsSummary,
  InBodyDelta,
  InBodySnapshot,
  KcalTrendPoint,
  MacroTrendPoint,
  MealAnalytics,
} from "../types";
import {
  getFirstInBodyResult,
  getLatestInBodyBefore,
  getLatestInBodyResult,
  listInBodyResultsSince,
} from "./inbody-db";

function periodBounds(period: AnalyticsPeriod): {
  start: string;
  end: string;
} {
  const end = new Date();
  const start = new Date(end);
  if (period === "week") {
    start.setDate(start.getDate() - 7);
  } else if (period === "month") {
    start.setDate(start.getDate() - 30);
  } else {
    start.setFullYear(1970, 0, 1);
  }
  return { start: start.toISOString(), end: end.toISOString() };
}

function toSnapshot(row: {
  measured_at: string;
  weight_kg: number;
  skeletal_muscle_mass_kg: number | null;
  body_fat_percent: number | null;
  body_fat_mass_kg: number | null;
  inbody_score: number | null;
  segmental_lean_right_arm_kg: number | null;
  segmental_lean_left_arm_kg: number | null;
  segmental_lean_trunk_kg: number | null;
  segmental_lean_right_leg_kg: number | null;
  segmental_lean_left_leg_kg: number | null;
}): InBodySnapshot {
  return {
    measured_at: row.measured_at,
    weight_kg: row.weight_kg,
    skeletal_muscle_mass_kg: row.skeletal_muscle_mass_kg,
    body_fat_percent: row.body_fat_percent,
    body_fat_mass_kg: row.body_fat_mass_kg,
    inbody_score: row.inbody_score,
    segmental_lean_right_arm_kg: row.segmental_lean_right_arm_kg,
    segmental_lean_left_arm_kg: row.segmental_lean_left_arm_kg,
    segmental_lean_trunk_kg: row.segmental_lean_trunk_kg,
    segmental_lean_right_leg_kg: row.segmental_lean_right_leg_kg,
    segmental_lean_left_leg_kg: row.segmental_lean_left_leg_kg,
  };
}

function resolveBodyFatPercent(snapshot: InBodySnapshot): number | null {
  if (snapshot.body_fat_percent != null) return snapshot.body_fat_percent;
  if (snapshot.body_fat_mass_kg != null && snapshot.weight_kg > 0) {
    return (snapshot.body_fat_mass_kg / snapshot.weight_kg) * 100;
  }
  return null;
}

function delta(
  latest: InBodySnapshot,
  baseline: InBodySnapshot,
): InBodyDelta {
  const latestFatPercent = resolveBodyFatPercent(latest);
  const baselineFatPercent = resolveBodyFatPercent(baseline);
  return {
    weight_kg: latest.weight_kg - baseline.weight_kg,
    skeletal_muscle_mass_kg:
      latest.skeletal_muscle_mass_kg != null &&
      baseline.skeletal_muscle_mass_kg != null
        ? latest.skeletal_muscle_mass_kg - baseline.skeletal_muscle_mass_kg
        : null,
    body_fat_percent:
      latestFatPercent != null && baselineFatPercent != null
        ? latestFatPercent - baselineFatPercent
        : null,
    body_fat_mass_kg:
      latest.body_fat_mass_kg != null && baseline.body_fat_mass_kg != null
        ? latest.body_fat_mass_kg - baseline.body_fat_mass_kg
        : null,
  };
}

function buildMacroTrend(
  rows: { eaten_at: string; ai_analysis: string | null }[],
  tz: string,
): MacroTrendPoint[] {
  const byDay = new Map<
    string,
    {
      carb: number;
      protein: number;
      fat: number;
      balanceSum: number;
      balanceCount: number;
      count: number;
    }
  >();

  for (const meal of rows) {
    if (!meal.ai_analysis) continue;
    let parsed: {
      macros?: { carb?: number; protein?: number; fat?: number };
      balance_score?: number;
    };
    try {
      parsed = JSON.parse(meal.ai_analysis);
    } catch {
      continue;
    }
    const macros = parsed.macros;
    if (!macros) continue;

    const day = localDate(meal.eaten_at, tz);
    const entry = byDay.get(day) ?? {
      carb: 0,
      protein: 0,
      fat: 0,
      balanceSum: 0,
      balanceCount: 0,
      count: 0,
    };
    entry.carb += Number(macros.carb) || 0;
    entry.protein += Number(macros.protein) || 0;
    entry.fat += Number(macros.fat) || 0;
    if (typeof parsed.balance_score === "number") {
      entry.balanceSum += parsed.balance_score;
      entry.balanceCount += 1;
    }
    entry.count += 1;
    byDay.set(day, entry);
  }

  return [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([date, v]) => ({
      date,
      carb: Math.round(v.carb / v.count),
      protein: Math.round(v.protein / v.count),
      fat: Math.round(v.fat / v.count),
      balance:
        v.balanceCount > 0
          ? Math.round((v.balanceSum / v.balanceCount) * 10) / 10
          : null,
      count: v.count,
    }));
}

function buildKcalTrend(
  rows: { eaten_at: string; ai_analysis: string | null; nutrition_override?: string | null }[],
  tz: string,
): KcalTrendPoint[] {
  const byDay = new Map<string, { kcal: number; count: number }>();

  for (const meal of rows) {
    // A dietitian/owner correction wins over the AI estimate.
    const override = parseOverride(meal.nutrition_override);
    let parsed: { calories_kcal?: number } = {};
    if (override?.kcal != null) {
      parsed = { calories_kcal: override.kcal };
    } else {
      if (!meal.ai_analysis) continue;
      try {
        parsed = JSON.parse(meal.ai_analysis);
      } catch {
        continue;
      }
    }
    const kcal = Number(parsed.calories_kcal);
    if (!Number.isFinite(kcal) || kcal <= 0) continue;

    const day = localDate(meal.eaten_at, tz);
    const entry = byDay.get(day) ?? { kcal: 0, count: 0 };
    entry.kcal += kcal;
    entry.count += 1;
    byDay.set(day, entry);
  }

  return [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([date, v]) => ({ date, kcal: Math.round(v.kcal), count: v.count }));
}

async function mealAnalytics(
  db: D1Database,
  start: string,
  end: string,
  tz: string,
): Promise<MealAnalytics> {
  const { results: meals } = await db
    .prepare(
      `SELECT id, meal_type, eaten_at, ai_analysis, nutrition_override FROM meal_entries WHERE eaten_at >= ? AND eaten_at <= ?`,
    )
    .bind(start, end)
    .all<{
      id: string;
      meal_type: string;
      eaten_at: string;
      ai_analysis: string | null;
      nutrition_override: string | null;
    }>();

  const rows = meals ?? [];
  const byType: Record<string, number> = {};
  for (const meal of rows) {
    byType[meal.meal_type] = (byType[meal.meal_type] ?? 0) + 1;
  }

  const { results: days } = await db
    .prepare(
      `SELECT DISTINCT date(eaten_at) AS day FROM meal_entries WHERE eaten_at >= ? AND eaten_at <= ?`,
    )
    .bind(start, end)
    .all<{ day: string }>();

  const activeDays = days?.length ?? 0;

  const { results: withPhotos } = await db
    .prepare(
      `SELECT COUNT(DISTINCT meal_entry_id) AS count
       FROM meal_photos
       WHERE meal_entry_id IN (
         SELECT id FROM meal_entries WHERE eaten_at >= ? AND eaten_at <= ?
       )`,
    )
    .bind(start, end)
    .all<{ count: number }>();

  const total = rows.length;
  const spanDays = Math.max(
    1,
    Math.ceil(
      (new Date(end).getTime() - new Date(start).getTime()) /
        (1000 * 60 * 60 * 24),
    ),
  );

  return {
    total,
    with_photos: withPhotos?.[0]?.count ?? 0,
    active_days: activeDays,
    avg_per_day: total > 0 ? Math.round((total / spanDays) * 10) / 10 : 0,
    by_type: byType,
    macro_trend: buildMacroTrend(rows, tz),
    kcal_trend: buildKcalTrend(rows, tz),
  };
}

/** `tz`: the zone days are grouped in (the viewer's). */
export async function buildAnalytics(
  db: D1Database,
  period: AnalyticsPeriod,
  tz = "UTC",
): Promise<AnalyticsSummary> {
  const { start, end } = periodBounds(period);
  const meals = await mealAnalytics(db, start, end, tz);

  const historyRows = await listInBodyResultsSince(db, start);
  const history = historyRows.map(toSnapshot);

  const latestRow =
    historyRows.length > 0
      ? historyRows[historyRows.length - 1]
      : await getLatestInBodyResult(db);

  let baselineRow =
    period === "all"
      ? historyRows[0] ?? (await getFirstInBodyResult(db))
      : await getLatestInBodyBefore(db, start);

  if (!baselineRow && historyRows.length > 0) {
    baselineRow = historyRows[0];
  }

  const latest = latestRow ? toSnapshot(latestRow) : null;
  const baseline = baselineRow ? toSnapshot(baselineRow) : null;

  const firstMeal = await db
    .prepare("SELECT eaten_at FROM meal_entries ORDER BY eaten_at ASC LIMIT 1")
    .first<{ eaten_at: string }>();

  const firstInbody = await getFirstInBodyResult(db);

  return {
    period,
    period_start: start,
    period_end: end,
    meals,
    inbody: {
      count: history.length,
      latest,
      baseline,
      delta:
        latest && baseline && latest.measured_at !== baseline.measured_at
          ? delta(latest, baseline)
          : null,
      history,
    },
    first_meal_at: firstMeal?.eaten_at ?? null,
    first_inbody_at: firstInbody?.measured_at ?? null,
  };
}
