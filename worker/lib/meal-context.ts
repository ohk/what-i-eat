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
}

export const MEAL_CONTEXT_FIELDS = [
  "hunger_before",
  "fullness_after",
  "location",
  "mood",
  "portion_pct",
  "skipped",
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
