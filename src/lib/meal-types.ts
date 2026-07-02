export const PRESET_MEAL_TYPES = [
  "Breakfast",
  "Snack",
  "Lunch",
  "Dinner",
  "Dessert",
  "Drink",
  "Other",
] as const;

export type PresetMealType = (typeof PRESET_MEAL_TYPES)[number];

export const ANCHOR_MEAL_TYPES = ["Breakfast", "Lunch", "Dinner"] as const;

export function isPresetMealType(value: string): value is PresetMealType {
  return (PRESET_MEAL_TYPES as readonly string[]).includes(value);
}

export function sectionLabel(sectionKey: string): string {
  if (sectionKey.startsWith("snack:")) {
    return "Snack";
  }
  return sectionKey;
}

export const MAX_MEAL_TYPE_LENGTH = 50;

export function normalizeMealType(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("Meal type is required");
  }
  if (trimmed.length > MAX_MEAL_TYPE_LENGTH) {
    throw new Error(`Meal type must be at most ${MAX_MEAL_TYPE_LENGTH} characters`);
  }
  return trimmed;
}
