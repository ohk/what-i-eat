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
  /** IANA zone and city the meal was logged in (eaten_at is UTC). */
  tz?: string | null;
  city?: string | null;
  created_at: string;
  updated_at: string;
  photos: MealPhoto[];
}

export interface MealAiAnalysis {
  description: string;
  items: string[];
  plate: { veggie: number; protein: number; grain: number; other: number };
  macros: { carb: number; protein: number; fat: number };
  macros_grams?: { carb: number; protein: number; fat: number };
  calories_kcal?: number;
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
  },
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
  user_notes: string | null;
  dietitian_notes: string | null;
  analyzed: boolean;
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
  fiber_meals: number;
  veg_meals: number;
  ultra_processed_meals: number;
  skipped_meals: number;
  water_ml: number;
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
  goal_score: { met: number; evaluated: number; pct: number | null };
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
): Promise<Goal[]> {
  const res = await apiFetch<{ goals: Goal[] }>("/api/goals", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ goals }),
  });
  return res.goals;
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
