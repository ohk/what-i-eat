import { formatDistanceToNow, parseISO } from "date-fns";
import { Check, Minus, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getPlan, getRole, savePlan, type MealPlan, type MealTemplate, type PlanReview } from "@/lib/api";
import { PRESET_MEAL_TYPES } from "@/lib/meal-types";
import { cn } from "@/lib/utils";

const blank = (meal_type: string): MealTemplate => ({
  meal_type,
  title: null,
  min_protein_g: null,
  max_kcal: null,
  min_fiber_g: null,
  veg_rich: false,
  notes: null,
});

const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v));
const listText = (l: string[]) => l.join(", ");
const parseList = (t: string) =>
  t
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

function NumField({ label, value, onChange, unit }: { label: string; value: number | null; onChange: (v: number | null) => void; unit: string }) {
  return (
    <label className="text-xs font-medium text-muted-foreground">
      {label}
      <div className="mt-1 flex items-center gap-1">
        <Input type="number" inputMode="numeric" value={value ?? ""} onChange={(e) => onChange(numOrNull(e.target.value))} className="h-8 w-20" />
        <span className="text-xs">{unit}</span>
      </div>
    </label>
  );
}

/** The dietitian's per-meal templates and favour/limit foods (PUT /api/plan). */
export function MealPlanEditor({ onSaved }: { onSaved: () => void }) {
  const role = getRole();
  const canEdit = role === "dietitian" || role === "owner";
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [favour, setFavour] = useState("");
  const [limit, setLimit] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    getPlan()
      .then((p) => {
        setPlan(p);
        setFavour(listText(p.favour));
        setLimit(listText(p.limit));
      })
      .catch((e) => setError(e.message));
  }, []);

  if (!plan) return error ? <p className="text-sm text-destructive">{error}</p> : null;

  const update = (next: Partial<MealPlan>) => {
    setPlan({ ...plan, ...next });
    setDirty(true);
  };
  const setTpl = (i: number, patch: Partial<MealTemplate>) =>
    update({ templates: plan.templates.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const unused = PRESET_MEAL_TYPES.filter((m) => !plan.templates.some((t) => t.meal_type.toLowerCase() === m.toLowerCase()));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const saved = await savePlan(
        { templates: plan!.templates, favour: parseList(favour), limit: parseList(limit), sample_day: plan!.sample_day },
        reason.trim() || undefined,
      );
      setPlan(saved);
      setFavour(listText(saved.favour));
      setLimit(listText(saved.limit));
      setDirty(false);
      setReason("");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-sm text-muted-foreground">
        A template per meal says what a good one looks like. The week review checks each logged meal against it
        ("Breakfast template hit 2 of 7 days") and counts foods from the favour and limit lists.
        {plan.updated_at && ` Last changed ${formatDistanceToNow(parseISO(plan.updated_at), { addSuffix: true })} by the ${plan.updated_by}.`}
      </p>
      <div className="inset-group">
        {plan.templates.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No meal templates yet.</p>}
        {plan.templates.map((t, i) => (
          <div key={t.meal_type} className="space-y-2 border-t border-border/60 px-4 py-3 first:border-t-0">
            <div className="flex items-center gap-2">
              <span className="font-medium">{t.meal_type}</span>
              <Input
                placeholder="Name (optional), e.g. Protein breakfast"
                value={t.title ?? ""}
                disabled={!canEdit}
                onChange={(e) => setTpl(i, { title: e.target.value || null })}
                className="h-8 max-w-xs"
              />
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="ml-auto h-8 w-8 rounded-full"
                  aria-label={`Remove ${t.meal_type} template`}
                  onClick={() => update({ templates: plan.templates.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
            <fieldset disabled={!canEdit} className="flex flex-wrap items-end gap-4">
              <NumField label="Protein at least" unit="g" value={t.min_protein_g} onChange={(v) => setTpl(i, { min_protein_g: v })} />
              <NumField label="Calories at most" unit="kcal" value={t.max_kcal} onChange={(v) => setTpl(i, { max_kcal: v })} />
              <NumField label="Fiber at least" unit="g" value={t.min_fiber_g} onChange={(v) => setTpl(i, { min_fiber_g: v })} />
              <label className="flex items-center gap-2 pb-1.5 text-sm">
                <input type="checkbox" checked={t.veg_rich} onChange={(e) => setTpl(i, { veg_rich: e.target.checked })} className="h-4 w-4 accent-primary" />
                Vegetable-rich
              </label>
            </fieldset>
            <Input
              placeholder="What it looks like, e.g. 2 eggs + white cheese + tomato & cucumber, no simit"
              value={t.notes ?? ""}
              disabled={!canEdit}
              onChange={(e) => setTpl(i, { notes: e.target.value || null })}
              className="h-8"
            />
          </div>
        ))}
        {canEdit && unused.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 px-4 py-3 first:border-t-0">
            <span className="text-xs text-muted-foreground">Add a template:</span>
            {unused.map((m) => (
              <Button key={m} size="sm" variant="secondary" className="h-7 gap-1 rounded-full px-2.5 text-xs" onClick={() => update({ templates: [...plan.templates, blank(m)] })}>
                <Plus className="h-3 w-3" /> {m}
              </Button>
            ))}
          </div>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-muted-foreground">
          Favour (comma-separated)
          <Textarea
            value={favour}
            disabled={!canEdit}
            onChange={(e) => {
              setFavour(e.target.value);
              setDirty(true);
            }}
            placeholder="lentils, çoban salad, yogurt, grilled fish"
            className="mt-1 min-h-[64px]"
          />
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          Limit (comma-separated)
          <Textarea
            value={limit}
            disabled={!canEdit}
            onChange={(e) => {
              setLimit(e.target.value);
              setDirty(true);
            }}
            placeholder="börek, simit, cola, baklava"
            className="mt-1 min-h-[64px]"
          />
        </label>
      </div>
      <label className="block text-xs font-medium text-muted-foreground">
        Sample day (optional)
        <Textarea
          value={plan.sample_day ?? ""}
          disabled={!canEdit}
          onChange={(e) => update({ sample_day: e.target.value || null })}
          placeholder="Breakfast: … · Lunch: … · Snack: … · Dinner: …"
          className="mt-1 min-h-[64px]"
        />
      </label>
      {canEdit && dirty && (
        <div className="flex flex-wrap items-center gap-2">
          <Input placeholder="Why (optional), shown to the client" value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 max-w-md" />
          <Button className="rounded-full" disabled={saving} onClick={save}>
            {saving ? "Saving…" : "Save plan"}
          </Button>
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Template hit rate per day plus favour/limit counts, for the overview. */
export function PlanAdherence({ plan, onOpenMeal }: { plan: PlanReview; onOpenMeal?: (id: string) => void }) {
  return (
    <div className="space-y-3 p-4">
      {plan.templates.map((t) => (
        <div key={t.meal_type} className="space-y-1">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span>
              <span className="font-medium">{t.title ?? t.meal_type}</span>
              <span className="text-xs text-muted-foreground"> · {t.targets}</span>
            </span>
            <span className="tabular-nums font-medium">
              {t.hit}/{t.judged} days
            </span>
          </div>
          <div className="flex gap-1">
            {t.days.map((d) => (
              <button
                key={d.date}
                type="button"
                disabled={!d.meal_ids.length || !onOpenMeal}
                onClick={() => d.meal_ids[0] && onOpenMeal?.(d.meal_ids[0])}
                title={`${d.date}: ${d.hit == null ? (d.reason === "no_meal" ? "no meal logged" : d.reason === "not_analyzed" ? "not analyzed" : d.misses.join(", ")) : d.hit ? "hit" : d.misses.join(", ")}`}
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-full",
                  d.hit === true && "bg-emerald-500 text-white",
                  d.hit === false && "bg-rose-500 text-white",
                  d.hit == null && "border border-dashed border-muted-foreground/40 text-muted-foreground",
                )}
              >
                {d.hit === true ? <Check className="h-3.5 w-3.5" /> : d.hit === false ? <X className="h-3.5 w-3.5" /> : <Minus className="h-3 w-3" />}
              </button>
            ))}
          </div>
          {t.days.some((d) => d.hit === false) && (
            <p className="text-xs text-muted-foreground">
              Missed on: {[...new Set(t.days.filter((d) => d.hit === false).flatMap((d) => d.misses))].slice(0, 3).join("; ")}
            </p>
          )}
        </div>
      ))}
      {(plan.favour.length > 0 || plan.limit.length > 0) && (
        <div className="grid gap-2 text-sm sm:grid-cols-2">
          {plan.favour.length > 0 && (
            <p>
              <span className="font-medium">Favoured foods: </span>
              {plan.favour.filter((f) => f.count).map((f) => `${f.term} ×${f.count}`).join(", ") || <span className="text-muted-foreground">none eaten</span>}
            </p>
          )}
          {plan.limit.length > 0 && (
            <p>
              <span className="font-medium">Limit-list foods: </span>
              {plan.limit.filter((f) => f.count).map((f) => `${f.term} ×${f.count}`).join(", ") || <span className="text-muted-foreground">none</span>}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
