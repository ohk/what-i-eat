import { Hono } from "hono";
import { notifyRole } from "../lib/reminders";
import type { Env, Role } from "../types";
import { actorOf, getAccessKey, validateKey } from "../lib/auth";
import { emitEvent } from "../lib/events";
import { generateAndStoreSummary, generateAndStoreNoteDraft } from "../lib/daily-jobs";
import { getLatestInBodyBefore } from "../lib/inbody-db";
import {
  buildTrends,
  buildWeekReview,
} from "../lib/week-review";
import {
  isDateString,
  localDate,
  addDays,
} from "../lib/tz";
import { viewerTimeZone } from "../lib/location";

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

/**
 * The week and zone to present: `tz` (query/body) or the `X-Timezone` header
 * (the web app sends the viewer's browser zone), else where the owner is now.
 */
async function resolveWeek(
  env: Env,
  startParam: string | undefined,
  tzHint: string | undefined,
  headerTz: string | undefined,
): Promise<{ weekStart: string; tz: string }> {
  const tz = await viewerTimeZone(env, { query: () => tzHint, header: () => headerTz });
  // Rolling window: `start` is its first day; by default the 7 days before
  // today, with today itself shown in progress.
  const weekStart = isDateString(startParam) ? startParam : addDays(localDate(new Date(), tz), -7);
  return { weekStart, tz };
}

/**
 * GET /api/reports/week?start=YYYY-MM-DD&tz=Area/City
 * Rolling 7-day review (start..start+6, plus today when start+7 is today)
 * for the dietitian: meals with macros + photos, water,
 * phone health metrics, workouts, body weight, notes and cached AI summary.
 */
reports.get("/week", async (c) => {
  const { weekStart, tz } = await resolveWeek(c.env, c.req.query("start"), c.req.query("tz"), c.req.header("X-Timezone"));
  const review = await buildWeekReview(c.env, weekStart, tz);
  // The note draft is the dietitian's working copy; she stays the author.
  if (c.get("role") !== "dietitian") {
    review.review.note_draft = null;
    review.review.note_draft_at = null;
  }
  return c.json(review);
});

/** POST /api/reports/week/note-draft { start } (dietitian) — AI draft of her weekly note; not sent until she saves it. */
reports.post("/week/note-draft", async (c) => {
  if (c.get("role") !== "dietitian") return c.json({ error: "The note draft is for the dietitian" }, 403);
  const body = (await c.req.json().catch(() => ({}))) as { start?: string; tz?: string };
  const { weekStart, tz } = await resolveWeek(c.env, body.start, body.tz, c.req.header("X-Timezone"));
  const result = await generateAndStoreNoteDraft(c.env, weekStart, tz, "dietitian");
  if ("error" in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

/** PUT /api/reports/week/note { start, note } — dietitian's weekly feedback. */
reports.put("/week/note", async (c) => {
  if (c.get("role") !== "dietitian") {
    return c.json({ error: "Only the dietitian can edit the weekly note" }, 403);
  }
  const body = (await c.req.json().catch(() => null)) as {
    start?: string;
    note?: unknown;
  } | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  if (body.start !== undefined && !isDateString(body.start)) {
    return c.json({ error: "start must be YYYY-MM-DD" }, 400);
  }
  const { weekStart } = await resolveWeek(c.env, body.start, undefined, c.req.header("X-Timezone"));
  const note =
    typeof body.note === "string" && body.note.trim() ? body.note.trim() : null;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO weekly_reviews (week_start, dietitian_note, dietitian_note_updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (week_start) DO UPDATE SET dietitian_note = excluded.dietitian_note,
       dietitian_note_updated_at = excluded.dietitian_note_updated_at`,
  )
    .bind(weekStart, note, now)
    .run();
  await emitEvent(c.env, "week.note", { actor: "dietitian", ref_id: weekStart, data: { week_start: weekStart, note } });
  if (note) {
    c.executionCtx.waitUntil(
      notifyRole(c.env, "owner", { title: "New note from your dietitian", body: note.slice(0, 160), url: "/review" }),
    );
  }
  return c.json({ week_start: weekStart, dietitian_note: note, dietitian_note_updated_at: now });
});

/** POST /api/reports/week/summary { start, tz? } — (re)generate the AI summary. */
reports.post("/week/summary", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    start?: string;
    tz?: string;
  };
  const { weekStart, tz } = await resolveWeek(c.env, body.start, body.tz, c.req.header("X-Timezone"));
  const result = await generateAndStoreSummary(c.env, weekStart, tz, actorOf(c));
  if ("error" in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

/**
 * PUT /api/reports/week/reflection — owner (the agent asks the client weekly).
 * { start, wins?, struggles?, adherence_self?: 1-5, focus_next? }
 */
reports.put("/week/reflection", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Only the owner can write the weekly reflection" }, 403);
  }
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  if (body.start !== undefined && !isDateString(body.start)) {
    return c.json({ error: "start must be YYYY-MM-DD" }, 400);
  }
  const { weekStart } = await resolveWeek(
    c.env,
    body.start as string | undefined,
    undefined,
    c.req.header("X-Timezone"),
  );
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 4000) : null);
  let adherence: number | null = null;
  if (body.adherence_self != null) {
    adherence = Number(body.adherence_self);
    if (!Number.isInteger(adherence) || adherence < 1 || adherence > 5) {
      return c.json({ error: "adherence_self must be an integer 1-5" }, 400);
    }
  }
  const reflection = {
    wins: str(body.wins),
    struggles: str(body.struggles),
    adherence_self: adherence,
    focus_next: str(body.focus_next),
  };
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO weekly_reviews (week_start, client_reflection, client_reflection_at)
     VALUES (?, ?, ?)
     ON CONFLICT (week_start) DO UPDATE SET client_reflection = excluded.client_reflection,
       client_reflection_at = excluded.client_reflection_at`,
  )
    .bind(weekStart, JSON.stringify(reflection), now)
    .run();
  await emitEvent(c.env, "week.reflection", { actor: actorOf(c), ref_id: weekStart, data: { week_start: weekStart, ...reflection } });
  c.executionCtx.waitUntil(
    notifyRole(c.env, "dietitian", {
      title: "Client posted their weekly reflection",
      body: [reflection.wins, reflection.struggles, reflection.focus_next].filter(Boolean).join(" · ").slice(0, 160) || "Open the week review",
      url: "/review",
    }),
  );
  return c.json({ week_start: weekStart, client_reflection: reflection, client_reflection_at: now });
});

/**
 * GET /api/reports/trends?weeks=8&end=YYYY-MM-DD&tz=Area/City
 * Aggregates (intake, goals, activity, sleep, body) for the last N rolling
 * 7-day windows, the newest as seen on `end` (default today).
 */
reports.get("/trends", async (c) => {
  const { weekStart, tz } = await resolveWeek(
    c.env,
    isDateString(c.req.query("end")) ? addDays(c.req.query("end")!, -7) : undefined,
    c.req.query("tz"),
    c.req.header("X-Timezone"),
  );
  const weeks = Math.min(26, Math.max(2, Number(c.req.query("weeks")) || 8));
  return c.json(await buildTrends(c.env, weekStart, tz, weeks));
});

export default reports;
