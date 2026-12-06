import { format, parseISO } from "date-fns";
import { Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getEnergy, setWeightTarget, type EnergyReport, type Role } from "@/lib/api";
import { getUnitSystem } from "@/lib/units";

const LB = 2.20462;

function signed(n: number, unit: string) {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString()}${unit}`;
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <div className="inset-group px-3.5 py-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="metric mt-1 text-xl">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Intake − expenditure and the trajectory to the target weight; same numbers as GET /api/energy. */
export function EnergyBalanceCard({ role }: { role: Role }) {
  const [data, setData] = useState<EnergyReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const lb = getUnitSystem() === "us";
  const w = (kg: number) => (lb ? `${(kg * LB).toFixed(1)} lb` : `${kg.toFixed(1)} kg`);

  const load = () =>
    getEnergy(28)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  useEffect(() => {
    load();
  }, []);

  async function saveTarget() {
    const n = draft.trim() ? Number(draft) : null;
    if (n != null && !Number.isFinite(n)) return;
    await setWeightTarget(n == null ? null : lb ? n / LB : n).catch((e) => setError(e.message));
    setEditing(false);
    load();
  }

  if (error) return <p className="p-4 text-sm text-destructive">{error}</p>;
  if (!data) return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  const a28 = data.avg_28d;
  const a7 = data.avg_7d;
  const wt = data.weight;
  const proj = data.projection;
  const projDate = proj.by_weight_trend ?? proj.by_energy_balance;

  return (
    <div className="space-y-3 p-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile
          label="Balance · 28 days"
          value={a28.avg_balance_kcal != null ? signed(a28.avg_balance_kcal, " kcal/day") : "—"}
          sub={a28.days_used ? `${a28.days_used} complete days` : "No complete days yet"}
        />
        <Tile
          label="Balance · 7 days"
          value={a7.avg_balance_kcal != null ? signed(a7.avg_balance_kcal, " kcal/day") : "—"}
          sub={a7.avg_intake_kcal != null ? `in ${a7.avg_intake_kcal.toLocaleString()} · out ${a7.avg_expenditure_kcal?.toLocaleString()}` : null}
        />
        <Tile
          label="Weight"
          value={wt.current_kg != null ? w(wt.current_kg) : "—"}
          sub={
            wt.trend_kg_per_week != null
              ? `${signed(lb ? +(wt.trend_kg_per_week * LB).toFixed(1) : wt.trend_kg_per_week, lb ? " lb" : " kg")}/week trend`
              : wt.current_date
                ? `on ${format(parseISO(wt.current_date), "MMM d")}`
                : null
          }
        />
        <div className="inset-group px-3.5 py-3">
          <p className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            Target
            {role && !editing && (
              <button
                type="button"
                aria-label="Edit target weight"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setDraft(wt.target_kg != null ? (lb ? (wt.target_kg * LB).toFixed(1) : String(wt.target_kg)) : "");
                  setEditing(true);
                }}
              >
                <Pencil className="h-3 w-3" />
              </button>
            )}
          </p>
          {editing ? (
            <div className="mt-1 flex gap-1">
              <Input
                autoFocus
                type="number"
                inputMode="decimal"
                value={draft}
                placeholder={lb ? "lb" : "kg"}
                onChange={(e) => setDraft(e.target.value)}
                className="h-8"
              />
              <Button size="sm" className="h-8 rounded-full" onClick={saveTarget}>
                Save
              </Button>
            </div>
          ) : (
            <>
              <p className="metric mt-1 text-xl">{wt.target_kg != null ? w(wt.target_kg) : "—"}</p>
              <p className="text-xs text-muted-foreground">
                {wt.to_go_kg != null
                  ? `${w(Math.abs(wt.to_go_kg))} to go${projDate ? ` · ~${format(parseISO(projDate), "MMM yyyy")}` : ""}`
                  : "Set a target to project a date"}
              </p>
            </>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Balance = estimated intake − (resting + active energy), on days with complete, analyzed logging and phone data
        {a28.logged_only_days ? `; ${a28.logged_only_days} partly logged days left out` : ""}.
        {proj.by_weight_trend && ` At the measured weight trend: ${format(parseISO(proj.by_weight_trend), "MMM d, yyyy")}.`}
        {proj.by_energy_balance && ` At the 28-day balance: ${format(parseISO(proj.by_energy_balance), "MMM d, yyyy")}.`}
        {!a28.days_used && " No phone energy data yet, so only the weight trend can project a date."}
      </p>
    </div>
  );
}
