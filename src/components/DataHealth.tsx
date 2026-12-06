import { CheckCircle2, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { InsetSection } from "@/components/AppShell";
import { getDataStatus, type DataStatus } from "@/lib/api";

/** What's silently missing: failed analyses, health sync, weight, logging gaps (GET /api/status). */
export function DataHealth() {
  const [status, setStatus] = useState<DataStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getDataStatus()
      .then(setStatus)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  return (
    <InsetSection label="Data health">
      <div className="space-y-2 p-4 text-sm">
        {error && <p className="text-destructive">{error}</p>}
        {!status && !error && <p className="text-muted-foreground">Checking…</p>}
        {status?.ok && (
          <p className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Everything is flowing in.
          </p>
        )}
        {status?.problems.map((p) => (
          <p key={p} className="flex gap-2">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{p}</span>
          </p>
        ))}
        {status && (
          <p className="pt-1 text-xs text-muted-foreground">
            Health sync: {status.health.last_ingest_at ? `last received ${new Date(status.health.last_ingest_at).toLocaleString()}` : "never"}
            {" · "}Analyses: {status.analysis.unanalyzed} pending
          </p>
        )}
      </div>
    </InsetSection>
  );
}
