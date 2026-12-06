import { medicationsBetween } from "./medications";
import type { Env } from "../types";
import { computeWeek } from "./week-review";
import { loadGoals } from "./goals";
import { addDays, localDate } from "./tz";

/** One day of check-in answers next to what the phone and the food log say. */
export interface CheckinDay {
  date: string;
  energy: number | null;
  mood: number | null;
  stress: number | null;
  hunger: number | null;
  cravings: number | null;
  digestion: number | null;
  sleep_quality: number | null;
  alcohol_drinks: number | null;
  symptoms: string[];
  /** Phone sleep attributed to this date (the night before). */
  sleep_h: number | null;
  steps: number | null;
  /** Analyzed intake; null when nothing was analyzed. */
  intake_kcal: number | null;
  intake_complete: boolean;
  protein_g: number | null;
  late_meals: number;
  /** Medication / supplement courses active that day. */
  medications: string[];
}

export interface Pattern {
  x: string;
  y: string;
  /** 0 = same day, 1 = x on one day vs y the next. */
  lag: 0 | 1;
  n: number;
  r: number;
  strength: "weak" | "moderate" | "strong";
  sentence: string;
}

export interface CheckinTrends {
  from: string;
  to: string;
  days: CheckinDay[];
  checkin_days: number;
  /** Pairs with at least 7 days of data and |r| ≥ 0.3, strongest first. */
  patterns: Pattern[];
  /** Symptoms reported on 3+ days in the period. */
  repeated_symptoms: { name: string; days: number; dates: string[] }[];
  /** Medication / supplement courses overlapping the period (to read appetite against). */
  medications: { name: string; kind: string; dose: string | null; started_on: string; ended_on: string | null }[];
  note: string;
}

function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 7) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (!sxx || !syy) return null;
  return sxy / Math.sqrt(sxx * syy);
}

type Key = keyof Pick<CheckinDay, "energy" | "mood" | "stress" | "hunger" | "cravings" | "digestion" | "sleep_quality" | "alcohol_drinks" | "sleep_h" | "steps" | "intake_kcal" | "protein_g" | "late_meals">;

const LABEL: Record<Key, [string, string]> = {
  // [noun, "more" phrasing]
  sleep_h: ["sleep", "longer sleep"],
  sleep_quality: ["sleep quality", "better sleep quality"],
  energy: ["energy", "more energy"],
  mood: ["mood", "a better mood"],
  stress: ["stress", "more stress"],
  hunger: ["hunger", "more hunger"],
  cravings: ["cravings", "more cravings"],
  digestion: ["digestion", "better digestion"],
  alcohol_drinks: ["alcohol", "more drinks"],
  steps: ["steps", "more steps"],
  intake_kcal: ["calories", "more calories"],
  protein_g: ["protein", "more protein"],
  late_meals: ["late meals", "more late meals"],
};

/** Pairs a dietitian acts on; x precedes or accompanies y. */
const PAIRS: { x: Key; y: Key; lag: 0 | 1; completeOnly?: boolean }[] = [
  { x: "sleep_h", y: "cravings", lag: 0 },
  { x: "sleep_h", y: "hunger", lag: 0 },
  { x: "sleep_h", y: "energy", lag: 0 },
  { x: "sleep_h", y: "intake_kcal", lag: 0, completeOnly: true },
  { x: "sleep_quality", y: "cravings", lag: 0 },
  { x: "stress", y: "intake_kcal", lag: 0, completeOnly: true },
  { x: "stress", y: "cravings", lag: 0 },
  { x: "protein_g", y: "hunger", lag: 1, completeOnly: true },
  { x: "late_meals", y: "sleep_quality", lag: 1 },
  { x: "alcohol_drinks", y: "energy", lag: 1 },
  { x: "steps", y: "mood", lag: 0 },
];

export async function buildCheckinTrends(env: Env, tz: string, n = 28): Promise<CheckinTrends> {
  const today = localDate(new Date(), tz);
  const to = addDays(today, -1);
  const from = addDays(to, -(n - 1));
  const goals = await loadGoals(env.DB);
  const starts: string[] = [];
  for (let s = from; s <= to; s = addDays(s, 7)) starts.push(s);
  const cores = await Promise.all(starts.map((s) => computeWeek(env, s, tz, goals, { comments: false })));
  const seen = new Set<string>();
  const days: CheckinDay[] = [];
  for (const core of cores) {
    for (const d of core.days) {
      if (d.date < from || d.date > to || seen.has(d.date)) continue;
      seen.add(d.date);
      const c = d.checkin;
      days.push({
        date: d.date,
        energy: c?.energy ?? null,
        mood: c?.mood ?? null,
        stress: c?.stress ?? null,
        hunger: c?.hunger ?? null,
        cravings: c?.cravings ?? null,
        digestion: c?.digestion ?? null,
        sleep_quality: c?.sleep_quality ?? null,
        alcohol_drinks: c?.alcohol_drinks ?? null,
        symptoms: c?.symptoms ?? [],
        sleep_h: d.health.sleep_hours != null ? Math.round(d.health.sleep_hours * 10) / 10 : null,
        steps: d.health.steps != null ? Math.round(d.health.steps) : null,
        intake_kcal: d.analyzed_meals ? d.totals.kcal : null,
        intake_complete: d.intake_complete,
        protein_g: d.analyzed_meals ? d.totals.protein_g : null,
        late_meals: d.late_meals,
        medications: d.medications,
      });
    }
  }
  days.sort((a, b) => (a.date < b.date ? -1 : 1));

  const patterns: Pattern[] = [];
  for (const p of PAIRS) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i + p.lag < days.length; i++) {
      const dx = days[i];
      const dy = days[i + p.lag];
      if (p.completeOnly && ((p.x === "intake_kcal" || p.x === "protein_g") ? !dx.intake_complete : !dy.intake_complete)) continue;
      const x = dx[p.x];
      const y = dy[p.y];
      if (typeof x === "number" && typeof y === "number") {
        xs.push(x);
        ys.push(y);
      }
    }
    const r = pearson(xs, ys);
    if (r == null || Math.abs(r) < 0.3) continue;
    const strength = Math.abs(r) >= 0.6 ? "strong" : Math.abs(r) >= 0.45 ? "moderate" : "weak";
    const [xNoun, xMore] = LABEL[p.x];
    const [yNoun, yMore] = LABEL[p.y];
    const when = p.lag ? " the next day" : "";
    const sentence =
      r > 0
        ? `Days with ${xMore} went with ${yMore}${when}`
        : `Days with ${xMore} went with lower ${yNoun}${when}`;
    patterns.push({ x: p.x, y: p.y, lag: p.lag, n: xs.length, r: Math.round(r * 100) / 100, strength, sentence: `${sentence} (r = ${r.toFixed(2)}, ${xs.length} days; ${xNoun} vs ${yNoun}).` });
  }
  patterns.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));

  const sym = new Map<string, string[]>();
  for (const d of days) for (const s of d.symptoms) sym.set(s, [...(sym.get(s) ?? []), d.date]);
  const repeated = [...sym.entries()]
    .filter(([, dates]) => dates.length >= 3)
    .map(([name, dates]) => ({ name, days: dates.length, dates }))
    .sort((a, b) => b.days - a.days);

  return {
    from,
    to,
    days,
    checkin_days: days.filter((d) => d.energy != null || d.mood != null || d.stress != null || d.cravings != null).length,
    patterns,
    repeated_symptoms: repeated,
    medications: (await medicationsBetween(env.DB, from, to)).map(({ name, kind, dose, started_on, ended_on }) => ({ name, kind, dose, started_on, ended_on })),
    note: "Correlations over a few weeks of one person's data are hints to ask about, not proof of cause.",
  };
}
