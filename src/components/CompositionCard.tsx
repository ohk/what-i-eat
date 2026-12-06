import { format, parseISO } from "date-fns";
import { Info, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { InsetSection } from "@/components/AppShell";
import { getComposition, type CompositionChange, type CompositionReport } from "@/lib/api";
import { getUnitSystem } from "@/lib/units";
import { cn } from "@/lib/utils";

const LB = 2.20462;

function ChangeRow({ label, c }: { label: string; c: CompositionChange }) {
  const lb = getUnitSystem() === "us";
  const m = (kg: number | null) => (kg == null ? "—" : `${kg > 0 ? "+" : ""}${lb ? (kg * LB).toFixed(1) : kg.toFixed(1)} ${lb ? "lb" : "kg"}`);
  return (
    <div className="grid grid-cols-[1fr_repeat(3,auto)] items-baseline gap-x-4 text-sm">
      <span className="text-muted-foreground">
        {label} <span className="text-xs">({format(parseISO(c.from), "MMM d")} → {format(parseISO(c.to), "MMM d")})</span>
      </span>
      <span className="tabular-nums">Weight {m(c.weight_kg)}</span>
      <span className="tabular-nums">Muscle {m(c.muscle_kg)}</span>
      <span className="tabular-nums">Fat {m(c.fat_kg)}</span>
      {c.lean_share_pct != null && (
        <span className="col-span-4 text-xs text-muted-foreground">{c.lean_share_pct}% of the weight lost was lean mass (aim: under ~25%)</span>
      )}
    </div>
  );
}

/** Muscle vs fat: what the weight change is made of, with alerts (GET /api/inbody/composition). */
export function CompositionCard() {
  const [data, setData] = useState<CompositionReport | null>(null);
  useEffect(() => {
    getComposition().then(setData).catch(() => setData(null));
  }, []);
  if (!data || data.scans < 2) return null;
  return (
    <InsetSection label="Muscle vs fat (InBody)">
      <div className="space-y-3 p-4">
        {data.alerts.length === 0 && <p className="text-sm text-muted-foreground">No composition alerts on the latest scans.</p>}
        {data.alerts.map((a) => (
          <div key={a.code} className="flex gap-2">
            {a.severity === "info" ? (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            ) : (
              <TriangleAlert className={cn("mt-0.5 h-4 w-4 shrink-0", a.severity === "high" ? "text-rose-600" : "text-amber-600")} />
            )}
            <div className="text-sm">
              <p className="font-medium">{a.title}</p>
              <p className="text-xs text-muted-foreground">{a.detail}</p>
            </div>
          </div>
        ))}
        {data.since_previous && <ChangeRow label="Since previous scan" c={data.since_previous} />}
        {data.over_90_days && data.over_90_days.from !== data.since_previous?.from && <ChangeRow label="About 3 months" c={data.over_90_days} />}
      </div>
    </InsetSection>
  );
}
