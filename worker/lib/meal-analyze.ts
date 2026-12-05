import { parseJsonBlock } from "./inbody-fields";
import { isHeicMimeType } from "./image-mime";

// Kimi K2.6 was deprecated on Workers AI on 2026-11-20; Gemma 4 is the
// vision model already proven on InBody scans in this app.
export const MEAL_VISION_MODEL = "@cf/google/gemma-4-26b-a4b-it";

export const MEAL_ANALYZE_PROMPT = `You are a nutrition assistant looking at one or more photos of a single meal (the photos show the same meal from different angles or its separate dishes).

Estimate what the person ACTUALLY CONSUMED — not everything visible on the plate. All numbers are rough visual estimates, not precise measurements.

Return ONLY valid JSON with exactly this shape:
{
  "description": "1-3 sentence description of what was actually eaten",
  "items": ["food 1", "food 2"],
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

export interface MealAnalysisImage {
  bytes: Uint8Array;
  mimeType: string;
}

export interface MealAnalysis {
  description: string;
  items: string[];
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

function bytesToDataUri(bytes: Uint8Array, mimeType: string): string {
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

function buildAnalysisUserText(userNotes?: string | null): string {
  const trimmed = userNotes?.trim();
  if (!trimmed) {
    return "Analyze this meal and return only the JSON object.";
  }
  return `Analyze this meal and return only the JSON object.

User notes (authoritative — only count food actually consumed; exclude anything they skipped or did not eat):
${trimmed}`;
}

async function runMealVisionAnalysis(
  ai: Ai,
  images: MealAnalysisImage[],
  userNotes?: string | null,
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
      text: buildAnalysisUserText(userNotes),
    },
  ];

  const response = (await ai.run(MEAL_VISION_MODEL, {
    messages: [
      { role: "system", content: MEAL_ANALYZE_PROMPT },
      { role: "user", content: userContent },
    ],
    response_format: { type: "json_object" },
    max_completion_tokens: 1024,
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
): Promise<MealAnalysis> {
  const usable = images.filter((img) => !isHeicMimeType(img.mimeType));
  if (!usable.length) {
    throw new Error("No analyzable photos found for this meal.");
  }

  const raw = await runMealVisionAnalysis(ai, usable, userNotes);
  if (!raw) {
    throw new Error("AI returned no content. Try again.");
  }

  const parsed = parseJsonBlock(raw);
  if (!parsed) {
    throw new Error("Could not parse the AI response.");
  }

  return normalizeAnalysis(parsed);
}
