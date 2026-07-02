export type Role = "owner" | "dietitian";

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  AI: Ai;
  OWNER_ACCESS_KEY: string;
  DIETITIAN_ACCESS_KEY: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

export interface MealEntry {
  id: string;
  eaten_at: string;
  meal_type: string;
  user_notes: string | null;
  dietitian_notes: string | null;
  ai_analysis: string | null;
  ai_analyzed_at: string | null;
  created_at: string;
  updated_at: string;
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
