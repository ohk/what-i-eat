import { format, parseISO } from "date-fns";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { InsetSection } from "@/components/AppShell";
import { ChartCard } from "@/components/charts/ChartCard";
import { AXIS_TICK, CHART_COLORS, TOOLTIP_STYLE } from "@/components/charts/theme";
import { useUnitSystem } from "@/components/UnitToggle";
import { GlassTabs } from "@/components/liquid-glass";
import { Skeleton } from "@/components/ui/skeleton";
import { getTrends, type Goal, type GoalKey, type TrendWeek } from "@/lib/api";
import { kgToLb } from "@/lib/units";
import { hhmm, minutesOf } from "./format";

type Row = TrendWeek & { label: string; partial: boolean; last_meal_min: number | null };

function TrendChart({
  data,
  value,
  unit,
  color,
  kind = "bar",
  goal,
  digits = 0,
  fmt,
  domain,
  ticks,
}: {
  data: Row[];
  value: (r: Row) => number | null;
  unit: string;
  color: string;
  kind?: "bar" | "line";
  goal?: number | null;
  digits?: number;
  fmt?: (n: number) => string;
  domain?: [number | "auto" | "dataMin", number | "auto" | "dataMax"];
  ticks?: number[];
}) {
  const rows = data.map((r) => ({ label: r.label, partial: r.partial, v: value(r) }));
  const empty = rows.every((r) => r.v == null);
  const format1 = fmt ?? ((n: number) => n.toLocaleString(undefined, { maximumFractionDigits: digits }));
  const tick = (n: number) => (fmt ? fmt(n) : n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n * 10) / 10));
  const common = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
      <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} />
      <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} tickFormatter={tick} domain={domain ?? [0, "auto"]} ticks={ticks} allowDataOverflow={!!ticks} />
      <Tooltip
        contentStyle={TOOLTIP_STYLE}
        cursor={{ fill: "var(--color-muted)", opacity: 0.5 }}
        formatter={(v, _n, item) => [
          `${format1(Number(v))}${unit ? ` ${unit}` : ""}${(item?.payload as { partial?: boolean })?.partial ? " (in progress)" : ""}`,
          "",
        ]}
        separator=""
      />
      {goal != null && (
        <ReferenceLine
          y={goal}
          stroke="var(--color-foreground)"
          strokeDasharray="4 4"
          ifOverflow="extendDomain"
          label={{ value: `goal ${format1(goal)}`, position: "insideTopRight", fill: "var(--color-muted-foreground)", fontSize: 10 }}
        />
      )}
    </>
  );
  return (
    <ChartCard height={180} empty={empty} emptyLabel="No data in this period.">
      {kind === "bar" ? (
        <BarChart data={rows} margin={{ top: 12, right: 8, left: -8, bottom: 0 }}>
          {common}
          <Bar dataKey="v" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false}>
            {rows.map((r, i) => (
              <Cell key={i} fill={color} fillOpacity={r.partial ? 0.45 : 1} />
            ))}
          </Bar>
        </BarChart>
      ) : (
        <LineChart data={rows} margin={{ top: 12, right: 8, left: -8, bottom: 0 }}>
          {common}
          <Line
            dataKey="v"
            stroke={color}
            strokeWidth={2}
            dot={{ r: 4, strokeWidth: 2, fill: "var(--color-card)" }}
            connectNulls
            isAnimationActive={false}
          />
        </LineChart>
      )}
    </ChartCard>
  );
}

/** `end`: the day the newest 7-day window is seen from (its start + 7). */
export function TrendsView({ end }: { end: string }) {
  const [data, setData] = useState<{ goals: Goal[]; weeks: TrendWeek[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weeks, setWeeks] = useState(8);
  const unitSystem = useUnitSystem();

  useEffect(() => {
    setError(null);
    getTrends(end, weeks).then(setData).catch((e) => setError(e.message));
  }, [end, weeks]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!data) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-48 rounded-xl" />
        ))}
      </div>
    );
  }

  const goal = (k: GoalKey) => data.goals.find((g) => g.key === k)?.target ?? null;
  // Skip weeks before tracking started (no meals and no phone data).
  const firstActive = data.weeks.findIndex((w) => w.meals_total > 0 || w.avg_steps != null);
  const active = firstActive > 0 ? data.weeks.slice(firstActive) : data.weeks;
  const rows: Row[] = active.map((w) => ({
    ...w,
    label: format(parseISO(`${w.week_start}T00:00:00`), "MMM d"),
    partial: w.days_elapsed < 7,
    last_meal_min: minutesOf(w.avg_last_meal),
  }));
  const mass = (kg: number) => (unitSystem === "us" ? kgToLb(kg) : kg);
  const massUnit = unitSystem === "us" ? "lb" : "kg";
  const weights = rows.map((r) => r.weight_kg).filter((v): v is number => v != null).map(mass);
  const wDomain: [number, number] | undefined = weights.length
    ? [Math.floor(Math.min(...weights) - 1), Math.ceil(Math.max(...weights) + 1)]
    : undefined;

  const lastGoal = goal("last_meal_by");
  const lastVals = rows.map((r) => r.last_meal_min).filter((v): v is number => v != null);
  if (lastGoal != null) lastVals.push(lastGoal);
  const lastDomain: [number, number] = lastVals.length
    ? [Math.floor(Math.min(...lastVals) / 30) * 30 - 30, Math.ceil(Math.max(...lastVals) / 30) * 30 + 30]
    : [17 * 60, 23 * 60];

  const charts: { title: string; node: React.ReactNode }[] = [
    { title: "Goals met (% of goal-days)", node: <TrendChart data={rows} value={(r) => r.goal_pct} unit="%" color={CHART_COLORS.veggie} domain={[0, 100]} /> },
    { title: `Weight (${massUnit}, weekly average)`, node: <TrendChart data={rows} kind="line" value={(r) => (r.weight_kg != null ? mass(r.weight_kg) : null)} unit={massUnit} digits={1} color={CHART_COLORS.primary} domain={wDomain} /> },
    { title: "Protein (g/day)", node: <TrendChart data={rows} value={(r) => r.avg_protein_g} unit="g" color={CHART_COLORS.protein} goal={goal("protein_g")} /> },
    { title: "Calories (kcal/day)", node: <TrendChart data={rows} value={(r) => r.avg_kcal} unit="kcal" color={CHART_COLORS.carb} goal={goal("kcal_max")} /> },
    { title: "Vegetable-rich meals (/day)", node: <TrendChart data={rows} value={(r) => r.avg_veg_meals} unit="" digits={1} color={CHART_COLORS.veggie} goal={goal("veg_meals")} /> },
    { title: "Fiber (g/day)", node: <TrendChart data={rows} value={(r) => r.avg_fiber_g} unit="g" color={CHART_COLORS.veggie} goal={goal("fiber_g")} /> },
    { title: "Average last meal", node: <TrendChart data={rows} kind="line" value={(r) => r.last_meal_min} unit="" fmt={hhmm} color={CHART_COLORS.fat} goal={lastGoal} domain={lastDomain} ticks={Array.from({ length: (lastDomain[1] - lastDomain[0]) / 60 + 1 }, (_, i) => lastDomain[0] + i * 60)} /> },
    { title: "Late meals (count)", node: <TrendChart data={rows} value={(r) => (r.meals_total ? r.late_meals : null)} unit="meals" color={CHART_COLORS.fat} /> },
    { title: "Steps (/day)", node: <TrendChart data={rows} value={(r) => r.avg_steps} unit="steps" color={CHART_COLORS.primary} goal={goal("steps")} /> },
    { title: "Sleep (h/night)", node: <TrendChart data={rows} value={(r) => r.avg_sleep_h} unit="h" digits={1} color={CHART_COLORS.fat} goal={goal("sleep_h")} /> },
    { title: "Water (L/day)", node: <TrendChart data={rows} value={(r) => (r.avg_water_ml != null ? r.avg_water_ml / 1000 : null)} unit="L" digits={1} color="#0ea5e9" goal={goal("water_ml") != null ? goal("water_ml")! / 1000 : null} /> },
    { title: "Workouts (per 7 days)", node: <TrendChart data={rows} value={(r) => r.workouts} unit="" color={CHART_COLORS.primary} goal={goal("workouts_week")} /> },
  ];

  const tableCols: { label: string; value: (r: Row) => string }[] = [
    { label: "Logged", value: (r) => `${r.days_logged}/${r.days_elapsed}` },
    { label: "Goals", value: (r) => (r.goal_pct != null ? `${r.goal_pct}%` : "—") },
    { label: "kcal", value: (r) => r.avg_kcal?.toLocaleString() ?? "—" },
    { label: "Protein", value: (r) => (r.avg_protein_g != null ? `${r.avg_protein_g} g` : "—") },
    { label: "Fiber", value: (r) => (r.avg_fiber_g != null ? `${r.avg_fiber_g} g` : "—") },
    { label: "Veg/day", value: (r) => r.avg_veg_meals?.toFixed(1) ?? "—" },
    { label: "Last meal", value: (r) => r.avg_last_meal ?? "—" },
    { label: "Late", value: (r) => (r.meals_total ? String(r.late_meals) : "—") },
    { label: "UPF", value: (r) => (r.meals_total ? String(r.ultra_processed_meals) : "—") },
    { label: "Water", value: (r) => (r.avg_water_ml != null ? `${(r.avg_water_ml / 1000).toFixed(1)} L` : "—") },
    { label: "Steps", value: (r) => r.avg_steps?.toLocaleString() ?? "—" },
    { label: "Sleep", value: (r) => (r.avg_sleep_h != null ? `${r.avg_sleep_h.toFixed(1)} h` : "—") },
    { label: "Workouts", value: (r) => String(r.workouts) },
    { label: "Weight", value: (r) => (r.weight_kg != null ? `${mass(r.weight_kg).toFixed(1)} ${massUnit}` : "—") },
    { label: "Energy", value: (r) => (r.checkin_energy != null ? `${r.checkin_energy}/5` : "—") },
    { label: "Stress", value: (r) => (r.checkin_stress != null ? `${r.checkin_stress}/5` : "—") },
  ];

  return (
    <div className="space-y-2">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Averages per 7-day window, newest on the right. A window still in progress is shown lighter; dashed lines are goals.
        </p>
        <GlassTabs
          aria-label="Period"
          size="sm"
          className="shrink-0"
          value={String(weeks)}
          onValueChange={(v) => setWeeks(Number(v))}
          options={[4, 8, 12].map((n) => ({ value: String(n), label: `${n} wk` }))}
        />
      </div>
      <div className="grid gap-x-5 md:grid-cols-2 xl:grid-cols-3">
        {charts.map((c) => (
          <InsetSection key={c.title} label={c.title} className="mb-4">
            {c.node}
          </InsetSection>
        ))}
      </div>
      <InsetSection label="7 days at a time">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-xs tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="sticky left-0 bg-card px-3 py-2 font-medium">From</th>
                {tableCols.map((c) => (
                  <th key={c.label} className="px-2 py-2 font-medium">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((r) => (
                <tr key={r.week_start} className="border-t border-border/60">
                  <th className="sticky left-0 bg-card px-3 py-1.5 text-left font-medium">
                    {r.label}
                    {r.partial && <span className="ml-1 font-normal text-muted-foreground">(so far)</span>}
                  </th>
                  {tableCols.map((c) => (
                    <td key={c.label} className="px-2 py-1.5">
                      {c.value(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </InsetSection>
    </div>
  );
}
