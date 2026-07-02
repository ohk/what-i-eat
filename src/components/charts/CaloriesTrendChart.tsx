import { format, parseISO } from "date-fns";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { InBodySnapshot, KcalTrendPoint } from "@/lib/api";
import { kgToLb, massUnitLabel, type UnitSystem } from "@/lib/units";
import { AXIS_TICK, CHART_COLORS, TOOLTIP_STYLE } from "./theme";
import { ChartCard } from "./ChartCard";

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function CaloriesTrendChart({
  kcalTrend,
  history,
  unitSystem,
}: {
  kcalTrend: KcalTrendPoint[];
  history: InBodySnapshot[];
  unitSystem: UnitSystem;
}) {
  const unit = massUnitLabel(unitSystem);
  const toDisplay = (kg: number) => round1(unitSystem === "us" ? kgToLb(kg) : kg);

  const byDate = new Map<string, { kcal: number | null; weight: number | null }>();
  for (const p of kcalTrend) {
    byDate.set(p.date, { kcal: p.kcal, weight: null });
  }
  for (const s of history) {
    const date = s.measured_at.slice(0, 10);
    const entry = byDate.get(date) ?? { kcal: null, weight: null };
    entry.weight = toDisplay(s.weight_kg);
    byDate.set(date, entry);
  }

  const data = [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([date, v]) => ({
      label: format(parseISO(`${date}T00:00:00`), "MMM d"),
      kcal: v.kcal,
      weight: v.weight,
    }));

  return (
    <ChartCard
      height={240}
      empty={kcalTrend.length === 0}
      emptyLabel="Analyze meals to estimate daily calories."
    >
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} />
        <YAxis
          yAxisId="kcal"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={40}
        />
        <YAxis
          yAxisId="weight"
          orientation="right"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={40}
          unit={` ${unit}`}
          domain={["dataMin - 2", "dataMax + 2"]}
        />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          formatter={(value, name) => {
            if (value == null) return ["—", name];
            if (name === "Weight") return [`${value} ${unit}`, name];
            return [`${value} kcal`, name];
          }}
        />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        <Bar
          yAxisId="kcal"
          dataKey="kcal"
          name="Calories"
          fill={CHART_COLORS.carb}
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
        <Line
          yAxisId="weight"
          type="monotone"
          dataKey="weight"
          name="Weight"
          stroke={CHART_COLORS.primary}
          strokeWidth={2}
          dot={{ r: 2 }}
          connectNulls
        />
      </ComposedChart>
    </ChartCard>
  );
}
