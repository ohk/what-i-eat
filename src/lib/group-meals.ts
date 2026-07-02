import { format, parseISO } from "date-fns";
import type { Meal } from "@/lib/api";
import { sectionLabel } from "@/lib/meal-types";

export interface MealSection {
  sectionKey: string;
  label: string;
  meals: Meal[];
}

export interface DayGroup {
  day: string;
  label: string;
  sections: MealSection[];
}

function snackWindowKey(
  eatenAt: string,
  tBreakfast: string | null,
  tLunch: string | null,
  tDinner: string | null,
): string {
  const t = eatenAt;

  if (tBreakfast && t < tBreakfast) {
    return "snack:early";
  }
  if (tLunch && t < tLunch) {
    return tBreakfast ? "snack:mid-morning" : "snack:early";
  }
  if (tDinner && t < tDinner) {
    return tLunch ? "snack:afternoon" : tBreakfast ? "snack:mid-morning" : "snack:early";
  }
  return "snack:evening";
}

function sectionKeyForMeal(
  meal: Meal,
  anchors: { breakfast: string | null; lunch: string | null; dinner: string | null },
): string {
  const type = meal.meal_type;

  if (type === "Breakfast" || type === "Lunch" || type === "Dinner") {
    return type;
  }

  if (type === "Snack") {
    return snackWindowKey(
      meal.eaten_at,
      anchors.breakfast,
      anchors.lunch,
      anchors.dinner,
    );
  }

  return type;
}

function findAnchors(dayMeals: Meal[]) {
  const sorted = [...dayMeals].sort(
    (a, b) => parseISO(a.eaten_at).getTime() - parseISO(b.eaten_at).getTime(),
  );

  let breakfast: string | null = null;
  let lunch: string | null = null;
  let dinner: string | null = null;

  for (const meal of sorted) {
    if (meal.meal_type === "Breakfast" && !breakfast) {
      breakfast = meal.eaten_at;
    }
    if (meal.meal_type === "Lunch" && !lunch) {
      lunch = meal.eaten_at;
    }
    if (meal.meal_type === "Dinner" && !dinner) {
      dinner = meal.eaten_at;
    }
  }

  return { breakfast, lunch, dinner };
}

function groupDay(day: string, dayMeals: Meal[]): DayGroup {
  const anchors = findAnchors(dayMeals);
  const sectionMap = new Map<string, Meal[]>();

  for (const meal of dayMeals) {
    const key = sectionKeyForMeal(meal, anchors);
    const list = sectionMap.get(key) ?? [];
    list.push(meal);
    sectionMap.set(key, list);
  }

  const sections: MealSection[] = [...sectionMap.entries()]
    .map(([sectionKey, meals]) => ({
      sectionKey,
      label: sectionLabel(sectionKey),
      meals: meals.sort(
        (a, b) =>
          parseISO(a.eaten_at).getTime() - parseISO(b.eaten_at).getTime(),
      ),
    }))
    .sort(
      (a, b) =>
        parseISO(a.meals[0].eaten_at).getTime() -
        parseISO(b.meals[0].eaten_at).getTime(),
    );

  return {
    day,
    label: format(parseISO(day), "EEEE, MMM d"),
    sections,
  };
}

export function groupMealsByDay(meals: Meal[]): DayGroup[] {
  const byDay = new Map<string, Meal[]>();

  for (const meal of meals) {
    const day = format(parseISO(meal.eaten_at), "yyyy-MM-dd");
    const list = byDay.get(day) ?? [];
    list.push(meal);
    byDay.set(day, list);
  }

  return [...byDay.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, dayMeals]) => groupDay(day, dayMeals));
}
