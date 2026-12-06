import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const exportRoute = new Hono<AppEnv>();

exportRoute.use("*", async (c, next) => {
  const key = getAccessKey(c);
  if (!key) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const role = await validateKey(c, key);
  if (!role) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (role !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }
  c.set("role", role);
  await next();
});

async function all<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
): Promise<T[]> {
  const { results } = await db.prepare(sql).all<T>();
  return results ?? [];
}

async function collectMeals(db: D1Database) {
  const meals = await all(
    db,
    "SELECT id, eaten_at, meal_type, user_notes, dietitian_notes, ai_analysis, ai_analyzed_at, ai_error_code, nutrition_override, hunger_before, fullness_after, location, mood, portion_pct, skipped, tz, city, created_by, created_at, updated_at FROM meal_entries ORDER BY eaten_at DESC",
  );
  const photos = await all<{ id: string; meal_entry_id: string }>(
    db,
    "SELECT id, meal_entry_id, r2_key, photo_taken_at, display_order FROM meal_photos ORDER BY meal_entry_id, display_order ASC",
  );
  const photosByMeal = new Map<string, unknown[]>();
  for (const p of photos) {
    const list = photosByMeal.get(p.meal_entry_id) ?? [];
    list.push({ ...p, url: `/api/photos/${p.id}` });
    photosByMeal.set(p.meal_entry_id, list);
  }
  return meals.map((m) => ({
    ...m,
    photos: photosByMeal.get((m as { id: string }).id) ?? [],
  }));
}

function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const columns = Object.keys(rows[0]);
  const escape = (value: unknown): string => {
    if (value == null) return "";
    const str =
      typeof value === "object" ? JSON.stringify(value) : String(value);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const header = columns.join(",");
  const body = rows
    .map((row) => columns.map((col) => escape(row[col])).join(","))
    .join("\n");
  return `${header}\n${body}`;
}

const CSV_TABLES: Record<string, string> = {
  meals:
    "SELECT id, eaten_at, meal_type, user_notes, dietitian_notes, ai_analysis, ai_analyzed_at, ai_error_code, nutrition_override, hunger_before, fullness_after, location, mood, portion_pct, skipped, tz, city, created_by, created_at, updated_at FROM meal_entries ORDER BY eaten_at DESC",
  photos:
    "SELECT id, meal_entry_id, r2_key, photo_taken_at, display_order FROM meal_photos ORDER BY meal_entry_id, display_order ASC",
  inbody:
    "SELECT * FROM inbody_results ORDER BY measured_at DESC",
  water:
    "SELECT id, logged_at, amount_ml, tz, city, created_by, created_at FROM water_entries ORDER BY logged_at DESC",
  comments:
    "SELECT id, meal_entry_id, author_role, body, created_at FROM meal_comments ORDER BY created_at ASC",
  checkins: "SELECT * FROM daily_checkins ORDER BY date DESC",
  health: "SELECT metric, date, value, unit, source, created_at, updated_at FROM health_metrics ORDER BY date DESC, metric",
  workouts: "SELECT * FROM health_workouts ORDER BY started_at DESC",
  goals: "SELECT * FROM goals ORDER BY key",
  goal_changes: "SELECT * FROM goal_changes ORDER BY changed_at DESC",
  visits: "SELECT * FROM visits ORDER BY visited_at DESC",
  weekly_reviews: "SELECT * FROM weekly_reviews ORDER BY week_start DESC",
  locations: "SELECT * FROM locations ORDER BY started_at DESC",
  settings: "SELECT key, value, updated_at, updated_by FROM settings WHERE key NOT LIKE 'cron:%' ORDER BY key",
};

/** Tables in the full JSON backup besides meals (which embed their photos). */
const JSON_TABLES: Record<string, keyof typeof CSV_TABLES> = {
  inbody_results: "inbody",
  water_entries: "water",
  meal_comments: "comments",
  daily_checkins: "checkins",
  health_metrics: "health",
  health_workouts: "workouts",
  goals: "goals",
  goal_changes: "goal_changes",
  visits: "visits",
  weekly_reviews: "weekly_reviews",
  locations: "locations",
  settings: "settings",
};

exportRoute.get("/", async (c) => {
  const format = c.req.query("format") === "csv" ? "csv" : "json";

  if (format === "csv") {
    const table = c.req.query("table") ?? "meals";
    const sql = CSV_TABLES[table];
    if (!sql) {
      return c.json(
        { error: `Unknown table. Use one of: ${Object.keys(CSV_TABLES).join(", ")}` },
        400,
      );
    }
    const rows = await all(c.env.DB, sql);
    const csv = toCsv(rows as Record<string, unknown>[]);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="what-i-eat-${table}.csv"`,
      },
    });
  }

  const names = Object.keys(JSON_TABLES);
  const [meals, ...tables] = await Promise.all([
    collectMeals(c.env.DB),
    ...names.map((n) => all(c.env.DB, CSV_TABLES[JSON_TABLES[n]])),
  ]);

  const payload: Record<string, unknown> = {
    exported_at: new Date().toISOString(),
    meals,
  };
  names.forEach((n, i) => (payload[n] = tables[i]));

  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="what-i-eat-export.json"`,
    },
  });
});

export default exportRoute;
