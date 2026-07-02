import { parseJsonBlock } from "./inbody-fields";
import { isHeicMimeType } from "./image-mime";

const KIMI_K26_MODEL = "@cf/moonshotai/kimi-k2.6";

export const MEAL_ANALYZE_PROMPT = `You are a nutrition assistant looking at one or more photos of a single meal (the photos show the same meal from different angles or its separate dishes).

Describe what is on the plate, then estimate the composition. All numbers are rough visual estimates, not precise measurements.

Return ONLY valid JSON with exactly this shape:
{
  "description": "1-3 sentence description of the meal and the main foods you see",
  "items": ["food 1", "food 2"],
  "plate": { "veggie": number, "protein": number, "grain": number, "other": number },
  "macros": { "carb": number, "protein": number, "fat": number },
  "macros_grams": { "carb": number, "protein": number, "fat": number },
  "calories_kcal": number,
  "dominant_macro": "carb" | "protein" | "fat",
  "balance": "one short sentence on how balanced the meal is (e.g. well balanced, carb-heavy, low on vegetables)",
  "balance_score": number,
  "recommendations": ["actionable tip 1", "actionable tip 2"]
}

Rules:
- "plate" values are percentages of the plate by volume and MUST sum to 100 (use "other" for fruit, dairy, sauces, fats, drinks, or anything that is not vegetable/protein/grain).
- "macros" values are the estimated percentage of calories from each macronutrient and MUST sum to 100.
- "macros_grams" are the estimated grams of each macronutrient in the whole meal (rough visual estimates).
- "calories_kcal" is the estimated total energy of the meal in kilocalories (rough visual estimate).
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

  const calories = pickNumber(raw.calories_kcal);
  if (calories > 0) {
    analysis.calories_kcal = Math.round(calories);
  }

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
    }
  }

  return analysis;
}

async function runKimiMealAnalysis(
  ai: Ai,
  images: MealAnalysisImage[],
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
      text: "Analyze this meal and return only the JSON object.",
    },
  ];

  const response = (await ai.run(KIMI_K26_MODEL, {
    messages: [
      { role: "system", content: MEAL_ANALYZE_PROMPT },
      { role: "user", content: userContent },
    ],
    response_format: { type: "json_object" },
    max_completion_tokens: 1024,
    chat_template_kwargs: { thinking: false } as { enable_thinking?: boolean },
  })) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };

  return response.choices?.[0]?.message?.content?.trim() ?? "";
}

export async function analyzeMealPhotos(
  ai: Ai,
  images: MealAnalysisImage[],
): Promise<MealAnalysis> {
  const usable = images.filter((img) => !isHeicMimeType(img.mimeType));
  if (!usable.length) {
    throw new Error("No analyzable photos found for this meal.");
  }

  const raw = await runKimiMealAnalysis(ai, usable);
  if (!raw) {
    throw new Error("AI returned no content. Try again.");
  }

  const parsed = parseJsonBlock(raw);
  if (!parsed) {
    throw new Error("Could not parse the AI response.");
  }

  return normalizeAnalysis(parsed);
}
