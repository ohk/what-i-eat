import { lbToKg } from "./units";

export interface InBodyExtractedUS {
  measured_at: string | null;
  weight_lb: number | null;
  skeletal_muscle_mass_lb: number | null;
  body_fat_mass_lb: number | null;
  body_fat_percent: number | null;
  visceral_fat_level: number | null;
  inbody_score: number | null;
  bmi: number | null;
  intracellular_water_lb: number | null;
  extracellular_water_lb: number | null;
  dry_lean_mass_lb: number | null;
  ecw_tbw: number | null;
  segmental_lean_right_arm_lb: number | null;
  segmental_lean_left_arm_lb: number | null;
  segmental_lean_trunk_lb: number | null;
  segmental_lean_right_leg_lb: number | null;
  segmental_lean_left_leg_lb: number | null;
}

export interface InBodyExtractedKg {
  measured_at: string | null;
  weight_kg: number | null;
  skeletal_muscle_mass_kg: number | null;
  body_fat_mass_kg: number | null;
  body_fat_percent: number | null;
  visceral_fat_level: number | null;
  inbody_score: number | null;
  bmi: number | null;
  intracellular_water_kg: number | null;
  extracellular_water_kg: number | null;
  dry_lean_mass_kg: number | null;
  ecw_tbw: number | null;
  segmental_lean_right_arm_kg: number | null;
  segmental_lean_left_arm_kg: number | null;
  segmental_lean_trunk_kg: number | null;
  segmental_lean_right_leg_kg: number | null;
  segmental_lean_left_leg_kg: number | null;
}

export interface InBodyStoredMetrics {
  weight_kg: number;
  skeletal_muscle_mass_kg: number | null;
  body_fat_mass_kg: number | null;
  body_fat_percent: number | null;
  visceral_fat_level: number | null;
  inbody_score: number | null;
  bmi: number | null;
  intracellular_water_kg: number | null;
  extracellular_water_kg: number | null;
  dry_lean_mass_kg: number | null;
  ecw_tbw: number | null;
  segmental_lean_right_arm_kg: number | null;
  segmental_lean_left_arm_kg: number | null;
  segmental_lean_trunk_kg: number | null;
  segmental_lean_right_leg_kg: number | null;
  segmental_lean_left_leg_kg: number | null;
}

function pickNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function lbField(raw: Record<string, unknown>, key: string): number | null {
  return pickNumber(raw[key]);
}

export function normalizeExtracted(raw: Record<string, unknown>): InBodyExtractedUS {
  return {
    measured_at:
      typeof raw.measured_at === "string" && raw.measured_at.trim()
        ? raw.measured_at.trim()
        : null,
    weight_lb: lbField(raw, "weight_lb"),
    skeletal_muscle_mass_lb: lbField(raw, "skeletal_muscle_mass_lb"),
    body_fat_mass_lb: lbField(raw, "body_fat_mass_lb"),
    body_fat_percent: pickNumber(raw.body_fat_percent),
    visceral_fat_level: pickNumber(raw.visceral_fat_level),
    inbody_score: pickNumber(raw.inbody_score),
    bmi: pickNumber(raw.bmi),
    intracellular_water_lb: lbField(raw, "intracellular_water_lb"),
    extracellular_water_lb: lbField(raw, "extracellular_water_lb"),
    dry_lean_mass_lb: lbField(raw, "dry_lean_mass_lb"),
    ecw_tbw: pickNumber(raw.ecw_tbw),
    segmental_lean_right_arm_lb: lbField(raw, "segmental_lean_right_arm_lb"),
    segmental_lean_left_arm_lb: lbField(raw, "segmental_lean_left_arm_lb"),
    segmental_lean_trunk_lb: lbField(raw, "segmental_lean_trunk_lb"),
    segmental_lean_right_leg_lb: lbField(raw, "segmental_lean_right_leg_lb"),
    segmental_lean_left_leg_lb: lbField(raw, "segmental_lean_left_leg_lb"),
  };
}

function toKg(lb: number | null): number | null {
  return lb != null ? lbToKg(lb) : null;
}

export function toKgPayload(us: InBodyExtractedUS): InBodyExtractedKg {
  return {
    measured_at: us.measured_at,
    weight_kg: toKg(us.weight_lb),
    skeletal_muscle_mass_kg: toKg(us.skeletal_muscle_mass_lb),
    body_fat_mass_kg: toKg(us.body_fat_mass_lb),
    body_fat_percent: us.body_fat_percent,
    visceral_fat_level: us.visceral_fat_level,
    inbody_score: us.inbody_score,
    bmi: us.bmi,
    intracellular_water_kg: toKg(us.intracellular_water_lb),
    extracellular_water_kg: toKg(us.extracellular_water_lb),
    dry_lean_mass_kg: toKg(us.dry_lean_mass_lb),
    ecw_tbw: us.ecw_tbw,
    segmental_lean_right_arm_kg: toKg(us.segmental_lean_right_arm_lb),
    segmental_lean_left_arm_kg: toKg(us.segmental_lean_left_arm_lb),
    segmental_lean_trunk_kg: toKg(us.segmental_lean_trunk_lb),
    segmental_lean_right_leg_kg: toKg(us.segmental_lean_right_leg_lb),
    segmental_lean_left_leg_kg: toKg(us.segmental_lean_left_leg_lb),
  };
}

export function parseJsonBlock(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? text.trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}
