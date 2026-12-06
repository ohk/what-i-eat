import type { InBodyResult } from "../types";

/**
 * Body-composition rules over InBody scans (oldest → newest). Weight alone
 * hides the story that matters on a diet: whether what's lost is fat or
 * muscle/lean mass.
 */
export interface CompositionAlert {
  code: "muscle_down_streak" | "lean_share_high" | "fat_stalled" | "visceral_up" | "ecw_tbw_high";
  severity: "high" | "medium" | "info";
  title: string;
  detail: string;
  /** measured_at of the scans the alert is about. */
  scans: string[];
}

export interface CompositionChange {
  from: string;
  to: string;
  days: number;
  weight_kg: number;
  muscle_kg: number | null;
  fat_kg: number | null;
  /** weight − fat change: everything that isn't fat (muscle, water, glycogen, bone). */
  lean_kg: number | null;
  /** Share of the weight lost that was lean mass (null unless ≥ 1 kg lost and fat known). */
  lean_share_pct: number | null;
}

export interface CompositionReport {
  scans: number;
  latest: { measured_at: string; weight_kg: number; muscle_kg: number | null; fat_kg: number | null; fat_pct: number | null; visceral: number | null; ecw_tbw: number | null } | null;
  since_previous: CompositionChange | null;
  /** Latest scan vs the scan closest to 90 days earlier (at least 28 days back). */
  over_90_days: CompositionChange | null;
  alerts: CompositionAlert[];
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const day = (iso: string) => iso.slice(0, 10);
const fatKg = (s: InBodyResult) =>
  s.body_fat_mass_kg ?? (s.body_fat_percent != null ? (s.weight_kg * s.body_fat_percent) / 100 : null);
const fatPct = (s: InBodyResult) =>
  s.body_fat_percent ?? (s.body_fat_mass_kg != null && s.weight_kg ? (s.body_fat_mass_kg / s.weight_kg) * 100 : null);

function change(a: InBodyResult, b: InBodyResult): CompositionChange {
  const dw = b.weight_kg - a.weight_kg;
  const fa = fatKg(a);
  const fb = fatKg(b);
  const df = fa != null && fb != null ? fb - fa : null;
  const dl = df != null ? dw - df : null;
  const sm = a.skeletal_muscle_mass_kg != null && b.skeletal_muscle_mass_kg != null ? b.skeletal_muscle_mass_kg - a.skeletal_muscle_mass_kg : null;
  return {
    from: a.measured_at,
    to: b.measured_at,
    days: Math.round((Date.parse(b.measured_at) - Date.parse(a.measured_at)) / 86400_000),
    weight_kg: r1(dw),
    muscle_kg: sm != null ? r1(sm) : null,
    fat_kg: df != null ? r1(df) : null,
    lean_kg: dl != null ? r1(dl) : null,
    lean_share_pct: dl != null && dw <= -1 ? Math.round(Math.max(0, Math.min(100, (dl / dw) * 100))) : null,
  };
}

/** Muscle changes smaller than this are scan noise. */
const MUSCLE_NOISE_KG = 0.2;

export function analyzeComposition(scansAsc: InBodyResult[]): CompositionReport {
  const scans = scansAsc.filter((s) => s.weight_kg > 0);
  const n = scans.length;
  const latest = scans[n - 1];
  const alerts: CompositionAlert[] = [];
  if (!latest) return { scans: 0, latest: null, since_previous: null, over_90_days: null, alerts };

  const prev = n >= 2 ? scans[n - 2] : null;
  const sincePrev = prev ? change(prev, latest) : null;
  const t = Date.parse(latest.measured_at);
  const older = scans
    .slice(0, -1)
    .filter((s) => t - Date.parse(s.measured_at) >= 28 * 86400_000)
    .sort((a, b) => Math.abs(t - Date.parse(a.measured_at) - 90 * 86400_000) - Math.abs(t - Date.parse(b.measured_at) - 90 * 86400_000))[0];
  const over90 = older ? change(older, latest) : null;

  // 1. Muscle fell on two scan-to-scan comparisons in a row.
  if (n >= 3) {
    const [a, b, c] = scans.slice(-3);
    const m = [a, b, c].map((s) => s.skeletal_muscle_mass_kg);
    if (m.every((v) => v != null) && m[1]! < m[0]! - MUSCLE_NOISE_KG && m[2]! < m[1]! - MUSCLE_NOISE_KG) {
      alerts.push({
        code: "muscle_down_streak",
        severity: "high",
        title: `Skeletal muscle down two scans in a row (−${r1(m[0]! - m[2]!)} kg)`,
        detail: `${day(a.measured_at)} ${r1(m[0]!)} kg → ${day(b.measured_at)} ${r1(m[1]!)} kg → ${day(c.measured_at)} ${r1(m[2]!)} kg. Check protein (≥ 1.2-1.6 g/kg of goal weight is a common range) and resistance training.`,
        scans: [a.measured_at, b.measured_at, c.measured_at],
      });
    }
  }

  // 2. Too much of the weight lost is lean mass (over ~90 days, else since the previous scan).
  const span = over90 ?? sincePrev;
  if (span?.lean_share_pct != null && span.lean_share_pct >= 35) {
    alerts.push({
      code: "lean_share_high",
      severity: span.lean_share_pct >= 50 ? "high" : "medium",
      title: `${span.lean_share_pct}% of the weight lost was lean mass, not fat`,
      detail: `${day(span.from)} → ${day(span.to)}: weight ${span.weight_kg} kg, fat ${span.fat_kg} kg, lean ${span.lean_kg} kg${span.muscle_kg != null ? ` (muscle ${span.muscle_kg} kg)` : ""}. Under ~25% is the usual aim; fast loss and low protein push it up. Part of it can be water.`,
      scans: [span.from, span.to],
    });
  }

  // 3. Weight is falling but fat isn't.
  if (span && span.weight_kg <= -1 && span.fat_kg != null && span.fat_kg > -0.3) {
    alerts.push({
      code: "fat_stalled",
      severity: "medium",
      title: `Weight down ${Math.abs(span.weight_kg)} kg but body fat ${span.fat_kg >= 0 ? "not down" : "barely down"} (${span.fat_kg} kg)`,
      detail: `${day(span.from)} → ${day(span.to)}. The loss is lean mass or water, not fat.`,
      scans: [span.from, span.to],
    });
  }

  // 4. Visceral fat rising.
  if (prev && latest.visceral_fat_level != null && prev.visceral_fat_level != null && latest.visceral_fat_level > prev.visceral_fat_level) {
    alerts.push({
      code: "visceral_up",
      severity: "info",
      title: `Visceral fat level up ${prev.visceral_fat_level} → ${latest.visceral_fat_level}`,
      detail: `${day(prev.measured_at)} → ${day(latest.measured_at)}.`,
      scans: [prev.measured_at, latest.measured_at],
    });
  }

  // 5. ECW/TBW above InBody's normal range (0.360-0.390): fluid/inflammation, can inflate "lean".
  if (latest.ecw_tbw != null && latest.ecw_tbw > 0.39) {
    alerts.push({
      code: "ecw_tbw_high",
      severity: "info",
      title: `ECW/TBW ${latest.ecw_tbw.toFixed(3)}, above the 0.390 normal limit`,
      detail: "Extra fluid (swelling, inflammation, recent exercise or salt) can distort the muscle and fat readings.",
      scans: [latest.measured_at],
    });
  }

  return {
    scans: n,
    latest: {
      measured_at: latest.measured_at,
      weight_kg: r1(latest.weight_kg),
      muscle_kg: latest.skeletal_muscle_mass_kg != null ? r1(latest.skeletal_muscle_mass_kg) : null,
      fat_kg: fatKg(latest) != null ? r1(fatKg(latest)!) : null,
      fat_pct: fatPct(latest) != null ? r1(fatPct(latest)!) : null,
      visceral: latest.visceral_fat_level,
      ecw_tbw: latest.ecw_tbw,
    },
    since_previous: sincePrev,
    over_90_days: over90,
    alerts,
  };
}
