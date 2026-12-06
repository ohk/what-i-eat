import { Check, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createPortion, deletePortion, getPortions, getRole, updatePortion, type FoodPortion, type FoodPortionInput } from "@/lib/api";

const empty: FoodPortionInput = { name: "", grams: undefined, kcal: null, protein_g: null, carb_g: null, fat_g: null, notes: null, aliases: [] };
const num = (v: string) => (v.trim() === "" ? null : Number(v));

function Fields({ value, onChange }: { value: FoodPortionInput; onChange: (v: FoodPortionInput) => void }) {
  const f = (k: keyof FoodPortionInput, label: string, unit: string, w = "w-16") => (
    <label className="flex items-center gap-1 text-xs text-muted-foreground">
      {label}
      <Input type="number" inputMode="decimal" value={(value[k] as number | null | undefined) ?? ""} onChange={(e) => onChange({ ...value, [k]: num(e.target.value) })} className={`h-8 ${w}`} />
      {unit}
    </label>
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input placeholder="Food, e.g. mantı" value={value.name ?? ""} onChange={(e) => onChange({ ...value, name: e.target.value })} className="h-8 w-40" />
      <Input
        placeholder="Other names (comma-separated)"
        value={(value.aliases ?? []).join(", ")}
        onChange={(e) => onChange({ ...value, aliases: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })}
        className="h-8 w-48"
      />
      {f("grams", "portion", "g", "w-20")}
      {f("kcal", "", "kcal", "w-20")}
      {f("protein_g", "P", "g")}
      {f("carb_g", "C", "g")}
      {f("fat_g", "F", "g")}
      <Input placeholder="Note, e.g. with yogurt and butter sauce" value={value.notes ?? ""} onChange={(e) => onChange({ ...value, notes: e.target.value || null })} className="h-8 min-w-[200px] flex-1" />
    </div>
  );
}

/**
 * The personal portion library: approved entries anchor the AI's estimates
 * ("his mantı portion ≈ 350 g"). The owner's agent can suggest; the dietitian approves.
 */
export function PortionLibrary() {
  const role = getRole();
  const [items, setItems] = useState<FoodPortion[] | null>(null);
  const [draft, setDraft] = useState<FoodPortionInput>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState<FoodPortionInput>(empty);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => getPortions().then(setItems).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  if (!items) return error ? <p className="text-sm text-destructive">{error}</p> : null;
  const canApprove = role === "dietitian" || role === "owner";
  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-sm text-muted-foreground">
        His usual portions of recurring foods. Approved ones are given to the meal analyzer as a starting point, so a
        photo of mantı starts from "his mantı ≈ 350 g" instead of a generic guess.
        {role !== "dietitian" && " Entries you add are suggestions until the dietitian approves them."}
      </p>
      <div className="inset-group">
        {items.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No portions yet.</p>}
        {items.map((p) =>
          editing === p.id ? (
            <div key={p.id} className="space-y-2 border-t border-border/60 px-4 py-3 first:border-t-0">
              <Fields value={edit} onChange={setEdit} />
              <div className="flex gap-2">
                <Button size="sm" className="rounded-full" disabled={busy} onClick={() => run(async () => { await updatePortion(p.id, edit); setEditing(null); })}>
                  Save
                </Button>
                <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div key={p.id} className="flex flex-wrap items-center gap-2 border-t border-border/60 px-4 py-3 first:border-t-0">
              <div className="min-w-[200px] flex-1">
                <p className="font-medium">
                  {p.name} <span className="font-normal text-muted-foreground">· {p.grams} g</span>
                  {p.status === "suggested" && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">suggested by {p.created_by}</span>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {[p.kcal != null && `${Math.round(p.kcal)} kcal`, p.protein_g != null && `P ${p.protein_g} g`, p.carb_g != null && `C ${p.carb_g} g`, p.fat_g != null && `F ${p.fat_g} g`, p.aliases.length && `also: ${p.aliases.join(", ")}`, p.notes]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {p.status === "suggested" && canApprove && (
                <Button size="sm" variant="secondary" className="h-8 gap-1 rounded-full" disabled={busy} onClick={() => run(() => updatePortion(p.id, { status: "approved" }))}>
                  <Check className="h-3.5 w-3.5" /> Approve
                </Button>
              )}
              {canApprove && (
                <Button size="sm" variant="ghost" className="h-8 rounded-full" onClick={() => { setEditing(p.id); setEdit({ name: p.name, aliases: p.aliases, grams: p.grams, kcal: p.kcal, protein_g: p.protein_g, carb_g: p.carb_g, fat_g: p.fat_g, notes: p.notes }); }}>
                  Edit
                </Button>
              )}
              {canApprove && (
                <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full" aria-label={`Delete ${p.name}`} disabled={busy} onClick={() => run(() => deletePortion(p.id))}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          ),
        )}
        <div className="space-y-2 border-t border-border/60 px-4 py-3 first:border-t-0">
          <Fields value={draft} onChange={setDraft} />
          <Button
            size="sm"
            variant="secondary"
            className="gap-1 rounded-full"
            disabled={busy || !draft.name?.trim() || !draft.grams}
            onClick={() => run(async () => { await createPortion(draft); setDraft(empty); })}
          >
            <Plus className="h-3.5 w-3.5" /> {role === "dietitian" ? "Add portion" : "Suggest portion"}
          </Button>
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
