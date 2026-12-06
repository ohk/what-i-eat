import type { Env } from "../types";
import { getMeal } from "./db";
import { isHeicMimeType } from "./image-mime";
import { analyzeMealPhotos, analyzeMealText, applyShare, MEAL_VISION_MODEL, type MealAnalysis } from "./meal-analyze";
import { effectiveShare } from "./meal-context";
import { emitEvent } from "./events";
import { labelOnlyAnalysis, parseLabelItems, withLabels, withoutLabels } from "./barcode";
import { matchedPortions, portionContext } from "./food-model";

/** Automatic retries stop after this many failed attempts (manual retries still work). */
export const MAX_AUTO_ATTEMPTS = 6;
/** Meals the hourly cron retries per run (each call takes ~10 s). */
const CRON_BATCH = 4;

export type AnalysisErrorCode =
  | "no_photos"
  | "photos_missing"
  | "unsupported_image"
  | "model_license"
  | "model_unavailable"
  | "rate_limited"
  | "timeout"
  | "empty_response"
  | "unparseable_response"
  | "unknown";

export class AnalysisError extends Error {
  constructor(
    readonly code: AnalysisErrorCode,
    message: string,
    /** Retrying later can help (vs. a problem with the meal itself). */
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** Maps a raw failure to a stable code the agent can act on. */
export function classifyError(err: unknown): AnalysisError {
  if (err instanceof AnalysisError) return err;
  const message = err instanceof Error ? err.message : String(err);
  const m = message.toLowerCase();
  if (m.includes("agree")) {
    return new AnalysisError("model_license", "Workers AI needs a one-time model license acceptance. Retry in a few seconds.", true);
  }
  if (m.includes("no analyzable photos")) {
    return new AnalysisError("unsupported_image", "Only HEIC photos on this meal; upload a JPEG/PNG/WebP copy.", false);
  }
  if (m.includes("returned no content")) return new AnalysisError("empty_response", "The model returned no content.", true);
  if (m.includes("could not parse")) return new AnalysisError("unparseable_response", "The model's answer was not valid JSON.", true);
  if (m.includes("429") || m.includes("rate limit") || m.includes("capacity") || m.includes("neurons")) {
    return new AnalysisError("rate_limited", `Workers AI quota or rate limit: ${message}`, true);
  }
  if (m.includes("timeout") || m.includes("timed out") || m.includes("deadline")) {
    return new AnalysisError("timeout", `The model timed out: ${message}`, true);
  }
  if (m.includes("no such model") || m.includes("deprecated") || m.includes("not found") || m.includes("5007") || m.includes("unknown model")) {
    return new AnalysisError("model_unavailable", `Model ${MEAL_VISION_MODEL} is unavailable: ${message}`, true);
  }
  return new AnalysisError("unknown", message || "AI analysis failed.", true);
}

/**
 * Analyzes one meal and records the outcome on the row: the analysis on
 * success, or the error code/message and attempt count on failure. Throws
 * an AnalysisError on failure.
 */
export async function analyzeMealById(env: Env, mealId: string): Promise<void> {
  const meal = await getMeal(env.DB, mealId);
  if (!meal) throw new AnalysisError("unknown", "Meal not found.", false);
  const now = new Date().toISOString();
  try {
    let analysis: MealAnalysis;
    const notes = meal.user_notes?.trim() ?? "";
    const shareK = effectiveShare(meal);
    const share = shareK != null ? { share: shareK, servings_total: meal.servings_total ?? null } : null;
    const labels = parseLabelItems(meal.label_items);
    const portions = await portionContext(env);
    const context = [
      portions?.text,
      labels.length
        ? `PACKAGED ITEMS logged separately from their labels — do NOT include them in your estimate: ${labels.map((l) => `${l.name} ${l.grams} g`).join("; ")}.`
        : null,
    ].filter(Boolean).join("\n\n") || null;
    if (!meal.photos.length && labels.length) {
      // Packaged food only: exact label numbers, no AI.
      analysis = labelOnlyAnalysis(labels);
    } else if (!meal.photos.length) {
      // No photo: estimate from the description (flagged source "text", confidence "low").
      if (notes.length < 3) {
        throw new AnalysisError("no_photos", "This meal has no photos and no description to estimate from.", false);
      }
      analysis = await analyzeMealText(env.AI, notes, share, context);
    } else {
      const images = [];
      for (const photo of meal.photos) {
        const object = await env.PHOTOS.get(photo.r2_key);
        if (!object) continue;
        images.push({
          bytes: new Uint8Array(await object.arrayBuffer()),
          mimeType: object.httpMetadata?.contentType ?? "image/jpeg",
        });
      }
      if (!images.length) throw new AnalysisError("photos_missing", "Could not load any photos for this meal from storage.", false);
      if (images.every((img) => isHeicMimeType(img.mimeType))) {
        throw new AnalysisError("unsupported_image", "Only HEIC photos on this meal; upload a JPEG/PNG/WebP copy.", false);
      }
      analysis = await analyzeMealPhotos(env.AI, images, meal.user_notes, share, context);
    }
    if (analysis.source !== "barcode") {
      if (portions) {
        const used = matchedPortions(portions.portions, [...analysis.items, analysis.description].join(" "));
        if (used.length) analysis.personal_portions = used;
      }
      analysis = withLabels(analysis, labels);
    }
    await env.DB.prepare(
      `UPDATE meal_entries SET ai_analysis = ?, ai_analyzed_at = ?, ai_error = NULL, ai_error_code = NULL,
         ai_attempts = ai_attempts + 1, ai_last_attempt_at = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(JSON.stringify(analysis), now, now, now, mealId)
      .run();
    await emitEvent(env, "meal.analyzed", {
      actor: "system",
      meal_id: mealId,
      data: {
        kcal: analysis.calories_kcal ?? null,
        protein_g: analysis.macros_grams?.protein ?? null,
        source: analysis.source,
        confidence: analysis.confidence ?? null,
      },
    });
  } catch (err) {
    const e = classifyError(err);
    await emitEvent(env, "meal.analysis_failed", {
      actor: "system",
      meal_id: mealId,
      data: { code: e.code, error: e.message.slice(0, 300), retryable: e.retryable, attempts: (meal.ai_attempts ?? 0) + 1 },
    });
    await env.DB.prepare(
      `UPDATE meal_entries SET ai_error = ?, ai_error_code = ?, ai_attempts = ai_attempts + 1,
         ai_last_attempt_at = ? WHERE id = ?`,
    )
      .bind(e.message.slice(0, 500), e.code, now, mealId)
      .run();
    throw e;
  }
}

/** Hours to wait after the n-th failed attempt before retrying automatically. */
function backoffHours(attempts: number): number {
  return [0, 0.5, 1, 3, 6, 12][Math.min(attempts, 5)];
}

interface PendingRow {
  id: string;
  ai_attempts: number;
  ai_last_attempt_at: string | null;
  ai_error_code: string | null;
}

/** Meals with photos and no analysis, oldest first. */
async function pendingMeals(env: Env, limit = 200): Promise<PendingRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, ai_attempts, ai_last_attempt_at, ai_error_code FROM meal_entries m
     WHERE ai_analysis IS NULL AND skipped = 0
       AND (EXISTS (SELECT 1 FROM meal_photos p WHERE p.meal_entry_id = m.id)
            -- Text-only meals wait 30 min in case photos are still being uploaded.
            OR (length(trim(coalesce(user_notes, ''))) >= 3 AND created_at <= ?))
     ORDER BY eaten_at DESC LIMIT ?`,
  )
    .bind(new Date(Date.now() - 30 * 60_000).toISOString(), limit)
    .all<PendingRow>();
  return results ?? [];
}

const PERMANENT: ReadonlySet<string> = new Set(["no_photos", "photos_missing", "unsupported_image"]);

/**
 * Cron: retry unanalyzed meals with backoff (newest first, a few per run).
 * Meals that never had an attempt (e.g. logged by an agent that didn't call
 * /analyze) are picked up too.
 */
export async function retryPendingAnalyses(env: Env): Promise<void> {
  const now = Date.now();
  const due = (await pendingMeals(env)).filter((m) => {
    if (m.ai_attempts >= MAX_AUTO_ATTEMPTS) return false;
    if (m.ai_error_code && PERMANENT.has(m.ai_error_code)) return false;
    if (!m.ai_last_attempt_at) return true;
    return now - Date.parse(m.ai_last_attempt_at) >= backoffHours(m.ai_attempts) * 3600_000;
  });
  for (const m of due.slice(0, CRON_BATCH)) {
    try {
      await analyzeMealById(env, m.id);
    } catch (e) {
      // Model is down for everyone: don't burn the other meals' attempts.
      if (e instanceof AnalysisError && (e.code === "model_unavailable" || e.code === "rate_limited")) break;
    }
  }
}

export interface AnalysisStatus {
  model: string;
  meals_with_photos: number;
  analyzed: number;
  unanalyzed: number;
  /** Unanalyzed meals whose last attempt failed. */
  failing: number;
  /** Still being retried automatically. */
  auto_retrying: number;
  /** Gave up automatically (permanent error or retry limit); needs a manual retry. */
  needs_attention: number;
  last_success_at: string | null;
  last_failure_at: string | null;
  errors_by_code: Record<string, number>;
  pending: {
    id: string;
    eaten_at: string;
    meal_type: string;
    ai_attempts: number;
    ai_last_attempt_at: string | null;
    ai_error_code: string | null;
    ai_error: string | null;
  }[];
}

export async function analysisStatus(env: Env): Promise<AnalysisStatus> {
  const totals = await env.DB.prepare(
    `SELECT COUNT(*) AS with_photos, SUM(ai_analysis IS NOT NULL) AS analyzed, MAX(ai_analyzed_at) AS last_ok
     FROM meal_entries m WHERE skipped = 0 AND EXISTS (SELECT 1 FROM meal_photos p WHERE p.meal_entry_id = m.id)`,
  ).first<{ with_photos: number; analyzed: number | null; last_ok: string | null }>();
  const { results } = await env.DB.prepare(
    `SELECT id, eaten_at, meal_type, ai_attempts, ai_last_attempt_at, ai_error_code, ai_error FROM meal_entries m
     WHERE ai_analysis IS NULL AND skipped = 0
       AND EXISTS (SELECT 1 FROM meal_photos p WHERE p.meal_entry_id = m.id)
     ORDER BY eaten_at DESC LIMIT 200`,
  ).all<AnalysisStatus["pending"][number]>();
  const pending = results ?? [];
  const lastFail = await env.DB.prepare(
    "SELECT MAX(ai_last_attempt_at) AS at FROM meal_entries WHERE ai_error IS NOT NULL",
  ).first<{ at: string | null }>();
  const errors: Record<string, number> = {};
  let failing = 0;
  let stuck = 0;
  for (const p of pending) {
    if (p.ai_error_code) {
      failing += 1;
      errors[p.ai_error_code] = (errors[p.ai_error_code] ?? 0) + 1;
    }
    if (p.ai_attempts >= MAX_AUTO_ATTEMPTS || (p.ai_error_code && PERMANENT.has(p.ai_error_code))) stuck += 1;
  }
  const withPhotos = totals?.with_photos ?? 0;
  const analyzed = totals?.analyzed ?? 0;
  return {
    model: MEAL_VISION_MODEL,
    meals_with_photos: withPhotos,
    analyzed,
    unanalyzed: withPhotos - analyzed,
    failing,
    auto_retrying: pending.length - stuck,
    needs_attention: stuck,
    last_success_at: totals?.last_ok ?? null,
    last_failure_at: lastFail?.at ?? null,
    errors_by_code: errors,
    pending,
  };
}

/** Ids of meals to (re)analyze for a bulk request. */
export async function mealsToReanalyze(
  env: Env,
  opts: { from?: string; to?: string; all?: boolean },
): Promise<string[]> {
  const clauses = [
    "skipped = 0",
    "(EXISTS (SELECT 1 FROM meal_photos p WHERE p.meal_entry_id = m.id) OR length(trim(coalesce(user_notes, ''))) >= 3)",
  ];
  const binds: unknown[] = [];
  if (!opts.all) clauses.push("ai_analysis IS NULL");
  if (opts.from) {
    clauses.push("eaten_at >= ?");
    binds.push(opts.from);
  }
  if (opts.to) {
    clauses.push("eaten_at <= ?");
    binds.push(opts.to);
  }
  const { results } = await env.DB.prepare(
    `SELECT id FROM meal_entries m WHERE ${clauses.join(" AND ")} ORDER BY eaten_at DESC LIMIT 500`,
  )
    .bind(...binds)
    .all<{ id: string }>();
  return (results ?? []).map((r) => r.id);
}

/**
 * After share_pct / servings_total change: rescale a shared-dish estimate
 * from its stored whole-dish numbers, or clear the analysis when it was made
 * for a single plate (or the meal is no longer shared) so it is re-run.
 */
export async function reshareAnalysis(env: Env, mealId: string): Promise<void> {
  const meal = await getMeal(env.DB, mealId);
  if (!meal?.ai_analysis) return;
  let a: MealAnalysis;
  try {
    a = JSON.parse(meal.ai_analysis) as MealAnalysis;
  } catch {
    return;
  }
  const k = effectiveShare(meal);
  const now = new Date().toISOString();
  if (k != null && a.shared) {
    const next = withLabels(applyShare(withoutLabels(a), { share: k, servings_total: meal.servings_total ?? null }), parseLabelItems(meal.label_items));
    await env.DB.prepare("UPDATE meal_entries SET ai_analysis = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(next), now, mealId).run();
    return;
  }
  if ((k != null) !== Boolean(a.shared)) {
    await env.DB.prepare(
      `UPDATE meal_entries SET ai_analysis = NULL, ai_analyzed_at = NULL, ai_attempts = 0, ai_error = NULL, ai_error_code = NULL, updated_at = ? WHERE id = ?`,
    )
      .bind(now, mealId)
      .run();
  }
}

/**
 * After a meal's packaged items changed: label-only meals get exact numbers
 * right away; an AI estimate swaps the old label items for the new ones; a
 * meal with photos and no estimate yet is analyzed (labels included).
 */
export async function applyLabelChange(env: Env, mealId: string): Promise<void> {
  const meal = await getMeal(env.DB, mealId);
  if (!meal) return;
  const labels = parseLabelItems(meal.label_items);
  const now = new Date().toISOString();
  let current: MealAnalysis | null = null;
  try {
    current = meal.ai_analysis ? (JSON.parse(meal.ai_analysis) as MealAnalysis) : null;
  } catch {
    current = null;
  }
  const save = (a: MealAnalysis | null) =>
    env.DB.prepare(
      "UPDATE meal_entries SET ai_analysis = ?, ai_analyzed_at = ?, ai_error = NULL, ai_error_code = NULL, updated_at = ? WHERE id = ?",
    )
      .bind(a ? JSON.stringify(a) : null, a ? now : null, now, mealId)
      .run();
  if (!meal.photos.length) {
    // No photo + packaged items = label-only (the notes usually just name the product).
    if (labels.length) {
      const a = labelOnlyAnalysis(labels);
      await save(a);
      await emitEvent(env, "meal.analyzed", {
        actor: "system",
        meal_id: mealId,
        data: { kcal: a.calories_kcal ?? null, protein_g: a.macros_grams?.protein ?? null, source: "barcode", confidence: "high" },
      });
    } else if (current) await save(current.source === "barcode" ? null : withoutLabels(current));
    return;
  }
  if (current) {
    await save(withLabels(withoutLabels(current), labels));
    return;
  }
  await analyzeMealById(env, mealId).catch(() => undefined);
}
