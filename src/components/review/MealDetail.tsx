import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { AuthPhoto } from "@/components/AuthPhoto";
import { MealComments } from "@/components/MealComments";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { updateMeal, type Role, type WeekMealReview, browserTimeZone } from "@/lib/api";
import { cn } from "@/lib/utils";
import { LOCATION_LABEL, weekday, awayLabel } from "./format";

const PLATE = [
  { key: "veggie", label: "Veg", className: "bg-emerald-500" },
  { key: "protein", label: "Protein", className: "bg-rose-500" },
  { key: "grain", label: "Grain", className: "bg-amber-500" },
  { key: "other", label: "Other", className: "bg-slate-400" },
] as const;

export function PlateBar({
  plate,
  showLegend = true,
}: {
  plate: { veggie: number; protein: number; grain: number; other: number };
  showLegend?: boolean;
}) {
  const total = plate.veggie + plate.protein + plate.grain + plate.other;
  if (total <= 0) return null;
  return (
    <div className="space-y-1.5">
      <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full">
        {PLATE.map((seg) =>
          plate[seg.key] > 0 ? (
            <div key={seg.key} className={seg.className} style={{ width: `${(plate[seg.key] / total) * 100}%` }} />
          ) : null,
        )}
      </div>
      {showLegend && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {PLATE.map((seg) => (
            <span key={seg.key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className={cn("h-2 w-2 rounded-full", seg.className)} />
              {seg.label} {Math.round((plate[seg.key] / total) * 100)}%
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/60 px-2.5 py-1.5">
      <p className="text-[0.6875rem] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-sm font-semibold tabular-nums">{value}</p>
    </div>
  );
}

const HUNGER = ["", "Not hungry", "Slightly hungry", "Hungry", "Very hungry", "Starving"];
const FULLNESS = ["", "Still hungry", "Satisfied", "Comfortably full", "Very full", "Overfull"];

export interface MealRef {
  meal: WeekMealReview;
  date: string;
}

export function MealDetailDialog({
  current,
  list,
  role,
  onNavigate,
  onClose,
  onMealUpdated,
}: {
  current: MealRef | null;
  list: MealRef[];
  role: Role;
  onNavigate: (ref: MealRef) => void;
  onClose: () => void;
  onMealUpdated: (meal: WeekMealReview) => void;
}) {
  const meal = current?.meal;
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(meal?.dietitian_notes ?? "");
    setSaveError(null);
  }, [meal?.id, meal?.dietitian_notes]);

  const idx = current ? list.findIndex((r) => r.meal.id === current.meal.id) : -1;
  const prev = idx > 0 ? list[idx - 1] : null;
  const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (e.key === "ArrowLeft" && prev) onNavigate(prev);
      if (e.key === "ArrowRight" && next) onNavigate(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, prev, next, onNavigate]);

  async function saveNote() {
    if (!meal) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await updateMeal(meal.id, { dietitian_notes: draft.trim() || null });
      onMealUpdated({ ...meal, dietitian_notes: updated.dietitian_notes });
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  const context: string[] = [];
  if (meal) {
    if (meal.hunger_before != null) context.push(`Before: ${HUNGER[meal.hunger_before]} (${meal.hunger_before}/5)`);
    if (meal.fullness_after != null) context.push(`After: ${FULLNESS[meal.fullness_after]} (${meal.fullness_after}/5)`);
    if (meal.location) context.push(LOCATION_LABEL[meal.location] ?? meal.location);
    if (meal.mood) context.push(`Mood: ${meal.mood}`);
    if (meal.portion_pct != null) context.push(`Ate ${meal.portion_pct}% of plate`);
  }

  return (
    <Dialog open={!!current} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-2xl gap-0 overflow-y-auto p-0">
        {meal && current && (
          <div>
            {meal.photos.length > 0 && (
              <div className="flex snap-x snap-mandatory gap-1 overflow-x-auto bg-black">
                {meal.photos.map((p) => (
                  <div key={p.id} className="flex h-72 w-full shrink-0 snap-center items-center justify-center sm:h-80">
                    <AuthPhoto id={p.id} rotation={p.rotation} className="max-h-full max-w-full object-contain" />
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-4 p-5">
              <div className="flex items-start justify-between gap-3 pr-6">
                <div>
                  <DialogTitle className="text-lg">
                    {weekday(current.date, "EEEE")} · {meal.time} · {meal.meal_type}
                  </DialogTitle>
                  {awayLabel(meal, browserTimeZone() ?? "") && (
                    <p className="mt-0.5 text-sm text-sky-700">
                      Eaten at {awayLabel(meal, browserTimeZone() ?? "")} (local time there)
                    </p>
                  )}
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {meal.skipped && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">Skipped</span>}
                    {meal.late && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-900">Late</span>}
                    {meal.ultra_processed && <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-xs font-medium text-rose-800">Ultra-processed</span>}
                    {meal.veg_rich && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-900">Veg-rich</span>}
                    {meal.photos.length > 1 && <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{meal.photos.length} photos — swipe</span>}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="secondary" size="icon" className="h-8 w-8 rounded-full" disabled={!prev} onClick={() => prev && onNavigate(prev)} aria-label="Previous meal">
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button variant="secondary" size="icon" className="h-8 w-8 rounded-full" disabled={!next} onClick={() => next && onNavigate(next)} aria-label="Next meal">
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {meal.description && <p className="text-sm leading-relaxed">{meal.description}</p>}

              {meal.analyzed ? (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  <Fact label="Energy" value={meal.kcal != null ? `${meal.kcal} kcal` : "—"} />
                  <Fact label="Protein" value={meal.protein_g != null ? `${meal.protein_g} g` : "—"} />
                  <Fact label="Carbs" value={meal.carb_g != null ? `${meal.carb_g} g` : "—"} />
                  <Fact label="Fat" value={meal.fat_g != null ? `${meal.fat_g} g` : "—"} />
                  <Fact label="Fiber" value={meal.fiber_g != null ? `${meal.fiber_g} g` : "—"} />
                  <Fact label="Balance" value={meal.balance_score != null ? `${meal.balance_score}/5` : "—"} />
                  {(meal.sugar_g != null || meal.sodium_mg != null) && (
                    <>
                      <Fact label="Sugar" value={meal.sugar_g != null ? `${meal.sugar_g} g` : "—"} />
                      <Fact label="Sodium" value={meal.sodium_mg != null ? `${meal.sodium_mg} mg` : "—"} />
                    </>
                  )}
                </div>
              ) : (
                !meal.skipped && <p className="text-sm text-muted-foreground">No AI estimate for this meal.</p>
              )}

              {context.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {context.map((c) => (
                    <span key={c} className="rounded-full border border-border px-2.5 py-0.5 text-xs">
                      {c}
                    </span>
                  ))}
                </div>
              )}

              {meal.user_notes && (
                <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
                  <span className="font-medium">Client note: </span>
                  {meal.user_notes}
                </p>
              )}

              {meal.plate && <PlateBar plate={meal.plate} />}

              {meal.items.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {meal.items.map((item, i) => (
                    <span key={i} className="rounded-full border border-border px-2 py-0.5 text-xs">
                      {item}
                    </span>
                  ))}
                </div>
              )}

              {meal.recommendations.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">AI suggestions</p>
                  <ul className="list-disc space-y-0.5 pl-4 text-sm text-muted-foreground">
                    {meal.recommendations.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {role === "dietitian" ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your note on this meal</p>
                  <Textarea
                    placeholder="Visible to the client and their agent"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    className="min-h-[64px] rounded-xl border-0 bg-muted"
                  />
                  <div className="flex items-center gap-2">
                    <Button size="sm" className="rounded-full" disabled={saving || draft === (meal.dietitian_notes ?? "")} onClick={saveNote}>
                      {saving ? "Saving…" : "Save note"}
                    </Button>
                    {saveError && <p className="text-xs text-destructive">{saveError}</p>}
                  </div>
                </div>
              ) : (
                meal.dietitian_notes && (
                  <p className="text-sm">
                    <span className="font-medium">Dietitian: </span>
                    {meal.dietitian_notes}
                  </p>
                )
              )}

              <MealComments key={meal.id} mealId={meal.id} role={role} />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
