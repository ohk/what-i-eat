import type { Env } from "../types";
import { emitEvent } from "./events";

async function all<T = Record<string, unknown>>(db: D1Database, sql: string): Promise<T[]> {
  const { results } = await db.prepare(sql).all<T>();
  return results ?? [];
}

const MEAL_SQL =
  "SELECT id, eaten_at, meal_type, user_notes, dietitian_notes, ai_analysis, ai_analyzed_at, ai_error_code, nutrition_override, hunger_before, fullness_after, location, mood, portion_pct, skipped, share_pct, servings_total, label_items, tz, city, created_by, created_at, updated_at FROM meal_entries ORDER BY eaten_at DESC";

export const CSV_TABLES: Record<string, string> = {
  meals: MEAL_SQL,
  photos: "SELECT id, meal_entry_id, r2_key, photo_taken_at, display_order, rotation FROM meal_photos ORDER BY meal_entry_id, display_order ASC",
  inbody: "SELECT * FROM inbody_results ORDER BY measured_at DESC",
  water: "SELECT id, logged_at, amount_ml, tz, city, created_by, created_at FROM water_entries ORDER BY logged_at DESC",
  comments: "SELECT id, meal_entry_id, author_role, body, created_at FROM meal_comments ORDER BY created_at ASC",
  checkins: "SELECT * FROM daily_checkins ORDER BY date DESC",
  health: "SELECT metric, date, value, unit, source, created_at, updated_at FROM health_metrics ORDER BY date DESC, metric",
  workouts: "SELECT * FROM health_workouts ORDER BY started_at DESC",
  goals: "SELECT * FROM goals ORDER BY key",
  goal_changes: "SELECT * FROM goal_changes ORDER BY changed_at DESC",
  visits: "SELECT * FROM visits ORDER BY visited_at DESC",
  weekly_reviews: "SELECT * FROM weekly_reviews ORDER BY week_start DESC",
  locations: "SELECT * FROM locations ORDER BY started_at DESC",
  medications: "SELECT * FROM medications ORDER BY started_on DESC",
  food_portions: "SELECT * FROM food_portions ORDER BY name",
  food_products: "SELECT * FROM food_products ORDER BY barcode",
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
  medications: "medications",
  food_portions: "food_portions",
  food_products: "food_products",
  settings: "settings",
};

export async function tableRows(db: D1Database, table: string): Promise<Record<string, unknown>[] | null> {
  const sql = CSV_TABLES[table];
  return sql ? all(db, sql) : null;
}

/** The full JSON export: every table, meals with their photo metadata. */
export async function buildExport(db: D1Database): Promise<Record<string, unknown>> {
  const names = Object.keys(JSON_TABLES);
  const [meals, photos, ...tables] = await Promise.all([
    all<{ id: string }>(db, MEAL_SQL),
    all<{ id: string; meal_entry_id: string }>(db, CSV_TABLES.photos),
    ...names.map((n) => all(db, CSV_TABLES[JSON_TABLES[n]])),
  ]);
  const photosByMeal = new Map<string, unknown[]>();
  for (const p of photos) {
    const list = photosByMeal.get(p.meal_entry_id) ?? [];
    list.push({ ...p, url: `/api/photos/${p.id}` });
    photosByMeal.set(p.meal_entry_id, list);
  }
  const payload: Record<string, unknown> = {
    exported_at: new Date().toISOString(),
    meals: meals.map((m) => ({ ...m, photos: photosByMeal.get(m.id) ?? [] })),
  };
  names.forEach((n, i) => (payload[n] = tables[i]));
  return payload;
}

// ---- scheduled backups to R2 ------------------------------------------------

const PREFIX = "backups/";

export interface BackupInfo {
  name: string;
  date: string;
  bytes: number;
  uploaded: string;
}

/** Writes backups/YYYY-MM-DD.json.gz (gzip of the full export). */
export async function storeBackup(env: Env, date: string): Promise<BackupInfo> {
  const json = JSON.stringify(await buildExport(env.DB));
  const gz = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  const name = `${date}.json.gz`;
  await env.PHOTOS.put(`${PREFIX}${name}`, gz, {
    httpMetadata: { contentType: "application/gzip" },
    customMetadata: { raw_bytes: String(json.length) },
  });
  await pruneBackups(env);
  const info = { name, date, bytes: gz.byteLength, uploaded: new Date().toISOString() };
  await emitEvent(env, "backup.created", { actor: "system", ref_id: name, data: { ...info, url: `/api/backups/${name}` } });
  return info;
}

export async function listBackups(env: Env): Promise<BackupInfo[]> {
  const out: BackupInfo[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.PHOTOS.list({ prefix: PREFIX, cursor });
    for (const o of page.objects) {
      const name = o.key.slice(PREFIX.length);
      out.push({ name, date: name.slice(0, 10), bytes: o.size, uploaded: o.uploaded.toISOString() });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

/** Keeps the last 14 daily backups plus the first backup of each of the last 12 months. */
async function pruneBackups(env: Env): Promise<void> {
  const list = await listBackups(env);
  const keep = new Set(list.slice(0, 14).map((b) => b.name));
  const firstOfMonth = new Map<string, string>();
  for (const b of [...list].reverse()) if (!firstOfMonth.has(b.date.slice(0, 7))) firstOfMonth.set(b.date.slice(0, 7), b.name);
  [...firstOfMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12).forEach(([, n]) => keep.add(n));
  const drop = list.filter((b) => !keep.has(b.name)).map((b) => `${PREFIX}${b.name}`);
  if (drop.length) await env.PHOTOS.delete(drop);
}

export async function getBackup(env: Env, name: string): Promise<R2ObjectBody | null> {
  if (!/^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(name)) return null;
  return env.PHOTOS.get(`${PREFIX}${name}`);
}
