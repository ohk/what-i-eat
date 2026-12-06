const ACCESS_KEY_STORAGE = "what-i-eat-access-key";
const ROLE_STORAGE = "what-i-eat-role";

export type Role = "owner" | "dietitian";

export interface MealPhoto {
  id: string;
  meal_entry_id: string;
  r2_key: string;
  photo_taken_at: string;
  display_order: number;
  rotation: number;
}

export interface Meal {
  id: string;
  eaten_at: string;
  meal_type: string;
  user_notes: string | null;
  dietitian_notes: string | null;
  ai_analysis: string | null;
  ai_analyzed_at: string | null;
  /** Last failed analysis attempt (cleared on success). */
  ai_error?: string | null;
  ai_error_code?: string | null;
  ai_attempts?: number;
  ai_last_attempt_at?: string | null;
  /** Dietitian/owner correction of the AI numbers; totals prefer it. */
  nutrition_override?: NutritionOverride | null;
  /** IANA zone and city the meal was logged in (eaten_at is UTC). */
  tz?: string | null;
  city?: string | null;
  hunger_before?: number | null;
  fullness_after?: number | null;
  location?: string | null;
  mood?: string | null;
  portion_pct?: number | null;
  share_pct?: number | null;
  servings_total?: number | null;
  /** Packaged foods from barcodes: JSON [{ barcode, name, grams, kcal, … }] (0.26+). */
  label_items?: string | null;
  /** owner | dietitian | agent (null before 0.24). */
  created_by?: string | null;
  created_at: string;
  updated_at: string;
  photos: MealPhoto[];
}

export interface MealContextInput {
  hunger_before?: number | null;
  fullness_after?: number | null;
  location?: string | null;
  portion_pct?: number | null;
  /** Shared family-style dish: % of the photographed dish eaten. */
  share_pct?: number | null;
  servings_total?: number | null;
}

export interface NutritionOverride {
  kcal?: number;
  protein_g?: number;
  carb_g?: number;
  fat_g?: number;
  fiber_g?: number;
  note?: string | null;
  by: Role;
  at: string;
}

export interface MealAiAnalysis {
  description: string;
  items: string[];
  plate: { veggie: number; protein: number; grain: number; other: number };
  macros: { carb: number; protein: number; fat: number };
  macros_grams?: { carb: number; protein: number; fat: number };
  calories_kcal?: number;
  /** Assumed eaten grams per item, the assumption, confidence, and input (0.24+). */
  portions?: { item: string; grams: number }[];
  assumptions?: string;
  confidence?: "low" | "medium" | "high";
  source?: "photo" | "text";
  dominant_macro: "carb" | "protein" | "fat";
  balance: string;
  balance_score: number;
  recommendations: string[];
}

export function parseMealAnalysis(meal: Meal): MealAiAnalysis | null {
  if (!meal.ai_analysis) return null;
  try {
    return JSON.parse(meal.ai_analysis) as MealAiAnalysis;
  } catch {
    return null;
  }
}

/**
 * Placeholder key used only under the dev server so the app is usable without
 * a real access key. The dev-only worker bypass accepts any key as the owner.
 */
const DEV_ACCESS_KEY = "dev-bypass";

export function getAccessKey(): string | null {
  const stored = localStorage.getItem(ACCESS_KEY_STORAGE);
  if (stored) return stored;
  return __DEV_AUTH_BYPASS__ ? DEV_ACCESS_KEY : null;
}

export function setAccessKey(key: string, role: Role) {
  localStorage.setItem(ACCESS_KEY_STORAGE, key);
  localStorage.setItem(ROLE_STORAGE, role);
}

export function getRole(): Role | null {
  const role = localStorage.getItem(ROLE_STORAGE);
  if (role === "owner" || role === "dietitian") return role;
  return __DEV_AUTH_BYPASS__ ? "owner" : null;
}

export function clearAccessKey() {
  localStorage.removeItem(ACCESS_KEY_STORAGE);
  localStorage.removeItem(ROLE_STORAGE);
}

export function getKeyFromUrl(): string | null {
  const key = new URLSearchParams(window.location.search).get("key")?.trim();
  return key || null;
}

export function stripKeyFromUrl(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("key")) return;
  url.searchParams.delete("key");
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState({}, "", next);
}

export async function unlockWithKey(key: string): Promise<Role> {
  const trimmed = key.trim();
  if (!trimmed) {
    throw new Error("Invalid access key");
  }
  localStorage.setItem(ACCESS_KEY_STORAGE, trimmed);
  try {
    const { role } = await whoami();
    setAccessKey(trimmed, role);
    return role;
  } catch {
    localStorage.removeItem(ACCESS_KEY_STORAGE);
    localStorage.removeItem(ROLE_STORAGE);
    throw new Error("Invalid access key");
  }
}

async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const key = getAccessKey();
  if (!key) {
    throw new Error("Not authenticated");
  }

  const headers = new Headers(init.headers);
  headers.set("X-Access-Key", key);
  // Times and days are presented in the viewer's zone; new records are
  // tagged with it as the place they were logged in.
  const tz = browserTimeZone();
  if (tz) headers.set("X-Timezone", tz);

  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      typeof body.error === "string" ? body.error : `Request failed (${res.status})`,
    );
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export async function whoami(): Promise<{ role: Role }> {
  return apiFetch("/api/meals/whoami");
}

export interface MealFilters {
  q?: string;
  meal_type?: string;
  from?: string;
  to?: string;
}

export async function listMeals(filters: MealFilters = {}): Promise<Meal[]> {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.meal_type?.trim()) params.set("meal_type", filters.meal_type.trim());
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  const qs = params.toString();
  return apiFetch(`/api/meals${qs ? `?${qs}` : ""}`);
}

export async function getMeal(id: string): Promise<Meal> {
  return apiFetch(`/api/meals/${id}`);
}

export async function createMeal(form: FormData): Promise<Meal> {
  return apiFetch("/api/meals", { method: "POST", body: form });
}

export async function updateMeal(
  id: string,
  data: {
    eaten_at?: string;
    meal_type?: string;
    user_notes?: string | null;
    dietitian_notes?: string | null;
  } & MealContextInput,
): Promise<Meal> {
  return apiFetch(`/api/meals/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function deleteMeal(id: string): Promise<void> {
  await apiFetch(`/api/meals/${id}`, { method: "DELETE" });
}

export async function analyzeMeal(id: string): Promise<Meal> {
  return apiFetch(`/api/meals/${id}/analyze`, { method: "POST" });
}

export async function addPhotos(mealId: string, form: FormData): Promise<Meal> {
  return apiFetch(`/api/meals/${mealId}/photos`, {
    method: "POST",
    body: form,
  });
}

export async function updatePhoto(
  id: string,
  data: { photo_taken_at?: string; display_order?: number; rotation?: number },
): Promise<MealPhoto> {
  return apiFetch(`/api/photos/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function deletePhoto(id: string): Promise<void> {
  await apiFetch(`/api/photos/${id}`, { method: "DELETE" });
}

export function photoUrl(id: string): string {
  return `/api/photos/${id}`;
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

export type InBodyWritePayload = {
  measured_at?: string;
  weight_kg: number;
  skeletal_muscle_mass_kg?: number | null;
  body_fat_mass_kg?: number | null;
  body_fat_percent?: number | null;
  visceral_fat_level?: number | null;
  inbody_score?: number | null;
  bmi?: number | null;
  intracellular_water_kg?: number | null;
  extracellular_water_kg?: number | null;
  dry_lean_mass_kg?: number | null;
  ecw_tbw?: number | null;
  segmental_lean_right_arm_kg?: number | null;
  segmental_lean_left_arm_kg?: number | null;
  segmental_lean_trunk_kg?: number | null;
  segmental_lean_right_leg_kg?: number | null;
  segmental_lean_left_leg_kg?: number | null;
  notes?: string | null;
};

const INBODY_METRIC_FORM_KEYS = [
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

function appendInBodyMetrics(
  form: FormData,
  data: Partial<InBodyWritePayload>,
): void {
  for (const key of INBODY_METRIC_FORM_KEYS) {
    const value = data[key];
    if (value !== undefined) {
      form.append(key, value == null ? "" : String(value));
    }
  }
}

export interface InBodyExtractionResult {
  us: InBodyExtractedUS;
  kg: InBodyExtractedKg;
  raw: string;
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

export interface SyncedAnalytics {
  week: AnalyticsSummary;
  month: AnalyticsSummary;
  all: AnalyticsSummary;
}

export async function listInBodyResults(): Promise<InBodyResult[]> {
  return apiFetch("/api/inbody");
}

export async function getInBodyResult(id: string): Promise<InBodyResult> {
  return apiFetch(`/api/inbody/${id}`);
}

export async function extractInBodyScan(
  scan: File,
): Promise<InBodyExtractionResult> {
  const key = getAccessKey();
  if (!key) throw new Error("Not authenticated");

  const form = new FormData();
  form.append("scan", scan);

  const res = await fetch("/api/inbody/extract", {
    method: "POST",
    headers: { "X-Access-Key": key },
    body: form,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      typeof body.error === "string" ? body.error : "Scan extraction failed",
    );
  }

  return res.json() as Promise<InBodyExtractionResult>;
}

export async function createInBodyResult(
  data: InBodyWritePayload,
  scan?: File | null,
): Promise<InBodyResult> {
  if (scan) {
    const form = new FormData();
    form.append("scan", scan);
    form.append("measured_at", data.measured_at ?? new Date().toISOString());
    appendInBodyMetrics(form, data);
    if (data.notes) form.append("notes", data.notes);
    return apiFetch("/api/inbody", { method: "POST", body: form });
  }

  return apiFetch("/api/inbody", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function updateInBodyResult(
  id: string,
  data: Partial<InBodyWritePayload>,
  scan?: File | null,
): Promise<InBodyResult> {
  if (scan) {
    const form = new FormData();
    form.append("scan", scan);
    if (data.measured_at) form.append("measured_at", data.measured_at);
    appendInBodyMetrics(form, data);
    if (data.notes !== undefined) {
      form.append("notes", data.notes ?? "");
    }
    return apiFetch(`/api/inbody/${id}`, { method: "PATCH", body: form });
  }

  return apiFetch(`/api/inbody/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function deleteInBodyResult(id: string): Promise<void> {
  await apiFetch(`/api/inbody/${id}`, { method: "DELETE" });
}

export async function getAnalytics(
  period: AnalyticsPeriod = "week",
): Promise<AnalyticsSummary> {
  return apiFetch(`/api/analytics?period=${period}`);
}

export async function getSyncedAnalytics(): Promise<SyncedAnalytics> {
  return apiFetch("/api/analytics/sync");
}

export interface WaterTrendPoint {
  date: string;
  total_ml: number;
}

export async function getWaterTrend(): Promise<WaterTrendPoint[]> {
  return apiFetch("/api/water/trend");
}

export async function getWaterDayTotal(
  date: string,
): Promise<{ date: string; total_ml: number }> {
  return apiFetch(`/api/water/day?date=${encodeURIComponent(date)}`);
}

export async function addWater(
  amount_ml: number,
  logged_at?: string,
): Promise<{ date: string; total_ml: number }> {
  return apiFetch("/api/water", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount_ml, logged_at, tz: browserTimeZone() }),
  });
}

export interface MealComment {
  id: string;
  meal_entry_id: string;
  author_role: Role;
  body: string;
  created_at: string;
}

export async function listComments(mealId: string): Promise<MealComment[]> {
  return apiFetch(`/api/meals/${mealId}/comments`);
}

export async function addComment(
  mealId: string,
  body: string,
): Promise<MealComment> {
  return apiFetch(`/api/meals/${mealId}/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  });
}

export async function deleteComment(id: string): Promise<void> {
  await apiFetch(`/api/comments/${id}`, { method: "DELETE" });
}

export interface WeeklyReport {
  start: string;
  end: string;
  meals: {
    total: number;
    active_days: number;
    by_type: Record<string, number>;
    avg_balance: number | null;
    avg_kcal_per_day: number | null;
    macro_avg: { carb: number; protein: number; fat: number } | null;
  };
  water: {
    total_ml: number;
    avg_ml_per_day: number;
  };
  weight: {
    start_kg: number | null;
    end_kg: number | null;
    delta_kg: number | null;
  };
  narrative: string | null;
}

export async function getWeeklyReport(start?: string): Promise<WeeklyReport> {
  const qs = start ? `?start=${encodeURIComponent(start)}` : "";
  return apiFetch(`/api/reports/weekly${qs}`);
}

export function pushPublicKey(): Promise<{ enabled: boolean; publicKey: string | null }> {
  return apiFetch("/api/push/public-key");
}

export async function subscribePush(
  subscription: PushSubscriptionJSON,
  reminderTimes: string[],
): Promise<{ ok: boolean }> {
  return apiFetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription, reminder_times: reminderTimes }),
  });
}

export async function unsubscribePush(endpoint: string): Promise<{ ok: boolean }> {
  return apiFetch("/api/push/unsubscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint }),
  });
}

export function exportUrl(format: "json" | "csv", table?: string): string {
  const params = new URLSearchParams({ format });
  if (table) params.set("table", table);
  return `/api/export?${params.toString()}`;
}

export async function downloadExport(
  format: "json" | "csv",
  table?: string,
): Promise<void> {
  const key = getAccessKey();
  if (!key) throw new Error("Not authenticated");
  const res = await fetch(exportUrl(format, table), {
    headers: { "X-Access-Key": key },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      typeof body.error === "string" ? body.error : "Export failed",
    );
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const stamp = new Date().toISOString().slice(0, 10);
  a.download =
    format === "json"
      ? `what-i-eat-export-${stamp}.json`
      : `what-i-eat-${table ?? "meals"}-${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---- Week review (dietitian dashboard) -------------------------------------

export interface WeekMealReview {
  id: string;
  eaten_at: string;
  /** HH:MM in the viewer's zone. */
  time: string;
  tz: string | null;
  city: string | null;
  /** HH:MM where it was eaten. */
  local_time: string;
  minutes: number;
  late: boolean;
  meal_type: string;
  skipped: boolean;
  estimate_source?: "photo" | "text" | "barcode" | null;
  labels?: { name: string; grams: number; kcal: number }[];
  personal_portions?: string[];
  confidence?: "low" | "medium" | "high" | null;
  portions?: { item: string; grams: number }[];
  assumptions?: string | null;
  created_by?: string | null;
  shared?: { share_pct: number; servings_total: number | null; whole_kcal: number | null } | null;
  user_notes: string | null;
  dietitian_notes: string | null;
  analyzed: boolean;
  nutrition_source: "ai" | "dietitian" | "owner" | null;
  ai_estimate: { kcal: number | null; protein_g: number | null; carb_g: number | null; fat_g: number | null; fiber_g: number | null } | null;
  override_note: string | null;
  kcal: number | null;
  protein_g: number | null;
  carb_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  sugar_g: number | null;
  sodium_mg: number | null;
  ultra_processed: boolean | null;
  veg_rich: boolean | null;
  balance_score: number | null;
  description: string | null;
  items: string[];
  plate: { veggie: number; protein: number; grain: number; other: number } | null;
  recommendations: string[];
  hunger_before: number | null;
  fullness_after: number | null;
  location: string | null;
  mood: string | null;
  portion_pct: number | null;
  photos: { id: string; rotation: number }[];
  comment_count: number;
}

export interface WeekWorkout {
  started_at: string;
  time: string;
  type: string;
  duration_min: number | null;
  energy_kcal: number | null;
  distance_km: number | null;
  avg_hr_bpm: number | null;
}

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
  updated_at: string;
}

export type GoalKey =
  | "protein_g"
  | "kcal_max"
  | "fiber_g"
  | "veg_meals"
  | "last_meal_by"
  | "water_ml"
  | "steps"
  | "sleep_h"
  | "meals_logged"
  | "workouts_week"
  | "alcohol_week";

export interface GoalDayStatus {
  value: number | null;
  met: boolean | null;
}

export interface WeekDayReview {
  date: string;
  is_future: boolean;
  is_today: boolean;
  /** Cities meals/check-ins were logged in that day. */
  cities: string[];
  meals: WeekMealReview[];
  totals: {
    kcal: number;
    protein_g: number;
    carb_g: number;
    fat_g: number;
    fiber_g: number;
    sugar_g: number;
    sodium_mg: number;
  };
  analyzed_meals: number;
  /** At least the meals-logged target and all analyzed; else kcal is a floor. */
  intake_complete?: boolean;
  fiber_meals: number;
  veg_meals: number;
  ultra_processed_meals: number;
  skipped_meals: number;
  /** null = no water logged that day (missing, not 0). */
  water_ml: number | null;
  water_by_noon_ml?: number | null;
  /** Medication / supplement courses active that day. */
  medications?: string[];
  first_meal: string | null;
  last_meal: string | null;
  eating_window_h: number | null;
  late_meals: number;
  health: Partial<Record<HealthMetricKey, number>>;
  energy_out_kcal: number | null;
  workouts: WeekWorkout[];
  checkin: DailyCheckin | null;
  goals: Partial<Record<GoalKey, GoalDayStatus>>;
}

export type HealthMetricKey =
  | "steps"
  | "active_energy_kcal"
  | "resting_energy_kcal"
  | "exercise_minutes"
  | "distance_km"
  | "sleep_hours"
  | "resting_hr_bpm"
  | "hrv_ms"
  | "weight_kg"
  | "body_fat_percent"
  | "waist_cm"
  | "hip_cm"
  | "blood_glucose_mg_dl";

export interface WeekAiSummary {
  headline: string;
  wins: string[];
  concerns: string[];
  suggestions: string[];
  questions_for_client: string[];
}

export interface WeekSummary {
  days_elapsed: number;
  days_complete: number;
  days_logged: number;
  meals_total: number;
  meals_analyzed: number;
  skipped_meals: number;
  avg_kcal: number | null;
  kcal_cap: { target: number; enabled: boolean; days_over: number; days_judged: number } | null;
  avg_protein_g: number | null;
  avg_carb_g: number | null;
  avg_fat_g: number | null;
  avg_fiber_g: number | null;
  avg_sugar_g: number | null;
  avg_sodium_mg: number | null;
  avg_veg_meals: number | null;
  ultra_processed_meals: number;
  macro_pct: { carb: number; protein: number; fat: number } | null;
  plate_avg: { veggie: number; protein: number; grain: number; other: number } | null;
  avg_balance: number | null;
  avg_water_ml: number | null;
  water_days_logged: number;
  avg_steps: number | null;
  avg_sleep_h: number | null;
  avg_active_kcal: number | null;
  avg_energy_out_kcal: number | null;
  avg_energy_balance_kcal: number | null;
  avg_resting_hr: number | null;
  avg_hrv_ms: number | null;
  workouts: number;
  workout_minutes: number;
  avg_eating_window_h: number | null;
  avg_first_meal: string | null;
  avg_last_meal: string | null;
  late_cutoff: string;
  late_meals: number;
  meal_types: Record<string, number>;
  checkins: {
    days: number;
    energy: number | null;
    mood: number | null;
    stress: number | null;
    hunger: number | null;
    cravings: number | null;
    digestion: number | null;
    sleep_quality: number | null;
    alcohol_drinks: number | null;
    avg_caffeine_mg: number | null;
    symptoms: { name: string; count: number }[];
    supplements: string[];
  };
  context: {
    meals_with_context: number;
    avg_hunger_before: number | null;
    avg_fullness_after: number | null;
    locations: Record<string, number>;
    eating_out_meals: number;
  };
  goal_score: { met: number; evaluated: number; no_data: number; pct: number | null };
  meals_unanalyzed: number;
  logging?: LoggingAdherence;
}

export interface LoggingAdherence {
  expected_per_day: number;
  days: number;
  expected: number;
  logged: number;
  skipped: number;
  missing: number;
  pct: number | null;
  by_day: { date: string; logged: number; skipped: number; missing: number }[];
}

export interface GoalWeek {
  key: GoalKey;
  label: string;
  short: string;
  unit: string;
  format: "number" | "time";
  direction: "min" | "max";
  period: "day" | "week";
  target: number;
  met: number;
  evaluated: number;
  value: number | null;
  in_progress: boolean;
  no_data: number;
  prev: { met: number; evaluated: number; value: number | null } | null;
}

export interface AttentionItem {
  severity: "high" | "medium" | "info";
  category:
    | "logging"
    | "timing"
    | "nutrition"
    | "hydration"
    | "activity"
    | "sleep"
    | "wellbeing"
    | "body";
  title: string;
  detail: string | null;
  dates: string[];
  meal_ids: string[];
}

export interface ClientReflection {
  wins: string | null;
  struggles: string | null;
  adherence_self: number | null;
  focus_next: string | null;
}

export interface WeekBody {
  start_kg: number | null;
  end_kg: number | null;
  delta_kg: number | null;
  source: "inbody" | "phone" | null;
  waist_cm: number | null;
  last_weight: { date: string; kg: number; source: string } | null;
  weight_age_days: number | null;
  latest_inbody: {
    measured_at: string;
    weight_kg: number;
    body_fat_percent: number | null;
    skeletal_muscle_mass_kg: number | null;
  } | null;
}

export interface WeekReview {
  week_start: string;
  week_end: string;
  timezone: string;
  days: WeekDayReview[];
  summary: WeekSummary;
  goals: GoalWeek[];
  plan?: PlanReview | null;
  habits?: HabitWeek[];
  medications?: MedicationBrief[];
  attention: AttentionItem[];
  previous: { week_start: string; summary: WeekSummary; body: WeekBody } | null;
  top_items: { name: string; count: number }[];
  body: WeekBody;
  review: {
    dietitian_note: string | null;
    dietitian_note_updated_at: string | null;
    ai_summary: WeekAiSummary | null;
    ai_summary_at: string | null;
    client_reflection: ClientReflection | null;
    client_reflection_at: string | null;
    /** Dietitian only: AI draft of her note. */
    note_draft?: string | null;
    note_draft_at?: string | null;
  };
}

export interface Goal {
  key: GoalKey;
  label: string;
  short: string;
  unit: string;
  period: "day" | "week";
  direction: "min" | "max";
  format: "number" | "time";
  default_target: number;
  default_enabled: boolean;
  description: string;
  min: number;
  max: number;
  target: number;
  enabled: boolean;
  updated_at: string | null;
  updated_by: string | null;
}

export async function getGoals(): Promise<Goal[]> {
  const res = await apiFetch<{ goals: Goal[] }>("/api/goals");
  return res.goals;
}

export async function saveGoals(
  goals: { key: GoalKey; target?: number; enabled?: boolean }[],
  reason?: string,
): Promise<Goal[]> {
  const res = await apiFetch<{ goals: Goal[] }>("/api/goals", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ goals, reason: reason?.trim() || undefined }),
  });
  return res.goals;
}

export interface GoalChange {
  id: string;
  goal_key: GoalKey;
  label: string;
  old_target: number | null;
  new_target: number;
  old_display: string | null;
  new_display: string;
  old_enabled: boolean | null;
  new_enabled: boolean;
  reason: string | null;
  changed_by: Role;
  changed_at: string;
}

export async function getGoalHistory(limit = 50): Promise<GoalChange[]> {
  const res = await apiFetch<{ changes: GoalChange[] }>(`/api/goals/history?limit=${limit}`);
  return res.changes;
}

const json = (body: unknown): RequestInit => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function setMealNutrition(
  id: string,
  values: { kcal?: number; protein_g?: number; carb_g?: number; fat_g?: number; fiber_g?: number; note?: string },
): Promise<Meal> {
  return apiFetch(`/api/meals/${id}/nutrition`, { method: "POST", ...json(values) });
}

export async function clearMealNutrition(id: string): Promise<Meal> {
  return apiFetch(`/api/meals/${id}/nutrition`, { method: "DELETE" });
}

export interface AnalysisStatus {
  model: string;
  meals_with_photos: number;
  analyzed: number;
  unanalyzed: number;
  failing: number;
  auto_retrying: number;
  needs_attention: number;
  last_success_at: string | null;
  last_failure_at: string | null;
  errors_by_code: Record<string, number>;
  pending: { id: string; eaten_at: string; meal_type: string; ai_attempts: number; ai_error_code: string | null; ai_error: string | null }[];
}

export async function getAnalysisStatus(): Promise<AnalysisStatus> {
  return apiFetch("/api/meals/analysis-status");
}

export async function reanalyzeMeals(opts: { from?: string; to?: string; limit?: number } = {}): Promise<{
  analyzed: number;
  failed: number;
  remaining: number;
  results: { id: string; ok: boolean; code?: string; error?: string }[];
}> {
  const q = new URLSearchParams();
  if (opts.from) q.set("from", opts.from);
  if (opts.to) q.set("to", opts.to);
  if (opts.limit) q.set("limit", String(opts.limit));
  return apiFetch(`/api/meals/reanalyze?${q}`, { method: "POST" });
}

export interface InboxItem {
  type: "comment" | "weekly_note" | "reflection" | "nutrition_correction" | "goal_change" | "plan_change" | "habits_change" | "portion" | "medication" | "visit";
  id: string;
  at: string;
  by: Role;
  title: string;
  body: string | null;
  meal_id: string | null;
  week_start: string | null;
  url: string;
  unread: boolean;
}

export async function getInbox(): Promise<{ unread: number; last_read_at: string | null; items: InboxItem[] }> {
  return apiFetch("/api/inbox");
}

export async function markInboxRead(): Promise<void> {
  await apiFetch("/api/inbox/read", { method: "POST", ...json({}) });
}

export interface Visit {
  id: string;
  visited_at: string;
  date: string;
  weight_kg: number | null;
  inbody_result_id: string | null;
  notes: string | null;
  next_steps: string | null;
  created_by: Role;
  created_at: string;
  inbody: { measured_at: string; weight_kg: number; skeletal_muscle_mass_kg: number | null; body_fat_percent: number | null } | null;
}

export async function listVisits(from?: string, to?: string): Promise<Visit[]> {
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  const res = await apiFetch<{ visits: Visit[] }>(`/api/visits?${q}`);
  return res.visits;
}

export async function createVisit(v: {
  visited_at?: string;
  weight_kg?: number | null;
  inbody_result_id?: string | null;
  notes?: string | null;
  next_steps?: string | null;
}): Promise<Visit> {
  return apiFetch("/api/visits", { method: "POST", ...json(v) });
}

export async function deleteVisit(id: string): Promise<void> {
  await apiFetch(`/api/visits/${id}`, { method: "DELETE" });
}

export interface LocationInfo {
  current: { tz: string; city: string | null; started_at: string } | null;
  tz: string;
  home_tz: string | null;
}

export async function getLocation(): Promise<LocationInfo> {
  return apiFetch("/api/location");
}

export async function setLocation(tz: string, city?: string): Promise<void> {
  await apiFetch("/api/location", { method: "PUT", ...json({ tz, city }) });
}

export interface TrendWeek {
  week_start: string;
  days_logged: number;
  days_elapsed: number;
  meals_total: number;
  avg_kcal: number | null;
  avg_protein_g: number | null;
  avg_fiber_g: number | null;
  avg_veg_meals: number | null;
  avg_water_ml: number | null;
  avg_steps: number | null;
  avg_sleep_h: number | null;
  avg_energy_out_kcal: number | null;
  late_meals: number;
  avg_last_meal: string | null;
  workouts: number;
  ultra_processed_meals: number;
  weight_kg: number | null;
  waist_cm: number | null;
  body_fat_percent: number | null;
  goal_pct: number | null;
  checkin_energy: number | null;
  checkin_stress: number | null;
  alcohol_drinks: number | null;
}

export async function getTrends(
  end?: string,
  weeks = 8,
): Promise<{ goals: Goal[]; weeks: TrendWeek[] }> {
  const params = new URLSearchParams({ weeks: String(weeks) });
  if (end) params.set("end", end);
  const tz = browserTimeZone();
  if (tz) params.set("tz", tz);
  return apiFetch(`/api/reports/trends?${params.toString()}`);
}

export function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

export async function getWeekReview(start?: string): Promise<WeekReview> {
  const params = new URLSearchParams();
  if (start) params.set("start", start);
  const tz = browserTimeZone();
  if (tz) params.set("tz", tz);
  return apiFetch(`/api/reports/week?${params.toString()}`);
}

export async function saveWeekNote(
  start: string,
  note: string,
): Promise<{ dietitian_note: string | null; dietitian_note_updated_at: string }> {
  return apiFetch("/api/reports/week/note", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ start, note }),
  });
}

export async function generateWeekSummary(
  start: string,
): Promise<{ ai_summary: WeekAiSummary; ai_summary_at: string }> {
  return apiFetch("/api/reports/week/summary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ start, tz: browserTimeZone() }),
  });
}

/** Landing route per role: the dietitian reviews weeks, the owner sees meals. */
export function homePathForRole(role: Role | null): string {
  return role === "dietitian" ? "/review" : "/meals";
}

// ---- energy balance, data status ------------------------------------------------

export interface EnergyWindow {
  days: number;
  days_used: number;
  logged_only_days: number;
  avg_intake_kcal: number | null;
  avg_expenditure_kcal: number | null;
  avg_balance_kcal: number | null;
}

export interface EnergyReport {
  timezone: string;
  from: string;
  to: string;
  days: {
    date: string;
    intake_kcal: number | null;
    intake_complete: boolean;
    expenditure_kcal: number | null;
    balance_kcal: number | null;
    weight_kg: number | null;
  }[];
  avg_7d: EnergyWindow;
  avg_28d: EnergyWindow;
  weight: {
    current_kg: number | null;
    current_date: string | null;
    target_kg: number | null;
    to_go_kg: number | null;
    trend_kg_per_week: number | null;
    weigh_ins_used: number;
  };
  projection: {
    by_weight_trend: string | null;
    by_energy_balance: string | null;
    kg_per_week_from_balance: number | null;
    note: string;
  };
}

export async function getEnergy(days = 28): Promise<EnergyReport> {
  return apiFetch(`/api/energy?days=${days}`);
}

export async function setWeightTarget(targetKg: number | null, reason?: string): Promise<{ target_weight_kg: number | null }> {
  return apiFetch("/api/energy/target", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target_weight_kg: targetKg, reason }),
  });
}

export interface DataStatus {
  generated_at: string;
  timezone: string;
  ok: boolean;
  problems: string[];
  health: {
    ingest_key_configured: boolean;
    last_ingest_at: string | null;
    syncing: boolean;
    metrics: { metric: string; label: string; last_date: string | null; days_since: number | null; stale: boolean }[];
    weight: { last_date: string | null; days_since: number | null; stale: boolean };
  };
  analysis: { unanalyzed: number; failing: number; needs_attention: number; last_success_at: string | null };
  logging_last_7_days: { days: string[]; no_meals: string[]; no_water: string[]; no_checkin: string[] };
  push_subscriptions: Record<string, number>;
}

export async function getDataStatus(): Promise<DataStatus> {
  return apiFetch("/api/status");
}

// ---- body composition -----------------------------------------------------------

export interface CompositionAlert {
  code: string;
  severity: "high" | "medium" | "info";
  title: string;
  detail: string;
  scans: string[];
}

export interface CompositionChange {
  from: string;
  to: string;
  days: number;
  weight_kg: number;
  muscle_kg: number | null;
  fat_kg: number | null;
  lean_kg: number | null;
  lean_share_pct: number | null;
}

export interface CompositionReport {
  scans: number;
  latest: { measured_at: string; weight_kg: number; muscle_kg: number | null; fat_kg: number | null; fat_pct: number | null } | null;
  since_previous: CompositionChange | null;
  over_90_days: CompositionChange | null;
  alerts: CompositionAlert[];
}

export async function getComposition(): Promise<CompositionReport> {
  return apiFetch("/api/inbody/composition");
}

// ---- meal plan --------------------------------------------------------------------

export interface MealTemplate {
  meal_type: string;
  title: string | null;
  min_protein_g: number | null;
  max_kcal: number | null;
  min_fiber_g: number | null;
  veg_rich: boolean;
  notes: string | null;
}

export interface MealPlan {
  templates: MealTemplate[];
  favour: string[];
  limit: string[];
  sample_day: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

export interface PlanReview {
  templates: {
    meal_type: string;
    title: string | null;
    targets: string;
    hit: number;
    judged: number;
    no_meal: number;
    not_analyzed: number;
    days: { date: string; meal_ids: string[]; hit: boolean | null; reason: "no_meal" | "not_analyzed" | null; misses: string[] }[];
  }[];
  favour: { term: string; count: number; meal_ids: string[] }[];
  limit: { term: string; count: number; meal_ids: string[] }[];
  updated_at: string | null;
  updated_by: string | null;
}

export async function getPlan(): Promise<MealPlan> {
  return apiFetch("/api/plan");
}

export async function savePlan(plan: Omit<MealPlan, "updated_at" | "updated_by">, reason?: string): Promise<MealPlan> {
  return apiFetch("/api/plan", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...plan, reason }),
  });
}

// ---- check-in trends --------------------------------------------------------------

export interface CheckinTrendDay {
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
  sleep_h: number | null;
  steps: number | null;
  intake_kcal: number | null;
  intake_complete: boolean;
  protein_g: number | null;
  late_meals: number;
}

export interface CheckinTrends {
  from: string;
  to: string;
  days: CheckinTrendDay[];
  checkin_days: number;
  patterns: { x: string; y: string; lag: 0 | 1; n: number; r: number; strength: "weak" | "moderate" | "strong"; sentence: string }[];
  repeated_symptoms: { name: string; days: number; dates: string[] }[];
  medications?: { name: string; kind: string; dose: string | null; started_on: string; ended_on: string | null }[];
  note: string;
}

export async function getCheckinTrends(days = 28): Promise<CheckinTrends> {
  return apiFetch(`/api/checkins/trends?days=${days}`);
}

// ---- 0.26: habits, portions, barcodes, drafts, menu, medications, nudges, webhooks, backups ----

export type HabitKey = "protein_breakfast" | "no_food_after" | "water_before_noon" | "veg_lunch_dinner" | "no_dessert" | "daily_checkin";

export interface Habit {
  key: HabitKey;
  enabled: boolean;
  target_days: number;
  grams?: number;
  time?: string | null;
  ml?: number;
}

export interface HabitWeek {
  key: HabitKey;
  label: string;
  description: string;
  target_days: number;
  hits: number;
  misses: number;
  no_data: number;
  met: boolean | null;
  days: { date: string; done: boolean | null }[];
  streak: number;
  streak_open_ended: boolean;
}

export interface HabitsResponse {
  habits: Habit[];
  updated_at: string | null;
  updated_by: string | null;
  definitions: { key: HabitKey; description: string; defaults: Partial<Habit> }[];
  last_7_days: HabitWeek[];
}

export async function getHabits(): Promise<HabitsResponse> {
  return apiFetch("/api/habits");
}

export async function saveHabits(habits: Habit[], reason?: string): Promise<HabitsResponse> {
  return apiFetch("/api/habits", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ habits, reason }) });
}

export interface FoodPortion {
  id: string;
  name: string;
  aliases: string[];
  grams: number;
  kcal: number | null;
  protein_g: number | null;
  carb_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  notes: string | null;
  status: "suggested" | "approved";
  created_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  updated_at: string;
}

export type FoodPortionInput = Partial<Pick<FoodPortion, "name" | "aliases" | "grams" | "kcal" | "protein_g" | "carb_g" | "fat_g" | "fiber_g" | "notes">> & { status?: "approved" | "suggested" };

export async function getPortions(): Promise<FoodPortion[]> {
  return (await apiFetch<{ portions: FoodPortion[] }>("/api/foods/portions")).portions;
}

export async function createPortion(p: FoodPortionInput & { source_meal_id?: string }): Promise<FoodPortion> {
  return apiFetch("/api/foods/portions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
}

export async function updatePortion(id: string, p: FoodPortionInput): Promise<FoodPortion> {
  return apiFetch(`/api/foods/portions/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
}

export async function deletePortion(id: string): Promise<void> {
  await apiFetch(`/api/foods/portions/${id}`, { method: "DELETE" });
}

export interface FoodProduct {
  barcode: string;
  name: string | null;
  brand: string | null;
  per_100g: { kcal: number | null; protein_g: number | null; carb_g: number | null; fat_g: number | null; fiber_g: number | null; sugar_g: number | null; sodium_mg: number | null; nova_group?: number | null };
  serving_g: number | null;
  quantity: string | null;
  image_url: string | null;
  source: "openfoodfacts" | "manual";
}

export async function lookupBarcode(code: string): Promise<FoodProduct> {
  return apiFetch(`/api/foods/barcode/${encodeURIComponent(code)}`);
}

export async function saveBarcodeProduct(code: string, p: { name: string; brand?: string | null; serving_g?: number | null; per_100g: Partial<FoodProduct["per_100g"]> }): Promise<FoodProduct> {
  return apiFetch(`/api/foods/barcode/${encodeURIComponent(code)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
}

export interface LabelItemInput {
  barcode: string;
  grams?: number;
  servings?: number;
}

export async function setMealLabels(mealId: string, items: LabelItemInput[]): Promise<Meal> {
  return apiFetch(`/api/meals/${mealId}/labels`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) });
}

export interface MealDraft {
  id: string;
  meal: { eaten_at: string; meal_type: string; user_notes: string | null; context: MealContextInput; place: { tz?: string; city?: string | null } };
  photos: { id: string; url: string; photo_taken_at: string }[];
  question: string | null;
  created_by: string | null;
  created_at: string;
  expires_at: string;
}

export async function getDrafts(): Promise<MealDraft[]> {
  return (await apiFetch<{ drafts: MealDraft[] }>("/api/meals/drafts")).drafts;
}

export async function confirmDraft(id: string, patch: Record<string, unknown> = {}): Promise<Meal> {
  return apiFetch(`/api/meals/drafts/${id}/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
}

export async function discardDraft(id: string): Promise<void> {
  await apiFetch(`/api/meals/drafts/${id}`, { method: "DELETE" });
}

/** Fetches an authenticated image (draft photos) as an object URL. */
export async function fetchImageUrl(path: string): Promise<string> {
  const key = getAccessKey();
  const res = await fetch(path, { headers: key ? { "X-Access-Key": key } : {} });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

export interface MenuDish {
  name: string;
  translation: string | null;
  est_kcal: number | null;
  est_protein_g: number | null;
  veg_rich: boolean;
  heavy: boolean;
  fit: "good" | "ok" | "poor";
  why: string;
}

export interface MenuAdvice {
  restaurant: string | null;
  pick: { name: string; why: string; tweak: string | null } | null;
  dishes: MenuDish[];
  avoid: string[];
  caveats: string | null;
  context: { local_time: string; meal_type: string; eaten_today: { kcal: number; protein_g: number; meals: number }; targets: string[] };
}

export async function getMenuAdvice(form: FormData): Promise<MenuAdvice> {
  return apiFetch("/api/meals/menu-advice", { method: "POST", body: form });
}

export interface Medication {
  id: string;
  name: string;
  kind: "medication" | "supplement";
  dose: string | null;
  schedule: string | null;
  started_on: string;
  ended_on: string | null;
  notes: string | null;
  created_by?: string | null;
}

export type MedicationBrief = Pick<Medication, "id" | "name" | "kind" | "dose" | "schedule" | "started_on" | "ended_on" | "notes">;

export type MedicationInput = Partial<Omit<Medication, "id" | "created_by">>;

export async function getMedications(): Promise<Medication[]> {
  return (await apiFetch<{ medications: Medication[] }>("/api/medications")).medications;
}

export async function createMedication(m: MedicationInput): Promise<Medication> {
  return apiFetch("/api/medications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(m) });
}

export async function updateMedication(id: string, m: MedicationInput): Promise<Medication> {
  return apiFetch(`/api/medications/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(m) });
}

export async function deleteMedication(id: string): Promise<void> {
  await apiFetch(`/api/medications/${id}`, { method: "DELETE" });
}

export type NudgeKind = "no_meal_by" | "water_below_by" | "no_weigh_in" | "no_checkin_by";

export interface NudgeRule {
  kind: NudgeKind;
  enabled: boolean;
  time: string;
  ml?: number;
  days?: number;
  label?: string;
}

export async function getNudges(): Promise<NudgeRule[]> {
  return (await apiFetch<{ rules: NudgeRule[] }>("/api/nudges")).rules;
}

export async function saveNudges(rules: NudgeRule[]): Promise<NudgeRule[]> {
  return (await apiFetch<{ rules: NudgeRule[] }>("/api/nudges", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rules }) })).rules;
}

export interface Webhook {
  id: string;
  url: string;
  events: string[] | null;
  description: string | null;
  active: boolean;
  last_seq: number;
  failures: number;
  last_status: number | null;
  last_error: string | null;
  last_attempt_at: string | null;
  last_success_at: string | null;
  created_at: string;
}

export async function getWebhooks(): Promise<Webhook[]> {
  return (await apiFetch<{ webhooks: Webhook[] }>("/api/webhooks")).webhooks;
}

export async function createWebhook(w: { url: string; events?: string[] | null; description?: string }): Promise<Webhook & { secret: string }> {
  return apiFetch("/api/webhooks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(w) });
}

export async function updateWebhook(id: string, w: { active?: boolean; events?: string[] | null }): Promise<Webhook> {
  return apiFetch(`/api/webhooks/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(w) });
}

export async function deleteWebhook(id: string): Promise<void> {
  await apiFetch(`/api/webhooks/${id}`, { method: "DELETE" });
}

export async function testWebhook(id: string): Promise<{ ok: boolean; status: number; error: string | null }> {
  return apiFetch(`/api/webhooks/${id}/test`, { method: "POST" });
}

export interface BackupInfo {
  name: string;
  date: string;
  bytes: number;
  uploaded: string;
}

export async function getBackups(): Promise<BackupInfo[]> {
  return (await apiFetch<{ backups: BackupInfo[] }>("/api/backups")).backups;
}

export async function createBackup(): Promise<BackupInfo> {
  return apiFetch("/api/backups", { method: "POST" });
}

export async function downloadBackup(name: string): Promise<void> {
  const key = getAccessKey();
  const res = await fetch(`/api/backups/${name}`, { headers: key ? { "X-Access-Key": key } : {} });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `what-i-eat-${name}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function generateNoteDraft(start?: string): Promise<{ note_draft: string; note_draft_at: string }> {
  return apiFetch("/api/reports/week/note-draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ start }) });
}
