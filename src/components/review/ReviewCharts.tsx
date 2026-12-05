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
import { ChartCard } from "@/components/charts/ChartCard";
import {
  AXIS_TICK,
  CHART_COLORS,
  TOOLTIP_STYLE,
} from "@/components/charts/theme";
import type { WeekDayReview } from "@/lib/api";

const GAP_STROKE = "var(--color-card)";

function dayLabel(date: string): string {
  return format(parseISO(`${date}T00:00:00`), "EEE");
}

/**
 * Daily energy intake stacked by macro kcal. Optionally overlays energy burned
 * from the phone (active + resting) on the same kcal axis.
 */
export function EnergyChart({
  days,
  showBurned = false,
}: {
  days: WeekDayReview[];
  showBurned?: boolean;
}) {
  const data = days
    .filter((d) => !d.is_future)
    .map((d) => ({
      label: dayLabel(d.date),
      protein: d.analyzed_meals ? d.totals.protein_g * 4 : null,
      carb: d.analyzed_meals ? d.totals.carb_g * 4 : null,
      fat: d.analyzed_meals ? d.totals.fat_g * 9 : null,
      intake: d.analyzed_meals ? d.totals.kcal : null,
      burned: d.energy_out_kcal,
    }));
  const hasBurned = showBurned && data.some((d) => d.burned != null);
  const hasIntake = data.some((d) => d.intake != null);

  return (
    <ChartCard
      height={260}
      empty={!hasIntake && !hasBurned}
      emptyLabel="No analyzed meals or energy data in these 7 days."
    >
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          cursor={{ fill: "var(--color-muted)", opacity: 0.5 }}
          formatter={(value, name) => [
            `${Math.round(Number(value)).toLocaleString()} kcal`,
            String(name),
          ]}
        />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="protein" name="Protein" stackId="in" fill={CHART_COLORS.protein} stroke={GAP_STROKE} strokeWidth={1} maxBarSize={36} isAnimationActive={false} />
        <Bar dataKey="carb" name="Carbs" stackId="in" fill={CHART_COLORS.carb} stroke={GAP_STROKE} strokeWidth={1} maxBarSize={36} isAnimationActive={false} />
        <Bar dataKey="fat" name="Fat" stackId="in" fill={CHART_COLORS.fat} stroke={GAP_STROKE} strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        {hasBurned && (
          <Line
            dataKey="burned"
            name="Burned (active + resting)"
            stroke="var(--color-foreground)"
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={{ r: 4, strokeWidth: 2, fill: "var(--color-card)", strokeDasharray: "0" }}
            connectNulls
            isAnimationActive={false}
          />
        )}
      </ComposedChart>
    </ChartCard>
  );
}
