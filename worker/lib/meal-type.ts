export const MAX_MEAL_TYPE_LENGTH = 50;

export function parseMealType(value: string | File | null | undefined): string {
  if (typeof value !== "string") {
    return "Other";
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return "Other";
  }
  if (trimmed.length > MAX_MEAL_TYPE_LENGTH) {
    throw new Error(`meal_type must be at most ${MAX_MEAL_TYPE_LENGTH} characters`);
  }
  return trimmed;
}

export function parseMealTypeFromJson(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("meal_type cannot be empty");
  }
  if (trimmed.length > MAX_MEAL_TYPE_LENGTH) {
    throw new Error(`meal_type must be at most ${MAX_MEAL_TYPE_LENGTH} characters`);
  }
  return trimmed;
}
