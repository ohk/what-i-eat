import type { Actor, Env } from "../types";
import type { MealInput, StoredPhoto } from "./meal-create";

/**
 * Draft meals: an agent's work-in-progress log. Never counted, never shown to
 * the dietitian; confirmed into a real meal (POST /api/meals/drafts/:id/confirm)
 * or deleted after 24 h.
 */
export const DRAFT_TTL_HOURS = 24;

export interface DraftRow {
  id: string;
  payload: string;
  photos: string;
  question: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
}

export interface Draft {
  id: string;
  meal: MealInput;
  photos: (StoredPhoto & { url: string })[];
  question: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
}

export function toDraft(r: DraftRow): Draft {
  const photos = JSON.parse(r.photos) as StoredPhoto[];
  return {
    id: r.id,
    meal: JSON.parse(r.payload) as MealInput,
    photos: photos.map((p) => ({ ...p, url: `/api/meals/drafts/${r.id}/photos/${p.id}` })),
    question: r.question,
    created_by: r.created_by,
    created_at: r.created_at,
    updated_at: r.updated_at,
    expires_at: r.expires_at,
  };
}

export async function getDraft(env: Env, id: string): Promise<DraftRow | null> {
  return env.DB.prepare("SELECT * FROM meal_drafts WHERE id = ? AND expires_at > ?").bind(id, new Date().toISOString()).first<DraftRow>();
}

export async function insertDraft(env: Env, id: string, meal: MealInput, photos: StoredPhoto[], question: string | null, actor: Actor): Promise<void> {
  const now = new Date();
  await env.DB.prepare(
    "INSERT INTO meal_drafts (id, payload, photos, question, created_by, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, JSON.stringify(meal), JSON.stringify(photos), question, actor, now.toISOString(), now.toISOString(), new Date(now.getTime() + DRAFT_TTL_HOURS * 3600_000).toISOString())
    .run();
}

export async function deleteDraft(env: Env, row: DraftRow, keepPhotos: boolean): Promise<void> {
  if (!keepPhotos) {
    const keys = (JSON.parse(row.photos) as StoredPhoto[]).map((p) => p.r2_key);
    if (keys.length) await env.PHOTOS.delete(keys);
  }
  await env.DB.prepare("DELETE FROM meal_drafts WHERE id = ?").bind(row.id).run();
}

export async function expireDrafts(env: Env): Promise<number> {
  const { results } = await env.DB.prepare("SELECT * FROM meal_drafts WHERE expires_at <= ?").bind(new Date().toISOString()).all<DraftRow>();
  for (const row of results ?? []) await deleteDraft(env, row, false);
  return results?.length ?? 0;
}
