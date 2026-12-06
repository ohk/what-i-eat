import type { DayReview, MealReview } from "./week-review";
import { getSetting, setSetting } from "./events";

/**
 * The dietitian's plan: a template per meal type ("Breakfast: ≥ 30 g
 * protein, ≤ 500 kcal") plus foods to favour and to limit. Stored as one JSON
 * setting; checked against logged meals in the week review.
 */
export interface MealTemplate {
  meal_type: string;
  title: string | null;
  min_protein_g: number | null;
  max_kcal: number | null;
  min_fiber_g: number | null;
  /** Needs a vegetable-rich plate (≥ 25% vegetables). */
  veg_rich: boolean;
  /** What a good version looks like, e.g. "2 eggs + white cheese + tomato/cucumber". */
  notes: string | null;
}

export interface MealPlan {
  templates: MealTemplate[];
  favour: string[];
  limit: string[];
  sample_day: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

export const EMPTY_PLAN: MealPlan = { templates: [], favour: [], limit: [], sample_day: null, updated_at: null, updated_by: null };

export async function loadPlan(db: D1Database): Promise<MealPlan> {
  const raw = await getSetting(db, "meal_plan");
  if (!raw) return EMPTY_PLAN;
  try {
    return { ...EMPTY_PLAN, ...(JSON.parse(raw) as Partial<MealPlan>) };
  } catch {
    return EMPTY_PLAN;
  }
}

function num(v: unknown, name: string, max: number): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(`${name} must be a number 0-${max}`);
  return Math.round(n);
}

function str(v: unknown, max: number): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

function terms(v: unknown, name: string): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error(`${name} must be an array of strings`);
  const out = [...new Set(v.map((x) => str(x, 40)).filter((x): x is string => !!x))];
  if (out.length > 40) throw new Error(`${name}: at most 40 foods`);
  return out;
}

/** Validates a PUT /api/plan body (the whole plan is replaced). */
export function parsePlan(body: Record<string, unknown>): Omit<MealPlan, "updated_at" | "updated_by"> {
  const list = body.templates ?? [];
  if (!Array.isArray(list)) throw new Error("templates must be an array");
  if (list.length > 10) throw new Error("At most 10 templates");
  const seen = new Set<string>();
  const templates = list.map((t, i) => {
    const o = (t ?? {}) as Record<string, unknown>;
    const mealType = str(o.meal_type, 50);
    if (!mealType) throw new Error(`templates[${i}].meal_type is required`);
    const key = mealType.toLowerCase();
    if (seen.has(key)) throw new Error(`Two templates for ${mealType}`);
    seen.add(key);
    const tpl: MealTemplate = {
      meal_type: mealType,
      title: str(o.title, 80),
      min_protein_g: num(o.min_protein_g, "min_protein_g", 200),
      max_kcal: num(o.max_kcal, "max_kcal", 3000),
      min_fiber_g: num(o.min_fiber_g, "min_fiber_g", 80),
      veg_rich: o.veg_rich === true,
      notes: str(o.notes, 500),
    };
    if (tpl.min_protein_g == null && tpl.max_kcal == null && tpl.min_fiber_g == null && !tpl.veg_rich) {
      throw new Error(`templates[${i}] (${mealType}) needs at least one target: min_protein_g, max_kcal, min_fiber_g or veg_rich`);
    }
    return tpl;
  });
  return { templates, favour: terms(body.favour, "favour"), limit: terms(body.limit, "limit"), sample_day: str(body.sample_day, 2000) };
}

export async function savePlan(db: D1Database, plan: Omit<MealPlan, "updated_at" | "updated_by">, by: string): Promise<MealPlan> {
  const full: MealPlan = { ...plan, updated_at: new Date().toISOString(), updated_by: by };
  await setSetting(db, "meal_plan", JSON.stringify(full), by);
  return full;
}

// ---- adherence --------------------------------------------------------------------

export interface TemplateDay {
  date: string;
  meal_ids: string[];
  /** null = no meal of that type logged, or not analyzed. */
  hit: boolean | null;
  reason: "no_meal" | "not_analyzed" | null;
  /** What missed, e.g. "protein 18 g < 30 g". */
  misses: string[];
}

export interface TemplateAdherence {
  meal_type: string;
  title: string | null;
  targets: string;
  hit: number;
  judged: number;
  /** Days with no meal of this type logged (a skipped meal counts as logged). */
  no_meal: number;
  not_analyzed: number;
  days: TemplateDay[];
}

export interface FoodMatch {
  term: string;
  count: number;
  meal_ids: string[];
}

export interface PlanReview {
  templates: TemplateAdherence[];
  favour: FoodMatch[];
  limit: FoodMatch[];
  updated_at: string | null;
  updated_by: string | null;
}

export const fold = (s: string) => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");

export function targetsText(t: MealTemplate): string {
  return [
    t.min_protein_g != null ? `≥ ${t.min_protein_g} g protein` : null,
    t.max_kcal != null ? `≤ ${t.max_kcal} kcal` : null,
    t.min_fiber_g != null ? `≥ ${t.min_fiber_g} g fiber` : null,
    t.veg_rich ? "vegetable-rich" : null,
  ]
    .filter(Boolean)
    .join(", ");
}

function judge(t: MealTemplate, meals: MealReview[]): { hit: boolean | null; reason: TemplateDay["reason"]; misses: string[] } {
  const eaten = meals.filter((m) => !m.skipped);
  if (!eaten.length) return { hit: null, reason: meals.length ? null : "no_meal", misses: meals.length ? ["skipped"] : [] };
  if (eaten.some((m) => !m.analyzed)) return { hit: null, reason: "not_analyzed", misses: [] };
  const sum = (k: "protein_g" | "kcal" | "fiber_g") => eaten.reduce((s, m) => s + (m[k] ?? 0), 0);
  const misses: string[] = [];
  if (t.min_protein_g != null && sum("protein_g") < t.min_protein_g) misses.push(`protein ${Math.round(sum("protein_g"))} g < ${t.min_protein_g} g`);
  if (t.max_kcal != null && sum("kcal") > t.max_kcal) misses.push(`${Math.round(sum("kcal"))} kcal > ${t.max_kcal}`);
  if (t.min_fiber_g != null && eaten.every((m) => m.fiber_g != null) && sum("fiber_g") < t.min_fiber_g) {
    misses.push(`fiber ${Math.round(sum("fiber_g"))} g < ${t.min_fiber_g} g`);
  }
  if (t.veg_rich && !eaten.some((m) => m.veg_rich)) misses.push("not vegetable-rich");
  return { hit: misses.length === 0, reason: null, misses };
}

/** Plan adherence over the finished days of a review window. */
export function reviewPlan(plan: MealPlan, days: DayReview[]): PlanReview | null {
  if (!plan.templates.length && !plan.favour.length && !plan.limit.length) return null;
  const complete = days.filter((d) => !d.is_future && !d.is_today);
  const templates = plan.templates.map((t) => {
    const key = t.meal_type.toLowerCase();
    const perDay: TemplateDay[] = complete.map((d) => {
      const meals = d.meals.filter((m) => m.meal_type.toLowerCase() === key);
      return { date: d.date, meal_ids: meals.map((m) => m.id), ...judge(t, meals) };
    });
    const judged = perDay.filter((d) => d.hit != null);
    return {
      meal_type: t.meal_type,
      title: t.title,
      targets: targetsText(t),
      hit: judged.filter((d) => d.hit).length,
      judged: judged.length,
      no_meal: perDay.filter((d) => d.reason === "no_meal").length,
      not_analyzed: perDay.filter((d) => d.reason === "not_analyzed").length,
      days: perDay,
    };
  });

  const eaten = days.flatMap((d) => d.meals.filter((m) => !m.skipped));
  const haystack = new Map(eaten.map((m) => [m.id, fold([m.items.join(" "), m.description ?? "", m.user_notes ?? ""].join(" "))]));
  const match = (list: string[]): FoodMatch[] =>
    list
      .map((term) => {
        const ids = eaten.filter((m) => haystack.get(m.id)!.includes(fold(term))).map((m) => m.id);
        return { term, count: ids.length, meal_ids: ids };
      })
      .sort((a, b) => b.count - a.count);

  return { templates, favour: match(plan.favour), limit: match(plan.limit), updated_at: plan.updated_at, updated_by: plan.updated_by };
}
