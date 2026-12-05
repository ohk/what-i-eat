/**
 * Timezone helpers. Meals are stored as UTC instants, but "a day" for
 * reporting means the owner's local calendar day, so all day bucketing goes
 * through `localDate` with the resolved IANA timezone.
 */

export function isValidTimeZone(tz: string | undefined | null): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Owner timezone from env, else the caller's `tz` hint, else UTC. */
export function resolveTimeZone(
  envTz: string | undefined,
  hint: string | undefined,
): string {
  if (isValidTimeZone(envTz)) return envTz;
  if (isValidTimeZone(hint)) return hint;
  return "UTC";
}

const partsCache = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = partsCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    partsCache.set(tz, f);
  }
  return f;
}

/** Local `{ date: "YYYY-MM-DD", time: "HH:mm", minutes }` for an instant. */
export function localParts(
  instant: string | Date,
  tz: string,
): { date: string; time: string; minutes: number } {
  const d = typeof instant === "string" ? new Date(instant) : instant;
  const parts = Object.fromEntries(
    formatter(tz)
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${String(hour).padStart(2, "0")}:${parts.minute}`,
    minutes: hour * 60 + minute,
  };
}

export function localDate(instant: string | Date, tz: string): string {
  return localParts(instant, tz).date;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateString(value: unknown): value is string {
  return typeof value === "string" && DATE_RE.test(value);
}

/** Pure calendar arithmetic on YYYY-MM-DD strings. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Monday of the calendar week containing `date` (YYYY-MM-DD). */
export function mondayOf(date: string): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  const diff = (d.getUTCDay() + 6) % 7;
  return addDays(date, -diff);
}

/**
 * Parses timestamps from phone exporters into an ISO UTC string. Accepts ISO
 * 8601 and the "2026-12-05 08:00:00 +0300" shape used by Health Auto Export.
 */
export function parseInstant(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  const spaced = raw.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*([+-])(\d{2}):?(\d{2})$/,
  );
  const candidate = spaced
    ? `${spaced[1]}T${spaced[2]}${spaced[3]}${spaced[4]}:${spaced[5]}`
    : raw;
  const d = new Date(candidate);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
