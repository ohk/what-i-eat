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
    body: JSON.stringify({ amount_ml, logged_at }),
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
