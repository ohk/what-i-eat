import type { Env } from "../types";
import { HEALTH_METRICS } from "./health";
import { analysisStatus } from "./analysis-queue";
import { locationAt, ownerTimeZone } from "./location";
import { addDays, isValidTimeZone, localDate } from "./tz";

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400_000);

/** Days without data before a metric counts as stale. */
const STALE_DAYS: Record<string, number> = { weight_kg: 7, body_fat_percent: 30, waist_cm: 30, hip_cm: 30, blood_glucose_mg_dl: 30 };

export async function healthSyncStatus(env: Env) {
  const tz = await ownerTimeZone(env);
  const today = localDate(new Date(), tz);
  const { results } = await env.DB.prepare(
    `SELECT metric, MAX(date) AS last_date, MAX(updated_at) AS last_received_at, COUNT(*) AS rows
     FROM health_metrics GROUP BY metric`,
  ).all<{ metric: string; last_date: string; last_received_at: string; rows: number }>();
  const byMetric = new Map((results ?? []).map((r) => [r.metric, r]));
  const sources = await env.DB.prepare(
    "SELECT metric, source FROM health_metrics h WHERE date = (SELECT MAX(date) FROM health_metrics WHERE metric = h.metric) GROUP BY metric, source",
  ).all<{ metric: string; source: string }>();
  const srcBy = new Map<string, string[]>();
  for (const s of sources.results ?? []) srcBy.set(s.metric, [...(srcBy.get(s.metric) ?? []), s.source]);
  const workouts = await env.DB.prepare(
    "SELECT MAX(started_at) AS last_started_at, MAX(updated_at) AS last_received_at, COUNT(*) AS n FROM health_workouts",
  ).first<{ last_started_at: string | null; last_received_at: string | null; n: number }>();
  const inbody = await env.DB.prepare("SELECT MAX(measured_at) AS at, COUNT(*) AS n FROM inbody_results").first<{ at: string | null; n: number }>();

  const metrics = HEALTH_METRICS.map((m) => {
    const r = byMetric.get(m.key);
    const age = r ? daysBetween(r.last_date, today) : null;
    return {
      metric: m.key,
      label: m.label,
      last_date: r?.last_date ?? null,
      last_received_at: r?.last_received_at ?? null,
      days_since: age,
      sources: srcBy.get(m.key) ?? [],
      stale: age == null || age > (STALE_DAYS[m.key] ?? 2),
    };
  });
  const lastIngest = [...byMetric.values()].map((r) => r.last_received_at).concat(workouts?.last_received_at ?? []).filter(Boolean).sort().at(-1) ?? null;

  // Weight from any source: phone/scale, visit weigh-in, or InBody scan.
  const w = metrics.find((m) => m.metric === "weight_kg")!;
  const inbodyDate = inbody?.at ? localDate(inbody.at, tz) : null;
  const lastWeightDate = [w.last_date, inbodyDate].filter((x): x is string => !!x).sort().at(-1) ?? null;
  const weightAge = lastWeightDate ? daysBetween(lastWeightDate, today) : null;

  return {
    ingest_key_configured: !!env.HEALTH_INGEST_KEY,
    last_ingest_at: lastIngest,
    syncing: lastIngest != null && Date.now() - Date.parse(lastIngest) < 2 * 86400_000,
    metrics,
    workouts: { last_started_at: workouts?.last_started_at ?? null, last_received_at: workouts?.last_received_at ?? null, total: workouts?.n ?? 0 },
    weight: {
      last_date: lastWeightDate,
      days_since: weightAge,
      stale: weightAge == null || weightAge > 7,
      last_inbody_at: inbody?.at ?? null,
    },
    setup_guide: "/llms/health.md",
  };
}

/** One readout of everything that silently goes missing (GET /api/status). */
export async function dataStatus(env: Env) {
  const tz = await ownerTimeZone(env);
  const today = localDate(new Date(), tz);
  const from = addDays(today, -7);
  const fromIso = `${addDays(from, -1)}T00:00:00Z`;
  const [analysis, health, loc, meals, water, checkins, push] = await Promise.all([
    analysisStatus(env),
    healthSyncStatus(env),
    locationAt(env.DB, new Date().toISOString()),
    env.DB.prepare("SELECT eaten_at, tz FROM meal_entries WHERE eaten_at >= ?").bind(fromIso).all<{ eaten_at: string; tz: string | null }>(),
    env.DB.prepare("SELECT logged_at FROM water_entries WHERE logged_at >= ?").bind(fromIso).all<{ logged_at: string }>(),
    env.DB.prepare("SELECT date FROM daily_checkins WHERE date >= ?").bind(from).all<{ date: string }>(),
    env.DB.prepare("SELECT coalesce(role, 'unassigned') AS role, COUNT(*) AS n FROM push_subscriptions GROUP BY role").all<{ role: string; n: number }>(),
  ]);
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const mealDays = new Set((meals.results ?? []).map((m) => localDate(m.eaten_at, tz)));
  const waterDays = new Set((water.results ?? []).map((w) => localDate(w.logged_at, tz)));
  const checkinDays = new Set((checkins.results ?? []).map((c) => c.date));
  const untagged = await env.DB.prepare("SELECT COUNT(*) AS n FROM meal_entries WHERE tz IS NULL").first<{ n: number }>();

  const problems: string[] = [];
  if (analysis.failing) problems.push(`${analysis.failing} meal analyses failing (${Object.keys(analysis.errors_by_code).join(", ")})`);
  if (analysis.needs_attention) problems.push(`${analysis.needs_attention} meals need a manual re-analyze`);
  if (!health.ingest_key_configured) problems.push("HEALTH_INGEST_KEY is not set: phone automations can't send health data");
  else if (!health.syncing) problems.push("No health data received in the last 2 days");
  if (health.weight.stale) problems.push(health.weight.days_since == null ? "No weight on record" : `No weigh-in for ${health.weight.days_since} days`);
  const noMeals = last7.filter((d) => !mealDays.has(d));
  if (noMeals.length) problems.push(`No meals logged on ${noMeals.join(", ")}`);
  const noWater = last7.filter((d) => !waterDays.has(d));
  if (noWater.length >= 3) problems.push(`No water logged on ${noWater.length} of the last 7 days`);
  const noCheckin = last7.filter((d) => !checkinDays.has(d));
  if (noCheckin.length >= 3) problems.push(`No check-in on ${noCheckin.length} of the last 7 days`);
  if (!loc && !isValidTimeZone(env.USER_TIMEZONE)) problems.push("No location or home timezone: days are grouped in UTC");
  if ((untagged?.n ?? 0) > 0) problems.push(`${untagged!.n} meals have no timezone (POST /api/location/backfill)`);
  const pushCounts = Object.fromEntries((push.results ?? []).map((p) => [p.role, p.n]));
  if (!pushCounts.owner && !pushCounts.dietitian) problems.push("No device has push notifications on for the inbox");

  return {
    generated_at: new Date().toISOString(),
    timezone: tz,
    ok: problems.length === 0,
    problems,
    analysis: { ...analysis, pending: analysis.pending.slice(0, 20) },
    health,
    location: { current: loc, home_tz: isValidTimeZone(env.USER_TIMEZONE) ? env.USER_TIMEZONE : null, meals_without_tz: untagged?.n ?? 0 },
    logging_last_7_days: {
      days: last7,
      no_meals: noMeals,
      no_water: noWater,
      no_checkin: noCheckin,
    },
    push_subscriptions: pushCounts,
    agent_key_configured: !!env.AGENT_ACCESS_KEY,
  };
}
