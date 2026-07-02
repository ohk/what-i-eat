export const CHART_COLORS = {
  primary: "var(--color-primary)",
  muted: "var(--color-muted-foreground)",
  grid: "var(--color-border)",
  veggie: "#10b981",
  protein: "#f43f5e",
  grain: "#f59e0b",
  other: "#94a3b8",
  carb: "#f59e0b",
  fat: "#8b5cf6",
} as const;

export const PIE_PALETTE = [
  "var(--color-primary)",
  "#10b981",
  "#f59e0b",
  "#f43f5e",
  "#8b5cf6",
  "#0ea5e9",
] as const;

export const AXIS_TICK = { fill: "var(--color-muted-foreground)", fontSize: 11 };

export const TOOLTIP_STYLE = {
  background: "var(--color-card)",
  border: "1px solid var(--color-border)",
  borderRadius: "0.75rem",
  fontSize: "0.8125rem",
  boxShadow: "0 4px 16px rgba(0,0,0,0.08)",
} as const;
