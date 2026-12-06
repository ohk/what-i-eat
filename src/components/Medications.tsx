import { Pill, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { InsetSection } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createMedication, deleteMedication, getMedications, getRole, updateMedication, type Medication, type MedicationInput } from "@/lib/api";

const blank: MedicationInput = { name: "", kind: "medication", dose: null, schedule: null, started_on: "", ended_on: null, notes: null };

/**
 * Medication / supplement log (a record only — no dosing advice). The
 * dietitian reads appetite and cravings against what was actually taken.
 */
export function MedicationsCard() {
  const owner = getRole() === "owner";
  const [list, setList] = useState<Medication[] | null>(null);
  const [form, setForm] = useState<MedicationInput>(blank);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => getMedications().then(setList).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  const act = (fn: () => Promise<unknown>) =>
    fn()
      .then(load)
      .catch((e) => setError(e instanceof Error ? e.message : "Failed"));
  if (!list || (!owner && list.length === 0)) return null;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <InsetSection label="Medications & supplements">
      {list.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">Nothing logged. Add anything that affects appetite (e.g. a GLP-1 course).</p>}
      {list.map((m) => {
        const active = m.started_on <= today && (!m.ended_on || m.ended_on >= today);
        return (
          <div key={m.id} className="flex items-start gap-3 border-b border-border/60 px-4 py-3 text-sm last:border-b-0">
            <Pill className={`mt-0.5 h-4 w-4 shrink-0 ${active ? "text-primary" : "text-muted-foreground"}`} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {m.name}
                {m.dose && <span className="font-normal text-muted-foreground"> · {m.dose}</span>}
                {active && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">active</span>}
              </p>
              <p className="text-xs text-muted-foreground">
                {m.kind} · {m.started_on} → {m.ended_on ?? "ongoing"}
                {m.schedule ? ` · ${m.schedule}` : ""}
              </p>
              {m.notes && <p className="mt-0.5 text-xs">{m.notes}</p>}
            </div>
            {owner && active && !m.ended_on && (
              <Button size="sm" variant="ghost" className="h-7 rounded-full text-xs" onClick={() => act(() => updateMedication(m.id, { ended_on: today }))}>
                Stopped today
              </Button>
            )}
            {owner && (
              <Button size="icon" variant="ghost" className="h-7 w-7 rounded-full" aria-label={`Delete ${m.name}`} onClick={() => act(() => deleteMedication(m.id))}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        );
      })}
      {owner &&
        (open ? (
          <div className="space-y-2 px-4 py-3">
            <div className="flex flex-wrap gap-2">
              <Input placeholder="Name, e.g. Mounjaro" value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-9 w-44" />
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Medication["kind"] })} className="h-9 rounded-md border bg-background px-2 text-sm">
                <option value="medication">Medication</option>
                <option value="supplement">Supplement</option>
              </select>
              <Input placeholder="Dose, e.g. 5 mg" value={form.dose ?? ""} onChange={(e) => setForm({ ...form, dose: e.target.value || null })} className="h-9 w-32" />
              <Input placeholder="Schedule, e.g. weekly, Mon" value={form.schedule ?? ""} onChange={(e) => setForm({ ...form, schedule: e.target.value || null })} className="h-9 w-44" />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              From <Input type="date" value={form.started_on ?? ""} onChange={(e) => setForm({ ...form, started_on: e.target.value })} className="h-9 w-40" />
              to <Input type="date" value={form.ended_on ?? ""} onChange={(e) => setForm({ ...form, ended_on: e.target.value || null })} className="h-9 w-40" />
              <span className="text-xs text-muted-foreground">(empty = ongoing)</span>
            </div>
            <Input placeholder="Effect you noticed (optional), e.g. much less hungry first 3 days" value={form.notes ?? ""} onChange={(e) => setForm({ ...form, notes: e.target.value || null })} className="h-9" />
            <div className="flex gap-2">
              <Button size="sm" className="rounded-full" disabled={!form.name?.trim() || !form.started_on} onClick={() => act(async () => { await createMedication(form); setForm(blank); setOpen(false); })}>
                Save
              </Button>
              <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="px-4 py-3">
            <Button size="sm" variant="secondary" className="gap-1 rounded-full" onClick={() => setOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add medication or supplement
            </Button>
          </div>
        ))}
      {error && <p className="px-4 pb-3 text-xs text-destructive">{error}</p>}
    </InsetSection>
  );
}
