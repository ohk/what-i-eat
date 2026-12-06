import type { Env } from "../types";
import { computeWeek } from "./week-review";
import { loadGoals } from "./goals";
import { getSetting } from "./events";
import { addDays, localDate } from "./tz";

/** kcal per kg of body weight change (the usual 7,700 kcal/kg rule of thumb). */
const KCAL_PER_KG = 7700;

export interface EnergyDay {
  date: string;
  /** Estimated intake from analyzed/corrected meals; null when none were analyzed. */
  intake_kcal: number | null;
  /** All eaten meals analyzed and at least the meals-logged target logged. */
  intake_complete: boolean;
  /** Resting + active energy from the phone; null when either is missing. */
  expenditure_kcal: number | null;
  /** intake − expenditure (negative = deficit); only when both exist. */
  balance_kcal: number | null;
  weight_kg: number | null;
}

export interface EnergyWindow {
  days: number;
  /** Days used: complete intake AND expenditure. */
  days_used: number;
  /** Days with expenditure whose logging was incomplete (left out). */
  logged_only_days: number;
  avg_intake_kcal: number | null;
  avg_expenditure_kcal: number | null;
  avg_balance_kcal: number | null;
}

export interface EnergyReport {
  timezone: string;
  from: string;
  to: string;
  days: EnergyDay[];
  avg_7d: EnergyWindow;
  avg_28d: EnergyWindow;
  weight: {
    current_kg: number | null;
    current_date: string | null;
    target_kg: number | null;
    to_go_kg: number | null;
    /** Least-squares slope of weigh-ins over the last 56 days (kg/week). */
    trend_kg_per_week: number | null;
    weigh_ins_used: number;
  };
  projection: {
    /** Date the target is reached at the measured weight trend. */
    by_weight_trend: string | null;
    /** Date at the 28-day average energy balance (7,700 kcal/kg). */
    by_energy_balance: string | null;
    kg_per_week_from_balance: number | null;
    note: string;
  };
}

const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function windowStats(days: EnergyDay[]): EnergyWindow {
  const used = days.filter((d) => d.intake_complete && d.balance_kcal != null);
  const loggedOnly = days.filter((d) => !d.intake_complete && d.expenditure_kcal != null && d.intake_kcal != null);
  const r = (v: number | null) => (v == null ? null : round(v));
  return {
    days: days.length,
    days_used: used.length,
    logged_only_days: loggedOnly.length,
    avg_intake_kcal: r(mean(used.map((d) => d.intake_kcal!))),
    avg_expenditure_kcal: r(mean(used.map((d) => d.expenditure_kcal!))),
    avg_balance_kcal: r(mean(used.map((d) => d.balance_kcal!))),
  };
}

async function weighIns(env: Env, from: string, to: string, tz: string): Promise<{ date: string; kg: number }[]> {
  const [metrics, scans] = await Promise.all([
    env.DB.prepare("SELECT date, AVG(value) AS kg FROM health_metrics WHERE metric = 'weight_kg' AND date >= ? AND date <= ? GROUP BY date")
      .bind(from, to)
      .all<{ date: string; kg: number }>(),
    env.DB.prepare("SELECT measured_at, weight_kg FROM inbody_results WHERE measured_at >= ? AND measured_at < ?")
      .bind(`${addDays(from, -1)}T00:00:00Z`, `${addDays(to, 2)}T00:00:00Z`)
      .all<{ measured_at: string; weight_kg: number }>(),
  ]);
  const byDate = new Map<string, number>();
  for (const s of scans.results ?? []) {
    const d = localDate(s.measured_at, tz);
    if (d >= from && d <= to) byDate.set(d, s.weight_kg);
  }
  // Phone/scale/visit weigh-ins win over a same-day InBody (same scale reading twice otherwise).
  for (const m of metrics.results ?? []) byDate.set(m.date, m.kg);
  return [...byDate.entries()].map(([date, kg]) => ({ date, kg })).sort((a, b) => (a.date < b.date ? -1 : 1));
}

function slopePerWeek(points: { date: string; kg: number }[]): number | null {
  if (points.length < 3) return null;
  const xs = points.map((p) => Date.parse(`${p.date}T00:00:00Z`) / 86400_000);
  if (xs[xs.length - 1] - xs[0] < 10) return null; // need at least ~1.5 weeks of spread
  const mx = mean(xs)!;
  const my = mean(points.map((p) => p.kg))!;
  let num = 0;
  let den = 0;
  points.forEach((p, i) => {
    num += (xs[i] - mx) * (p.kg - my);
    den += (xs[i] - mx) ** 2;
  });
  return den ? (num / den) * 7 : null;
}

function projectDate(from: string, toGoKg: number, kgPerWeek: number | null): string | null {
  // Only project when moving toward the target, and cap at 3 years.
  if (kgPerWeek == null || kgPerWeek === 0 || Math.sign(kgPerWeek) !== Math.sign(-toGoKg)) return null;
  const weeks = Math.abs(toGoKg / kgPerWeek);
  if (weeks > 156) return null;
  return addDays(from, Math.ceil(weeks * 7));
}

/** Daily energy balance for the last `n` complete days (ending yesterday) plus the weight trajectory. */
export async function buildEnergyReport(env: Env, tz: string, n = 28): Promise<EnergyReport> {
  const today = localDate(new Date(), tz);
  const to = addDays(today, -1);
  const from = addDays(to, -(n - 1));
  const goals = await loadGoals(env.DB);
  const minMeals = goals.find((g) => g.key === "meals_logged")?.target ?? 3;

  const starts: string[] = [];
  for (let s = from; s <= to; s = addDays(s, 7)) starts.push(s);
  const cores = await Promise.all(starts.map((s) => computeWeek(env, s, tz, goals, { comments: false })));
  const seen = new Set<string>();
  const days: EnergyDay[] = [];
  for (const core of cores) {
    for (const d of core.days) {
      if (d.date < from || d.date > to || seen.has(d.date)) continue;
      seen.add(d.date);
      const eaten = d.meals.filter((m) => !m.skipped);
      const intake = d.analyzed_meals > 0 ? d.totals.kcal : null;
      const complete = intake != null && eaten.length >= minMeals && eaten.every((m) => m.analyzed);
      const out = d.energy_out_kcal;
      days.push({
        date: d.date,
        intake_kcal: intake,
        intake_complete: complete,
        expenditure_kcal: out,
        balance_kcal: intake != null && out != null ? round(intake - out) : null,
        weight_kg: d.health.weight_kg != null ? round(d.health.weight_kg, 1) : null,
      });
    }
  }
  days.sort((a, b) => (a.date < b.date ? -1 : 1));

  const weights = await weighIns(env, addDays(today, -56), today, tz);
  const latest = weights.at(-1) ?? null;
  const lastAny = latest
    ? latest
    : await env.DB.prepare(
        `SELECT date, kg FROM (
           SELECT date, value AS kg FROM health_metrics WHERE metric = 'weight_kg'
           UNION ALL SELECT substr(measured_at, 1, 10) AS date, weight_kg AS kg FROM inbody_results
         ) ORDER BY date DESC LIMIT 1`,
      ).first<{ date: string; kg: number }>();
  const targetRaw = await getSetting(env.DB, "target_weight_kg");
  const target = targetRaw != null ? Number(targetRaw) : null;
  const trend = slopePerWeek(weights);
  const avg28 = windowStats(days.slice(-28));
  const toGo = lastAny && target != null ? round(lastAny.kg - target, 1) : null;
  const kgPerWeekBalance = avg28.avg_balance_kcal != null && avg28.days_used >= 7 ? round((avg28.avg_balance_kcal * 7) / KCAL_PER_KG, 2) : null;

  return {
    timezone: tz,
    from,
    to,
    days,
    avg_7d: windowStats(days.slice(-7)),
    avg_28d: avg28,
    weight: {
      current_kg: lastAny ? round(lastAny.kg, 1) : null,
      current_date: lastAny?.date ?? null,
      target_kg: target,
      to_go_kg: toGo,
      trend_kg_per_week: trend != null ? round(trend, 2) : null,
      weigh_ins_used: weights.length,
    },
    projection: {
      by_weight_trend: toGo != null ? projectDate(today, toGo, trend) : null,
      by_energy_balance: toGo != null ? projectDate(today, toGo, kgPerWeekBalance) : null,
      kg_per_week_from_balance: kgPerWeekBalance,
      note:
        "Balance uses only days with complete, analyzed logging and phone energy data (resting + active). " +
        "Intake is an AI photo estimate (corrections win), so treat it as approximate; the weight trend is the ground truth.",
    },
  };
}
