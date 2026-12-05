import { format, parseISO } from "date-fns";
import type { Meal } from "@/lib/api";

export interface WeekPhoto {
  id: string;
  rotation: number;
}

export interface DayPhotos {
  /** yyyy-MM-dd */
  date: string;
  /** Full weekday + date, e.g. "Monday, Jul 1" */
  label: string;
  /** Single-letter weekday, e.g. "M" */
  dow: string;
  /** Short weekday, e.g. "Mon" */
  dowShort: string;
  /** Day of month, e.g. "1" */
  dayNum: string;
  isToday: boolean;
  photos: WeekPhoto[];
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * Builds a fixed 7-day (Mon-Sun) view of a week's meal photos. Empty days are
 * kept so the week structure stays consistent across templates. Photos within a
 * day are ordered by the meal's eaten_at, then by the photo's display_order.
 */
export function buildWeekPhotos(meals: Meal[], weekStart: Date, length = 7): DayPhotos[] {
  const byDay = new Map<string, WeekPhoto[]>();

  const sortedMeals = [...meals].sort(
    (a, b) => parseISO(a.eaten_at).getTime() - parseISO(b.eaten_at).getTime(),
  );

  for (const meal of sortedMeals) {
    const day = format(parseISO(meal.eaten_at), "yyyy-MM-dd");
    const list = byDay.get(day) ?? [];
    const orderedPhotos = [...meal.photos].sort(
      (a, b) => a.display_order - b.display_order,
    );
    for (const photo of orderedPhotos) {
      list.push({ id: photo.id, rotation: photo.rotation ?? 0 });
    }
    byDay.set(day, list);
  }

  const todayKey = format(new Date(), "yyyy-MM-dd");

  return Array.from({ length }, (_, i) => {
    const date = addDays(weekStart, i);
    const key = format(date, "yyyy-MM-dd");
    return {
      date: key,
      label: format(date, "EEEE, MMM d"),
      dow: format(date, "EEEEE"),
      dowShort: format(date, "EEE"),
      dayNum: format(date, "d"),
      isToday: key === todayKey,
      photos: byDay.get(key) ?? [],
    };
  });
}
