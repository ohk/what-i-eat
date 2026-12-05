import { format, parseISO } from "date-fns";
import { Scale, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createVisit, deleteVisit, listInBodyResults, listVisits, type InBodyResult, type Role, type Visit } from "@/lib/api";
import { getUnitSystem } from "@/lib/units";

/** Visits in (and the last one before) the review window; the dietitian can log one. */
export function VisitsCard({ start, end, role }: { start: string; end: string; role: Role }) {
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [scans, setScans] = useState<InBodyResult[]>([]);
  const [form, setForm] = useState({ date: format(new Date(), "yyyy-MM-dd'T'HH:mm"), weight: "", inbody: "", notes: "", next: "" });
  const [busy, setBusy] = useState(false);
  const weightUnit = getUnitSystem() === "us" ? "lb" : "kg";

  useEffect(() => {
    setVisits(null);
    listVisits(undefined, end)
      .then(setVisits)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load visits"));
  }, [end]);

  useEffect(() => {
    if (adding && !scans.length) listInBodyResults().then((r) => setScans(r.slice(0, 10))).catch(() => {});
  }, [adding, scans.length]);

  const inWindow = (visits ?? []).filter((v) => v.date >= start && v.date <= end);
  const shown = inWindow.length ? inWindow : (visits ?? []).slice(0, 1);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      let kg: number | null = null;
      if (form.weight.trim()) {
        const n = Number(form.weight);
        kg = weightUnit === "lb" ? n / 2.20462 : n;
      }
      const v = await createVisit({
        visited_at: new Date(form.date).toISOString(),
        weight_kg: kg != null ? Math.round(kg * 10) / 10 : null,
        inbody_result_id: form.inbody || null,
        notes: form.notes.trim() || null,
        next_steps: form.next.trim() || null,
      });
      setVisits((list) => [v, ...(list ?? [])].sort((a, b) => (a.visited_at < b.visited_at ? 1 : -1)));
      setAdding(false);
      setForm((f) => ({ ...f, weight: "", inbody: "", notes: "", next: "" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    await deleteVisit(id).catch(() => {});
    setVisits((list) => (list ?? []).filter((v) => v.id !== id));
  }

  const fmtWeight = (kg: number) =>
    weightUnit === "lb" ? `${(kg * 2.20462).toFixed(1)} lb` : `${kg.toFixed(1)} kg`;

  return (
    <div className="space-y-3 p-4">
      {visits == null && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {visits && !shown.length && <p className="text-sm text-muted-foreground">No visits logged yet.</p>}
      {shown.map((v) => (
        <div key={v.id} className="flex gap-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Scale className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">
              {format(parseISO(v.visited_at), "EEE MMM d")}
              {v.date < start && <span className="font-normal text-muted-foreground"> · last visit</span>}
              {v.weight_kg != null && <span className="ml-2 tabular-nums">{fmtWeight(v.weight_kg)}</span>}
              {v.inbody?.skeletal_muscle_mass_kg != null && (
                <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                  muscle {fmtWeight(v.inbody.skeletal_muscle_mass_kg)}
                  {v.inbody.body_fat_percent != null && ` · fat ${v.inbody.body_fat_percent.toFixed(1)}%`}
                </span>
              )}
            </p>
            {v.notes && <p className="whitespace-pre-wrap text-foreground/90">{v.notes}</p>}
            {v.next_steps && (
              <p className="mt-0.5 text-foreground/90">
                <span className="font-medium">Next: </span>
                {v.next_steps}
              </p>
            )}
          </div>
          {role === "dietitian" && (
            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full" aria-label="Delete visit" onClick={() => remove(v.id)}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      ))}

      {role === "dietitian" &&
        (adding ? (
          <div className="space-y-2 rounded-xl bg-muted/60 p-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="text-xs font-medium text-muted-foreground">
                When
                <Input type="datetime-local" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="mt-1" />
              </label>
              <label className="text-xs font-medium text-muted-foreground">
                Weight ({weightUnit})
                <Input type="number" inputMode="decimal" value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} className="mt-1" />
              </label>
              <label className="text-xs font-medium text-muted-foreground">
                InBody scan
                <select
                  value={form.inbody}
                  onChange={(e) => setForm({ ...form, inbody: e.target.value })}
                  className="mt-1 h-9 w-full rounded-xl border border-input bg-white/80 px-2 text-sm"
                >
                  <option value="">None</option>
                  {scans.map((s) => (
                    <option key={s.id} value={s.id}>
                      {format(parseISO(s.measured_at), "MMM d")} · {fmtWeight(s.weight_kg)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Textarea placeholder="Notes from the visit" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="min-h-[64px]" />
            <Input placeholder="Next steps / targets" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
            <p className="text-[0.6875rem] text-muted-foreground">
              The weigh-in is saved as that day's weight, so it shows in trends. New scan?{" "}
              <Link to="/inbody/new" className="underline">
                Add InBody scan
              </Link>{" "}
              first, then pick it here.
            </p>
            <div className="flex gap-2">
              <Button size="sm" className="rounded-full" disabled={busy} onClick={save}>
                {busy ? "Saving…" : "Save visit"}
              </Button>
              <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setAdding(true)}>
            Log a visit
          </Button>
        ))}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
