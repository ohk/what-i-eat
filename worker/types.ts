export type Role = "owner" | "dietitian";
/** Who made a request: the agent key acts with owner permissions minus a deny list. */
export type Actor = Role | "agent";

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  AI: Ai;
  OWNER_ACCESS_KEY: string;
  DIETITIAN_ACCESS_KEY: string;
  /** Optional key for an AI agent: owner reads, scoped writes, audited. */
  AGENT_ACCESS_KEY?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  /** Write-only key for POST /api/health/ingest (phone automations). */
  HEALTH_INGEST_KEY?: string;
  /** Owner's IANA timezone (e.g. "Europe/Istanbul"); defines day boundaries. */
  USER_TIMEZONE?: string;
}

export interface MealEntry {
  id: string;
  eaten_at: string;
  meal_type: string;
  user_notes: string | null;
  dietitian_notes: string | null;
  ai_analysis: string | null;
  ai_analyzed_at: string | null;
  /** Last failed analysis: message + stable code (null after a success). */
  ai_error: string | null;
  ai_error_code: string | null;
  ai_attempts: number;
  ai_last_attempt_at: string | null;
  /** Dietitian/owner correction of the AI numbers; totals prefer it. */
  nutrition_override: NutritionOverride | null;
  hunger_before: number | null;
  fullness_after: number | null;
  location: string | null;
  mood: string | null;
  portion_pct: number | null;
  /** 1 = intentionally skipped meal (vs. simply not logged). */
  skipped: number;
  /** Shared family-style dish: % of the photographed dish eaten, and how many it served. */
  share_pct: number | null;
  servings_total: number | null;
  /** Packaged foods from barcodes, JSON LabelItem[] (0.26+). */
  label_items: string | null;
  /** IANA zone and city the meal was logged in (eaten_at itself is UTC). */
  tz: string | null;
  city: string | null;
  /** owner | dietitian | agent; null for meals logged before 0.24. */
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface NutritionOverride {
  kcal?: number;
  protein_g?: number;
  carb_g?: number;
  fat_g?: number;
  fiber_g?: number;
  note?: string | null;
  by: "owner" | "dietitian";
  at: string;
}

export interface MealPhoto {
  id: string;
  meal_entry_id: string;
  r2_key: string;
  photo_taken_at: string;
  display_order: number;
  rotation: number;
}

export interface MealWithPhotos extends MealEntry {
  photos: MealPhoto[];
}

export interface InBodyResult {
  id: string;
  measured_at: string;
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
  notes: string | null;
  scan_r2_key: string | null;
  /** Where the scan was taken (measured_at itself is UTC). */
  tz?: string | null;
  city?: string | null;
  created_at: string;
  updated_at: string;
}

export type AnalyticsPeriod = "week" | "month" | "all";

export interface MacroTrendPoint {
  date: string;
  carb: number;
  protein: number;
  fat: number;
  balance: number | null;
  count: number;
}

export interface KcalTrendPoint {
  date: string;
  kcal: number;
  count: number;
}

export interface MealAnalytics {
  total: number;
  with_photos: number;
  active_days: number;
  avg_per_day: number;
  by_type: Record<string, number>;
  macro_trend: MacroTrendPoint[];
  kcal_trend: KcalTrendPoint[];
}

export interface InBodySnapshot {
  measured_at: string;
  weight_kg: number;
  skeletal_muscle_mass_kg: number | null;
  body_fat_percent: number | null;
  body_fat_mass_kg: number | null;
  inbody_score: number | null;
  segmental_lean_right_arm_kg: number | null;
  segmental_lean_left_arm_kg: number | null;
  segmental_lean_trunk_kg: number | null;
  segmental_lean_right_leg_kg: number | null;
  segmental_lean_left_leg_kg: number | null;
}

export interface InBodyDelta {
  weight_kg: number | null;
  skeletal_muscle_mass_kg: number | null;
  body_fat_percent: number | null;
  body_fat_mass_kg: number | null;
}

export interface AnalyticsSummary {
  period: AnalyticsPeriod;
  period_start: string;
  period_end: string;
  meals: MealAnalytics;
  inbody: {
    count: number;
    latest: InBodySnapshot | null;
    baseline: InBodySnapshot | null;
    delta: InBodyDelta | null;
    history: InBodySnapshot[];
  };
  first_meal_at: string | null;
  first_inbody_at: string | null;
}
