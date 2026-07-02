export type UnitSystem = "us" | "metric";

const STORAGE_KEY = "what-i-eat-unit-system";
const LB_PER_KG = 2.2046226218;

export function getUnitSystem(): UnitSystem {
  const value = localStorage.getItem(STORAGE_KEY);
  return value === "metric" ? "metric" : "us";
}

export function setUnitSystem(system: UnitSystem) {
  localStorage.setItem(STORAGE_KEY, system);
  window.dispatchEvent(new CustomEvent("unit-system-change", { detail: system }));
}

export function useUnitSystemLabel(system: UnitSystem): string {
  return system === "us" ? "US (lb)" : "Metric (kg)";
}

export function massUnitLabel(system: UnitSystem): string {
  return system === "us" ? "lb" : "kg";
}

export function kgToLb(kg: number): number {
  return kg * LB_PER_KG;
}

export function lbToKg(lb: number): number {
  return lb / LB_PER_KG;
}

export function kgToDisplayMass(kg: number | null, system: UnitSystem): string {
  if (kg == null) return "";
  const value = system === "us" ? kgToLb(kg) : kg;
  return String(Math.round(value * 10) / 10);
}

export function displayMassToKg(value: string, system: UnitSystem): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return system === "us" ? lbToKg(num) : num;
}

export function formatMass(
  kg: number | null | undefined,
  system: UnitSystem,
  digits = 1,
): string {
  if (kg == null) return "—";
  if (system === "us") return `${kgToLb(kg).toFixed(digits)} lb`;
  return `${kg.toFixed(digits)} kg`;
}

export function formatMassAlternate(
  kg: number | null | undefined,
  system: UnitSystem,
  digits = 1,
): string | null {
  if (kg == null) return null;
  if (system === "us") return `≈ ${kg.toFixed(digits)} kg`;
  return `≈ ${kgToLb(kg).toFixed(digits)} lb`;
}
