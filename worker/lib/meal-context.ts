/** Per-meal context the agent can record: hunger, fullness, where, mood, portion, skipped. */

export const MEAL_LOCATIONS = [
  "home",
  "work",
  "restaurant",
  "takeout",
  "on_the_go",
  "social",
  "other",
] as const;

export interface MealContext {
  hunger_before: number | null;
  fullness_after: number | null;
  location: string | null;
  mood: string | null;
  portion_pct: number | null;
  skipped: number;
  /** Shared dish: % of the photographed dish this person ate. */
  share_pct: number | null;
  /** Shared dish: how many people it served (share = 1/servings when share_pct is empty). */
  servings_total: number | null;
}

export const MEAL_CONTEXT_FIELDS = [
  "hunger_before",
  "fullness_after",
  "location",
  "mood",
  "portion_pct",
  "skipped",
  "share_pct",
  "servings_total",
] as const;

type Field = (typeof MEAL_CONTEXT_FIELDS)[number];

function scale(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 1 || n > 5) throw new Error("must be an integer 1-5");
  return n;
}

function text(v: unknown, max: number): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") throw new Error("must be a string");
  const t = v.trim().slice(0, max);
  return t || null;
}

function bool(v: unknown): number | undefined {
  if (v === undefined) return undefined;
  if (v === true || v === 1 || v === "1" || v === "true") return 1;
  if (v === false || v === 0 || v === "0" || v === "false" || v === null || v === "") return 0;
  throw new Error("must be a boolean");
}

/**
 * Validates whichever context fields are present. Returns only the provided
 * keys (undefined = untouched), or throws with a field-specific message.
 */
export function parseMealContext(
  input: Record<string, unknown>,
): Partial<MealContext> {
  const out: Partial<MealContext> = {};
  const set = <K extends Field>(key: K, fn: () => MealContext[K] | undefined) => {
    try {
      const v = fn();
      if (v !== undefined) out[key] = v;
    } catch (e) {
      throw new Error(`${key} ${e instanceof Error ? e.message : "is invalid"}`);
    }
  };
  set("hunger_before", () => scale(input.hunger_before));
  set("fullness_after", () => scale(input.fullness_after));
  set("location", () => {
    const t = text(input.location, 32);
    if (t == null) return t;
    const norm = t.toLowerCase().replace(/[\s-]+/g, "_");
    if (!(MEAL_LOCATIONS as readonly string[]).includes(norm)) {
      throw new Error(`must be one of ${MEAL_LOCATIONS.join(", ")}`);
    }
    return norm;
  });
  set("mood", () => text(input.mood, 64));
  set("portion_pct", () => {
    const v = input.portion_pct;
    if (v === undefined) return undefined;
    if (v === null || v === "") return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error("must be 0-100");
    return n;
  });
  set("skipped", () => bool(input.skipped));
  set("share_pct", () => {
    const v = input.share_pct;
    if (v === undefined) return undefined;
    if (v === null || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0 || n > 100) throw new Error("must be a percentage above 0 and up to 100");
    return Math.round(n * 10) / 10;
  });
  set("servings_total", () => {
    const v = input.servings_total;
    if (v === undefined) return undefined;
    if (v === null || v === "") return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 1 || n > 40) throw new Error("must be an integer 1-40");
    return n;
  });
  return out;
}

/** FormData → plain object for the context fields (multipart meal create). */
export function contextFromForm(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of MEAL_CONTEXT_FIELDS) {
    const v = form.get(key);
    if (typeof v === "string") out[key] = v;
  }
  return out;
}

/** The share of a shared dish this person ate (0-1), or null for a normal plate. */
export function effectiveShare(meal: { share_pct?: number | null; servings_total?: number | null }): number | null {
  if (meal.share_pct != null && meal.share_pct > 0) return Math.min(1, meal.share_pct / 100);
  if (meal.servings_total != null && meal.servings_total > 1) return 1 / meal.servings_total;
  return null;
}
