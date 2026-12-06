import { format, parseISO } from "date-fns";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppShell, InsetSection } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  clearAccessKey,
  getRole,
  getSyncedAnalytics,
  type AnalyticsPeriod,
  type AnalyticsSummary,
  type InBodySnapshot,
  type SyncedAnalytics,
} from "@/lib/api";
import {
  formatDelta,
  formatMassDelta,
  formatPercent,
  formatWeightForSystem,
  resolveBodyFatPercent,
} from "@/lib/format-metrics";
import { useUnitSystem } from "@/components/UnitToggle";
import type { UnitSystem } from "@/lib/units";
import { cn } from "@/lib/utils";
import { CaloriesTrendChart } from "@/components/charts/CaloriesTrendChart";
import { InBodyTrendChart } from "@/components/charts/InBodyTrendChart";
import { MacroTrendChart } from "@/components/charts/MacroTrendChart";
import { MealTypeChart } from "@/components/charts/MealTypeChart";
import { SegmentalLeanChart } from "@/components/charts/SegmentalLeanChart";
import { WaterTrendChart } from "@/components/charts/WaterTrendChart";
import { CompositionCard } from "@/components/CompositionCard";
import { MedicationsCard } from "@/components/Medications";
import { getWaterTrend, type WaterTrendPoint } from "@/lib/api";

const periods: { id: AnalyticsPeriod; label: string }[] = [
  { id: "week", label: "Last week" },
  { id: "month", label: "Last month" },
  { id: "all", label: "Since start" },
];

function DeltaPill({
  label,
  valueKg,
  mass = false,
  invertGood = false,
  unitSystem,
}: {
  label: string;
  valueKg: number | null | undefined;
  mass?: boolean;
  invertGood?: boolean;
  unitSystem: UnitSystem;
}) {
  const delta = mass
    ? formatMassDelta(valueKg, unitSystem, invertGood)
    : formatDelta(valueKg, "percent", invertGood);
  return (
    <div className="rounded-xl bg-muted/70 px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-0.5 text-sm font-semibold",
          delta.tone === "good" && "text-emerald-600",
          delta.tone === "bad" && "text-destructive",
        )}
      >
        {delta.text}
      </p>
    </div>
  );
}

function ProgressSummary({
  data,
  fullHistory,
  waterTrend,
  unitSystem,
}: {
  data: AnalyticsSummary;
  fullHistory: InBodySnapshot[];
  waterTrend: WaterTrendPoint[];
  unitSystem: UnitSystem;
}) {
  const mealTypes = Object.entries(data.meals.by_type).sort(
    (a, b) => b[1] - a[1],
  );

  return (
    <div className="space-y-5">
      <InsetSection label="Meals">
        <div className="grid grid-cols-2 gap-3 p-4">
          <div className="rounded-xl bg-muted/70 px-3 py-2">
            <p className="text-xs text-muted-foreground">Logged</p>
            <p className="mt-0.5 text-2xl font-bold">{data.meals.total}</p>
          </div>
          <div className="rounded-xl bg-muted/70 px-3 py-2">
            <p className="text-xs text-muted-foreground">Active days</p>
            <p className="mt-0.5 text-2xl font-bold">{data.meals.active_days}</p>
          </div>
          <div className="rounded-xl bg-muted/70 px-3 py-2">
            <p className="text-xs text-muted-foreground">Avg / day</p>
            <p className="mt-0.5 text-2xl font-bold">{data.meals.avg_per_day}</p>
          </div>
          <div className="rounded-xl bg-muted/70 px-3 py-2">
            <p className="text-xs text-muted-foreground">With photos</p>
            <p className="mt-0.5 text-2xl font-bold">{data.meals.with_photos}</p>
          </div>
        </div>
        {mealTypes.length > 0 && (
          <div className="border-t border-border/60 px-4 py-2">
            <MealTypeChart byType={data.meals.by_type} />
          </div>
        )}
      </InsetSection>

      {data.meals.macro_trend.length > 0 && (
        <InsetSection label="Macro balance">
          <div className="px-2 py-2">
            <MacroTrendChart trend={data.meals.macro_trend} />
          </div>
        </InsetSection>
      )}

      {data.meals.kcal_trend.length > 0 && (
        <InsetSection label="Calories vs weight">
          <div className="px-2 py-2">
            <CaloriesTrendChart
              kcalTrend={data.meals.kcal_trend}
              history={fullHistory}
              unitSystem={unitSystem}
            />
          </div>
        </InsetSection>
      )}

      {waterTrend.length > 0 && (
        <InsetSection label="Water intake">
          <div className="px-2 py-2">
            <WaterTrendChart trend={waterTrend} />
          </div>
        </InsetSection>
      )}

      <InsetSection label="InBody">
        {data.inbody.latest ? (
          <div className="space-y-4 p-4">
            <div>
              <p className="text-xs text-muted-foreground">Latest scan</p>
              <p className="mt-1 text-sm font-medium">
                {format(parseISO(data.inbody.latest.measured_at), "MMM d, yyyy")}
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-muted/70 px-2 py-3">
                  <p className="text-xs text-muted-foreground">Weight</p>
                  <p className="mt-1 text-sm font-bold">
                    {formatWeightForSystem(data.inbody.latest.weight_kg, unitSystem, 1)}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/70 px-2 py-3">
                  <p className="text-xs text-muted-foreground">Fat</p>
                  <p className="mt-1 text-sm font-bold">
                    {formatPercent(
                      resolveBodyFatPercent(
                        data.inbody.latest.body_fat_percent,
                        data.inbody.latest.body_fat_mass_kg,
                        data.inbody.latest.weight_kg,
                      ),
                    )}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/70 px-2 py-3">
                  <p className="text-xs text-muted-foreground">Muscle</p>
                  <p className="mt-1 text-sm font-bold">
                    {formatWeightForSystem(
                      data.inbody.latest.skeletal_muscle_mass_kg,
                      unitSystem,
                      1,
                    )}
                  </p>
                </div>
              </div>

              <div className="mt-3 border-t border-border/60 pt-3">
                <p className="mb-1 text-xs text-muted-foreground">
                  Segmental lean
                </p>
                <SegmentalLeanChart
                  values={{
                    rightArm: data.inbody.latest.segmental_lean_right_arm_kg,
                    leftArm: data.inbody.latest.segmental_lean_left_arm_kg,
                    trunk: data.inbody.latest.segmental_lean_trunk_kg,
                    rightLeg: data.inbody.latest.segmental_lean_right_leg_kg,
                    leftLeg: data.inbody.latest.segmental_lean_left_leg_kg,
                  }}
                  unitSystem={unitSystem}
                />
              </div>
            </div>

            {data.inbody.delta && (
              <div>
                <p className="mb-2 text-xs text-muted-foreground">
                  Change vs {data.period === "all" ? "first scan" : "start of period"}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <DeltaPill
                    label="Weight"
                    valueKg={data.inbody.delta.weight_kg}
                    mass
                    invertGood
                    unitSystem={unitSystem}
                  />
                  <DeltaPill
                    label="Body fat"
                    valueKg={data.inbody.delta.body_fat_percent}
                    invertGood
                    unitSystem={unitSystem}
                  />
                  <DeltaPill
                    label="Muscle"
                    valueKg={data.inbody.delta.skeletal_muscle_mass_kg}
                    mass
                    unitSystem={unitSystem}
                  />
                  <DeltaPill
                    label="Fat mass"
                    valueKg={data.inbody.delta.body_fat_mass_kg}
                    mass
                    invertGood
                    unitSystem={unitSystem}
                  />
                </div>
              </div>
            )}

            {fullHistory.length > 1 && (
              <div className="border-t border-border/60 pt-4">
                <p className="mb-1 text-xs text-muted-foreground">
                  Trend over all {fullHistory.length} scans
                </p>
                <InBodyTrendChart history={fullHistory} unitSystem={unitSystem} />
              </div>
            )}
          </div>
        ) : fullHistory.length > 1 ? (
          <div className="p-4">
            <p className="mb-1 text-xs text-muted-foreground">
              No scans in this range — trend over all {fullHistory.length} scans
            </p>
            <InBodyTrendChart history={fullHistory} unitSystem={unitSystem} />
          </div>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            No InBody scans in this period yet.
          </p>
        )}
      </InsetSection>

      {data.period === "all" && (data.first_meal_at || data.first_inbody_at) && (
        <InsetSection label="Your journey">
          <div className="space-y-2 p-4 text-sm">
            {data.first_meal_at && (
              <p>
                <span className="text-muted-foreground">First meal logged · </span>
                {format(parseISO(data.first_meal_at), "MMM d, yyyy")}
              </p>
            )}
            {data.first_inbody_at && (
              <p>
                <span className="text-muted-foreground">First InBody scan · </span>
                {format(parseISO(data.first_inbody_at), "MMM d, yyyy")}
              </p>
            )}
          </div>
        </InsetSection>
      )}
    </div>
  );
}

export function ProgressPage() {
  const navigate = useNavigate();
  const role = getRole();
  const unitSystem = useUnitSystem();
  const [period, setPeriod] = useState<AnalyticsPeriod>("week");
  const [synced, setSynced] = useState<SyncedAnalytics | null>(null);
  const [waterTrend, setWaterTrend] = useState<WaterTrendPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!role) {
      navigate("/");
      return;
    }
    Promise.all([getSyncedAnalytics(), getWaterTrend()])
      .then(([summary, water]) => {
        setSynced(summary);
        setWaterTrend(water);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [role, navigate]);

  function logout() {
    clearAccessKey();
    navigate("/");
  }

  const data = synced?.[period] ?? null;

  if (loading) {
    return (
      <AppShell title="Progress">
        <Skeleton className="mb-4 h-10 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Progress"
      subtitle="Meals + InBody synced"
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

      <div className="mb-5 flex gap-2">
        {periods.map((item) => (
          <Button
            key={item.id}
            type="button"
            size="sm"
            variant={period === item.id ? "default" : "secondary"}
            className="flex-1 rounded-full"
            onClick={() => setPeriod(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </div>

      <CompositionCard />

      <MedicationsCard />

      {data ? (
        <ProgressSummary
          data={data}
          fullHistory={synced?.all.inbody.history ?? []}
          waterTrend={waterTrend}
          unitSystem={unitSystem}
        />
      ) : (
        <p className="py-12 text-center text-muted-foreground">
          No progress data yet.
        </p>
      )}
    </AppShell>
  );
}
