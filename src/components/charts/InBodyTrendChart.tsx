import { format, parseISO } from "date-fns";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { InBodySnapshot } from "@/lib/api";
import { resolveBodyFatPercent } from "@/lib/format-metrics";
import { kgToLb, massUnitLabel, type UnitSystem } from "@/lib/units";
import { AXIS_TICK, CHART_COLORS, TOOLTIP_STYLE } from "./theme";
import { ChartCard } from "./ChartCard";

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function InBodyTrendChart({
  history,
  unitSystem,
}: {
  history: InBodySnapshot[];
  unitSystem: UnitSystem;
}) {
  const unit = massUnitLabel(unitSystem);
  const toDisplay = (kg: number | null | undefined) =>
    kg == null ? null : round1(unitSystem === "us" ? kgToLb(kg) : kg);

  const data = history.map((s) => ({
    label: format(parseISO(s.measured_at), "MMM d"),
    weight: toDisplay(s.weight_kg),
    muscle: toDisplay(s.skeletal_muscle_mass_kg),
    fat: (() => {
      const pct = resolveBodyFatPercent(
        s.body_fat_percent,
        s.body_fat_mass_kg,
        s.weight_kg,
      );
      return pct == null ? null : round1(pct);
    })(),
  }));

  return (
    <ChartCard height={240} empty={data.length < 2}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} />
        <YAxis
          yAxisId="mass"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={36}
        />
        <YAxis
          yAxisId="pct"
          orientation="right"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={32}
          unit="%"
        />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          formatter={(value, name) => {
            if (value == null) return ["—", name];
            return name === "Body fat"
              ? [`${value}%`, name]
              : [`${value} ${unit}`, name];
          }}
        />
        <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
        <Line
          yAxisId="mass"
          type="monotone"
          dataKey="weight"
          name="Weight"
          stroke={CHART_COLORS.primary}
          strokeWidth={2}
          dot={{ r: 2 }}
          connectNulls
        />
        <Line
          yAxisId="mass"
          type="monotone"
          dataKey="muscle"
          name="Muscle"
          stroke={CHART_COLORS.veggie}
          strokeWidth={2}
          dot={{ r: 2 }}
          connectNulls
        />
        <Line
          yAxisId="pct"
          type="monotone"
          dataKey="fat"
          name="Body fat"
          stroke={CHART_COLORS.protein}
          strokeWidth={2}
          dot={{ r: 2 }}
          connectNulls
        />
      </LineChart>
    </ChartCard>
  );
}
