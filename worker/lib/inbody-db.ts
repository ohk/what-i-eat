import type { InBodyResult } from "../types";

const INBODY_COLUMNS =
  "id, measured_at, weight_kg, skeletal_muscle_mass_kg, body_fat_mass_kg, body_fat_percent, visceral_fat_level, inbody_score, bmi, intracellular_water_kg, extracellular_water_kg, dry_lean_mass_kg, ecw_tbw, segmental_lean_right_arm_kg, segmental_lean_left_arm_kg, segmental_lean_trunk_kg, segmental_lean_right_leg_kg, segmental_lean_left_leg_kg, notes, scan_r2_key, tz, city, created_at, updated_at";

export async function listInBodyResults(
  db: D1Database,
): Promise<InBodyResult[]> {
  const { results } = await db
    .prepare(`SELECT ${INBODY_COLUMNS} FROM inbody_results ORDER BY measured_at DESC`)
    .all<InBodyResult>();
  return results ?? [];
}

export async function getInBodyResult(
  db: D1Database,
  id: string,
): Promise<InBodyResult | null> {
  return db
    .prepare(`SELECT ${INBODY_COLUMNS} FROM inbody_results WHERE id = ?`)
    .bind(id)
    .first<InBodyResult>();
}

export async function listInBodyResultsSince(
  db: D1Database,
  since: string,
): Promise<InBodyResult[]> {
  const { results } = await db
    .prepare(
      `SELECT ${INBODY_COLUMNS} FROM inbody_results WHERE measured_at >= ? ORDER BY measured_at ASC`,
    )
    .bind(since)
    .all<InBodyResult>();
  return results ?? [];
}

export async function getLatestInBodyBefore(
  db: D1Database,
  before: string,
): Promise<InBodyResult | null> {
  return db
    .prepare(
      `SELECT ${INBODY_COLUMNS} FROM inbody_results WHERE measured_at < ? ORDER BY measured_at DESC LIMIT 1`,
    )
    .bind(before)
    .first<InBodyResult>();
}

export async function getFirstInBodyResult(
  db: D1Database,
): Promise<InBodyResult | null> {
  return db
    .prepare(
      `SELECT ${INBODY_COLUMNS} FROM inbody_results ORDER BY measured_at ASC LIMIT 1`,
    )
    .first<InBodyResult>();
}

export async function getLatestInBodyResult(
  db: D1Database,
): Promise<InBodyResult | null> {
  return db
    .prepare(
      `SELECT ${INBODY_COLUMNS} FROM inbody_results ORDER BY measured_at DESC LIMIT 1`,
    )
    .first<InBodyResult>();
}
