import { format, parseISO } from "date-fns";
import type { GoalKey } from "@/lib/api";

export function dayDate(date: string): Date {
  return parseISO(`${date}T00:00:00`);
}

export function weekday(date: string, pattern = "EEE"): string {
  return format(dayDate(date), pattern);
}

export function hhmm(minutes: number): string {
  const m = Math.round(minutes);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function minutesOf(time: string | null): number | null {
  if (!time) return null;
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

type GoalLike = { key: GoalKey; format: "number" | "time"; unit: string };

/** Value formatted with its unit, e.g. "112 g", "2.4 L", "20:15", "8,420". */
export function fmtGoalValue(goal: GoalLike, value: number | null | undefined, avg = false): string {
  if (value == null) return "—";
  if (goal.format === "time") return hhmm(value);
  switch (goal.key) {
    case "water_ml":
      return `${(value / 1000).toFixed(1)} L`;
    case "steps":
      return Math.round(value).toLocaleString();
    case "sleep_h":
      return `${value.toFixed(1)} h`;
    case "kcal_max":
      return `${Math.round(value).toLocaleString()} kcal`;
    case "veg_meals":
    case "meals_logged":
      return avg ? value.toFixed(1) : String(Math.round(value));
    case "workouts_week":
      return String(Math.round(value));
    case "alcohol_week":
      return `${value} drinks`;
    default:
      return `${Math.round(value)} ${goal.unit}`;
  }
}

/** "≥ 110 g", "by 20:00", "≤ 2,000 kcal". */
export function fmtGoalTarget(goal: GoalLike & { direction: "min" | "max"; target: number }): string {
  if (goal.format === "time") return `by ${hhmm(goal.target)}`;
  const v =
    goal.key === "water_ml"
      ? `${(goal.target / 1000).toFixed(1)} L`
      : goal.key === "steps"
        ? goal.target.toLocaleString()
        : goal.key === "veg_meals" || goal.key === "meals_logged" || goal.key === "workouts_week"
          ? `${goal.target}`
          : `${goal.target.toLocaleString()} ${goal.unit}`;
  return `${goal.direction === "min" ? "≥" : "≤"} ${v}`;
}

export function signed(n: number, digits = 0): string {
  const v = Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: digits });
  return `${n > 0 ? "+" : n < 0 ? "−" : "±"}${v}`;
}

export const LOCATION_LABEL: Record<string, string> = {
  home: "Home",
  work: "Work",
  restaurant: "Restaurant",
  takeout: "Takeout",
  on_the_go: "On the go",
  social: "Social",
  other: "Other",
};

/**
 * "12:30 in Tokyo" when a meal was logged in another zone than the one the
 * review is shown in (times in the review are converted to the viewer's zone).
 */
export function awayLabel(
  meal: { tz: string | null; city: string | null; local_time: string },
  viewerTz: string,
): string | null {
  if (!meal.tz || meal.tz === viewerTz) return null;
  const place = meal.city ?? meal.tz.split("/").pop()?.replace(/_/g, " ") ?? meal.tz;
  return `${meal.local_time} in ${place}`;
}
