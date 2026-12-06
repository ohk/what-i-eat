import { Download } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppShell, InsetSection } from "@/components/AppShell";
import { PushReminders } from "@/components/PushReminders";
import { DataHealth } from "@/components/DataHealth";
import { Backups, NudgeRules, Webhooks } from "@/components/settings/Platform";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { clearAccessKey, downloadExport, getRole } from "@/lib/api";

const CSV_TABLES: { table: string; label: string }[] = [
  { table: "meals", label: "Meals" },
  { table: "inbody", label: "InBody" },
  { table: "water", label: "Water" },
  { table: "comments", label: "Comments" },
  { table: "checkins", label: "Check-ins" },
  { table: "health", label: "Health" },
  { table: "workouts", label: "Workouts" },
  { table: "goals", label: "Goals" },
  { table: "goal_changes", label: "Goal history" },
  { table: "visits", label: "Visits" },
  { table: "weekly_reviews", label: "Weekly reviews" },
  { table: "medications", label: "Medications" },
  { table: "food_portions", label: "Portions" },
  { table: "food_products", label: "Packaged foods" },
];

export function SettingsPage() {
  const navigate = useNavigate();
  const role = getRole();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(null);
    }
  }

  function logout() {
    clearAccessKey();
    navigate("/");
  }

  return (
    <AppShell
      title="Settings"
      subtitle={role ?? undefined}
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

      <PushReminders role={role} />

      {role && <DataHealth />}

      {role && <NudgeRules />}

      {role === "owner" && <Backups />}

      {role && <Webhooks />}

      {role === "owner" ? (
        <InsetSection label="Export data">
          <div className="space-y-4 p-4">
            <div>
              <p className="mb-2 text-sm font-medium">Full backup</p>
              <Button
                variant="secondary"
                size="sm"
                className="gap-1.5 rounded-full"
                disabled={busy === "json"}
                onClick={() => run("json", () => downloadExport("json"))}
              >
                <Download className="h-4 w-4" />
                {busy === "json" ? "Preparing…" : "Download JSON"}
              </Button>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">CSV by table</p>
              <div className="flex flex-wrap gap-2">
                {CSV_TABLES.map(({ table, label }) => (
                  <Button
                    key={table}
                    variant="outline"
                    size="sm"
                    className="gap-1.5 rounded-full"
                    disabled={busy === table}
                    onClick={() =>
                      run(table, () => downloadExport("csv", table))
                    }
                  >
                    <Download className="h-4 w-4" />
                    {busy === table ? "…" : label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </InsetSection>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Data export is available to the account owner.
        </p>
      )}
    </AppShell>
  );
}
