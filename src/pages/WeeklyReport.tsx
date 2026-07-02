import { format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppShell, InsetSection } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUnitSystem } from "@/components/UnitToggle";
import {
  clearAccessKey,
  getRole,
  getWeeklyReport,
  type WeeklyReport,
} from "@/lib/api";
import { formatMass } from "@/lib/units";

function mondayOf(date: Date): Date {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const diff = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d;
}

function toDateParam(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function WeeklyReportPage() {
  const navigate = useNavigate();
  const role = getRole();
  const unitSystem = useUnitSystem();
  const [weekStart, setWeekStart] = useState<Date>(() => mondayOf(new Date()));
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!role) {
      navigate("/");
      return;
    }
    setLoading(true);
    getWeeklyReport(toDateParam(weekStart))
      .then(setReport)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [role, navigate, weekStart]);

  function shiftWeek(days: number) {
    setWeekStart((prev) => {
      const next = new Date(prev);
      next.setUTCDate(next.getUTCDate() + days);
      return next;
    });
  }

  const isCurrentWeek =
    toDateParam(weekStart) === toDateParam(mondayOf(new Date()));

  function logout() {
    clearAccessKey();
    navigate("/");
  }

  return (
    <AppShell
      title="Weekly report"
      subtitle="Meals + hydration + body"
      showUnits
      action={
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="capitalize">
            {role}
          </Badge>
          <Button variant="ghost" size="sm" onClick={logout}>
            Lock
          </Button>
        </div>
      }
    >
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      <div className="mb-5 flex items-center justify-between gap-2">
        <Button
          variant="secondary"
          size="sm"
          className="gap-1 rounded-full"
          onClick={() => shiftWeek(-7)}
        >
          <ChevronLeft className="h-4 w-4" />
          Prev
        </Button>
        <p className="text-sm font-medium">
          {report
            ? `${format(parseISO(report.start), "MMM d")} – ${format(
                new Date(parseISO(report.end).getTime() - 86400000),
                "MMM d",
              )}`
            : format(weekStart, "MMM d")}
        </p>
        <Button
          variant="secondary"
          size="sm"
          className="gap-1 rounded-full"
          disabled={isCurrentWeek}
          onClick={() => shiftWeek(7)}
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : report ? (
        <div className="space-y-5">
          <InsetSection label="Meals">
            <div className="grid grid-cols-2 gap-3 p-4">
              <Stat label="Logged" value={String(report.meals.total)} />
              <Stat label="Active days" value={`${report.meals.active_days}/7`} />
              <Stat
                label="Avg balance"
                value={
                  report.meals.avg_balance != null
                    ? `${report.meals.avg_balance}/5`
                    : "—"
                }
              />
              <Stat
                label="Avg kcal/day"
                value={
                  report.meals.avg_kcal_per_day != null
                    ? String(report.meals.avg_kcal_per_day)
                    : "—"
                }
              />
            </div>
            {report.meals.macro_avg && (
              <div className="border-t border-border/60 px-4 py-3 text-sm text-muted-foreground">
                Avg macros · Carbs {report.meals.macro_avg.carb}% · Protein{" "}
                {report.meals.macro_avg.protein}% · Fat{" "}
                {report.meals.macro_avg.fat}%
              </div>
            )}
          </InsetSection>

          <InsetSection label="Hydration">
            <div className="grid grid-cols-2 gap-3 p-4">
              <Stat
                label="Total"
                value={`${(report.water.total_ml / 1000).toFixed(1)} L`}
              />
              <Stat
                label="Avg / day"
                value={`${(report.water.avg_ml_per_day / 1000).toFixed(1)} L`}
              />
            </div>
          </InsetSection>

          <InsetSection label="Body weight">
            <div className="grid grid-cols-3 gap-3 p-4">
              <Stat
                label="Start"
                value={formatMass(report.weight.start_kg, unitSystem, 1)}
              />
              <Stat
                label="End"
                value={formatMass(report.weight.end_kg, unitSystem, 1)}
              />
              <Stat
                label="Change"
                value={
                  report.weight.delta_kg != null
                    ? `${report.weight.delta_kg > 0 ? "+" : ""}${formatMass(
                        report.weight.delta_kg,
                        unitSystem,
                        1,
                      )}`
                    : "—"
                }
              />
            </div>
          </InsetSection>

          {report.narrative && (
            <InsetSection label="Dietitian summary">
              <div className="space-y-2 p-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  AI narrative
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed">
                  {report.narrative}
                </p>
              </div>
            </InsetSection>
          )}

          {report.meals.total === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No meals logged this week.
            </p>
          )}
        </div>
      ) : (
        <p className="py-12 text-center text-muted-foreground">
          No report data.
        </p>
      )}
    </AppShell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-muted/70 px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-xl font-bold">{value}</p>
    </div>
  );
}
