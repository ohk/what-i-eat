import type { Env } from "../types";
import { listMeals } from "./db";
import { loadGoals } from "./goals";
import { parseJsonBlock } from "./inbody-fields";
import { bytesToDataUri, MEAL_VISION_MODEL, type MealAnalysisImage } from "./meal-analyze";
import { loadPlan, targetsText } from "./meal-plan";
import { addDays, localDate, localParts } from "./tz";
import { toMealReview } from "./week-review";
import { isHeicMimeType } from "./image-mime";

export interface MenuDish {
  name: string;
  translation: string | null;
  est_kcal: number | null;
  est_protein_g: number | null;
  veg_rich: boolean;
  heavy: boolean;
  fit: "good" | "ok" | "poor";
  why: string;
}

export interface MenuAdvice {
  restaurant: string | null;
  pick: { name: string; why: string; tweak: string | null } | null;
  dishes: MenuDish[];
  avoid: string[];
  caveats: string | null;
  context: {
    local_time: string;
    meal_type: string;
    eaten_today: { kcal: number; protein_g: number; meals: number };
    targets: string[];
  };
}

const PROMPT = `You help one person order from a restaurant menu (photos of the menu, often in Turkish) so the meal fits their dietitian's goals. You receive the goals, what they already ate today, the local time and the meal they are about to have.
Read every dish you can on the menu. Return ONLY JSON:
{
  "restaurant": "short guess of the cuisine/place type" | null,
  "dishes": [{ "name": "dish as written on the menu", "translation": "short English name" | null, "est_kcal": number, "est_protein_g": number, "veg_rich": boolean, "heavy": boolean, "fit": "good" | "ok" | "poor", "why": "one short reason tied to the goals" }],
  "pick": { "name": "the single best dish (exactly as in dishes)", "why": "one sentence", "tweak": "one practical change, e.g. salad instead of rice" | null },
  "avoid": ["dish names to skip today"],
  "caveats": "one sentence on uncertainty (portion sizes, hidden butter/oil)" | null
}
Rules: list at most 15 dishes, the most relevant mains first (skip drinks/desserts unless the menu is only those). Estimates are for one standard restaurant portion. "fit" weighs protein per calorie, vegetables, and how heavy it is for the time of day (late = lighter). Respect the favour/limit lists. Never give medical advice. JSON only.`;

const FIT_ORDER = { good: 0, ok: 1, poor: 2 } as const;

function mealTypeAt(minutes: number): string {
  if (minutes < 11 * 60) return "Breakfast";
  if (minutes < 16 * 60) return "Lunch";
  return "Dinner";
}

export async function menuAdvice(env: Env, images: MealAnalysisImage[], tz: string, notes: string | null, mealTypeIn: string | null): Promise<MenuAdvice> {
  const usable = images.filter((i) => !isHeicMimeType(i.mimeType));
  if (!usable.length) throw new Error("Send at least one JPEG/PNG/WebP photo of the menu");
  const nowIso = new Date().toISOString();
  const now = localParts(nowIso, tz);
  const today = localDate(nowIso, tz);
  const [goals, plan, meals] = await Promise.all([
    loadGoals(env.DB),
    loadPlan(env.DB),
    listMeals(env.DB, { from: `${addDays(today, -1)}T00:00:00Z`, to: `${addDays(today, 2)}T00:00:00Z` }),
  ]);
  const eaten = meals
    .filter((m) => localDate(m.eaten_at, tz) === today && m.skipped !== 1)
    .map((m) => toMealReview(m, tz, 0, 24 * 60));
  const eatenToday = {
    kcal: Math.round(eaten.reduce((s, m) => s + (m.kcal ?? 0), 0)),
    protein_g: Math.round(eaten.reduce((s, m) => s + (m.protein_g ?? 0), 0)),
    meals: eaten.length,
  };
  const mealType = mealTypeIn ?? mealTypeAt(now.minutes);
  const targets = goals
    .filter((g) => g.enabled && ["protein_g", "kcal_max", "fiber_g", "veg_meals", "last_meal_by"].includes(g.key))
    .map((g) => `${g.label}: ${g.direction === "min" ? "at least" : "at most"} ${g.format === "time" ? `${String(Math.floor(g.target / 60)).padStart(2, "0")}:${String(g.target % 60).padStart(2, "0")}` : `${g.target}${g.unit ? ` ${g.unit}` : ""}`}`);
  const template = plan.templates.find((t) => t.meal_type === mealType);
  const input = {
    local_time: now.time,
    meal_type: mealType,
    goals: targets,
    meal_template: template ? `${template.title ?? template.meal_type}: ${targetsText(template)}${template.notes ? ` (${template.notes})` : ""}` : null,
    favour: plan.favour,
    limit: plan.limit,
    eaten_today: eatenToday,
    note_from_user: notes,
  };
  const response = (await env.AI.run(MEAL_VISION_MODEL, {
    messages: [
      { role: "system", content: PROMPT },
      {
        role: "user",
        content: [
          ...usable.slice(0, 3).map((img) => ({ type: "image_url" as const, image_url: { url: bytesToDataUri(img.bytes, img.mimeType), detail: "high" as const } })),
          { type: "text" as const, text: `Context:\n${JSON.stringify(input)}\n\nReturn only the JSON object.` },
        ],
      },
    ],
    response_format: { type: "json_object" },
    max_completion_tokens: 2200,
    chat_template_kwargs: { enable_thinking: false },
  })) as { choices?: Array<{ message?: { content?: string | null } }> };
  const raw = response.choices?.[0]?.message?.content?.trim() ?? "";
  const parsed = raw ? (parseJsonBlock(raw) as Record<string, unknown> | null) : null;
  if (!parsed) throw new Error("Could not read the menu. Try a sharper photo.");
  const num = (v: unknown) => (Number.isFinite(Number(v)) && v != null ? Math.round(Number(v)) : null);
  const s = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const dishes: MenuDish[] = (Array.isArray(parsed.dishes) ? parsed.dishes : [])
    .map((d) => d as Record<string, unknown>)
    .filter((d) => s(d.name))
    .slice(0, 15)
    .map((d): MenuDish => ({
      name: s(d.name, 80)!,
      translation: s(d.translation, 80),
      est_kcal: num(d.est_kcal),
      est_protein_g: num(d.est_protein_g),
      veg_rich: d.veg_rich === true,
      heavy: d.heavy === true,
      fit: (d.fit === "good" || d.fit === "poor" ? d.fit : "ok") as MenuDish["fit"],
      why: s(d.why) ?? "",
    }))
    .sort((a, b) => FIT_ORDER[a.fit] - FIT_ORDER[b.fit] || (b.est_protein_g ?? 0) / (b.est_kcal || 1) - (a.est_protein_g ?? 0) / (a.est_kcal || 1));
  if (!dishes.length) throw new Error("No dishes found on the menu photo. Try a closer, sharper photo.");
  const p = parsed.pick as Record<string, unknown> | undefined;
  const pickName = s(p?.name, 80);
  return {
    restaurant: s(parsed.restaurant, 80),
    pick: pickName ? { name: pickName, why: s(p?.why) ?? "", tweak: s(p?.tweak) } : { name: dishes[0].name, why: dishes[0].why, tweak: null },
    dishes,
    avoid: Array.isArray(parsed.avoid) ? parsed.avoid.map((x) => s(x, 80)).filter((x): x is string => !!x).slice(0, 8) : [],
    caveats: s(parsed.caveats),
    context: { local_time: now.time, meal_type: mealType, eaten_today: eatenToday, targets },
  };
}
