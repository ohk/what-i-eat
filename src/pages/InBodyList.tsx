import { format, parseISO } from "date-fns";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AppShell, InsetSection } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  clearAccessKey,
  getRole,
  listInBodyResults,
  type InBodyResult,
} from "@/lib/api";
import {
  formatPercent,
  formatWeightForSystem,
  resolveBodyFatPercent,
} from "@/lib/format-metrics";
import { useUnitSystem } from "@/components/UnitToggle";

export function InBodyListPage() {
  const navigate = useNavigate();
  const role = getRole();
  const unitSystem = useUnitSystem();
  const [rows, setRows] = useState<InBodyResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!role) {
      navigate("/");
      return;
    }
    listInBodyResults()
      .then(setRows)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [role, navigate]);

  function logout() {
    clearAccessKey();
    navigate("/");
  }

  if (loading) {
    return (
      <AppShell title="InBody">
        <Skeleton className="h-40 w-full rounded-xl" />
      </AppShell>
    );
  }

  return (
    <AppShell
      title="InBody"
      subtitle={role ?? undefined}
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
      fab={
        role === "owner" ? (
          <Button
            asChild
            className="fixed bottom-20 right-6 z-30 h-14 w-14 rounded-full p-0 shadow-lg safe-bottom"
            style={{ marginBottom: "env(safe-area-inset-bottom)" }}
          >
            <Link to="/inbody/new" aria-label="Log InBody scan">
              <Plus className="h-6 w-6" />
            </Link>
          </Button>
        ) : undefined
      }
    >
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {rows.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">
          No InBody scans yet.
        </p>
      ) : (
        <InsetSection label="Scans">
          {rows.map((row) => (
            <div
              key={row.id}
              className={`inset-group-row px-4 py-3 ${role === "owner" ? "active:bg-muted/40" : ""}`}
              onClick={
                role === "owner"
                  ? () => navigate(`/inbody/${row.id}/edit`)
                  : undefined
              }
              onKeyDown={
                role === "owner"
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        navigate(`/inbody/${row.id}/edit`);
                      }
                    }
                  : undefined
              }
              role={role === "owner" ? "button" : undefined}
              tabIndex={role === "owner" ? 0 : undefined}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">
                    {format(parseISO(row.measured_at), "MMM d, yyyy · h:mm a")}
                  </p>
                  <p className="mt-1 text-lg font-bold">
                    {formatWeightForSystem(row.weight_kg, unitSystem, 1)}
                  </p>
                </div>
                <div className="text-right text-sm text-muted-foreground">
                  <p>
                    {formatPercent(
                      resolveBodyFatPercent(
                        row.body_fat_percent,
                        row.body_fat_mass_kg,
                        row.weight_kg,
                      ),
                    )}{" "}
                    fat
                  </p>
                  <p>
                    {formatWeightForSystem(row.skeletal_muscle_mass_kg, unitSystem, 1)}{" "}
                    muscle
                  </p>
                </div>
              </div>
              {row.inbody_score != null && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Score {Math.round(row.inbody_score)}
                </p>
              )}
              {row.notes && (
                <p className="mt-2 text-sm leading-relaxed">{row.notes}</p>
              )}
            </div>
          ))}
        </InsetSection>
      )}
    </AppShell>
  );
}
