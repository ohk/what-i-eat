import { parseJsonBlock } from "./inbody-fields";
import { isHeicMimeType } from "./image-mime";
import type { LabelItem } from "./barcode";

// Kimi K2.6 was deprecated on Workers AI on 2026-11-20; Gemma 4 is the
// vision model already proven on InBody scans in this app.
export const MEAL_VISION_MODEL = "@cf/google/gemma-4-26b-a4b-it";

export const MEAL_ANALYZE_PROMPT = `You are a nutrition assistant looking at one or more photos of a single meal (the photos show the same meal from different angles or its separate dishes).

Estimate what the person ACTUALLY CONSUMED — not everything visible on the plate. All numbers are rough visual estimates, not precise measurements.

Return ONLY valid JSON with exactly this shape:
{
  "description": "1-3 sentence description of what was actually eaten",
  "items": ["food 1", "food 2"],
  "portions": [{ "item": "food 1", "grams": number }],
  "assumptions": "one short sentence on the portion sizes you assumed and why",
  "confidence": "low" | "medium" | "high",
  "plate": { "veggie": number, "protein": number, "grain": number, "other": number },
  "macros": { "carb": number, "protein": number, "fat": number },
  "macros_grams": { "carb": number, "protein": number, "fat": number },
  "calories_kcal": number,
  "fiber_g": number,
  "sugar_g": number,
  "sodium_mg": number,
  "ultra_processed": boolean,
  "dominant_macro": "carb" | "protein" | "fat",
  "balance": "one short sentence on how balanced the meal is (e.g. well balanced, carb-heavy, low on vegetables)",
  "balance_score": number,
  "recommendations": ["actionable tip 1", "actionable tip 2"]
}

Rules:
- "items" lists only foods actually consumed. Exclude anything the user says they skipped, left, did not eat, or only partially ate.
- User notes (when provided) override the photos. Do not add foods from notes unless the user clearly says they ate them. Ignore negations like "didn't eat the rice" or "skipped the bread".
- "portions" gives your assumed eaten weight in grams for each item in "items" (same names, same order). The macros must follow from these grams.
- "confidence" is "high" only when portion size is clear (single plate, recognizable foods, visible scale); "low" when the portion, the dish or what was eaten is uncertain (shared dishes, mixed stews, partly hidden food).
- "plate" values are percentages of consumed food by volume and MUST sum to 100 (use "other" for fruit, dairy, sauces, fats, drinks, or anything that is not vegetable/protein/grain).
- "macros_grams" are estimated grams of carbs, protein, and fat in the consumed portion only.
- "calories_kcal" MUST equal 4 × carbs_g + 4 × protein_g + 9 × fat_g (round to nearest integer).
- "macros" values are calorie-percent from each macronutrient and MUST sum to 100; derive from macros_grams and calories_kcal.
- "fiber_g", "sugar_g" (total sugars) and "sodium_mg" are rough estimates for the consumed portion.
- "ultra_processed" is true when most of the meal is ultra-processed food (packaged snacks, fast food, sweets, sugary drinks, processed meats).
- "dominant_macro" is whichever of carb/protein/fat is highest in "macros".
- "balance_score" is an integer from 1 (poorly balanced) to 5 (very balanced).
- Provide 1-3 short, practical "recommendations".
- Return JSON only, no extra text.`;

/** Same JSON contract, for meals described only in words (no photo). */
export const MEAL_TEXT_PROMPT = MEAL_ANALYZE_PROMPT.replace(
  "looking at one or more photos of a single meal (the photos show the same meal from different angles or its separate dishes).",
  "reading a short description of a single meal (there is no photo). Assume typical home-style portions for an adult unless the text gives amounts.",
).replace("All numbers are rough visual estimates", "All numbers are rough estimates from the description");

export interface MealAnalysisImage {
  bytes: Uint8Array;
  mimeType: string;
}

export interface MealAnalysis {
  description: string;
  items: string[];
  /** Assumed eaten grams per item (0.24+). */
  portions?: { item: string; grams: number }[];
  /** One sentence on the portion assumption (0.24+). */
  assumptions?: string;
  /** How sure the estimate is (0.24+); text-only estimates are always "low". */
  confidence?: "low" | "medium" | "high";
  /** What the estimate was made from (0.24+; older analyses are photo). "barcode" = labels only. */
  source?: "photo" | "text" | "barcode";
  /** Packaged foods added from their labels (0.26+); included in every total. */
  labels?: LabelItem[];
  /** Portion-library entries the estimate matched (0.26+). */
  personal_portions?: string[];
  /**
   * Shared family-style dish (0.25+): the model estimated the whole dish and
   * every amount above is scaled to this person's share. `whole` keeps the
   * unscaled estimate so a corrected share can be re-applied without the AI.
   */
  shared?: {
    share_pct: number;
    servings_total: number | null;
    whole: Pick<MealAnalysis, "calories_kcal" | "macros_grams" | "fiber_g" | "sugar_g" | "sodium_mg" | "portions">;
  };
  plate: { veggie: number; protein: number; grain: number; other: number };
  macros: { carb: number; protein: number; fat: number };
  /** Optional: estimated grams per macro. Absent on older stored analyses. */
  macros_grams?: { carb: number; protein: number; fat: number };
  /** Optional: estimated total kcal. Absent on older stored analyses. */
  calories_kcal?: number;
  /** Optional nutrient estimates (absent on analyses before 0.21). */
  fiber_g?: number;
  sugar_g?: number;
  sodium_mg?: number;
  ultra_processed?: boolean;
  dominant_macro: "carb" | "protein" | "fat";
  balance: string;
  balance_score: number;
  recommendations: string[];
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function bytesToDataUri(bytes: Uint8Array, mimeType: string): string {
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}

function pickNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function pickString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function pickStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
}

function computeCaloriesFromGrams(grams: {
  carb: number;
  protein: number;
  fat: number;
}): number {
  return grams.carb * 4 + grams.protein * 4 + grams.fat * 9;
}

function computeMacroPercentsFromGrams(grams: {
  carb: number;
  protein: number;
  fat: number;
}): MealAnalysis["macros"] {
  const carbKcal = grams.carb * 4;
  const proteinKcal = grams.protein * 4;
  const fatKcal = grams.fat * 9;
  const total = carbKcal + proteinKcal + fatKcal;
  if (total <= 0) {
    return { carb: 0, protein: 0, fat: 0 };
  }
  return {
    carb: Math.round((carbKcal / total) * 100),
    protein: Math.round((proteinKcal / total) * 100),
    fat: Math.round((fatKcal / total) * 100),
  };
}

function normalizeDominantMacro(
  value: unknown,
  macros: MealAnalysis["macros"],
): MealAnalysis["dominant_macro"] {
  if (value === "carb" || value === "protein" || value === "fat") {
    return value;
  }
  const entries: Array<[MealAnalysis["dominant_macro"], number]> = [
    ["carb", macros.carb],
    ["protein", macros.protein],
    ["fat", macros.fat],
  ];
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0][0];
}

function normalizeAnalysis(raw: Record<string, unknown>): MealAnalysis {
  const plateRaw = (raw.plate ?? {}) as Record<string, unknown>;
  const macrosRaw = (raw.macros ?? {}) as Record<string, unknown>;

  const plate = {
    veggie: pickNumber(plateRaw.veggie),
    protein: pickNumber(plateRaw.protein),
    grain: pickNumber(plateRaw.grain),
    other: pickNumber(plateRaw.other),
  };
  const macros = {
    carb: pickNumber(macrosRaw.carb),
    protein: pickNumber(macrosRaw.protein),
    fat: pickNumber(macrosRaw.fat),
  };

  let balanceScore = Math.round(pickNumber(raw.balance_score, 3));
  balanceScore = Math.min(5, Math.max(1, balanceScore));

  const analysis: MealAnalysis = {
    description: pickString(raw.description),
    items: pickStringArray(raw.items),
    plate,
    macros,
    dominant_macro: normalizeDominantMacro(raw.dominant_macro, macros),
    balance: pickString(raw.balance),
    balance_score: balanceScore,
    recommendations: pickStringArray(raw.recommendations),
  };

  const gramsRaw = raw.macros_grams as Record<string, unknown> | undefined;
  if (gramsRaw && typeof gramsRaw === "object") {
    const grams = {
      carb: pickNumber(gramsRaw.carb),
      protein: pickNumber(gramsRaw.protein),
      fat: pickNumber(gramsRaw.fat),
    };
    if (grams.carb > 0 || grams.protein > 0 || grams.fat > 0) {
      analysis.macros_grams = {
        carb: Math.round(grams.carb),
        protein: Math.round(grams.protein),
        fat: Math.round(grams.fat),
      };
      const computedKcal = computeCaloriesFromGrams(analysis.macros_grams);
      if (computedKcal > 0) {
        analysis.calories_kcal = Math.round(computedKcal);
        analysis.macros = computeMacroPercentsFromGrams(analysis.macros_grams);
        analysis.dominant_macro = normalizeDominantMacro(
          raw.dominant_macro,
          analysis.macros,
        );
      }
    }
  }

  for (const key of ["fiber_g", "sugar_g", "sodium_mg"] as const) {
    const n = Number(raw[key]);
    if (raw[key] != null && Number.isFinite(n) && n >= 0) analysis[key] = Math.round(n);
  }
  if (Array.isArray(raw.portions)) {
    const portions = raw.portions
      .map((p) => p as Record<string, unknown>)
      .map((p) => ({ item: pickString(p?.item), grams: Math.round(pickNumber(p?.grams)) }))
      .filter((p) => p.item && p.grams > 0 && p.grams < 5000);
    if (portions.length) analysis.portions = portions;
  }
  const assumptions = pickString(raw.assumptions);
  if (assumptions) analysis.assumptions = assumptions;
  if (raw.confidence === "low" || raw.confidence === "medium" || raw.confidence === "high") {
    analysis.confidence = raw.confidence;
  }
  if (typeof raw.ultra_processed === "boolean") {
    analysis.ultra_processed = raw.ultra_processed;
  }

  if (!analysis.calories_kcal) {
    const calories = pickNumber(raw.calories_kcal);
    if (calories > 0) {
      analysis.calories_kcal = Math.round(calories);
    }
  }

  return analysis;
}

export interface ShareInfo {
  /** 0-1 */
  share: number;
  servings_total: number | null;
}

function sharedInstruction(s: ShareInfo): string {
  const people = s.servings_total ?? Math.round(1 / s.share);
  return `SHARED DISH: this is served family-style for about ${people} people. For this request, estimate the ENTIRE dish shown (the whole pot, tray or platter — all ${people} servings), not one plate: the totals should be roughly ${people} adult servings' worth. "items", "portions" and all amounts must describe the whole dish; the app computes this person's share.`;
}

/** Scales a whole-dish estimate to the share eaten; keeps the whole estimate. */
export function applyShare(whole: MealAnalysis, s: ShareInfo): MealAnalysis {
  const base = whole.shared ? { ...whole, ...whole.shared.whole } : whole;
  const k = s.share;
  const sc = (v: number | undefined) => (v == null ? v : Math.round(v * k));
  const out: MealAnalysis = {
    ...base,
    calories_kcal: sc(base.calories_kcal),
    macros_grams: base.macros_grams
      ? { carb: sc(base.macros_grams.carb)!, protein: sc(base.macros_grams.protein)!, fat: sc(base.macros_grams.fat)! }
      : undefined,
    fiber_g: sc(base.fiber_g),
    sugar_g: sc(base.sugar_g),
    sodium_mg: sc(base.sodium_mg),
    portions: base.portions?.map((p) => ({ item: p.item, grams: Math.round(p.grams * k) })),
    shared: {
      share_pct: Math.round(k * 1000) / 10,
      servings_total: s.servings_total,
      whole: {
        calories_kcal: base.calories_kcal,
        macros_grams: base.macros_grams,
        fiber_g: base.fiber_g,
        sugar_g: base.sugar_g,
        sodium_mg: base.sodium_mg,
        portions: base.portions,
      },
    },
  };
  return out;
}

function buildAnalysisUserText(userNotes?: string | null, share?: ShareInfo | null, context?: string | null): string {
  const ctx = context ? `\n\n${context}` : "";
  if (share) {
    const notes = userNotes?.trim();
    return `Analyze this meal and return only the JSON object.\n\n${sharedInstruction(share)}${ctx}${notes ? `\n\nUser notes:\n${notes}` : ""}`;
  }
  const trimmed = userNotes?.trim();
  if (!trimmed) {
    return `Analyze this meal and return only the JSON object.${ctx}`;
  }
  return `Analyze this meal and return only the JSON object.${ctx}

User notes (authoritative — only count food actually consumed; exclude anything they skipped or did not eat):
${trimmed}`;
}

async function runMealVisionAnalysis(
  ai: Ai,
  images: MealAnalysisImage[],
  userNotes?: string | null,
  share?: ShareInfo | null,
  context?: string | null,
): Promise<string> {
  const userContent = [
    ...images.map((img) => ({
      type: "image_url" as const,
      image_url: {
        url: bytesToDataUri(img.bytes, img.mimeType),
        detail: "high" as const,
      },
    })),
    {
      type: "text" as const,
      text: buildAnalysisUserText(userNotes, share, context),
    },
  ];

  const response = (await ai.run(MEAL_VISION_MODEL, {
    messages: [
      { role: "system", content: MEAL_ANALYZE_PROMPT },
      { role: "user", content: userContent },
    ],
    response_format: { type: "json_object" },
    max_completion_tokens: 1400,
    chat_template_kwargs: { enable_thinking: false },
  })) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };

  return response.choices?.[0]?.message?.content?.trim() ?? "";
}

export async function analyzeMealPhotos(
  ai: Ai,
  images: MealAnalysisImage[],
  userNotes?: string | null,
  share?: ShareInfo | null,
  context?: string | null,
): Promise<MealAnalysis> {
  const usable = images.filter((img) => !isHeicMimeType(img.mimeType));
  if (!usable.length) {
    throw new Error("No analyzable photos found for this meal.");
  }

  const raw = await runMealVisionAnalysis(ai, usable, userNotes, share, context);
  if (!raw) {
    throw new Error("AI returned no content. Try again.");
  }

  const parsed = parseJsonBlock(raw);
  if (!parsed) {
    throw new Error("Could not parse the AI response.");
  }

  const analysis: MealAnalysis = { ...normalizeAnalysis(parsed), source: "photo" };
  return share ? applyShare(analysis, share) : analysis;
}

/** Estimate from the user's description alone (no photo); confidence is always "low". */
export async function analyzeMealText(ai: Ai, description: string, share?: ShareInfo | null, context?: string | null): Promise<MealAnalysis> {
  const response = (await ai.run(MEAL_VISION_MODEL, {
    messages: [
      { role: "system", content: MEAL_TEXT_PROMPT },
      {
        role: "user",
        content: `Estimate this meal and return only the JSON object.${share ? `\n\n${sharedInstruction(share)}` : ""}${context ? `\n\n${context}` : ""}\n\nWhat the user ate (authoritative; exclude anything they say they skipped):\n${description.trim()}`,
      },
    ],
    response_format: { type: "json_object" },
    max_completion_tokens: 1400,
    chat_template_kwargs: { enable_thinking: false },
  })) as { choices?: Array<{ message?: { content?: string | null } }> };
  const raw = response.choices?.[0]?.message?.content?.trim() ?? "";
  if (!raw) throw new Error("AI returned no content. Try again.");
  const parsed = parseJsonBlock(raw);
  if (!parsed) throw new Error("Could not parse the AI response.");
  const analysis: MealAnalysis = { ...normalizeAnalysis(parsed), source: "text", confidence: "low" };
  return share ? applyShare(analysis, share) : analysis;
}
