import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, timingSafeEqual, validateKey } from "../lib/auth";
import {
  HEALTH_METRICS,
  isIngestError,
  loadDailyHealth,
  normalizeMetric,
  normalizeWorkout,
  type IngestError,
  type NormalizedMetric,
  type NormalizedWorkout,
} from "../lib/health";
import { addDays, isDateString } from "../lib/tz";
import { ownerTimeZone } from "../lib/location";
import { healthSyncStatus } from "../lib/data-status";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const MAX_RECORDS = 5000;

const health = new Hono<AppEnv>();

/**
 * Ingest accepts the owner key or the write-only HEALTH_INGEST_KEY (meant for
 * phone automations, which store the key on-device). Every other health route
 * is read-only and open to owner + dietitian.
 */
health.use("*", async (c, next) => {
  const key = getAccessKey(c) ?? bearerToken(c.req.header("Authorization"));
  if (!key) return c.json({ error: "Unauthorized" }, 401);

  const isIngest = c.req.method === "POST" && c.req.path.endsWith("/ingest");
  if (
    isIngest &&
    c.env.HEALTH_INGEST_KEY &&
    (await timingSafeEqual(key, c.env.HEALTH_INGEST_KEY))
  ) {
    // Write-only caller: no role is set, so no read/delete route will accept it.
    return next();
  }

  const role = await validateKey(c, key);
  if (!role) return c.json({ error: "Unauthorized" }, 401);
  if (isIngest && role !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }
  c.set("role", role);
  await next();
});

function bearerToken(header: string | undefined): string | null {
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/** GET /api/health/metrics — the supported metric catalog. */
health.get("/metrics", (c) =>
  c.json(
    HEALTH_METRICS.map(({ key, label, unit, aliases }) => ({
      key,
      label,
      unit,
      aliases,
    })),
  ),
);

/**
 * POST /api/health/ingest
 * {
 *   "source": "iphone",                       // optional default source
 *   "metrics":  [{ "metric": "steps", "date": "2026-12-05", "value": 8421 }],
 *   "workouts": [{ "start": "...", "end": "...", "type": "Run", "energy_kcal": 320 }]
 * }
 * Idempotent: (metric, date, source) and (workout start, source) are upserted.
 */
health.post("/ingest", async (c) => {
  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: "Body must be JSON" }, 400);
  }
  if (!body || typeof body !== "object") {
    return c.json({ error: "Body must be a JSON object" }, 400);
  }

  const rawMetrics = Array.isArray(body.metrics) ? body.metrics : [];
  const rawWorkouts = Array.isArray(body.workouts) ? body.workouts : [];
  if (rawMetrics.length + rawWorkouts.length === 0) {
    return c.json({ error: "Provide a non-empty metrics or workouts array" }, 400);
  }
  if (rawMetrics.length + rawWorkouts.length > MAX_RECORDS) {
    return c.json({ error: `At most ${MAX_RECORDS} records per request` }, 413);
  }

  // Timestamps without an offset are read in the owner's current zone.
  const tz = await ownerTimeZone(c.env);
  const defaultSource =
    typeof body.source === "string" && body.source.trim()
      ? body.source.trim().slice(0, 64)
      : "api";

  const errors: IngestError[] = [];
  const metrics: NormalizedMetric[] = [];
  const workouts: NormalizedWorkout[] = [];

  rawMetrics.forEach((raw, i) => {
    const result = normalizeMetric(raw, i, defaultSource, tz);
    if (isIngestError(result)) errors.push(result);
    else metrics.push(result);
  });
  rawWorkouts.forEach((raw, i) => {
    const result = normalizeWorkout(raw, i, defaultSource);
    if (isIngestError(result)) errors.push(result);
    else workouts.push(result);
  });

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];

  const metricStmt = c.env.DB.prepare(
    `INSERT INTO health_metrics (id, metric, date, value, unit, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (metric, date, source)
     DO UPDATE SET value = excluded.value, unit = excluded.unit, updated_at = excluded.updated_at`,
  );
  for (const m of metrics) {
    statements.push(
      metricStmt.bind(
        crypto.randomUUID(),
        m.metric,
        m.date,
        m.value,
        m.unit,
        m.source,
        now,
        now,
      ),
    );
  }

  const workoutStmt = c.env.DB.prepare(
    `INSERT INTO health_workouts (id, started_at, ended_at, type, duration_min, energy_kcal, distance_km, avg_hr_bpm, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (started_at, source)
     DO UPDATE SET ended_at = excluded.ended_at, type = excluded.type,
       duration_min = excluded.duration_min, energy_kcal = excluded.energy_kcal,
       distance_km = excluded.distance_km, avg_hr_bpm = excluded.avg_hr_bpm,
       updated_at = excluded.updated_at`,
  );
  for (const w of workouts) {
    statements.push(
      workoutStmt.bind(
        crypto.randomUUID(),
        w.started_at,
        w.ended_at,
        w.type,
        w.duration_min,
        w.energy_kcal,
        w.distance_km,
        w.avg_hr_bpm,
        w.source,
        now,
        now,
      ),
    );
  }

  // D1 batches run as a single transaction; chunk to stay well under limits.
  for (let i = 0; i < statements.length; i += 500) {
    await c.env.DB.batch(statements.slice(i, i + 500));
  }

  return c.json(
    {
      ok: errors.length === 0,
      metrics_upserted: metrics.length,
      workouts_upserted: workouts.length,
      errors,
    },
    errors.length && !statements.length ? 400 : 200,
  );
});

function rangeParams(
  from: string | undefined,
  to: string | undefined,
): { from: string; to: string } | null {
  const end = isDateString(to) ? to : new Date().toISOString().slice(0, 10);
  const start = isDateString(from) ? from : addDays(end, -29);
  return start <= end ? { from: start, to: end } : null;
}

/** GET /api/health/status — last sync per metric, staleness, whether the ingest key is set. */
health.get("/status", async (c) => {
  if (!c.get("role")) return c.json({ error: "Forbidden" }, 403);
  return c.json(await healthSyncStatus(c.env));
});

/** GET /api/health/daily?from=YYYY-MM-DD&to=YYYY-MM-DD */
health.get("/daily", async (c) => {
  const range = rangeParams(c.req.query("from"), c.req.query("to"));
  if (!range) return c.json({ error: "from must be <= to" }, 400);
  const daily = await loadDailyHealth(c.env.DB, range.from, range.to);
  return c.json(
    [...daily.entries()].map(([date, metrics]) => ({ date, ...metrics })),
  );
});

/** GET /api/health/workouts?from=YYYY-MM-DD&to=YYYY-MM-DD */
health.get("/workouts", async (c) => {
  const range = rangeParams(c.req.query("from"), c.req.query("to"));
  if (!range) return c.json({ error: "from must be <= to" }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT started_at, ended_at, type, duration_min, energy_kcal, distance_km, avg_hr_bpm, source
     FROM health_workouts WHERE started_at >= ? AND started_at < ? ORDER BY started_at ASC`,
  )
    .bind(`${addDays(range.from, -1)}T00:00:00.000Z`, `${addDays(range.to, 2)}T00:00:00.000Z`)
    .all();
  return c.json(results ?? []);
});

/** DELETE /api/health/metrics?metric=steps&date=YYYY-MM-DD[&source=...] (owner) */
health.delete("/metrics", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const metric = c.req.query("metric");
  const date = c.req.query("date");
  if (!metric || !isDateString(date)) {
    return c.json({ error: "metric and date are required" }, 400);
  }
  const source = c.req.query("source");
  const res = source
    ? await c.env.DB.prepare(
        "DELETE FROM health_metrics WHERE metric = ? AND date = ? AND source = ?",
      )
        .bind(metric, date, source)
        .run()
    : await c.env.DB.prepare(
        "DELETE FROM health_metrics WHERE metric = ? AND date = ?",
      )
        .bind(metric, date)
        .run();
  return c.json({ deleted: res.meta.changes ?? 0 });
});

export default health;
