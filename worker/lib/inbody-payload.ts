import type { InBodyStoredMetrics } from "./inbody-fields";

export function parseOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function parseRequiredNumber(value: unknown, field: string): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`${field} must be a positive number`);
  }
  return num;
}

type MetricBody = Partial<InBodyStoredMetrics>;

export function parseInBodyMetricsFromForm(form: FormData): MetricBody {
  return {
    weight_kg: parseRequiredNumber(form.get("weight_kg"), "weight_kg"),
    skeletal_muscle_mass_kg: parseOptionalNumber(
      form.get("skeletal_muscle_mass_kg"),
    ),
    body_fat_mass_kg: parseOptionalNumber(form.get("body_fat_mass_kg")),
    body_fat_percent: parseOptionalNumber(form.get("body_fat_percent")),
    visceral_fat_level: parseOptionalNumber(form.get("visceral_fat_level")),
    inbody_score: parseOptionalNumber(form.get("inbody_score")),
    bmi: parseOptionalNumber(form.get("bmi")),
    intracellular_water_kg: parseOptionalNumber(
      form.get("intracellular_water_kg"),
    ),
    extracellular_water_kg: parseOptionalNumber(
      form.get("extracellular_water_kg"),
    ),
    dry_lean_mass_kg: parseOptionalNumber(form.get("dry_lean_mass_kg")),
    ecw_tbw: parseOptionalNumber(form.get("ecw_tbw")),
    segmental_lean_right_arm_kg: parseOptionalNumber(
      form.get("segmental_lean_right_arm_kg"),
    ),
    segmental_lean_left_arm_kg: parseOptionalNumber(
      form.get("segmental_lean_left_arm_kg"),
    ),
    segmental_lean_trunk_kg: parseOptionalNumber(
      form.get("segmental_lean_trunk_kg"),
    ),
    segmental_lean_right_leg_kg: parseOptionalNumber(
      form.get("segmental_lean_right_leg_kg"),
    ),
    segmental_lean_left_leg_kg: parseOptionalNumber(
      form.get("segmental_lean_left_leg_kg"),
    ),
  };
}

export function parseInBodyMetricsFromJson(body: MetricBody): MetricBody {
  return {
    weight_kg:
      body.weight_kg !== undefined
        ? parseRequiredNumber(body.weight_kg, "weight_kg")
        : undefined,
    skeletal_muscle_mass_kg: parseOptionalNumber(body.skeletal_muscle_mass_kg),
    body_fat_mass_kg: parseOptionalNumber(body.body_fat_mass_kg),
    body_fat_percent: parseOptionalNumber(body.body_fat_percent),
    visceral_fat_level: parseOptionalNumber(body.visceral_fat_level),
    inbody_score: parseOptionalNumber(body.inbody_score),
    bmi: parseOptionalNumber(body.bmi),
    intracellular_water_kg: parseOptionalNumber(body.intracellular_water_kg),
    extracellular_water_kg: parseOptionalNumber(body.extracellular_water_kg),
    dry_lean_mass_kg: parseOptionalNumber(body.dry_lean_mass_kg),
    ecw_tbw: parseOptionalNumber(body.ecw_tbw),
    segmental_lean_right_arm_kg: parseOptionalNumber(
      body.segmental_lean_right_arm_kg,
    ),
    segmental_lean_left_arm_kg: parseOptionalNumber(
      body.segmental_lean_left_arm_kg,
    ),
    segmental_lean_trunk_kg: parseOptionalNumber(body.segmental_lean_trunk_kg),
    segmental_lean_right_leg_kg: parseOptionalNumber(
      body.segmental_lean_right_leg_kg,
    ),
    segmental_lean_left_leg_kg: parseOptionalNumber(
      body.segmental_lean_left_leg_kg,
    ),
  };
}

export const INBODY_METRIC_BINDINGS = [
  "weight_kg",
  "skeletal_muscle_mass_kg",
  "body_fat_mass_kg",
  "body_fat_percent",
  "visceral_fat_level",
  "inbody_score",
  "bmi",
  "intracellular_water_kg",
  "extracellular_water_kg",
  "dry_lean_mass_kg",
  "ecw_tbw",
  "segmental_lean_right_arm_kg",
  "segmental_lean_left_arm_kg",
  "segmental_lean_trunk_kg",
  "segmental_lean_right_leg_kg",
  "segmental_lean_left_leg_kg",
] as const;
