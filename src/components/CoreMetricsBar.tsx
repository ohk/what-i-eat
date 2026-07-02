import { format, parseISO } from "date-fns";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getAnalytics,
  type AnalyticsSummary,
} from "@/lib/api";
import { useUnitSystem } from "@/components/UnitToggle";
import {
  formatDelta,
  formatMassDelta,
  formatPercent,
  formatWeightForSystem,
  resolveBodyFatPercent,
} from "@/lib/format-metrics";
import type { UnitSystem } from "@/lib/units";
import { cn } from "@/lib/utils";

function MetricTile({
  label,
  value,
  deltaKg,
  unitSystem,
  mass = false,
  invertGood = false,
  hint,
}: {
  label: string;
  value: string;
  deltaKg?: number | null;
  unitSystem: UnitSystem;
  mass?: boolean;
  invertGood?: boolean;
  hint?: string;
}) {
  const change =
    deltaKg != null && mass
      ? formatMassDelta(deltaKg, unitSystem, invertGood)
      : deltaKg != null
        ? formatDelta(deltaKg, "percent", invertGood)
        : null;

  return (
    <div className="rounded-xl bg-card px-3 py-3 shadow-sm ring-1 ring-border/40">
      <p className="text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">{value}</p>
      {change && change.text !== "—" ? (
        <p
          className={cn(
            "mt-0.5 text-xs font-medium",
            change.tone === "good" && "text-emerald-600",
            change.tone === "bad" && "text-destructive",
            change.tone === "neutral" && "text-muted-foreground",
          )}
        >
          {change.text} this week
        </p>
      ) : hint ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function CoreMetricsBar() {
  const unitSystem = useUnitSystem();
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getAnalytics("week")
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    );
  }

  const latest = data?.inbody.latest;
  const delta = data?.inbody.delta;

  return (
    <section className="mb-5">
      <div className="mb-2 flex items-center justify-between gap-3 px-1">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Core metrics
          </p>
          {latest && (
            <p className="text-xs text-muted-foreground">
              Last scan {format(parseISO(latest.measured_at), "MMM d")}
            </p>
          )}
        </div>
        <Link
          to="/progress"
          className="inline-flex items-center gap-0.5 text-xs font-medium text-primary"
        >
          Progress
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {latest ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricTile
            label="Weight"
            value={formatWeightForSystem(latest.weight_kg, unitSystem, 1)}
            deltaKg={delta?.weight_kg}
            unitSystem={unitSystem}
            mass
            invertGood
          />
          <MetricTile
            label="Body fat"
            value={formatPercent(
              resolveBodyFatPercent(
                latest.body_fat_percent,
                latest.body_fat_mass_kg,
                latest.weight_kg,
              ),
            )}
            deltaKg={delta?.body_fat_percent}
            unitSystem={unitSystem}
            invertGood
          />
          <MetricTile
            label="Muscle"
            value={formatWeightForSystem(latest.skeletal_muscle_mass_kg, unitSystem, 1)}
            deltaKg={delta?.skeletal_muscle_mass_kg}
            unitSystem={unitSystem}
            mass
          />
          <MetricTile
            label="Meals"
            value={String(data?.meals.total ?? 0)}
            unitSystem={unitSystem}
            hint={`${data?.meals.active_days ?? 0} active days`}
          />
        </div>
      ) : (
        <div className="rounded-xl bg-card px-4 py-4 shadow-sm ring-1 ring-border/40">
          <p className="text-sm font-medium">No InBody scan yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Log your first scan to track weight, fat, and muscle here.
          </p>
          <Link
            to="/inbody/new"
            className="mt-3 inline-flex text-sm font-medium text-primary"
          >
            Log InBody scan →
          </Link>
        </div>
      )}
    </section>
  );
}
