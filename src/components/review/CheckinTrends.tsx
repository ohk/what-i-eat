import { format, parseISO } from "date-fns";
import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { InsetSection } from "@/components/AppShell";
import { ChartCard } from "@/components/charts/ChartCard";
import { AXIS_TICK, CHART_COLORS, TOOLTIP_STYLE } from "@/components/charts/theme";
import { Skeleton } from "@/components/ui/skeleton";
import { getCheckinTrends, type CheckinTrendDay, type CheckinTrends } from "@/lib/api";

/** One measure per chart (single series: the title names it, no legend). */
function DailyLine({
  days,
  value,
  unit,
  color,
  domain,
  ticks,
  digits = 0,
}: {
  days: CheckinTrendDay[];
  value: (d: CheckinTrendDay) => number | null;
  unit: string;
  color: string;
  domain?: [number, number | "auto"];
  ticks?: number[];
  digits?: number;
}) {
  const rows = days.map((d) => ({ label: format(parseISO(`${d.date}T12:00:00`), "MMM d"), v: value(d) }));
  const empty = rows.filter((r) => r.v != null).length < 2;
  return (
    <ChartCard height={150} empty={empty} emptyLabel="Fewer than 2 days with data.">
      <LineChart data={rows} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={40} domain={domain ?? [0, "auto"]} ticks={ticks} />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          formatter={(v) => [`${Number(v).toLocaleString(undefined, { maximumFractionDigits: digits })}${unit ? ` ${unit}` : ""}`, ""]}
          separator=""
        />
        <Line dataKey="v" stroke={color} strokeWidth={2} dot={{ r: 3, strokeWidth: 2, fill: "var(--color-card)" }} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />
      </LineChart>
    </ChartCard>
  );
}

const SCALE = { domain: [1, 5] as [number, number], ticks: [1, 2, 3, 4, 5] };

/** Daily check-ins over 4 weeks, beside sleep and intake, plus patterns worth asking about. */
export function CheckinTrendsView() {
  const [data, setData] = useState<CheckinTrends | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getCheckinTrends(28).then(setData).catch((e) => setError(e.message));
  }, []);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!data) return <Skeleton className="h-64 rounded-xl" />;

  const charts: { title: string; node: React.ReactNode }[] = [
    { title: "Energy (1-5)", node: <DailyLine days={data.days} value={(d) => d.energy} unit="/5" color={CHART_COLORS.primary} {...SCALE} /> },
    { title: "Cravings (1-5)", node: <DailyLine days={data.days} value={(d) => d.cravings} unit="/5" color={CHART_COLORS.protein} {...SCALE} /> },
    { title: "Hunger (1-5)", node: <DailyLine days={data.days} value={(d) => d.hunger} unit="/5" color={CHART_COLORS.carb} {...SCALE} /> },
    { title: "Stress (1-5)", node: <DailyLine days={data.days} value={(d) => d.stress} unit="/5" color={CHART_COLORS.fat} {...SCALE} /> },
    { title: "Mood (1-5)", node: <DailyLine days={data.days} value={(d) => d.mood} unit="/5" color={CHART_COLORS.veggie} {...SCALE} /> },
    { title: "Digestion (1-5)", node: <DailyLine days={data.days} value={(d) => d.digestion} unit="/5" color={CHART_COLORS.veggie} {...SCALE} /> },
    { title: "Sleep (h, phone)", node: <DailyLine days={data.days} value={(d) => d.sleep_h} unit="h" digits={1} color={CHART_COLORS.fat} /> },
    { title: "Calories (kcal, complete days)", node: <DailyLine days={data.days} value={(d) => (d.intake_complete ? d.intake_kcal : null)} unit="kcal" color={CHART_COLORS.carb} /> },
  ];

  return (
    <section className="mt-8 space-y-2">
      <p className="section-label">
        Check-ins by day · {format(parseISO(data.from), "MMM d")} – {format(parseISO(data.to), "MMM d")} · {data.checkin_days} days with a check-in
      </p>
      <InsetSection label="Patterns worth asking about">
        <div className="space-y-1.5 p-4 text-sm">
          {data.patterns.length === 0 && data.repeated_symptoms.length === 0 && (
            <p className="text-muted-foreground">No clear patterns yet (needs at least 7 days with both measures).</p>
          )}
          {data.repeated_symptoms.map((s) => (
            <p key={s.name}>
              <span className="font-medium capitalize">{s.name}</span> on {s.days} days ({s.dates.map((d) => format(parseISO(d), "MMM d")).join(", ")})
            </p>
          ))}
          {data.patterns.map((p) => (
            <p key={`${p.x}-${p.y}-${p.lag}`}>
              {p.sentence} <span className="text-xs text-muted-foreground">({p.strength})</span>
            </p>
          ))}
          {(data.medications?.length ?? 0) > 0 && (
            <p className="pt-1">
              <span className="font-medium">Medications in this period: </span>
              {data.medications!.map((m) => `${m.name}${m.dose ? ` ${m.dose}` : ""} (${format(parseISO(m.started_on), "MMM d")} – ${m.ended_on ? format(parseISO(m.ended_on), "MMM d") : "ongoing"})`).join("; ")}
              . Read appetite and cravings against these dates.
            </p>
          )}
          <p className="pt-1 text-xs text-muted-foreground">{data.note}</p>
        </div>
      </InsetSection>
      <div className="grid gap-x-5 sm:grid-cols-2 lg:grid-cols-4">
        {charts.map((c) => (
          <InsetSection key={c.title} label={c.title}>
            {c.node}
          </InsetSection>
        ))}
      </div>
    </section>
  );
}
