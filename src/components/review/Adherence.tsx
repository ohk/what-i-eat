import { Pill } from "lucide-react";
import type { LoggingAdherence, MedicationBrief } from "@/lib/api";
import { cn } from "@/lib/utils";
import { weekday } from "./format";

/** Expected meals vs logged vs explicitly skipped: "didn't log" apart from "ate badly". */
export function LoggingAdherenceCard({ logging }: { logging: LoggingAdherence }) {
  const pct = logging.pct ?? 0;
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-baseline gap-3">
        <span className={cn("text-3xl font-bold tabular-nums", pct >= 90 ? "text-emerald-600" : pct >= 75 ? "text-amber-600" : "text-rose-600")}>
          {logging.pct ?? "—"}%
        </span>
        <span className="text-sm text-muted-foreground">
          {logging.logged} logged + {logging.skipped} skipped of {logging.expected} expected ({logging.expected_per_day}/day) · {logging.missing} missing
        </span>
      </div>
      <div className="flex gap-1.5">
        {logging.by_day.map((d) => {
          const covered = Math.min(logging.expected_per_day, d.logged + d.skipped);
          return (
            <div key={d.date} className="flex flex-1 flex-col items-center gap-1" title={`${d.logged} logged, ${d.skipped} skipped, ${d.missing} missing`}>
              <div className="flex h-12 w-full flex-col-reverse overflow-hidden rounded-md bg-muted">
                <div className="bg-emerald-500" style={{ height: `${(Math.min(d.logged, logging.expected_per_day) / logging.expected_per_day) * 100}%` }} />
                <div className="bg-sky-400" style={{ height: `${(Math.max(0, covered - Math.min(d.logged, logging.expected_per_day)) / logging.expected_per_day) * 100}%` }} />
              </div>
              <span className="text-[11px] text-muted-foreground">{weekday(d.date)}</span>
            </div>
          );
        })}
      </div>
      <p className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> logged</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-400" /> skipped on purpose</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-muted-foreground/30" /> missing</span>
      </p>
    </div>
  );
}

export function MedicationsBrief({ meds }: { meds: MedicationBrief[] }) {
  return (
    <ul className="divide-y divide-border/60">
      {meds.map((m) => (
        <li key={m.id} className="flex items-start gap-3 px-4 py-3 text-sm">
          <Pill className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div>
            <p className="font-medium">
              {m.name}
              {m.dose && <span className="font-normal text-muted-foreground"> · {m.dose}</span>}
              {m.kind === "supplement" && <span className="ml-1.5 text-xs text-muted-foreground">(supplement)</span>}
            </p>
            <p className="text-xs text-muted-foreground">
              {m.started_on} → {m.ended_on ?? "ongoing"}
              {m.schedule ? ` · ${m.schedule}` : ""}
            </p>
            {m.notes && <p className="mt-0.5 text-xs">{m.notes}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
