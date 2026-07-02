import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import { getLatestInBodyBefore } from "../lib/inbody-db";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const NARRATIVE_MODEL = "@cf/meta/llama-3.1-8b-instruct";

const reports = new Hono<AppEnv>();

reports.use("*", async (c, next) => {
  const key = getAccessKey(c);
  if (!key) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const role = await validateKey(c, key);
  if (!role) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  c.set("role", role);
  await next();
});

function startOfWeek(date: Date): Date {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = d.getUTCDay(); // 0 = Sunday
  const diff = (day + 6) % 7; // days since Monday
  d.setUTCDate(d.getUTCDate() - diff);
  return d;
}

interface MealRow {
  meal_type: string;
  eaten_at: string;
  ai_analysis: string | null;
}

async function buildNarrative(
  env: Env,
  summary: Record<string, unknown>,
): Promise<string | null> {
  try {
    const prompt = `You are a supportive dietitian writing a short weekly summary for a client based on their food-tracking data. Data (JSON): ${JSON.stringify(
      summary,
    )}

Write 3-5 warm, specific sentences: highlight what went well, note one or two areas to improve (hydration, protein, balance, consistency), and end with one concrete, encouraging tip. Do not invent numbers that are not in the data. Plain text only.`;

    const response = (await env.AI.run(NARRATIVE_MODEL, {
      messages: [
        {
          role: "system",
          content: "You are a concise, encouraging dietitian.",
        },
        { role: "user", content: prompt },
      ],
      max_tokens: 400,
    })) as { response?: string };

    return response.response?.trim() ?? null;
  } catch {
    return null;
  }
}

reports.get("/weekly", async (c) => {
  const startParam = c.req.query("start");
  const base = startParam ? new Date(`${startParam}T00:00:00.000Z`) : new Date();
  const start = startOfWeek(base);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 7);

  const startIso = start.toISOString();
  const endIso = end.toISOString();

  const { results: mealRows } = await c.env.DB.prepare(
    "SELECT meal_type, eaten_at, ai_analysis FROM meal_entries WHERE eaten_at >= ? AND eaten_at < ? ORDER BY eaten_at ASC",
  )
    .bind(startIso, endIso)
    .all<MealRow>();

  const meals = mealRows ?? [];
  const byType: Record<string, number> = {};
  const activeDays = new Set<string>();
  let balanceSum = 0;
  let balanceCount = 0;
  let kcalSum = 0;
  const macroSum = { carb: 0, protein: 0, fat: 0 };
  let macroCount = 0;

  for (const meal of meals) {
    byType[meal.meal_type] = (byType[meal.meal_type] ?? 0) + 1;
    activeDays.add(meal.eaten_at.slice(0, 10));
    if (!meal.ai_analysis) continue;
    try {
      const parsed = JSON.parse(meal.ai_analysis) as {
        balance_score?: number;
        calories_kcal?: number;
        macros?: { carb?: number; protein?: number; fat?: number };
      };
      if (typeof parsed.balance_score === "number") {
        balanceSum += parsed.balance_score;
        balanceCount += 1;
      }
      if (typeof parsed.calories_kcal === "number") {
        kcalSum += parsed.calories_kcal;
      }
      if (parsed.macros) {
        macroSum.carb += Number(parsed.macros.carb) || 0;
        macroSum.protein += Number(parsed.macros.protein) || 0;
        macroSum.fat += Number(parsed.macros.fat) || 0;
        macroCount += 1;
      }
    } catch {
      // skip malformed
    }
  }

  const daysWithData = Math.max(1, activeDays.size);

  const waterRow = await c.env.DB.prepare(
    "SELECT SUM(amount_ml) AS total FROM water_entries WHERE logged_at >= ? AND logged_at < ?",
  )
    .bind(startIso, endIso)
    .first<{ total: number | null }>();
  const waterTotal = waterRow?.total ?? 0;

  const startWeight = await getLatestInBodyBefore(c.env.DB, endIso);
  const beforeWeight = await getLatestInBodyBefore(c.env.DB, startIso);
  const startKg = beforeWeight?.weight_kg ?? null;
  const endKg = startWeight?.weight_kg ?? null;
  const deltaKg =
    startKg != null && endKg != null ? Math.round((endKg - startKg) * 10) / 10 : null;

  const summary = {
    start: startIso,
    end: endIso,
    meals: {
      total: meals.length,
      active_days: activeDays.size,
      by_type: byType,
      avg_balance:
        balanceCount > 0
          ? Math.round((balanceSum / balanceCount) * 10) / 10
          : null,
      avg_kcal_per_day:
        kcalSum > 0 ? Math.round(kcalSum / daysWithData) : null,
      macro_avg:
        macroCount > 0
          ? {
              carb: Math.round(macroSum.carb / macroCount),
              protein: Math.round(macroSum.protein / macroCount),
              fat: Math.round(macroSum.fat / macroCount),
            }
          : null,
    },
    water: {
      total_ml: waterTotal,
      avg_ml_per_day: Math.round(waterTotal / 7),
    },
    weight: {
      start_kg: startKg,
      end_kg: endKg,
      delta_kg: deltaKg,
    },
  };

  const narrative =
    meals.length > 0 ? await buildNarrative(c.env, summary) : null;

  return c.json({ ...summary, narrative });
});

export default reports;
