import { reviewHabits, loadHabits, type HabitWeek } from "./habits";
import { activeOn, medicationsBetween, type Medication } from "./medications";
import type { Env, InBodyResult } from "../types";
import { loadCheckins, type DailyCheckin } from "./checkins";
import { listMeals, selectInChunks } from "./db";
import {
  formatGoalValue,
  isMet,
  loadGoals,
  type Goal,
  type GoalKey,
} from "./goals";
import { loadDailyHealth, type DailyHealth } from "./health";
import { getLatestInBodyBefore } from "./inbody-db";
import { analyzeComposition, type CompositionAlert } from "./composition";
import { loadPlan, reviewPlan, type PlanReview } from "./meal-plan";
import { parseJsonBlock } from "./inbody-fields";
import { addDays, isValidTimeZone, localDate, localParts } from "./tz";

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400_000);
}

/** Used as the "late meal" cutoff when the last-meal goal is disabled. */
const DEFAULT_LATE_MINUTES = 21 * 60;
/** A meal counts as vegetable-rich at or above this share of the plate. */
const VEG_RICH_PCT = 25;

export interface MealReview {
  id: string;
  eaten_at: string;
  /** HH:MM in the review's (viewer's) zone; used for display and day grouping. */
  time: string;
  /** Where it was eaten: IANA zone + city, and the clock time there. */
  tz: string | null;
  city: string | null;
  local_time: string;
  /** Minutes after midnight on the local clock where it was eaten. */
  minutes: number;
  /** After the late cutoff on the local clock where it was eaten. */
  late: boolean;
  meal_type: string;
  skipped: boolean;
  user_notes: string | null;
  dietitian_notes: string | null;
  /** Has numbers: an AI estimate or a manual correction. */
  analyzed: boolean;
  /** Where kcal/macros come from. "dietitian"/"owner" = corrected by hand. */
  nutrition_source: "ai" | "dietitian" | "owner" | null;
  /** The AI's numbers when they were corrected (for audit), else null. */
  ai_estimate: { kcal: number | null; protein_g: number | null; carb_g: number | null; fat_g: number | null; fiber_g: number | null } | null;
  override_note: string | null;
  /** What the estimate came from (text = no photo, always low confidence; barcode = labels only). */
  estimate_source: "photo" | "text" | "barcode" | null;
  /** Packaged foods added from their labels (exact). */
  labels: { name: string; grams: number; kcal: number }[];
  /** Portion-library entries the estimate started from. */
  personal_portions: string[];
  confidence: "low" | "medium" | "high" | null;
  /** Assumed eaten grams per item and the assumption behind them (0.24+). */
  portions: { item: string; grams: number }[];
  assumptions: string | null;
  /** Logged by owner | dietitian | agent (null before 0.24). */
  created_by: string | null;
  /** Shared family-style dish: the share eaten and the whole dish's estimate. */
  shared: { share_pct: number; servings_total: number | null; whole_kcal: number | null } | null;
  kcal: number | null;
  protein_g: number | null;
  carb_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  sugar_g: number | null;
  sodium_mg: number | null;
  ultra_processed: boolean | null;
  veg_rich: boolean | null;
  balance_score: number | null;
  description: string | null;
  items: string[];
  plate: { veggie: number; protein: number; grain: number; other: number } | null;
  recommendations: string[];
  hunger_before: number | null;
  fullness_after: number | null;
  location: string | null;
  mood: string | null;
  portion_pct: number | null;
  photos: { id: string; rotation: number }[];
  comment_count: number;
}

export interface WorkoutReview {
  started_at: string;
  time: string;
  type: string;
  duration_min: number | null;
  energy_kcal: number | null;
  distance_km: number | null;
  avg_hr_bpm: number | null;
}

export interface GoalDayStatus {
  value: number | null;
  /** null = no data, or the day is still in progress. */
  met: boolean | null;
}

export interface DayReview {
  date: string;
  is_future: boolean;
  is_today: boolean;
  meals: MealReview[];
  totals: {
    kcal: number;
    protein_g: number;
    carb_g: number;
    fat_g: number;
    fiber_g: number;
    sugar_g: number;
    sodium_mg: number;
  };
  analyzed_meals: number;
  /**
   * Intake looks complete: at least the meals-logged target, all analyzed.
   * When false, the day's kcal is a floor, not a full day's intake.
   */
  intake_complete: boolean;
  /** Meals with a fiber estimate (analyses before 0.21 have none). */
  fiber_meals: number;
  veg_meals: number;
  ultra_processed_meals: number;
  skipped_meals: number;
  /** Water logged that day; null = nothing logged (missing, not zero). */
  water_ml: number | null;
  /** Water logged before 12:00 (null = none logged that day). */
  water_by_noon_ml: number | null;
  /** Medication / supplement courses active that day (names). */
  medications: string[];
  first_meal: string | null;
  last_meal: string | null;
  eating_window_h: number | null;
  late_meals: number;
  /** Cities meals/check-ins were logged in that day (travel). */
  cities: string[];
  health: DailyHealth;
  energy_out_kcal: number | null;
  workouts: WorkoutReview[];
  checkin: DailyCheckin | null;
  goals: Partial<Record<GoalKey, GoalDayStatus>>;
}

export interface WeekSummary {
  days_elapsed: number;
  /** Elapsed days excluding today (complete days). */
  days_complete: number;
  days_logged: number;
  meals_total: number;
  meals_analyzed: number;
  skipped_meals: number;
  avg_kcal: number | null;
  /**
   * The calorie cap, shown even while the goal is off so the daily total is
   * never hidden: complete analyzed days over the target.
   */
  kcal_cap: { target: number; enabled: boolean; days_over: number; days_judged: number } | null;
  avg_protein_g: number | null;
  avg_carb_g: number | null;
  avg_fat_g: number | null;
  avg_fiber_g: number | null;
  avg_sugar_g: number | null;
  avg_sodium_mg: number | null;
  avg_veg_meals: number | null;
  ultra_processed_meals: number;
  macro_pct: { carb: number; protein: number; fat: number } | null;
  plate_avg: { veggie: number; protein: number; grain: number; other: number } | null;
  avg_balance: number | null;
  /** Mean over days with water logged (null when none were). */
  avg_water_ml: number | null;
  /** Elapsed days with any water entry. */
  water_days_logged: number;
  avg_steps: number | null;
  avg_sleep_h: number | null;
  avg_active_kcal: number | null;
  avg_energy_out_kcal: number | null;
  avg_energy_balance_kcal: number | null;
  avg_resting_hr: number | null;
  avg_hrv_ms: number | null;
  workouts: number;
  workout_minutes: number;
  avg_eating_window_h: number | null;
  avg_first_meal: string | null;
  avg_last_meal: string | null;
  late_cutoff: string;
  late_meals: number;
  meal_types: Record<string, number>;
  checkins: {
    days: number;
    energy: number | null;
    mood: number | null;
    stress: number | null;
    hunger: number | null;
    cravings: number | null;
    digestion: number | null;
    sleep_quality: number | null;
    alcohol_drinks: number | null;
    avg_caffeine_mg: number | null;
    symptoms: { name: string; count: number }[];
    supplements: string[];
  };
  context: {
    meals_with_context: number;
    avg_hunger_before: number | null;
    avg_fullness_after: number | null;
    locations: Record<string, number>;
    eating_out_meals: number;
  };
  /**
   * pct = met / evaluated. `no_data` counts goal-days that could not be judged
   * because the input is missing (no health sync, no analysis, nothing logged)
   * — those are neither met nor missed.
   */
  goal_score: { met: number; evaluated: number; no_data: number; pct: number | null };
  /** Meals with photos but no AI estimate or correction (analysis failed or pending). */
  meals_unanalyzed: number;
  /**
   * Logging adherence over complete days: expected meals (the meals-logged
   * goal's target) vs logged and explicitly skipped. Tells "didn't log"
   * apart from "ate badly".
   */
  logging: {
    expected_per_day: number;
    days: number;
    expected: number;
    logged: number;
    skipped: number;
    missing: number;
    pct: number | null;
    by_day: { date: string; logged: number; skipped: number; missing: number }[];
  };
}

export interface GoalWeek {
  key: GoalKey;
  label: string;
  short: string;
  unit: string;
  format: "number" | "time";
  direction: "min" | "max";
  period: "day" | "week";
  target: number;
  met: number;
  evaluated: number;
  /** Day goals: mean over evaluated days. Week goals: the week total so far. */
  value: number | null;
  in_progress: boolean;
  /** Complete days (day goals) or 0/1 (week goals) with no input to judge. */
  no_data: number;
  prev: { met: number; evaluated: number; value: number | null } | null;
}

export interface AttentionItem {
  severity: "high" | "medium" | "info";
  category:
    | "logging"
    | "timing"
    | "nutrition"
    | "hydration"
    | "activity"
    | "sleep"
    | "wellbeing"
    | "body";
  title: string;
  detail: string | null;
  dates: string[];
  meal_ids: string[];
}

export interface ClientReflection {
  wins: string | null;
  struggles: string | null;
  adherence_self: number | null;
  focus_next: string | null;
}

export interface AiWeekSummary {
  headline: string;
  wins: string[];
  concerns: string[];
  suggestions: string[];
  questions_for_client: string[];
}

export interface WeekBody {
  start_kg: number | null;
  end_kg: number | null;
  delta_kg: number | null;
  source: "inbody" | "phone" | null;
  waist_cm: number | null;
  /** Most recent weigh-in on or before the window end, from any source. */
  last_weight: { date: string; kg: number; source: string } | null;
  /** Days from the last weigh-in to the window end (null = never weighed). */
  weight_age_days: number | null;
  /** Muscle/fat alerts from InBody scans up to the window end (latest scan ≤ 60 days old). */
  composition_alerts: CompositionAlert[];
  latest_inbody: {
    measured_at: string;
    weight_kg: number;
    body_fat_percent: number | null;
    skeletal_muscle_mass_kg: number | null;
  } | null;
}

export interface WeekReview {
  week_start: string;
  week_end: string;
  timezone: string;
  days: DayReview[];
  summary: WeekSummary;
  goals: GoalWeek[];
  /** Meal-plan adherence (null when the dietitian hasn't set a plan). */
  plan: PlanReview | null;
  /** Habit (streak) goals: days done out of the target, and the running streak. */
  habits: HabitWeek[];
  /** Medication / supplement courses overlapping the window. */
  medications: Pick<Medication, "id" | "name" | "kind" | "dose" | "schedule" | "started_on" | "ended_on" | "notes">[];
  attention: AttentionItem[];
  previous: { week_start: string; summary: WeekSummary; body: WeekBody } | null;
  top_items: { name: string; count: number }[];
  body: WeekBody;
  review: {
    dietitian_note: string | null;
    dietitian_note_updated_at: string | null;
    ai_summary: AiWeekSummary | null;
    ai_summary_at: string | null;
    client_reflection: ClientReflection | null;
    client_reflection_at: string | null;
    /** AI draft of the dietitian's note (dietitian only; null for others). */
    note_draft: string | null;
    note_draft_at: string | null;
  };
}

interface ParsedAnalysis {
  source?: unknown;
  labels?: unknown;
  personal_portions?: unknown;
  confidence?: unknown;
  shared?: { share_pct?: unknown; servings_total?: unknown; whole?: { calories_kcal?: unknown } };
  portions?: unknown;
  assumptions?: unknown;
  description?: string;
  items?: unknown;
  plate?: Record<string, unknown>;
  macros_grams?: Record<string, unknown>;
  calories_kcal?: unknown;
  fiber_g?: unknown;
  sugar_g?: unknown;
  sodium_mg?: unknown;
  ultra_processed?: unknown;
  balance_score?: unknown;
  recommendations?: unknown;
}

function num(v: unknown): number | null {
  const n = Number(v);
  return v != null && Number.isFinite(n) ? n : null;
}

function round(v: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function mean(values: number[], digits = 0): number | null {
  if (!values.length) return null;
  return round(values.reduce((a, b) => a + b, 0) / values.length, digits);
}

function nonNull<T>(v: T | null | undefined): v is T {
  return v != null;
}

function strings(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && !!x.trim())
    : [];
}

function hhmm(minutes: number): string {
  const m = Math.round(minutes);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function dayName(date: string): string {
  return WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()];
}

export function toMealReview(
  meal: Awaited<ReturnType<typeof listMeals>>[number],
  tz: string,
  commentCount: number,
  lateCutoff: number,
): MealReview {
  let a: ParsedAnalysis | null = null;
  if (meal.ai_analysis) {
    try {
      a = JSON.parse(meal.ai_analysis) as ParsedAnalysis;
    } catch {
      a = null;
    }
  }
  const grams = a?.macros_grams;
  const protein = num(grams?.protein);
  const carb = num(grams?.carb);
  const fat = num(grams?.fat);
  let kcal = num(a?.calories_kcal);
  if ((kcal == null || kcal <= 0) && protein != null && carb != null && fat != null) {
    kcal = protein * 4 + carb * 4 + fat * 9;
  }
  const ai = {
    kcal: kcal != null && kcal > 0 ? round(kcal) : null,
    protein_g: protein != null ? round(protein) : null,
    carb_g: carb != null ? round(carb) : null,
    fat_g: fat != null ? round(fat) : null,
    fiber_g: num(a?.fiber_g),
  };
  const o = meal.nutrition_override;
  const pick = (k: keyof typeof ai) => (o && o[k] != null ? (o[k] as number) : ai[k]);
  const nutrition = { kcal: pick("kcal"), protein_g: pick("protein_g"), carb_g: pick("carb_g"), fat_g: pick("fat_g"), fiber_g: pick("fiber_g") };
  if (o && o.kcal == null && nutrition.carb_g != null && nutrition.protein_g != null && nutrition.fat_g != null
      && (o.carb_g != null || o.protein_g != null || o.fat_g != null)) {
    nutrition.kcal = round(nutrition.carb_g * 4 + nutrition.protein_g * 4 + nutrition.fat_g * 9);
  }
  const plate = a?.plate
    ? {
        veggie: num(a.plate.veggie) ?? 0,
        protein: num(a.plate.protein) ?? 0,
        grain: num(a.plate.grain) ?? 0,
        other: num(a.plate.other) ?? 0,
      }
    : null;
  const parts = localParts(meal.eaten_at, tz);
  // Clock-based rules (late meals, "done eating by") follow the place the
  // meal was eaten, so a 21:30 dinner in Tokyo is late wherever the viewer is.
  const eaterTz = meal.tz && isValidTimeZone(meal.tz) ? meal.tz : tz;
  const local = eaterTz === tz ? parts : localParts(meal.eaten_at, eaterTz);
  const skipped = meal.skipped === 1;

  return {
    id: meal.id,
    eaten_at: meal.eaten_at,
    time: parts.time,
    tz: meal.tz ?? null,
    city: meal.city ?? null,
    local_time: local.time,
    minutes: local.minutes,
    late: !skipped && local.minutes > lateCutoff,
    meal_type: meal.meal_type,
    skipped,
    user_notes: meal.user_notes,
    dietitian_notes: meal.dietitian_notes,
    analyzed: a != null || o != null,
    nutrition_source: o ? o.by : a ? "ai" : null,
    ai_estimate: o && a ? ai : null,
    override_note: o?.note ?? null,
    estimate_source: a ? (a.source === "text" || a.source === "barcode" ? a.source : "photo") : null,
    labels: Array.isArray(a?.labels)
      ? (a!.labels as { name?: unknown; grams?: unknown; kcal?: unknown }[]).map((l) => ({ name: String(l.name ?? ""), grams: num(l.grams) ?? 0, kcal: num(l.kcal) ?? 0 }))
      : [],
    personal_portions: strings(a?.personal_portions),
    confidence: a && (a.confidence === "low" || a.confidence === "medium" || a.confidence === "high") ? a.confidence : null,
    portions: Array.isArray(a?.portions)
      ? (a!.portions as { item?: unknown; grams?: unknown }[])
          .filter((p) => typeof p?.item === "string" && num(p?.grams) != null)
          .map((p) => ({ item: p.item as string, grams: round(num(p.grams)!) }))
      : [],
    assumptions: typeof a?.assumptions === "string" ? a.assumptions : null,
    created_by: meal.created_by ?? null,
    shared: a?.shared
      ? {
          share_pct: num(a.shared.share_pct) ?? 0,
          servings_total: num(a.shared.servings_total),
          whole_kcal: num(a.shared.whole?.calories_kcal),
        }
      : null,
    ...nutrition,
    sugar_g: num(a?.sugar_g),
    sodium_mg: num(a?.sodium_mg),
    ultra_processed: typeof a?.ultra_processed === "boolean" ? a.ultra_processed : null,
    veg_rich: plate ? plate.veggie >= VEG_RICH_PCT : null,
    balance_score: num(a?.balance_score),
    description: typeof a?.description === "string" ? a.description : null,
    items: strings(a?.items),
    plate,
    recommendations: strings(a?.recommendations),
    hunger_before: meal.hunger_before ?? null,
    fullness_after: meal.fullness_after ?? null,
    location: meal.location ?? null,
    mood: meal.mood ?? null,
    portion_pct: meal.portion_pct ?? null,
    photos: [...meal.photos]
      .sort((x, y) => x.display_order - y.display_order)
      .map((p) => ({ id: p.id, rotation: p.rotation ?? 0 })),
    comment_count: commentCount,
  };
}

function normalizeItem(item: string): string {
  return item
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/^(a |an |some |\d+[^a-z]*)/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function lateCutoffFor(goals: Goal[]): number {
  const g = goals.find((x) => x.key === "last_meal_by");
  return g?.enabled ? g.target : DEFAULT_LATE_MINUTES;
}

/** Per-day value for each day-period goal (null = no data to judge). */
function dayGoalValue(key: GoalKey, day: DayReview): number | null {
  const eaten = day.meals.filter((m) => !m.skipped);
  switch (key) {
    case "protein_g":
      return day.analyzed_meals ? day.totals.protein_g : null;
    case "kcal_max":
      return day.analyzed_meals ? day.totals.kcal : null;
    case "fiber_g":
      return day.fiber_meals ? day.totals.fiber_g : null;
    case "veg_meals":
      return eaten.some((m) => m.plate) ? day.veg_meals : null;
    case "last_meal_by":
      return eaten.length ? eaten[eaten.length - 1].minutes : null;
    case "water_ml":
      return day.water_ml;
    case "steps":
      return day.health.steps ?? null;
    case "sleep_h":
      return day.health.sleep_hours ?? null;
    case "meals_logged":
      return day.meals.length;
    default:
      return null;
  }
}

function applyDayGoals(days: DayReview[], goals: Goal[]): void {
  for (const day of days) {
    if (day.is_future) continue;
    for (const goal of goals) {
      if (!goal.enabled || goal.period !== "day") continue;
      const value = dayGoalValue(goal.key, day);
      day.goals[goal.key] = {
        value: value != null ? round(value, 1) : null,
        met: value == null || day.is_today ? null : isMet(goal, value, goal.target),
      };
    }
  }
}

function weekGoalValue(key: GoalKey, days: DayReview[]): number | null {
  if (key === "workouts_week") return days.reduce((s, d) => s + d.workouts.length, 0);
  if (key === "alcohol_week") {
    const vals = days.map((d) => d.checkin?.alcohol_drinks).filter(nonNull);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  }
  return null;
}

function goalStats(
  goal: Goal,
  days: DayReview[],
): { met: number; evaluated: number; no_data: number; value: number | null; in_progress: boolean } {
  // Weekly goals cover the 7-day block; a trailing "today" isn't part of it.
  const block = days.slice(0, 7);
  const weekDone = block.every((d) => !d.is_future && !d.is_today);
  if (goal.period === "week") {
    const value = weekGoalValue(goal.key, block);
    if (value == null) return { met: 0, evaluated: 0, no_data: weekDone ? 1 : 0, value: null, in_progress: !weekDone };
    const met = isMet(goal, value, goal.target);
    // An unfinished week only counts once the outcome is settled.
    const settled = weekDone || (goal.direction === "min" ? met : !met);
    return {
      met: settled && met ? 1 : 0,
      evaluated: settled ? 1 : 0,
      no_data: 0,
      value: round(value, 1),
      in_progress: !settled,
    };
  }
  const judged = days
    .map((d) => d.goals[goal.key])
    .filter((s): s is GoalDayStatus => s != null && s.met != null);
  const noData = days.filter((d) => !d.is_future && !d.is_today && d.goals[goal.key]?.value == null).length;
  return {
    met: judged.filter((s) => s.met).length,
    evaluated: judged.length,
    no_data: noData,
    value: mean(judged.map((s) => s.value).filter(nonNull), 1),
    in_progress: !weekDone,
  };
}

interface WeekCore {
  days: DayReview[];
  summary: WeekSummary;
  top_items: { name: string; count: number }[];
  body: WeekBody;
  reviewRow: {
    dietitian_note: string | null;
    dietitian_note_updated_at: string | null;
    ai_summary: string | null;
    ai_summary_at: string | null;
    client_reflection: string | null;
    client_reflection_at: string | null;
    note_draft: string | null;
    note_draft_at: string | null;
  } | null;
}

type ReviewRow = NonNullable<WeekCore["reviewRow"]>;

/**
 * Notes, AI summaries and reflections are stored under the window start they
 * were written for. Windows roll daily, so a review shows the most recent of
 * each written for any window starting within 6 days of this one.
 */
async function loadReviewRow(env: Env, weekStart: string): Promise<ReviewRow | null> {
  const { results } = await env.DB.prepare(
    `SELECT dietitian_note, dietitian_note_updated_at, ai_summary, ai_summary_at,
       client_reflection, client_reflection_at, note_draft, note_draft_at
     FROM weekly_reviews WHERE week_start >= ? AND week_start <= ?`,
  )
    .bind(addDays(weekStart, -6), addDays(weekStart, 6))
    .all<ReviewRow>();
  const rows = results ?? [];
  if (!rows.length) return null;
  const latest = <K extends keyof ReviewRow>(value: K, at: K) =>
    rows
      .filter((r) => r[value] != null && r[at] != null)
      .sort((a, b) => String(b[at]).localeCompare(String(a[at])))[0] ?? null;
  const note = latest("dietitian_note", "dietitian_note_updated_at");
  const summary = latest("ai_summary", "ai_summary_at");
  const reflection = latest("client_reflection", "client_reflection_at");
  const draft = latest("note_draft", "note_draft_at");
  return {
    dietitian_note: note?.dietitian_note ?? null,
    dietitian_note_updated_at: note?.dietitian_note_updated_at ?? null,
    ai_summary: summary?.ai_summary ?? null,
    ai_summary_at: summary?.ai_summary_at ?? null,
    client_reflection: reflection?.client_reflection ?? null,
    client_reflection_at: reflection?.client_reflection_at ?? null,
    note_draft: draft?.note_draft ?? null,
    note_draft_at: draft?.note_draft_at ?? null,
  };
}

function loggingAdherence(complete: DayReview[], goals: Goal[]): WeekSummary["logging"] {
  const per = Math.max(1, Math.round(goals.find((g) => g.key === "meals_logged")?.target ?? 3));
  const by_day = complete.map((d) => {
    const skipped = d.meals.filter((m) => m.skipped).length;
    const logged = d.meals.length - skipped;
    return { date: d.date, logged, skipped, missing: Math.max(0, per - logged - skipped) };
  });
  const expected = per * complete.length;
  const covered = by_day.reduce((s, d) => s + Math.min(per, d.logged + d.skipped), 0);
  return {
    expected_per_day: per,
    days: complete.length,
    expected,
    logged: by_day.reduce((s, d) => s + d.logged, 0),
    skipped: by_day.reduce((s, d) => s + d.skipped, 0),
    missing: by_day.reduce((s, d) => s + d.missing, 0),
    pct: expected ? round((covered / expected) * 100) : null,
    by_day,
  };
}

export async function computeWeek(
  env: Env,
  weekStart: string,
  tz: string,
  goals: Goal[],
  opts: { comments: boolean },
): Promise<WeekCore> {
  // A review window is 7 days from `weekStart`, plus the following day when
  // that day is today (shown in progress, left out of averages and goals).
  const today = localDate(new Date(), tz);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  if (addDays(weekStart, 7) === today) dates.push(today);
  const weekEnd = dates[dates.length - 1];
  const dateSet = new Set(dates);
  const lateCutoff = lateCutoffFor(goals);

  // Pad the UTC query window by a day each side, then bucket by local day.
  const fromIso = `${addDays(weekStart, -1)}T00:00:00.000Z`;
  const toIso = `${addDays(weekEnd, 2)}T00:00:00.000Z`;

  const [mealsRaw, waterRows, workoutRows, healthByDay, checkins, reviewRow, meds] =
    await Promise.all([
      listMeals(env.DB, { from: fromIso, to: toIso }),
      env.DB.prepare(
        "SELECT logged_at, amount_ml FROM water_entries WHERE logged_at >= ? AND logged_at < ?",
      )
        .bind(fromIso, toIso)
        .all<{ logged_at: string; amount_ml: number }>(),
      env.DB.prepare(
        `SELECT started_at, type, duration_min, energy_kcal, distance_km, avg_hr_bpm
         FROM health_workouts WHERE started_at >= ? AND started_at < ? ORDER BY started_at ASC`,
      )
        .bind(fromIso, toIso)
        .all<Omit<WorkoutReview, "time">>(),
      loadDailyHealth(env.DB, weekStart, weekEnd),
      loadCheckins(env.DB, weekStart, weekEnd),
      loadReviewRow(env, weekStart),
      medicationsBetween(env.DB, weekStart, weekEnd),
    ]);

  const meals = mealsRaw.filter((m) => dateSet.has(localDate(m.eaten_at, tz)));

  const commentCounts = new Map<string, number>();
  if (opts.comments && meals.length) {
    const results = await selectInChunks<{ meal_entry_id: string; n: number }>(
      env.DB,
      (placeholders) =>
        `SELECT meal_entry_id, COUNT(*) AS n FROM meal_comments WHERE meal_entry_id IN (${placeholders}) GROUP BY meal_entry_id`,
      meals.map((m) => m.id),
    );
    for (const r of results) commentCounts.set(r.meal_entry_id, r.n);
  }

  const days: DayReview[] = dates.map((date) => ({
    date,
    is_future: date > today,
    is_today: date === today,
    meals: [],
    totals: { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 0 },
    analyzed_meals: 0,
    intake_complete: false,
    fiber_meals: 0,
    veg_meals: 0,
    ultra_processed_meals: 0,
    skipped_meals: 0,
    water_ml: null,
    water_by_noon_ml: null,
    medications: [],
    first_meal: null,
    last_meal: null,
    eating_window_h: null,
    late_meals: 0,
    cities: [],
    health: healthByDay.get(date) ?? {},
    energy_out_kcal: null,
    workouts: [],
    checkin: checkins.get(date) ?? null,
    goals: {},
  }));
  const dayIndex = new Map(days.map((d) => [d.date, d]));

  const itemCounts = new Map<string, { name: string; count: number }>();
  const mealTypes: Record<string, number> = {};
  const balances: number[] = [];
  const plates: NonNullable<MealReview["plate"]>[] = [];
  const locations: Record<string, number> = {};
  const hungerBefore: number[] = [];
  const fullnessAfter: number[] = [];
  let mealsWithContext = 0;

  const sortedMeals = [...meals].sort(
    (a, b) => new Date(a.eaten_at).getTime() - new Date(b.eaten_at).getTime(),
  );
  for (const meal of sortedMeals) {
    const day = dayIndex.get(localDate(meal.eaten_at, tz));
    if (!day) continue;
    const review = toMealReview(meal, tz, commentCounts.get(meal.id) ?? 0, lateCutoff);
    day.meals.push(review);
    mealTypes[review.meal_type] = (mealTypes[review.meal_type] ?? 0) + 1;

    if (review.hunger_before != null || review.fullness_after != null || review.location) {
      mealsWithContext += 1;
    }
    if (review.hunger_before != null) hungerBefore.push(review.hunger_before);
    if (review.fullness_after != null) fullnessAfter.push(review.fullness_after);
    if (review.location) locations[review.location] = (locations[review.location] ?? 0) + 1;

    if (review.skipped) {
      day.skipped_meals += 1;
      continue;
    }
    if (review.analyzed && review.kcal != null) {
      day.analyzed_meals += 1;
      day.totals.kcal += review.kcal;
      day.totals.protein_g += review.protein_g ?? 0;
      day.totals.carb_g += review.carb_g ?? 0;
      day.totals.fat_g += review.fat_g ?? 0;
    }
    if (review.fiber_g != null) {
      day.fiber_meals += 1;
      day.totals.fiber_g += review.fiber_g;
    }
    day.totals.sugar_g += review.sugar_g ?? 0;
    day.totals.sodium_mg += review.sodium_mg ?? 0;
    if (review.veg_rich) day.veg_meals += 1;
    if (review.ultra_processed) day.ultra_processed_meals += 1;
    if (review.balance_score != null && review.balance_score > 0) balances.push(review.balance_score);
    if (review.plate) plates.push(review.plate);
    if (review.late) day.late_meals += 1;

    for (const item of review.items) {
      const key = normalizeItem(item);
      if (!key) continue;
      const entry = itemCounts.get(key) ?? { name: item.trim(), count: 0 };
      entry.count += 1;
      itemCounts.set(key, entry);
    }
  }

  for (const row of waterRows.results ?? []) {
    const parts = localParts(row.logged_at, tz);
    const day = dayIndex.get(parts.date);
    if (!day) continue;
    day.water_ml = (day.water_ml ?? 0) + row.amount_ml;
    day.water_by_noon_ml = (day.water_by_noon_ml ?? 0) + (parts.minutes < 12 * 60 ? row.amount_ml : 0);
  }
  for (const day of days) day.medications = activeOn(meds, day.date).map((m) => m.name);

  for (const row of workoutRows.results ?? []) {
    const parts = localParts(row.started_at, tz);
    const day = dayIndex.get(parts.date);
    if (day) day.workouts.push({ ...row, time: parts.time });
  }

  for (const day of days) {
    const eaten = day.meals.filter((m) => !m.skipped);
    if (eaten.length) {
      const first = eaten[0];
      const last = eaten[eaten.length - 1];
      day.first_meal = first.local_time;
      day.last_meal = last.local_time;
      if (eaten.length > 1) {
        day.eating_window_h = round(
          (new Date(last.eaten_at).getTime() - new Date(first.eaten_at).getTime()) / 3_600_000,
          1,
        );
      }
    }
    const cities = new Set<string>();
    for (const m of day.meals) if (m.city) cities.add(m.city);
    if (day.checkin?.city) cities.add(day.checkin.city);
    day.cities = [...cities];
    const active = day.health.active_energy_kcal;
    const resting = day.health.resting_energy_kcal;
    if (active != null && resting != null) day.energy_out_kcal = round(active + resting);
    for (const k of Object.keys(day.totals) as (keyof DayReview["totals"])[]) {
      day.totals[k] = round(day.totals[k]);
    }
  }

  const minMeals = goals.find((g) => g.key === "meals_logged")?.target ?? 3;
  for (const day of days) {
    const eaten = day.meals.filter((m) => !m.skipped);
    day.intake_complete = eaten.length >= minMeals && eaten.every((m) => m.analyzed);
  }

  applyDayGoals(days, goals);

  const pastDays = days.filter((d) => !d.is_future);
  const completeDays = pastDays.filter((d) => !d.is_today);
  const intakeDays = days.filter((d) => d.analyzed_meals > 0);
  // Today is partial: keep it out of per-day averages once other days exist.
  const avgDays = intakeDays.filter((d) => !d.is_today).length
    ? intakeDays.filter((d) => !d.is_today)
    : intakeDays;
  const healthVals = (metric: string) =>
    days.map((d) => d.health[metric]).filter((v): v is number => typeof v === "number");

  const macroTotals = avgDays.reduce(
    (acc, d) => ({
      carb: acc.carb + d.totals.carb_g * 4,
      protein: acc.protein + d.totals.protein_g * 4,
      fat: acc.fat + d.totals.fat_g * 9,
    }),
    { carb: 0, protein: 0, fat: 0 },
  );
  const macroKcal = macroTotals.carb + macroTotals.protein + macroTotals.fat;
  const balanceDays = avgDays.filter((d) => d.energy_out_kcal != null && !d.is_today);
  const allWorkouts = days.flatMap((d) => d.workouts);
  const fiberDays = avgDays.filter((d) => d.fiber_meals > 0);
  const nutrientDays = avgDays.filter((d) => d.meals.some((m) => m.sugar_g != null));
  const eatenMeals = days.flatMap((d) => d.meals.filter((m) => !m.skipped));
  const checkinList = days.map((d) => d.checkin).filter(nonNull);
  const scale = (k: keyof DailyCheckin) =>
    mean(checkinList.map((c) => c[k]).filter((v): v is number => typeof v === "number"), 1);
  const symptomCounts = new Map<string, number>();
  for (const c of checkinList) for (const s of c.symptoms) symptomCounts.set(s, (symptomCounts.get(s) ?? 0) + 1);
  const alcohol = checkinList.map((c) => c.alcohol_drinks).filter(nonNull);
  const firstMeals = completeDays.map((d) => d.meals.find((m) => !m.skipped)?.minutes).filter(nonNull);
  const lastMeals = completeDays
    .map((d) => d.meals.filter((m) => !m.skipped).at(-1)?.minutes)
    .filter(nonNull);

  const goalTotals = goals
    .filter((g) => g.enabled)
    .map((g) => goalStats(g, days))
    .reduce(
      (acc, s) => ({ met: acc.met + s.met, evaluated: acc.evaluated + s.evaluated, no_data: acc.no_data + s.no_data }),
      { met: 0, evaluated: 0, no_data: 0 },
    );

  const summary: WeekSummary = {
    days_elapsed: pastDays.length,
    days_complete: completeDays.length,
    days_logged: days.filter((d) => d.meals.length > 0).length,
    meals_total: meals.length,
    meals_analyzed: days.reduce((s, d) => s + d.analyzed_meals, 0),
    meals_unanalyzed: days.reduce((n, d) => n + d.meals.filter((m) => !m.skipped && !m.analyzed && m.photos.length > 0).length, 0),
    logging: loggingAdherence(completeDays, goals),
    skipped_meals: days.reduce((s, d) => s + d.skipped_meals, 0),
    avg_kcal: mean(avgDays.map((d) => d.totals.kcal)),
    kcal_cap: (() => {
      const cap = goals.find((g) => g.key === "kcal_max");
      if (!cap) return null;
      const judged = completeDays.filter((d) => d.analyzed_meals > 0);
      return {
        target: cap.target,
        enabled: cap.enabled,
        days_over: judged.filter((d) => d.totals.kcal > cap.target).length,
        days_judged: judged.length,
      };
    })(),
    avg_protein_g: mean(avgDays.map((d) => d.totals.protein_g)),
    avg_carb_g: mean(avgDays.map((d) => d.totals.carb_g)),
    avg_fat_g: mean(avgDays.map((d) => d.totals.fat_g)),
    avg_fiber_g: mean(fiberDays.map((d) => d.totals.fiber_g)),
    avg_sugar_g: mean(nutrientDays.map((d) => d.totals.sugar_g)),
    avg_sodium_mg: mean(nutrientDays.map((d) => d.totals.sodium_mg)),
    avg_veg_meals: mean(avgDays.map((d) => d.veg_meals), 1),
    ultra_processed_meals: days.reduce((s, d) => s + d.ultra_processed_meals, 0),
    macro_pct:
      macroKcal > 0
        ? {
            carb: round((macroTotals.carb / macroKcal) * 100),
            protein: round((macroTotals.protein / macroKcal) * 100),
            fat: round((macroTotals.fat / macroKcal) * 100),
          }
        : null,
    plate_avg: plates.length
      ? {
          veggie: mean(plates.map((p) => p.veggie)) ?? 0,
          protein: mean(plates.map((p) => p.protein)) ?? 0,
          grain: mean(plates.map((p) => p.grain)) ?? 0,
          other: mean(plates.map((p) => p.other)) ?? 0,
        }
      : null,
    avg_balance: mean(balances, 1),
    // Only days with water logged: an unlogged day is missing, not 0 ml.
    avg_water_ml: mean((completeDays.length ? completeDays : pastDays).map((d) => d.water_ml).filter(nonNull)),
    water_days_logged: pastDays.filter((d) => d.water_ml != null).length,
    avg_steps: mean(completeDays.map((d) => d.health.steps).filter(nonNull)),
    avg_sleep_h: mean(healthVals("sleep_hours"), 1),
    avg_active_kcal: mean(completeDays.map((d) => d.health.active_energy_kcal).filter(nonNull)),
    avg_energy_out_kcal: mean(completeDays.map((d) => d.energy_out_kcal).filter(nonNull)),
    avg_energy_balance_kcal: mean(
      balanceDays.map((d) => d.totals.kcal - (d.energy_out_kcal ?? 0)),
    ),
    avg_resting_hr: mean(healthVals("resting_hr_bpm")),
    avg_hrv_ms: mean(healthVals("hrv_ms")),
    workouts: allWorkouts.length,
    workout_minutes: round(allWorkouts.reduce((s, w) => s + (w.duration_min ?? 0), 0)),
    avg_eating_window_h: mean(
      completeDays.map((d) => d.eating_window_h).filter(nonNull),
      1,
    ),
    avg_first_meal: firstMeals.length ? hhmm(mean(firstMeals) ?? 0) : null,
    avg_last_meal: lastMeals.length ? hhmm(mean(lastMeals) ?? 0) : null,
    late_cutoff: hhmm(lateCutoff),
    late_meals: days.reduce((s, d) => s + d.late_meals, 0),
    meal_types: mealTypes,
    checkins: {
      days: checkinList.length,
      energy: scale("energy"),
      mood: scale("mood"),
      stress: scale("stress"),
      hunger: scale("hunger"),
      cravings: scale("cravings"),
      digestion: scale("digestion"),
      sleep_quality: scale("sleep_quality"),
      alcohol_drinks: alcohol.length ? round(alcohol.reduce((a, b) => a + b, 0), 1) : null,
      avg_caffeine_mg: mean(checkinList.map((c) => c.caffeine_mg).filter(nonNull)),
      symptoms: [...symptomCounts.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
      supplements: [...new Set(checkinList.flatMap((c) => c.supplements))],
    },
    context: {
      meals_with_context: mealsWithContext,
      avg_hunger_before: mean(hungerBefore, 1),
      avg_fullness_after: mean(fullnessAfter, 1),
      locations,
      eating_out_meals: eatenMeals.filter((m) =>
        ["restaurant", "takeout", "social"].includes(m.location ?? ""),
      ).length,
    },
    goal_score: {
      ...goalTotals,
      pct: goalTotals.evaluated ? round((goalTotals.met / goalTotals.evaluated) * 100) : null,
    },
  };

  return {
    days,
    summary,
    top_items: [...itemCounts.values()]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 12),
    body: await buildBody(env, weekStart, weekEnd, days, tz),
    reviewRow: reviewRow ?? null,
  };
}

export async function buildWeekReview(
  env: Env,
  weekStart: string,
  tz: string,
): Promise<WeekReview> {
  const goals = await loadGoals(env.DB);
  const prevStart = addDays(weekStart, -7);
  const [core, prev] = await Promise.all([
    computeWeek(env, weekStart, tz, goals, { comments: true }),
    computeWeek(env, prevStart, tz, goals, { comments: false }),
  ]);

  const goalWeeks: GoalWeek[] = goals
    .filter((g) => g.enabled)
    .map((g) => {
      const cur = goalStats(g, core.days);
      const before = goalStats(g, prev.days);
      return {
        key: g.key,
        label: g.label,
        short: g.short,
        unit: g.unit,
        format: g.format,
        direction: g.direction,
        period: g.period,
        target: g.target,
        met: cur.met,
        evaluated: cur.evaluated,
        value: cur.value,
        in_progress: cur.in_progress,
        no_data: cur.no_data,
        prev:
          prev.summary.meals_total > 0 || before.evaluated > 0
            ? { met: before.met, evaluated: before.evaluated, value: before.value }
            : null,
      };
    });

  const row = core.reviewRow;
  const review: WeekReview = {
    week_start: weekStart,
    week_end: core.days[core.days.length - 1].date,
    timezone: tz,
    days: core.days,
    summary: core.summary,
    goals: goalWeeks,
    plan: reviewPlan(await loadPlan(env.DB), core.days),
    habits: reviewHabits((await loadHabits(env.DB)).habits, core.days, prev.days),
    medications: (await medicationsBetween(env.DB, weekStart, core.days[core.days.length - 1].date)).map(
      ({ id, name, kind, dose, schedule, started_on, ended_on, notes }) => ({ id, name, kind, dose, schedule, started_on, ended_on, notes }),
    ),
    attention: [],
    previous:
      prev.summary.meals_total > 0
        ? { week_start: prevStart, summary: prev.summary, body: prev.body }
        : null,
    top_items: core.top_items,
    body: core.body,
    review: {
      dietitian_note: row?.dietitian_note ?? null,
      dietitian_note_updated_at: row?.dietitian_note_updated_at ?? null,
      ai_summary: parseAiSummary(row?.ai_summary ?? null),
      ai_summary_at: row?.ai_summary_at ?? null,
      client_reflection: parseReflection(row?.client_reflection ?? null),
      client_reflection_at: row?.client_reflection_at ?? null,
      note_draft: row?.note_draft ?? null,
      note_draft_at: row?.note_draft_at ?? null,
    },
  };
  review.attention = buildAttention(review, goals);
  return review;
}

// ---- needs-attention rules ---------------------------------------------------

const SEVERITY_ORDER = { high: 0, medium: 1, info: 2 } as const;

function listDays(days: DayReview[], fmt: (d: DayReview) => string = (d) => dayName(d.date)): string {
  return days.map(fmt).join(", ");
}

function buildAttention(review: WeekReview, goals: Goal[]): AttentionItem[] {
  const items: AttentionItem[] = [];
  const complete = review.days.filter((d) => !d.is_future && !d.is_today);
  const goal = (k: GoalKey) => goals.find((g) => g.key === k && g.enabled);
  const push = (item: Omit<AttentionItem, "detail" | "dates" | "meal_ids"> & Partial<AttentionItem>) =>
    items.push({ detail: null, dates: [], meal_ids: [], ...item });

  // Logging completeness
  const empty = complete.filter((d) => d.meals.length === 0);
  if (empty.length) {
    push({
      severity: "high",
      category: "logging",
      title: `Nothing logged on ${listDays(empty)}`,
      detail: "Daily totals and averages exclude these days.",
      dates: empty.map((d) => d.date),
    });
  }
  const minMeals = goal("meals_logged")?.target ?? 3;
  const sparse = complete.filter((d) => d.meals.length > 0 && d.meals.length < minMeals);
  if (sparse.length) {
    push({
      severity: "medium",
      category: "logging",
      title: `Likely incomplete logging on ${listDays(sparse)}`,
      detail: listDays(sparse, (d) => `${dayName(d.date)} ${d.meals.length} meal${d.meals.length === 1 ? "" : "s"}`),
      dates: sparse.map((d) => d.date),
    });
  }
  const unanalyzed = review.days.flatMap((d) => d.meals.filter((m) => !m.skipped && !m.analyzed));
  const eatenCount = review.days.reduce((n, d) => n + d.meals.filter((m) => !m.skipped).length, 0);
  if (unanalyzed.length && unanalyzed.length === eatenCount) {
    push({
      severity: "high",
      category: "logging",
      title: `${eatenCount} meal${eatenCount === 1 ? "" : "s"} logged, none analyzed — nutrition averages unavailable`,
      detail:
        "Calories, macros, fiber and veg goals can't be judged. Check GET /api/meals/analysis-status; failed analyses retry automatically every few hours.",
      meal_ids: unanalyzed.map((m) => m.id),
    });
  } else if (unanalyzed.length) {
    push({
      severity: unanalyzed.length / Math.max(1, eatenCount) >= 0.3 ? "medium" : "info",
      category: "logging",
      title: `${unanalyzed.length} of ${eatenCount} meals have no nutrition estimate`,
      detail: "Calories and macros for those days are undercounted.",
      meal_ids: unanalyzed.map((m) => m.id),
    });
  }
  const noData = review.goals.filter((g) => g.no_data > 0 && g.period === "day");
  if (noData.length && review.summary.goal_score.no_data > review.summary.goal_score.evaluated / 2) {
    push({
      severity: "info",
      category: "logging",
      title: `${review.summary.goal_score.no_data} goal-days have no data`,
      detail: `Not judged (neither met nor missed): ${noData.map((g) => `${g.short} ${g.no_data}d`).join(", ")}. Sync health data, water and check-ins to score them.`,
    });
  }

  // Data that is missing (not zero): a logging problem, not a habit problem.
  if (goal("water_ml")) {
    const noWater = complete.filter((d) => d.water_ml == null);
    if (noWater.length) {
      push({
        severity: noWater.length === complete.length ? "medium" : "info",
        category: "logging",
        title:
          noWater.length === complete.length
            ? "No water logged this week"
            : `No water logged on ${listDays(noWater)}`,
        detail: "Missing, not 0 ml: these days aren't counted against the water goal.",
        dates: noWater.map((d) => d.date),
      });
    }
  }
  const noCheckin = complete.filter((d) => !d.checkin);
  if (complete.length >= 3 && noCheckin.length === complete.length) {
    push({ severity: "info", category: "logging", title: "No daily check-ins this week", detail: "Energy, stress, digestion and sleep quality are unknown." });
  } else if (noCheckin.length >= 3) {
    push({ severity: "info", category: "logging", title: `No check-in on ${listDays(noCheckin)}`, dates: noCheckin.map((d) => d.date) });
  }
  const healthGoals = (["steps", "sleep_h"] as GoalKey[]).filter((k) => goal(k));
  const healthDays = complete.filter((d) => d.health.steps != null || d.health.sleep_hours != null);
  if (complete.length >= 2 && !healthDays.length) {
    push({
      severity: healthGoals.length ? "medium" : "info",
      category: "logging",
      title: "No phone health data synced",
      detail:
        "Steps, sleep, weight and workouts are missing. Check GET /api/health/status; set up the iPhone Shortcut in /llms/health.md.",
    });
  }
  const age = review.body.weight_age_days;
  if (age == null || age > 7) {
    const lw = review.body.last_weight;
    push({
      severity: age == null || age > 14 ? "medium" : "info",
      category: "body",
      title: lw ? `No weigh-in for ${age} days` : "No weight on record",
      detail: lw ? `Last: ${lw.kg} kg on ${lw.date} (${lw.source}).` : "Log a weigh-in, sync a scale, or add an InBody scan.",
    });
  }

  for (const t of review.plan?.templates ?? []) {
    if (t.judged < 3 || t.hit / t.judged >= 0.6) continue;
    const missed = t.days.filter((d) => d.hit === false);
    push({
      severity: t.hit / t.judged < 0.4 ? "medium" : "info",
      category: "nutrition",
      title: `${t.meal_type} template hit ${t.hit} of ${t.judged} days`,
      detail: `Template: ${t.targets}. ${listDays(
        review.days.filter((d) => missed.some((m) => m.date === d.date)),
        (d) => `${dayName(d.date)} ${missed.find((m) => m.date === d.date)!.misses.join(", ")}`,
      )}`,
      dates: missed.map((d) => d.date),
      meal_ids: missed.flatMap((d) => d.meal_ids),
    });
  }
  const limited = (review.plan?.limit ?? []).filter((f) => f.count > 0);
  const limitCount = limited.reduce((n, f) => n + f.count, 0);
  if (limitCount >= 3) {
    push({
      severity: "info",
      category: "nutrition",
      title: `Foods on the limit list ${limitCount} times`,
      detail: limited.map((f) => `${f.term} ×${f.count}`).join(", "),
      meal_ids: [...new Set(limited.flatMap((f) => f.meal_ids))],
    });
  }

  for (const a of review.body.composition_alerts ?? []) {
    push({ severity: a.severity, category: "body", title: a.title, detail: a.detail });
  }

  // Meal timing
  const late = review.days.flatMap((d) => d.meals.filter((m) => m.late).map((m) => ({ d, m })));
  if (late.length) {
    push({
      severity: late.length >= 3 ? "medium" : "info",
      category: "timing",
      title: `${late.length} meal${late.length === 1 ? "" : "s"} after ${review.summary.late_cutoff}`,
      detail: late.map(({ d, m }) => `${dayName(d.date)} ${m.time} ${m.meal_type.toLowerCase()}`).join(", "),
      dates: [...new Set(late.map(({ d }) => d.date))],
      meal_ids: late.map(({ m }) => m.id),
    });
  }

  // Day goals that were missed
  const missRule = (
    key: GoalKey,
    category: AttentionItem["category"],
    title: (g: Goal, missed: number, judged: number) => string,
    detail: (g: Goal, missed: DayReview[]) => string,
  ) => {
    const g = goal(key);
    if (!g) return;
    const judged = review.days.filter((d) => d.goals[key]?.met != null);
    const missed = judged.filter((d) => d.goals[key]?.met === false);
    if (!missed.length) return;
    push({
      severity: missed.length * 2 >= judged.length ? "medium" : "info",
      category,
      title: title(g, missed.length, judged.length),
      detail: detail(g, missed),
      dates: missed.map((d) => d.date),
    });
  };
  const valueList = (key: GoalKey, g: Goal, days: DayReview[]) =>
    listDays(days, (d) => `${dayName(d.date)} ${formatGoalValue(g, d.goals[key]?.value ?? 0)}`);

  missRule(
    "protein_g",
    "nutrition",
    (g, n, of) => `Protein under ${g.target} g on ${n} of ${of} days`,
    (g, days) => valueList("protein_g", g, days),
  );
  missRule(
    "kcal_max",
    "nutrition",
    (g, n, of) => `Over ${g.target.toLocaleString("en-US")} kcal on ${n} of ${of} days`,
    (g, days) => valueList("kcal_max", g, days),
  );
  missRule(
    "fiber_g",
    "nutrition",
    (g, n, of) => `Fiber under ${g.target} g on ${n} of ${of} days`,
    (g, days) => valueList("fiber_g", g, days),
  );
  missRule(
    "veg_meals",
    "nutrition",
    (g, n, of) => `Fewer than ${g.target} vegetable-rich meals on ${n} of ${of} days`,
    (_g, days) => listDays(days, (d) => `${dayName(d.date)} ${d.veg_meals}`),
  );
  missRule(
    "water_ml",
    "hydration",
    (g, n, of) => `Water under ${(g.target / 1000).toFixed(1)} L on ${n} of ${of} days`,
    (_g, days) => listDays(days, (d) => `${dayName(d.date)} ${((d.water_ml ?? 0) / 1000).toFixed(1)} L`),
  );
  missRule(
    "steps",
    "activity",
    (g, n, of) => `Under ${g.target.toLocaleString("en-US")} steps on ${n} of ${of} days`,
    (_g, days) => listDays(days, (d) => `${dayName(d.date)} ${Math.round(d.health.steps ?? 0).toLocaleString("en-US")}`),
  );
  missRule(
    "sleep_h",
    "sleep",
    (g, n, of) => `Under ${g.target} h sleep on ${n} of ${of} nights`,
    (_g, days) => listDays(days, (d) => `${dayName(d.date)} ${(d.health.sleep_hours ?? 0).toFixed(1)} h`),
  );

  const workouts = goal("workouts_week");
  const wStats = review.goals.find((g) => g.key === "workouts_week");
  if (workouts && wStats && !wStats.in_progress && wStats.evaluated && !wStats.met) {
    push({
      severity: "info",
      category: "activity",
      title: `${wStats.value ?? 0} of ${workouts.target} planned workouts`,
    });
  }

  // Food quality
  const up = review.summary.ultra_processed_meals;
  if (up >= 3 || (eatenCount && up / eatenCount >= 0.25 && up >= 2)) {
    const meals = review.days.flatMap((d) => d.meals.filter((m) => m.ultra_processed));
    push({
      severity: "info",
      category: "nutrition",
      title: `${up} mostly ultra-processed meals`,
      detail: meals.map((m) => m.description ?? m.meal_type).slice(0, 5).join(", "),
      meal_ids: meals.map((m) => m.id),
    });
  }

  // Intake spikes
  const avg = review.summary.avg_kcal;
  if (avg) {
    const spikes = complete.filter((d) => d.analyzed_meals && d.totals.kcal > avg * 1.3);
    for (const d of spikes) {
      push({
        severity: "info",
        category: "nutrition",
        title: `${dayName(d.date)} intake ${d.totals.kcal.toLocaleString("en-US")} kcal`,
        detail: `${Math.round((d.totals.kcal / avg - 1) * 100)}% above the week's daily average`,
        dates: [d.date],
      });
    }
  }

  // Hunger / fullness context from the agent
  const veryHungry = review.days.flatMap((d) =>
    d.meals.filter((m) => (m.hunger_before ?? 0) >= 4).map((m) => ({ d, m })),
  );
  if (veryHungry.length >= 2) {
    push({
      severity: "info",
      category: "timing",
      title: `Arrived very hungry at ${veryHungry.length} meals`,
      detail: veryHungry.map(({ d, m }) => `${dayName(d.date)} ${m.meal_type.toLowerCase()}`).join(", "),
      meal_ids: veryHungry.map(({ m }) => m.id),
    });
  }
  const overfull = review.days.flatMap((d) =>
    d.meals.filter((m) => (m.fullness_after ?? 0) >= 5).map((m) => ({ d, m })),
  );
  if (overfull.length) {
    push({
      severity: "info",
      category: "nutrition",
      title: `Overfull after ${overfull.length} meal${overfull.length === 1 ? "" : "s"}`,
      detail: overfull.map(({ d, m }) => `${dayName(d.date)} ${m.meal_type.toLowerCase()}`).join(", "),
      meal_ids: overfull.map(({ m }) => m.id),
    });
  }

  // Check-ins
  const checkinDays = review.days.filter((d) => d.checkin);
  for (const sym of review.summary.checkins.symptoms.filter((x) => x.count >= 3)) {
    const dates = checkinDays.filter((d) => d.checkin!.symptoms.includes(sym.name)).map((d) => d.date);
    push({
      severity: "medium",
      category: "wellbeing",
      title: `Repeated symptom: ${sym.name} on ${sym.count} days`,
      detail: `${listDays(review.days.filter((d) => dates.includes(d.date)))}. Worth asking what was eaten before.`,
      dates,
    });
  }
  const gut = checkinDays.filter((d) => (d.checkin!.digestion ?? 5) <= 2 || d.checkin!.symptoms.length);
  if (gut.length) {
    const sym = review.summary.checkins.symptoms.map((s) => `${s.name}${s.count > 1 ? ` ×${s.count}` : ""}`).join(", ");
    push({
      severity: gut.length >= 2 ? "medium" : "info",
      category: "wellbeing",
      title: `Symptoms or poor digestion on ${listDays(gut)}`,
      detail: sym || null,
      dates: gut.map((d) => d.date),
    });
  }
  const lowEnergy = checkinDays.filter((d) => (d.checkin!.energy ?? 5) <= 2);
  if (lowEnergy.length) {
    push({
      severity: "info",
      category: "wellbeing",
      title: `Low energy on ${listDays(lowEnergy)}`,
      dates: lowEnergy.map((d) => d.date),
    });
  }
  const stressed = checkinDays.filter((d) => (d.checkin!.stress ?? 0) >= 4);
  if (stressed.length >= 2) {
    push({
      severity: "info",
      category: "wellbeing",
      title: `High stress on ${listDays(stressed)}`,
      dates: stressed.map((d) => d.date),
    });
  }
  const alcoholGoal = goal("alcohol_week");
  const drinks = review.summary.checkins.alcohol_drinks;
  if (drinks != null && drinks > 0 && (!alcoholGoal || drinks > alcoholGoal.target)) {
    const days = checkinDays.filter((d) => (d.checkin!.alcohol_drinks ?? 0) > 0);
    push({
      severity: alcoholGoal && drinks > alcoholGoal.target ? "medium" : "info",
      category: "wellbeing",
      title: `${drinks} alcoholic drink${drinks === 1 ? "" : "s"} in these 7 days${alcoholGoal ? ` (limit ${alcoholGoal.target})` : ""}`,
      detail: listDays(days, (d) => `${dayName(d.date)} ${d.checkin!.alcohol_drinks}`),
      dates: days.map((d) => d.date),
    });
  }

  // Body
  const delta = review.body.delta_kg;
  if (delta != null && (delta >= 0.5 || delta <= -1)) {
    push({
      severity: delta <= -1 ? "medium" : "info",
      category: "body",
      title: `Weight ${delta > 0 ? "up" : "down"} ${Math.abs(delta)} kg in these 7 days`,
      detail: delta <= -1 ? "Faster than the usual 0.5–1 kg/week." : "Check for salt, alcohol or holiday meals before reading it as fat gain.",
    });
  }

  // Logging adherence: "didn't log" vs "ate badly".
  const lg = review.summary.logging;
  if (lg.pct != null && lg.days >= 3 && lg.pct < 75) {
    push({
      severity: lg.pct < 50 ? "high" : "medium",
      category: "logging",
      title: `Logging adherence ${lg.pct}%`,
      detail: `${lg.logged} logged + ${lg.skipped} skipped of ${lg.expected} expected meals (${lg.expected_per_day}/day); ${lg.missing} missing. Low numbers may be missing records, not poor eating.`,
      dates: lg.by_day.filter((d) => d.missing > 0).map((d) => d.date),
    });
  }
  for (const h of review.habits) {
    if (h.met === false) {
      push({
        severity: "info",
        category: "logging",
        title: `Habit "${h.label}": ${h.hits} of ${h.target_days} days`,
        detail: h.misses ? `Missed on ${listDays(review.days.filter((d) => h.days.some((x) => x.date === d.date && x.done === false)))}.` : null,
        dates: h.days.filter((x) => x.done === false).map((x) => x.date),
      });
    }
  }
  return items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

// ---- body ----------------------------------------------------------------------

async function buildBody(
  env: Env,
  weekStart: string,
  weekEnd: string,
  days: DayReview[],
  tz: string,
): Promise<WeekBody> {
  const endIso = `${addDays(weekEnd, 1)}T00:00:00.000Z`;
  const startIso = `${weekStart}T00:00:00.000Z`;
  const [atEnd, beforeStart] = (await Promise.all([
    getLatestInBodyBefore(env.DB, endIso),
    getLatestInBodyBefore(env.DB, startIso),
  ])) as [InBodyResult | null, InBodyResult | null];

  const latestInBody = atEnd
    ? {
        measured_at: atEnd.measured_at,
        weight_kg: atEnd.weight_kg,
        body_fat_percent: atEnd.body_fat_percent,
        skeletal_muscle_mass_kg: atEnd.skeletal_muscle_mass_kg,
      }
    : null;
  const waists = days.map((d) => d.health.waist_cm).filter(nonNull);
  const waist = waists.length ? round(waists[waists.length - 1], 1) : null;

  const lastMetric = await env.DB.prepare(
    "SELECT date, value, source FROM health_metrics WHERE metric = 'weight_kg' AND date <= ? ORDER BY date DESC LIMIT 1",
  )
    .bind(weekEnd)
    .first<{ date: string; value: number; source: string }>()
    .catch(() => null);
  const candidates = [
    lastMetric ? { date: lastMetric.date, kg: round(lastMetric.value, 1), source: lastMetric.source } : null,
    atEnd ? { date: localDate(atEnd.measured_at, tz), kg: round(atEnd.weight_kg, 1), source: "inbody" } : null,
  ].filter(nonNull);
  const lastWeight = candidates.sort((a, b) => (a.date < b.date ? 1 : -1))[0] ?? null;
  const weightAge = lastWeight ? daysBetween(lastWeight.date, weekEnd) : null;
  const { results: scanRows } = await env.DB.prepare(
    "SELECT * FROM inbody_results WHERE measured_at < ? ORDER BY measured_at DESC LIMIT 40",
  )
    .bind(endIso)
    .all<InBodyResult>();
  const scansAsc = (scanRows ?? []).reverse();
  const lastScan = scansAsc.at(-1);
  const recent = lastScan && daysBetween(localDate(lastScan.measured_at, tz), weekEnd) <= 60;
  const weightInfo = {
    last_weight: lastWeight,
    weight_age_days: weightAge,
    composition_alerts: recent ? analyzeComposition(scansAsc).alerts : [],
  };

  // Prefer daily phone/scale weigh-ins when there are at least two this week;
  // they show the within-week trend that sparse InBody scans can't.
  const phoneWeights = days.map((d) => d.health.weight_kg).filter(nonNull);
  if (phoneWeights.length >= 2) {
    const start = phoneWeights[0];
    const end = phoneWeights[phoneWeights.length - 1];
    return {
      start_kg: round(start, 1),
      end_kg: round(end, 1),
      delta_kg: round(end - start, 1),
      source: "phone",
      waist_cm: waist,
      ...weightInfo,
      latest_inbody: latestInBody,
    };
  }

  const startKg = beforeStart?.weight_kg ?? null;
  const endKg = atEnd?.weight_kg ?? null;
  return {
    start_kg: startKg,
    end_kg: endKg,
    delta_kg:
      startKg != null && endKg != null && atEnd?.id !== beforeStart?.id
        ? round(endKg - startKg, 1)
        : null,
    source: endKg != null ? "inbody" : null,
    waist_cm: waist,
    ...weightInfo,
    latest_inbody: latestInBody,
  };
}

// ---- trends ----------------------------------------------------------------------

export interface TrendWeek {
  week_start: string;
  days_logged: number;
  days_elapsed: number;
  meals_total: number;
  avg_kcal: number | null;
  avg_protein_g: number | null;
  avg_fiber_g: number | null;
  avg_veg_meals: number | null;
  avg_water_ml: number | null;
  avg_steps: number | null;
  avg_sleep_h: number | null;
  avg_energy_out_kcal: number | null;
  late_meals: number;
  avg_last_meal: string | null;
  workouts: number;
  ultra_processed_meals: number;
  weight_kg: number | null;
  waist_cm: number | null;
  body_fat_percent: number | null;
  goal_pct: number | null;
  checkin_energy: number | null;
  checkin_stress: number | null;
  alcohol_drinks: number | null;
}

/** Aggregates for `weeks` consecutive 7-day windows, the last starting at `lastWeekStart`. */
export async function buildTrends(
  env: Env,
  lastWeekStart: string,
  tz: string,
  weeks: number,
): Promise<{ goals: Goal[]; weeks: TrendWeek[] }> {
  const goals = await loadGoals(env.DB);
  const starts = Array.from({ length: weeks }, (_, i) => addDays(lastWeekStart, -7 * (weeks - 1 - i)));
  const cores = await Promise.all(
    starts.map((s) => computeWeek(env, s, tz, goals, { comments: false })),
  );
  return {
    goals: goals.filter((g) => g.enabled),
    weeks: cores.map((core, i) => {
      const s = core.summary;
      const weights = core.days.map((d) => d.health.weight_kg).filter(nonNull);
      const fat = core.days.map((d) => d.health.body_fat_percent).filter(nonNull);
      return {
        week_start: starts[i],
        days_logged: s.days_logged,
        days_elapsed: s.days_elapsed,
        meals_total: s.meals_total,
        avg_kcal: s.avg_kcal,
        avg_protein_g: s.avg_protein_g,
        avg_fiber_g: s.avg_fiber_g,
        avg_veg_meals: s.avg_veg_meals,
        avg_water_ml: s.meals_total ? s.avg_water_ml : null,
        avg_steps: s.avg_steps,
        avg_sleep_h: s.avg_sleep_h,
        avg_energy_out_kcal: s.avg_energy_out_kcal,
        late_meals: s.late_meals,
        avg_last_meal: s.avg_last_meal,
        workouts: s.workouts,
        ultra_processed_meals: s.ultra_processed_meals,
        weight_kg: weights.length ? mean(weights, 1) : core.body.end_kg,
        waist_cm: core.body.waist_cm,
        body_fat_percent: fat.length ? mean(fat, 1) : (core.body.latest_inbody?.body_fat_percent ?? null),
        goal_pct: s.goal_score.pct,
        checkin_energy: s.checkins.energy,
        checkin_stress: s.checkins.stress,
        alcohol_drinks: s.checkins.alcohol_drinks,
      };
    }),
  };
}

// ---- reflection + AI summary -------------------------------------------------------

export function parseReflection(raw: string | null): ClientReflection | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const n = Number(p.adherence_self);
    return {
      wins: str(p.wins),
      struggles: str(p.struggles),
      adherence_self: Number.isInteger(n) && n >= 1 && n <= 5 ? n : null,
      focus_next: str(p.focus_next),
    };
  } catch {
    return null;
  }
}

export function parseAiSummary(raw: string | null): AiWeekSummary | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AiWeekSummary>;
    return {
      headline: typeof parsed.headline === "string" ? parsed.headline : "",
      wins: strings(parsed.wins),
      concerns: strings(parsed.concerns),
      suggestions: strings(parsed.suggestions),
      questions_for_client: strings(parsed.questions_for_client),
    };
  } catch {
    return null;
  }
}

const SUMMARY_MODEL = "@cf/google/gemma-4-26b-a4b-it";

const SUMMARY_PROMPT = `You assist a registered dietitian who reviews one client's food log, usually once a week. The review covers a rolling 7-day window (the last day may be today, still in progress). You receive JSON with: the dietitian's goals and how many days each was met (these 7 days and the previous 7 days), daily meal estimates (AI photo estimates, so treat numbers as approximate), per-meal context (hunger/fullness 1-5, location), hydration, phone health data (steps, sleep, energy burned, workouts), daily check-ins (energy, stress, digestion 1-5, symptoms, alcohol), body weight, the client's own weekly reflection, and rule-based flags.

Return ONLY valid JSON:
{
  "headline": "one sentence capturing these 7 days, anchored on goal adherence",
  "wins": ["specific positive pattern with numbers"],
  "concerns": ["specific pattern worth discussing, with numbers and which days"],
  "suggestions": ["concrete, practical adjustment for the coming days"],
  "questions_for_client": ["question the dietitian could ask to understand context"]
}

Rules:
- 2-4 items per list. Be specific: cite days and numbers from the data. Never invent numbers.
- Judge against the goals first, then compare with the previous 7 days. Connect patterns where the data supports it (e.g. late meals vs. sleep, low protein breakfasts vs. hunger later, workouts vs. intake).
- If data is missing (e.g. no check-ins or health data), do not speculate about it.
- Plain, professional tone written for the dietitian (not the client).`;

/** Compact payload for the LLM so the prompt stays small. */
function summaryInput(review: WeekReview): unknown {
  const s = review.summary;
  return {
    week: `${review.week_start} to ${review.week_end}`,
    meal_plan: review.plan
      ? {
          templates: review.plan.templates.map((t) => ({ meal: t.meal_type, targets: t.targets, hit_days: `${t.hit}/${t.judged}` })),
          favour_eaten: review.plan.favour.map((f) => `${f.term} ×${f.count}`),
          limit_eaten: review.plan.limit.filter((f) => f.count).map((f) => `${f.term} ×${f.count}`),
        }
      : null,
    habits: review.habits.map((h) => ({ habit: h.label, done_days: `${h.hits}/${h.target_days} target`, streak: h.streak })),
    logging_adherence_pct: review.summary.logging.pct,
    medications: review.medications.map((m) => `${m.name}${m.dose ? ` ${m.dose}` : ""} (${m.kind}, ${m.started_on} → ${m.ended_on ?? "ongoing"})`),
    goals: review.goals.map((g) => ({
      goal: g.label,
      target: g.format === "time" ? hhmm(g.target) : g.target,
      met_days: `${g.met}/${g.evaluated}`,
      value: g.value != null && g.format === "time" ? hhmm(g.value) : g.value,
      last_week: g.prev ? `${g.prev.met}/${g.prev.evaluated}` : null,
    })),
    summary: {
      days_logged: `${s.days_logged}/${s.days_elapsed}`,
      avg_kcal: s.avg_kcal,
      avg_protein_g: s.avg_protein_g,
      avg_fiber_g: s.avg_fiber_g,
      macro_pct: s.macro_pct,
      plate_avg: s.plate_avg,
      avg_water_ml: s.avg_water_ml,
      avg_steps: s.avg_steps,
      avg_sleep_h: s.avg_sleep_h,
      workouts: s.workouts,
      late_meals: s.late_meals,
      ultra_processed_meals: s.ultra_processed_meals,
      checkins: s.checkins,
      meal_context: s.context,
    },
    last_week: review.previous
      ? {
          avg_kcal: review.previous.summary.avg_kcal,
          avg_protein_g: review.previous.summary.avg_protein_g,
          late_meals: review.previous.summary.late_meals,
          avg_steps: review.previous.summary.avg_steps,
          avg_sleep_h: review.previous.summary.avg_sleep_h,
        }
      : null,
    body: { start_kg: review.body.start_kg, end_kg: review.body.end_kg, delta_kg: review.body.delta_kg },
    flags: review.attention.map((a) => `${a.title}${a.detail ? ` (${a.detail})` : ""}`),
    days: review.days
      .filter((d) => !d.is_future)
      .map((d) => ({
        date: `${dayName(d.date)} ${d.date}${d.is_today ? " (today, partial)" : ""}`,
        totals: d.totals,
        water_ml: d.water_ml,
        steps: d.health.steps,
        sleep_h: d.health.sleep_hours,
        workouts: d.workouts.map((w) => `${w.type} ${w.duration_min ?? "?"}min`),
        checkin: d.checkin
          ? {
              energy: d.checkin.energy,
              stress: d.checkin.stress,
              digestion: d.checkin.digestion,
              symptoms: d.checkin.symptoms,
              alcohol: d.checkin.alcohol_drinks,
              note: d.checkin.note,
            }
          : null,
        meals: d.meals.map((m) =>
          m.skipped
            ? { time: m.time, type: m.meal_type, skipped: true }
            : {
                time: m.time,
                type: m.meal_type,
                kcal: m.kcal,
                protein_g: m.protein_g,
                what: m.description ?? m.user_notes,
                hunger: m.hunger_before,
                fullness: m.fullness_after,
                where: m.location,
              },
        ),
      })),
    client_reflection: review.review.client_reflection,
    dietitian_note: review.review.dietitian_note,
  };
}

export async function generateAiSummary(
  env: Env,
  review: WeekReview,
): Promise<AiWeekSummary> {
  const response = (await env.AI.run(SUMMARY_MODEL, {
    messages: [
      { role: "system", content: SUMMARY_PROMPT },
      { role: "user", content: JSON.stringify(summaryInput(review)) },
    ],
    response_format: { type: "json_object" },
    max_completion_tokens: 1400,
    chat_template_kwargs: { enable_thinking: false },
  })) as {
    choices?: Array<{ message?: { content?: string | null } }>;
    response?: string;
  };

  const raw =
    response.choices?.[0]?.message?.content?.trim() ??
    response.response?.trim() ??
    "";
  const parsed = raw ? parseJsonBlock(raw) : null;
  const summary = parsed ? parseAiSummary(JSON.stringify(parsed)) : null;
  if (!summary || (!summary.headline && !summary.wins.length)) {
    throw new Error("AI returned an unusable summary. Try again.");
  }
  return summary;
}

const NOTE_DRAFT_PROMPT = `You draft the weekly note a registered dietitian sends her client, from her review of his last 7 days. She will edit it before sending; she is the author.
Write in her voice (first person, warm, direct, practical), to the client ("you"). 90-160 words, plain text, no headings, no bullet symbols, no emoji.
Structure: one or two specific wins with numbers; one or two focus points tied to her goals, meal plan or habits (concrete, e.g. "add 2 eggs to breakfast"); one short question for him.
Rules: use only facts in the JSON; treat calorie numbers as estimates; if logging was incomplete say it gently, don't call missing data a failure; never give medical or medication advice; don't invent targets.
If previous notes are given, match their language and tone (if they are in Turkish, write in Turkish).
Return only the note text.`;

/** AI draft of the dietitian's weekly note (she edits and saves it). */
export async function generateNoteDraft(env: Env, review: WeekReview, previousNotes: string[]): Promise<string> {
  const response = (await env.AI.run(SUMMARY_MODEL, {
    messages: [
      { role: "system", content: NOTE_DRAFT_PROMPT },
      {
        role: "user",
        content: JSON.stringify({
          review: summaryInput(review),
          attention: review.attention.slice(0, 12).map((a) => `${a.severity}: ${a.title}${a.detail ? ` — ${a.detail}` : ""}`),
          ai_summary: review.review.ai_summary,
          previous_notes: previousNotes.slice(0, 3),
        }),
      },
    ],
    max_completion_tokens: 700,
    chat_template_kwargs: { enable_thinking: false },
  })) as { choices?: Array<{ message?: { content?: string | null } }>; response?: string };
  const text = (response.choices?.[0]?.message?.content ?? response.response ?? "").trim().replace(/^"|"$/g, "");
  if (text.length < 40) throw new Error("AI returned an unusable draft. Try again.");
  return text.slice(0, 3000);
}
