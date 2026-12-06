import { Hono } from "hono";
import type { Env, Role } from "../types";
import { actorOf, requireKey } from "../lib/auth";
import { emitEvent } from "../lib/events";
import { getMeal } from "../lib/db";
import { notifyRole, otherRole } from "../lib/reminders";
import { viewerTimeZone } from "../lib/location";
import { addDays, localDate } from "../lib/tz";
import { computeWeek } from "../lib/week-review";
import { loadGoals } from "../lib/goals";
import { analyzeMealById } from "../lib/analysis-queue";
import { attachPhotos, InputError, insertMeal, mealInputFromForm, patchMealInput, uploadPhotos, type MealInput } from "../lib/meal-create";
import { deleteDraft, getDraft, insertDraft, toDraft, type DraftRow } from "../lib/drafts";
import { menuAdvice } from "../lib/menu-advice";
import { getPortion, listPortions, parsePortion, type FoodPortion } from "../lib/food-model";
import { getProduct, lookupProduct, saveManualProduct, validBarcode } from "../lib/barcode";
import { listMedications, parseMedication } from "../lib/medications";
import { HABIT_DEFS, loadHabits, parseHabits, reviewHabits, saveHabits } from "../lib/habits";
import { loadNudges, nudgeLabel, parseNudges, saveNudges } from "../lib/nudges";
import { deliver, newSecret, parseWebhookInput, publicWebhook, type WebhookRow } from "../lib/webhooks";
import { getBackup, listBackups, storeBackup } from "../lib/backup";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const err = (e: unknown) => (e instanceof Error ? e.message : "Invalid input");

// ---- draft meals: /api/meals/drafts ------------------------------------------

export const drafts = new Hono<AppEnv>();
drafts.use("*", requireKey);
drafts.use("*", async (c, next) => {
  // Drafts belong to the client side (owner or agent); the dietitian never sees them.
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  await next();
});

/** POST /api/meals/drafts (multipart, same fields as POST /api/meals, plus `question`). */
drafts.post("/", async (c) => {
  const form = await c.req.formData();
  let meal: MealInput;
  try {
    meal = mealInputFromForm(form, { requireTime: false });
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  const id = crypto.randomUUID();
  const photos = await uploadPhotos(c.env, form, `drafts/${id}`);
  const q = form.get("question");
  await insertDraft(c.env, id, meal, photos, typeof q === "string" && q.trim() ? q.trim().slice(0, 300) : null, actorOf(c));
  return c.json(toDraft((await getDraft(c.env, id))!), 201);
});

drafts.get("/", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM meal_drafts WHERE expires_at > ? ORDER BY created_at DESC")
    .bind(new Date().toISOString())
    .all<DraftRow>();
  return c.json({ drafts: (results ?? []).map(toDraft) });
});

drafts.get("/:id", async (c) => {
  const row = await getDraft(c.env, c.req.param("id"));
  return row ? c.json(toDraft(row)) : c.json({ error: "Not found (or expired)" }, 404);
});

drafts.get("/:id/photos/:photoId", async (c) => {
  const row = await getDraft(c.env, c.req.param("id"));
  const photo = row ? toDraft(row).photos.find((p) => p.id === c.req.param("photoId")) : null;
  const obj = photo ? await c.env.PHOTOS.get(photo.r2_key) : null;
  if (!obj) return c.json({ error: "Not found" }, 404);
  return new Response(obj.body, { headers: { "Content-Type": obj.httpMetadata?.contentType ?? "image/jpeg", "Cache-Control": "private, max-age=3600" } });
});

/** PATCH /api/meals/drafts/:id — JSON edits (any meal field, `question`). */
drafts.patch("/:id", async (c) => {
  const row = await getDraft(c.env, c.req.param("id"));
  if (!row) return c.json({ error: "Not found (or expired)" }, 404);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let meal: MealInput;
  try {
    meal = patchMealInput(JSON.parse(row.payload) as MealInput, body);
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  const question = body.question !== undefined ? (typeof body.question === "string" && body.question.trim() ? body.question.trim().slice(0, 300) : null) : row.question;
  await c.env.DB.prepare("UPDATE meal_drafts SET payload = ?, question = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(meal), question, new Date().toISOString(), row.id)
    .run();
  return c.json(toDraft((await getDraft(c.env, row.id))!));
});

/**
 * POST /api/meals/drafts/:id/confirm — optional JSON edits (e.g. the answer
 * to the draft's question: { "portion_pct": 75 }), then the draft becomes a
 * real meal (meal.created) and its analysis starts.
 */
drafts.post("/:id/confirm", async (c) => {
  const row = await getDraft(c.env, c.req.param("id"));
  if (!row) return c.json({ error: "Not found (or expired)" }, 404);
  const body = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  let meal: MealInput;
  let id: string;
  try {
    meal = patchMealInput(JSON.parse(row.payload) as MealInput, body);
    ({ id } = await insertMeal(c.env, meal, actorOf(c)));
  } catch (e) {
    if (e instanceof InputError) return c.json({ error: e.message }, 400);
    throw e;
  }
  const photos = toDraft(row).photos.map(({ id: pid, r2_key, photo_taken_at }) => ({ id: pid, r2_key, photo_taken_at }));
  await attachPhotos(c.env, id, photos);
  await deleteDraft(c.env, row, true);
  await emitEvent(c.env, "meal.created", {
    actor: actorOf(c),
    meal_id: id,
    data: { meal_type: meal.meal_type, eaten_at: meal.eaten_at, photos: photos.length, from_draft: row.id },
  });
  c.executionCtx.waitUntil(analyzeMealById(c.env, id).catch(() => undefined));
  return c.json(await getMeal(c.env.DB, id), 201);
});

/** DELETE /api/meals/drafts/:id — discard (allowed for the agent: it's its own draft). */
drafts.delete("/:id", async (c) => {
  const row = await getDraft(c.env, c.req.param("id"));
  if (!row) return c.json({ error: "Not found (or expired)" }, 404);
  await deleteDraft(c.env, row, false);
  return c.json({ ok: true });
});

// ---- menu advice: /api/meals/menu-advice -------------------------------------

export const menu = new Hono<AppEnv>();
menu.use("*", requireKey);
/** POST (multipart): `photos` (1-3 menu photos), optional `notes`, `meal_type`, `tz`. Nothing is logged. */
menu.post("/", async (c) => {
  const form = await c.req.formData();
  const images = [];
  for (const f of form.getAll("photos").slice(0, 3)) {
    if (typeof f === "string") continue;
    const file = f as File;
    images.push({ bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type || "image/jpeg" });
  }
  if (!images.length) return c.json({ error: "Send 1-3 menu photos as `photos`" }, 400);
  const tz = await viewerTimeZone(c.env, c.req);
  const notes = form.get("notes");
  const mt = form.get("meal_type");
  try {
    return c.json(await menuAdvice(c.env, images, tz, typeof notes === "string" && notes.trim() ? notes.trim().slice(0, 300) : null, typeof mt === "string" && mt ? mt : null));
  } catch (e) {
    return c.json({ error: err(e) }, 422);
  }
});

// ---- foods: portion library + barcodes: /api/foods ---------------------------

export const foods = new Hono<AppEnv>();
foods.use("*", requireKey);

foods.get("/portions", async (c) => {
  const status = c.req.query("status");
  return c.json({ portions: await listPortions(c.env.DB, status === "approved" || status === "suggested" ? status : undefined) });
});

/** POST /api/foods/portions — dietitian: approved; owner/agent: a suggestion she approves. */
foods.post("/portions", async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let p: Partial<FoodPortion>;
  try {
    p = parsePortion(body, false);
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  const actor = actorOf(c);
  const approved = actor === "dietitian";
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const mealId = typeof body.source_meal_id === "string" ? body.source_meal_id : null;
  await c.env.DB.prepare(
    `INSERT INTO food_portions (id, name, aliases, grams, kcal, protein_g, carb_g, fat_g, fiber_g, notes, status, source_meal_id,
       created_by, approved_by, approved_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, p.name, JSON.stringify(p.aliases ?? []), p.grams, p.kcal ?? null, p.protein_g ?? null, p.carb_g ?? null, p.fat_g ?? null, p.fiber_g ?? null,
      p.notes ?? null, approved ? "approved" : "suggested", mealId, actor, approved ? actor : null, approved ? now : null, now, now)
    .run();
  const saved = (await getPortion(c.env.DB, id))!;
  await emitEvent(c.env, "food_portion.changed", { actor, ref_id: id, data: { action: "created", name: saved.name, grams: saved.grams, status: saved.status } });
  if (!approved) {
    c.executionCtx.waitUntil(notifyRole(c.env, "dietitian", { title: "Portion suggested", body: `${saved.name}: ${saved.grams} g. Approve it under Goals → Portions.`, url: "/review?tab=goals" }));
  }
  return c.json(saved, 201);
});

/** PATCH /api/foods/portions/:id — edit; { "status": "approved" } approves (dietitian or owner). */
foods.patch("/portions/:id", async (c) => {
  const actor = actorOf(c);
  if (actor === "agent") return c.json({ error: "Forbidden for the agent key: suggest a new portion instead.", code: "agent_forbidden" }, 403);
  const existing = await getPortion(c.env.DB, c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let p: Partial<FoodPortion>;
  try {
    p = parsePortion(body, true);
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  const now = new Date().toISOString();
  const sets: string[] = [];
  const binds: unknown[] = [];
  for (const [k, v] of Object.entries(p)) {
    sets.push(`${k} = ?`);
    binds.push(k === "aliases" ? JSON.stringify(v) : v);
  }
  if (body.status === "approved" && existing.status !== "approved") {
    sets.push("status = 'approved'", "approved_by = ?", "approved_at = ?");
    binds.push(actor, now);
  } else if (body.status === "suggested") {
    sets.push("status = 'suggested'", "approved_by = NULL", "approved_at = NULL");
  }
  sets.push("updated_at = ?");
  binds.push(now);
  await c.env.DB.prepare(`UPDATE food_portions SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, existing.id).run();
  const saved = (await getPortion(c.env.DB, existing.id))!;
  await emitEvent(c.env, "food_portion.changed", { actor, ref_id: saved.id, data: { action: "updated", name: saved.name, grams: saved.grams, status: saved.status } });
  return c.json(saved);
});

foods.delete("/portions/:id", async (c) => {
  if (actorOf(c) === "agent") return c.json({ error: "Forbidden" }, 403);
  const existing = await getPortion(c.env.DB, c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  await c.env.DB.prepare("DELETE FROM food_portions WHERE id = ?").bind(existing.id).run();
  await emitEvent(c.env, "food_portion.changed", { actor: actorOf(c), ref_id: existing.id, data: { action: "deleted", name: existing.name } });
  return c.json({ ok: true });
});

/** GET /api/foods/barcode/:code?refresh=1 — label nutrition (Open Food Facts, cached). */
foods.get("/barcode/:code", async (c) => {
  const code = c.req.param("code");
  if (!validBarcode(code)) return c.json({ error: "A barcode is 6-14 digits" }, 400);
  const product = await lookupProduct(c.env, code, c.req.query("refresh") === "1");
  if (!product) return c.json({ error: "Not found in Open Food Facts. Add the label with PUT /api/foods/barcode/:code.", code: "not_found" }, 404);
  return c.json(product);
});

/** PUT /api/foods/barcode/:code — label values typed in: { name, brand?, serving_g?, per_100g: { kcal, protein_g, … } }. */
foods.put("/barcode/:code", async (c) => {
  const code = c.req.param("code");
  if (!validBarcode(code)) return c.json({ error: "A barcode is 6-14 digits" }, 400);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  try {
    return c.json(await saveManualProduct(c.env.DB, code, body, actorOf(c)));
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
});

foods.get("/products", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT barcode FROM food_products ORDER BY fetched_at DESC LIMIT 200").all<{ barcode: string }>();
  const out = [];
  for (const r of results ?? []) out.push(await getProduct(c.env.DB, r.barcode));
  return c.json({ products: out.filter(Boolean) });
});

// ---- medications: /api/medications ------------------------------------------

export const medications = new Hono<AppEnv>();
medications.use("*", requireKey);
medications.get("/", async (c) => c.json({ medications: await listMedications(c.env.DB) }));

medications.post("/", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "The owner (or their agent) logs medications" }, 403);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let m;
  try {
    m = parseMedication(body, false);
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  if (m.ended_on && m.ended_on < m.started_on!) return c.json({ error: "ended_on is before started_on" }, 400);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO medications (id, name, kind, dose, schedule, started_on, ended_on, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, m.name, m.kind ?? "medication", m.dose ?? null, m.schedule ?? null, m.started_on, m.ended_on ?? null, m.notes ?? null, actorOf(c), now, now)
    .run();
  const saved = await c.env.DB.prepare("SELECT * FROM medications WHERE id = ?").bind(id).first();
  await emitEvent(c.env, "medication.changed", { actor: actorOf(c), ref_id: id, data: { action: "created", name: m.name, started_on: m.started_on, ended_on: m.ended_on ?? null } });
  c.executionCtx.waitUntil(notifyRole(c.env, "dietitian", { title: "Medication log updated", body: `${m.name}${m.dose ? ` ${m.dose}` : ""} from ${m.started_on}`, url: "/progress" }));
  return c.json(saved, 201);
});

medications.patch("/:id", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT * FROM medications WHERE id = ?").bind(id).first<{ started_on: string; ended_on: string | null; name: string }>();
  if (!existing) return c.json({ error: "Not found" }, 404);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let m;
  try {
    m = parseMedication(body, true);
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  const start = m.started_on ?? existing.started_on;
  const end = m.ended_on !== undefined ? m.ended_on : existing.ended_on;
  if (end && end < start) return c.json({ error: "ended_on is before started_on" }, 400);
  const keys = Object.keys(m);
  if (keys.length) {
    await c.env.DB.prepare(`UPDATE medications SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`)
      .bind(...keys.map((k) => (m as Record<string, unknown>)[k] ?? null), new Date().toISOString(), id)
      .run();
  }
  const saved = await c.env.DB.prepare("SELECT * FROM medications WHERE id = ?").bind(id).first();
  await emitEvent(c.env, "medication.changed", { actor: actorOf(c), ref_id: id, data: { action: "updated", name: existing.name, fields: keys } });
  return c.json(saved);
});

medications.delete("/:id", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT name FROM medications WHERE id = ?").bind(id).first<{ name: string }>();
  if (!existing) return c.json({ error: "Not found" }, 404);
  await c.env.DB.prepare("DELETE FROM medications WHERE id = ?").bind(id).run();
  await emitEvent(c.env, "medication.changed", { actor: actorOf(c), ref_id: id, data: { action: "deleted", name: existing.name } });
  return c.json({ ok: true });
});

// ---- habits (streak goals): /api/habits --------------------------------------

export const habits = new Hono<AppEnv>();
habits.use("*", requireKey);

/** GET /api/habits?days=28 — settings plus each enabled habit's last-N-days record and streak. */
habits.get("/", async (c) => {
  const n = Math.min(56, Math.max(7, Number(c.req.query("days") ?? 28) || 28));
  const tz = await viewerTimeZone(c.env, c.req);
  const today = localDate(new Date(), tz);
  const config = await loadHabits(c.env.DB);
  const goals = await loadGoals(c.env.DB);
  const weeks = Math.ceil(n / 7);
  const starts = Array.from({ length: weeks }, (_, i) => addDays(today, -7 * (weeks - i)));
  const cores = await Promise.all(starts.map((s) => computeWeek(c.env, s, tz, goals, { comments: false })));
  const all = cores.flatMap((w) => w.days);
  const seen = new Set<string>();
  const days = all.filter((d) => (seen.has(d.date) ? false : (seen.add(d.date), true))).slice(-n - 1);
  const last7 = days.slice(-8);
  return c.json({
    ...config,
    definitions: HABIT_DEFS.map((d) => ({ key: d.key, description: d.description, defaults: d.defaults })),
    last_7_days: reviewHabits(config.habits, last7, days.slice(0, -8)),
    history: days.filter((d) => !d.is_future).map((d) => d.date),
  });
});

/** PUT /api/habits { habits: [{ key, enabled, target_days, grams?, time?, ml? }], reason? } (dietitian or owner). */
habits.put("/", async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let parsed;
  try {
    parsed = parseHabits(body);
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  const role = c.get("role");
  const current = await loadHabits(c.env.DB);
  const merged = current.habits.map((h) => parsed.find((p) => p.key === h.key) ?? h);
  await saveHabits(c.env.DB, merged, role);
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 500) : null;
  const enabled = merged.filter((h) => h.enabled).map((h) => HABIT_DEFS.find((d) => d.key === h.key)!.label(h) + ` (${h.target_days}/7)`);
  await emitEvent(c.env, "habits.changed", { actor: actorOf(c), data: { enabled, reason } });
  const to = otherRole(role);
  if (to) c.executionCtx.waitUntil(notifyRole(c.env, to, { title: "Habit goals updated", body: reason ?? enabled.join(", ") ?? "", url: "/review?tab=goals" }));
  return c.json(await loadHabits(c.env.DB));
});

// ---- nudge rules: /api/nudges ------------------------------------------------

export const nudges = new Hono<AppEnv>();
nudges.use("*", requireKey);
nudges.get("/", async (c) => c.json({ rules: (await loadNudges(c.env.DB)).map((r) => ({ ...r, label: nudgeLabel(r) })) }));
nudges.put("/", async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let parsed;
  try {
    parsed = parseNudges(body);
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  const current = await loadNudges(c.env.DB);
  const merged = current.map((r) => parsed.find((p) => p.kind === r.kind) ?? r);
  await saveNudges(c.env.DB, merged, c.get("role"));
  return c.json({ rules: merged.map((r) => ({ ...r, label: nudgeLabel(r) })) });
});

// ---- webhooks: /api/webhooks -------------------------------------------------

export const webhooks = new Hono<AppEnv>();
webhooks.use("*", requireKey);
webhooks.use("*", async (c, next) => {
  if (actorOf(c) === "agent") return c.json({ error: "Forbidden for the agent key: webhooks are set up by the owner or dietitian.", code: "agent_forbidden" }, 403);
  await next();
});
webhooks.get("/", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM webhooks ORDER BY created_at").all<WebhookRow>();
  return c.json({ webhooks: (results ?? []).map(publicWebhook) });
});
/** POST { url, events?: [...], description? } → the webhook plus its signing `secret` (shown once). */
webhooks.post("/", async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body?.url) return c.json({ error: "Body: { url, events?, description? }" }, 400);
  let input;
  try {
    input = parseWebhookInput(body);
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM webhooks").first<{ n: number }>();
  if ((count?.n ?? 0) >= 5) return c.json({ error: "At most 5 webhooks" }, 400);
  const latest = await c.env.DB.prepare("SELECT MAX(seq) AS seq FROM events").first<{ seq: number | null }>();
  const id = crypto.randomUUID();
  const secret = newSecret();
  await c.env.DB.prepare(
    "INSERT INTO webhooks (id, url, secret, events, description, active, last_seq, created_by, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)",
  )
    .bind(id, input.url, secret, input.events ? JSON.stringify(input.events) : null, input.description ?? null, latest?.seq ?? 0, c.get("role"), new Date().toISOString())
    .run();
  const row = (await c.env.DB.prepare("SELECT * FROM webhooks WHERE id = ?").bind(id).first<WebhookRow>())!;
  return c.json({ ...publicWebhook(row), secret }, 201);
});
webhooks.patch("/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM webhooks WHERE id = ?").bind(c.req.param("id")).first<WebhookRow>();
  if (!row) return c.json({ error: "Not found" }, 404);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  let input;
  try {
    input = parseWebhookInput(body);
  } catch (e) {
    return c.json({ error: err(e) }, 400);
  }
  await c.env.DB.prepare(
    "UPDATE webhooks SET url = ?, events = ?, description = ?, active = ?, failures = CASE WHEN ? = 1 AND active = 0 THEN 0 ELSE failures END WHERE id = ?",
  )
    .bind(
      input.url ?? row.url,
      input.events !== undefined ? (input.events ? JSON.stringify(input.events) : null) : row.events,
      input.description !== undefined ? input.description : row.description,
      input.active !== undefined ? (input.active ? 1 : 0) : row.active,
      input.active ? 1 : 0,
      row.id,
    )
    .run();
  return c.json(publicWebhook((await c.env.DB.prepare("SELECT * FROM webhooks WHERE id = ?").bind(row.id).first<WebhookRow>())!));
});
webhooks.delete("/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM webhooks WHERE id = ?").bind(c.req.param("id")).run();
  return res.meta.changes ? c.json({ ok: true }) : c.json({ error: "Not found" }, 404);
});
/** POST /api/webhooks/:id/test — sends a `webhook.test` event to this URL only, now. */
webhooks.post("/:id/test", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM webhooks WHERE id = ?").bind(c.req.param("id")).first<WebhookRow>();
  if (!row) return c.json({ error: "Not found" }, 404);
  const r = await deliver(row, { seq: 0, type: "webhook.test", at: new Date().toISOString(), actor: c.get("role"), meal_id: null, ref_id: row.id, data: { hello: "This is a test delivery." } });
  return c.json({ ok: !r.error, status: r.status, error: r.error });
});

// ---- backups: /api/backups ---------------------------------------------------

export const backups = new Hono<AppEnv>();
backups.use("*", requireKey);
backups.use("*", async (c, next) => {
  if (c.get("role") !== "owner") return c.json({ error: "Backups are for the owner" }, 403);
  await next();
});
backups.get("/", async (c) => c.json({ backups: await listBackups(c.env) }));
/** POST /api/backups — make one now (today's file is replaced). */
backups.post("/", async (c) => c.json(await storeBackup(c.env, localDate(new Date(), await viewerTimeZone(c.env, c.req))), 201));
backups.get("/:name", async (c) => {
  const obj = await getBackup(c.env, c.req.param("name"));
  if (!obj) return c.json({ error: "Not found" }, 404);
  return new Response(obj.body, {
    headers: { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="what-i-eat-${c.req.param("name")}"` },
  });
});
