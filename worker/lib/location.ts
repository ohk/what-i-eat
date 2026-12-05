import type { Env } from "../types";
import { isValidTimeZone } from "./tz";

/** A place a record was logged in: IANA zone plus a human city name. */
export interface Place {
  tz: string;
  city: string | null;
}

export interface LocationRow {
  id: string;
  started_at: string;
  tz: string;
  city: string | null;
  country: string | null;
  created_at: string;
}

/** "America/Los_Angeles" → "Los Angeles"; "UTC" → null. */
export function cityFromTz(tz: string): string | null {
  const last = tz.split("/").pop() ?? "";
  if (!last || !tz.includes("/")) return null;
  return last.replace(/_/g, " ");
}

function cleanCity(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().slice(0, 80);
  return v || null;
}

/**
 * Validates an optional `{ tz, city }` pair from a request. Throws on an
 * unknown zone so callers can answer 400.
 */
export function parsePlaceInput(tz: unknown, city: unknown): { tz?: string; city?: string | null } {
  const out: { tz?: string; city?: string | null } = {};
  if (tz !== undefined && tz !== null && tz !== "") {
    if (typeof tz !== "string" || !isValidTimeZone(tz)) {
      throw new Error("tz must be an IANA time zone, e.g. Asia/Tokyo");
    }
    out.tz = tz;
  }
  if (city !== undefined) out.city = cleanCity(city);
  return out;
}

/** The owner's location at an instant (newest row starting at or before it). */
export async function locationAt(db: D1Database, instant: string): Promise<LocationRow | null> {
  return (
    (await db
      .prepare("SELECT * FROM locations WHERE started_at <= ? ORDER BY started_at DESC LIMIT 1")
      .bind(instant)
      .first<LocationRow>()) ?? null
  );
}

/**
 * The place to store on a new record: an explicit tz wins (city from the
 * request, else derived from the zone); otherwise where the owner was at that
 * instant; otherwise the configured home zone.
 */
export async function resolvePlace(
  env: Env,
  input: { tz?: string; city?: string | null },
  instant: string,
): Promise<Place | null> {
  if (input.tz) {
    return { tz: input.tz, city: input.city ?? cityFromTz(input.tz) };
  }
  const loc = await locationAt(env.DB, instant);
  if (loc) return { tz: loc.tz, city: input.city ?? loc.city ?? cityFromTz(loc.tz) };
  if (isValidTimeZone(env.USER_TIMEZONE)) {
    return { tz: env.USER_TIMEZONE, city: input.city ?? cityFromTz(env.USER_TIMEZONE) };
  }
  return input.city ? { tz: "UTC", city: input.city } : null;
}

/** The owner's zone right now: current location, else the configured home zone. */
export async function ownerTimeZone(env: Env): Promise<string> {
  const loc = await locationAt(env.DB, new Date().toISOString());
  if (loc) return loc.tz;
  return isValidTimeZone(env.USER_TIMEZONE) ? env.USER_TIMEZONE : "UTC";
}

/**
 * The zone to present data in for this request: `?tz=` or the `X-Timezone`
 * header (the web app sends the viewer's browser zone), else the owner's
 * current zone. Agents that send neither get the owner's local view.
 */
export async function viewerTimeZone(
  env: Env,
  req: { query: (k: string) => string | undefined; header: (k: string) => string | undefined },
): Promise<string> {
  const hint = req.query("tz") ?? req.header("X-Timezone");
  if (isValidTimeZone(hint)) return hint;
  return ownerTimeZone(env);
}
