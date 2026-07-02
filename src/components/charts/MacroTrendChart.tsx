import { format, parseISO } from "date-fns";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MacroTrendPoint } from "@/lib/api";
import { AXIS_TICK, CHART_COLORS, TOOLTIP_STYLE } from "./theme";
import { ChartCard } from "./ChartCard";

export function MacroTrendChart({
  trend,
}: {
  trend: MacroTrendPoint[];
}) {
  const data = trend.map((p) => ({
    label: format(parseISO(`${p.date}T00:00:00`), "MMM d"),
    carb: p.carb,
    protein: p.protein,
    fat: p.fat,
  }));

  return (
    <ChartCard
      height={240}
      empty={data.length === 0}
      emptyLabel="Analyze meals to see macro trends."
    >
      <AreaChart data={data} stackOffset="expand" margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} />
        <YAxis
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={36}
          tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
        />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          formatter={(value, name) => [`${Math.round(Number(value))}%`, name]}
        />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        <Area
          type="monotone"
          dataKey="protein"
          name="Protein"
          stackId="macros"
          stroke={CHART_COLORS.protein}
          fill={CHART_COLORS.protein}
          fillOpacity={0.7}
        />
        <Area
          type="monotone"
          dataKey="carb"
          name="Carbs"
          stackId="macros"
          stroke={CHART_COLORS.carb}
          fill={CHART_COLORS.carb}
          fillOpacity={0.7}
        />
        <Area
          type="monotone"
          dataKey="fat"
          name="Fat"
          stackId="macros"
          stroke={CHART_COLORS.fat}
          fill={CHART_COLORS.fat}
          fillOpacity={0.7}
        />
      </AreaChart>
    </ChartCard>
  );
}
