import { formatMass, type UnitSystem } from "@/lib/units";

export function formatKg(value: number | null | undefined, digits = 1): string {
  if (value == null) return "—";
  return `${value.toFixed(digits)} kg`;
}

export function formatPercent(
  value: number | null | undefined,
  digits = 1,
): string {
  if (value == null) return "—";
  return `${value.toFixed(digits)}%`;
}

export function resolveBodyFatPercent(
  percent: number | null | undefined,
  fatMassKg: number | null | undefined,
  weightKg: number | null | undefined,
): number | null {
  if (percent != null) return percent;
  if (fatMassKg != null && weightKg != null && weightKg > 0) {
    return (fatMassKg / weightKg) * 100;
  }
  return null;
}

export function formatDelta(
  value: number | null | undefined,
  unit: "kg" | "lb" | "percent" | "score",
  invertGood = false,
): { text: string; tone: "good" | "bad" | "neutral" } {
  if (value == null || value === 0) {
    return { text: "—", tone: "neutral" };
  }

  const sign = value > 0 ? "+" : "";
  const text =
    unit === "percent"
      ? `${sign}${value.toFixed(1)}%`
      : unit === "score"
        ? `${sign}${Math.round(value)}`
        : `${sign}${value.toFixed(1)} ${unit}`;

  const positiveIsGood = invertGood ? value < 0 : value > 0;
  const negativeIsBad = invertGood ? value > 0 : value < 0;

  return {
    text,
    tone: positiveIsGood ? "good" : negativeIsBad ? "bad" : "neutral",
  };
}

export function formatMassDelta(
  kgDelta: number | null | undefined,
  system: UnitSystem,
  invertGood = false,
) {
  if (kgDelta == null) return formatDelta(null, "kg", invertGood);
  const unit = system === "us" ? "lb" : "kg";
  const value = system === "us" ? kgDelta * 2.2046226218 : kgDelta;
  return formatDelta(value, unit, invertGood);
}

export function formatWeightForSystem(
  kg: number | null | undefined,
  system: UnitSystem,
  digits = 1,
) {
  return formatMass(kg, system, digits);
}
