import { format, parseISO } from "date-fns";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { WaterTrendPoint } from "@/lib/api";
import { AXIS_TICK, TOOLTIP_STYLE } from "./theme";
import { ChartCard } from "./ChartCard";

const WATER_COLOR = "#0ea5e9";

export function WaterTrendChart({ trend }: { trend: WaterTrendPoint[] }) {
  const data = trend.map((p) => ({
    label: format(parseISO(`${p.date}T00:00:00`), "MMM d"),
    liters: Math.round((p.total_ml / 1000) * 10) / 10,
  }));

  return (
    <ChartCard
      height={220}
      empty={data.length === 0}
      emptyLabel="Log water to see your intake trend."
    >
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} />
        <YAxis
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={36}
          unit=" L"
        />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          formatter={(value) => [`${value} L`, "Water"]}
        />
        <Bar
          dataKey="liters"
          name="Water"
          fill={WATER_COLOR}
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ChartCard>
  );
}
