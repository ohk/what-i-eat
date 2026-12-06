import { isDateString } from "./tz";

/** Medication / supplement course. A log only: the app never advises on dosing. */
export interface Medication {
  id: string;
  name: string;
  kind: "medication" | "supplement";
  dose: string | null;
  schedule: string | null;
  started_on: string;
  ended_on: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export async function listMedications(db: D1Database): Promise<Medication[]> {
  const { results } = await db.prepare("SELECT * FROM medications ORDER BY started_on DESC").all<Medication>();
  return results ?? [];
}

/** Courses overlapping [from, to] (dates inclusive). */
export async function medicationsBetween(db: D1Database, from: string, to: string): Promise<Medication[]> {
  const { results } = await db
    .prepare("SELECT * FROM medications WHERE started_on <= ? AND (ended_on IS NULL OR ended_on >= ?) ORDER BY started_on")
    .bind(to, from)
    .all<Medication>();
  return results ?? [];
}

export function activeOn(meds: Medication[], date: string): Medication[] {
  return meds.filter((m) => m.started_on <= date && (m.ended_on == null || m.ended_on >= date));
}

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export function parseMedication(body: Record<string, unknown>, partial: boolean): Partial<Omit<Medication, "id" | "created_at" | "updated_at" | "created_by">> {
  const out: Partial<Omit<Medication, "id" | "created_at" | "updated_at" | "created_by">> = {};
  if (body.name !== undefined || !partial) {
    const name = str(body.name, 80);
    if (!name) throw new Error("name is required");
    out.name = name;
  }
  if (body.kind !== undefined) {
    if (body.kind !== "medication" && body.kind !== "supplement") throw new Error('kind must be "medication" or "supplement"');
    out.kind = body.kind;
  }
  if (body.dose !== undefined) out.dose = str(body.dose, 60);
  if (body.schedule !== undefined) out.schedule = str(body.schedule, 80);
  if (body.notes !== undefined) out.notes = str(body.notes, 1000);
  if (body.started_on !== undefined || !partial) {
    if (!isDateString(body.started_on)) throw new Error("started_on is required: YYYY-MM-DD");
    out.started_on = body.started_on as string;
  }
  if (body.ended_on !== undefined) {
    if (body.ended_on !== null && !isDateString(body.ended_on)) throw new Error("ended_on must be YYYY-MM-DD or null (ongoing)");
    out.ended_on = (body.ended_on as string | null) ?? null;
  }
  return out;
}
