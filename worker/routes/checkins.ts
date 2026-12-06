import { Hono } from "hono";
import type { Env, Role } from "../types";
import { actorOf, getAccessKey, validateKey } from "../lib/auth";
import { emitEvent } from "../lib/events";
import { buildCheckinTrends } from "../lib/checkin-trends";
import { loadCheckins, parseCheckin, upsertCheckin } from "../lib/checkins";
import { addDays, isDateString, localDate } from "../lib/tz";
import { ownerTimeZone, parsePlaceInput, resolvePlace, viewerTimeZone } from "../lib/location";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const checkins = new Hono<AppEnv>();

checkins.use("*", async (c, next) => {
  const key = getAccessKey(c);
  const role = key ? await validateKey(c, key) : null;
  if (!role) return c.json({ error: "Unauthorized" }, 401);
  c.set("role", role);
  await next();
});

/** GET /api/checkins?from=YYYY-MM-DD&to=YYYY-MM-DD (default: last 30 days) */
checkins.get("/", async (c) => {
  const today = localDate(new Date(), await ownerTimeZone(c.env));
  const to = c.req.query("to");
  const end = isDateString(to) ? to : today;
  const from = c.req.query("from");
  const start = isDateString(from) ? from : addDays(end, -29);
  if (start > end) return c.json({ error: "from must be <= to" }, 400);
  return c.json([...(await loadCheckins(c.env.DB, start, end)).values()]);
});

/** GET /api/checkins/trends?days=28 — daily check-ins beside sleep, steps and intake, with patterns. */
checkins.get("/trends", async (c) => {
  const days = Math.min(90, Math.max(14, Number(c.req.query("days") ?? 28) || 28));
  const tz = await viewerTimeZone(c.env, c.req);
  return c.json(await buildCheckinTrends(c.env, tz, days));
});

/**
 * PUT /api/checkins/:date — owner only; partial upsert (only sent fields change).
 * { energy, mood, stress, hunger, cravings, digestion, sleep_quality: 1-5,
 *   alcohol_drinks, caffeine_mg, supplements: [], symptoms: [], note }
 */
checkins.put("/:date", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const date = c.req.param("date");
  if (!isDateString(date)) return c.json({ error: "date must be YYYY-MM-DD" }, 400);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return c.json({ error: "Body must be a JSON object" }, 400);
  let patch;
  let placeInput;
  try {
    patch = parseCheckin(body);
    placeInput = parsePlaceInput(body.tz, body.city);
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "Invalid check-in" }, 400);
  }
  if (!Object.keys(patch).length) return c.json({ error: "No known check-in fields in body" }, 400);
  // Record where the owner was: explicit tz/city, else their location now.
  const place = await resolvePlace(c.env, placeInput, new Date().toISOString());
  if (place) {
    patch.tz = place.tz;
    patch.city = place.city;
  }
  const saved = await upsertCheckin(c.env.DB, date, patch);
  await c.env.DB.prepare("UPDATE daily_checkins SET created_by = coalesce(created_by, ?) WHERE date = ?").bind(actorOf(c), date).run();
  await emitEvent(c.env, "checkin.saved", { actor: actorOf(c), ref_id: date, data: { date, fields: Object.keys(patch) } });
  return c.json(saved);
});

checkins.delete("/:date", async (c) => {
  if (c.get("role") !== "owner") return c.json({ error: "Forbidden" }, 403);
  const date = c.req.param("date");
  if (!isDateString(date)) return c.json({ error: "date must be YYYY-MM-DD" }, 400);
  const res = await c.env.DB.prepare("DELETE FROM daily_checkins WHERE date = ?").bind(date).run();
  return c.json({ deleted: res.meta.changes ?? 0 });
});

export default checkins;
