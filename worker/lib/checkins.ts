/** Daily check-ins: how the day felt, beyond what photos and sensors capture. */

export const CHECKIN_SCALES = [
  "energy",
  "mood",
  "stress",
  "hunger",
  "cravings",
  "digestion",
  "sleep_quality",
] as const;

export type CheckinScale = (typeof CHECKIN_SCALES)[number];

export interface DailyCheckin {
  date: string;
  energy: number | null;
  mood: number | null;
  stress: number | null;
  hunger: number | null;
  cravings: number | null;
  digestion: number | null;
  sleep_quality: number | null;
  alcohol_drinks: number | null;
  caffeine_mg: number | null;
  supplements: string[];
  symptoms: string[];
  note: string | null;
  /** Where the owner was that day (IANA zone + city). */
  tz: string | null;
  city: string | null;
  updated_at: string;
}

interface CheckinRow extends Omit<DailyCheckin, "supplements" | "symptoms"> {
  supplements: string | null;
  symptoms: string | null;
}

function jsonList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function fromRow(row: CheckinRow): DailyCheckin {
  return {
    ...row,
    supplements: jsonList(row.supplements),
    symptoms: jsonList(row.symptoms),
  };
}

export async function loadCheckins(
  db: D1Database,
  from: string,
  to: string,
): Promise<Map<string, DailyCheckin>> {
  const { results } = await db
    .prepare(
      `SELECT date, energy, mood, stress, hunger, cravings, digestion, sleep_quality,
         alcohol_drinks, caffeine_mg, supplements, symptoms, note, tz, city, updated_at
       FROM daily_checkins WHERE date >= ? AND date <= ? ORDER BY date ASC`,
    )
    .bind(from, to)
    .all<CheckinRow>();
  return new Map((results ?? []).map((r) => [r.date, fromRow(r)]));
}

export type CheckinPatch = Partial<Omit<DailyCheckin, "date" | "updated_at">>;

function list(v: unknown, field: string): string[] {
  if (!Array.isArray(v)) throw new Error(`${field} must be an array of strings`);
  return v
    .filter((x): x is string => typeof x === "string" && !!x.trim())
    .map((x) => x.trim().toLowerCase().slice(0, 48))
    .slice(0, 30);
}

/** Validates a (partial) check-in body. Unknown keys are ignored. */
export function parseCheckin(body: Record<string, unknown>): CheckinPatch {
  const out: CheckinPatch = {};
  for (const key of CHECKIN_SCALES) {
    const v = body[key];
    if (v === undefined) continue;
    if (v === null) {
      out[key] = null;
      continue;
    }
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 1 || n > 5) throw new Error(`${key} must be 1-5`);
    out[key] = n;
  }
  for (const key of ["alcohol_drinks", "caffeine_mg"] as const) {
    const v = body[key];
    if (v === undefined) continue;
    if (v === null) {
      out[key] = null;
      continue;
    }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 5000) throw new Error(`${key} must be a positive number`);
    out[key] = n;
  }
  if (body.supplements !== undefined) out.supplements = body.supplements === null ? [] : list(body.supplements, "supplements");
  if (body.symptoms !== undefined) out.symptoms = body.symptoms === null ? [] : list(body.symptoms, "symptoms");
  if (body.note !== undefined) {
    out.note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 2000) : null;
  }
  return out;
}

/** Upsert that only overwrites the provided fields. */
export async function upsertCheckin(
  db: D1Database,
  date: string,
  patch: CheckinPatch,
): Promise<DailyCheckin> {
  const now = new Date().toISOString();
  const cols = Object.keys(patch) as (keyof CheckinPatch)[];
  const value = (k: keyof CheckinPatch) => {
    const v = patch[k];
    return Array.isArray(v) ? JSON.stringify(v) : (v ?? null);
  };
  await db
    .prepare(
      `INSERT INTO daily_checkins (date, ${cols.map((c) => `${c}, `).join("")}created_at, updated_at)
       VALUES (?, ${cols.map(() => "?, ").join("")}?, ?)
       ON CONFLICT (date) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}, `).join("")}updated_at = excluded.updated_at`,
    )
    .bind(date, ...cols.map(value), now, now)
    .run();
  const map = await loadCheckins(db, date, date);
  return map.get(date)!;
}
