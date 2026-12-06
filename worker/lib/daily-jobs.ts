import type { Env } from "../types";
import { buildWeekReview, generateAiSummary, generateNoteDraft, type AiWeekSummary, type WeekReview } from "./week-review";
import { storeBackup } from "./backup";
import { runNudges } from "./nudges";
import { emitEvent, getSetting, pruneEvents, setSetting } from "./events";
import { ownerTimeZone } from "./location";
import { addDays, localParts } from "./tz";
import { expireDrafts } from "./drafts";

/** Generates and stores the AI summary for the window starting `weekStart`. */
export async function generateAndStoreSummary(
  env: Env,
  weekStart: string,
  tz: string,
  actor: string,
): Promise<{ ai_summary: AiWeekSummary; ai_summary_at: string } | { error: string; status: 400 | 502 }> {
  const review = await buildWeekReview(env, weekStart, tz);
  if (review.summary.meals_total === 0) return { error: "No meals logged in these 7 days", status: 400 };
  try {
    const summary = await generateAiSummary(env, review);
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO weekly_reviews (week_start, ai_summary, ai_summary_at)
       VALUES (?, ?, ?)
       ON CONFLICT (week_start) DO UPDATE SET ai_summary = excluded.ai_summary,
         ai_summary_at = excluded.ai_summary_at`,
    )
      .bind(weekStart, JSON.stringify(summary), now)
      .run();
    await emitEvent(env, "week.summary_ready", {
      actor: actor as never,
      ref_id: weekStart,
      data: { week_start: weekStart, headline: summary.headline },
    });
    return { ai_summary: summary, ai_summary_at: now };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Summary generation failed", status: 502 };
  }
}

/** Drafts the dietitian's weekly note for the window starting `weekStart`. */
export async function generateAndStoreNoteDraft(
  env: Env,
  weekStart: string,
  tz: string,
  actor: string,
  built?: WeekReview,
): Promise<{ note_draft: string; note_draft_at: string } | { error: string; status: 400 | 502 }> {
  const review = built ?? (await buildWeekReview(env, weekStart, tz));
  if (review.summary.meals_total === 0) return { error: "No meals logged in these 7 days", status: 400 };
  const { results } = await env.DB.prepare(
    "SELECT dietitian_note FROM weekly_reviews WHERE dietitian_note IS NOT NULL ORDER BY dietitian_note_updated_at DESC LIMIT 3",
  ).all<{ dietitian_note: string }>();
  try {
    const draft = await generateNoteDraft(env, review, (results ?? []).map((r) => r.dietitian_note));
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO weekly_reviews (week_start, note_draft, note_draft_at) VALUES (?, ?, ?)
       ON CONFLICT (week_start) DO UPDATE SET note_draft = excluded.note_draft, note_draft_at = excluded.note_draft_at`,
    )
      .bind(weekStart, draft, now)
      .run();
    await emitEvent(env, "week.note_draft_ready", { actor: actor as never, ref_id: weekStart, data: { week_start: weekStart } });
    return { note_draft: draft, note_draft_at: now };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Draft generation failed", status: 502 };
  }
}

/** Runs `job` at most once per local day, at or after `hour` (owner's zone). */
async function oncePerDay(env: Env, name: string, hour: number, tz: string, job: (today: string) => Promise<void>) {
  const now = localParts(new Date().toISOString(), tz);
  if (Number(now.time.slice(0, 2)) < hour) return;
  const key = `cron:${name}`;
  if ((await getSetting(env.DB, key)) === now.date) return;
  await setSetting(env.DB, key, now.date, "system");
  await job(now.date);
}

/**
 * Hourly cron, owner-local schedule:
 *  05:00 — refresh the AI week summary (so it's ready when the dietitian opens it)
 *          and raise attention events for high/medium flags
 *  03:00 — gzip JSON backup to R2 (backups/)
 *  hourly — expire unconfirmed draft meals (24 h)
 *  hourly — nudge rules (push to the owner + nudge.fired event)
 *  21:00 — checkin.missing when today has no check-in
 *  daily — prune events/audit older than 180 days
 */
export async function runDailyJobs(env: Env): Promise<void> {
  const tz = await ownerTimeZone(env);
  await oncePerDay(env, "morning", 5, tz, async (today) => {
    const weekStart = addDays(today, -7);
    const review = await buildWeekReview(env, weekStart, tz);
    if (review.summary.meals_total > 0) {
      await generateAndStoreSummary(env, weekStart, tz, "system").catch((e) => console.error("summary cron", e));
      // A fresh note draft for the dietitian when she hasn't written this window's note
      // (and the last draft is 3+ days old), so the blank page is never blank.
      const r = review.review;
      const noteFresh = r.dietitian_note_updated_at != null && r.dietitian_note_updated_at.slice(0, 10) >= weekStart;
      const draftFresh = r.note_draft_at != null && Date.now() - new Date(r.note_draft_at).getTime() < 3 * 86400_000;
      if (!noteFresh && !draftFresh) {
        const again = await buildWeekReview(env, weekStart, tz);
        await generateAndStoreNoteDraft(env, weekStart, tz, "system", again).catch((e) => console.error("note draft cron", e));
      }
    }
    for (const a of review.attention.filter((x) => x.severity !== "info")) {
      await emitEvent(env, "attention.raised", {
        actor: "system",
        ref_id: weekStart,
        data: { severity: a.severity, category: a.category, title: a.title, detail: a.detail, dates: a.dates, meal_ids: a.meal_ids },
      });
    }
    await pruneEvents(env);
  });
  await oncePerDay(env, "backup", 3, tz, async (today) => {
    await storeBackup(env, today).catch((e) => console.error("backup cron", e));
  });
  // Drafts the agent never confirmed expire after 24 h.
  await expireDrafts(env).catch((e) => console.error("draft expiry", e));
  await runNudges(env, tz).catch((e) => console.error("nudges", e));
  await oncePerDay(env, "checkin", 21, tz, async (today) => {
    const row = await env.DB.prepare("SELECT date FROM daily_checkins WHERE date = ?").bind(today).first();
    if (!row) await emitEvent(env, "checkin.missing", { actor: "system", ref_id: today, data: { date: today } });
  });
}
