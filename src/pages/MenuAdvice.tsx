import { ArrowLeft, Camera, Flame, Leaf, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AppShell, InsetSection } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getMenuAdvice, type MenuAdvice } from "@/lib/api";
import { cn } from "@/lib/utils";

const FIT = {
  good: "bg-emerald-100 text-emerald-800",
  ok: "bg-amber-100 text-amber-800",
  poor: "bg-rose-100 text-rose-800",
} as const;

/** Menu photo → the dishes ranked against the dietitian's goals, and one pick. Logs nothing. */
export function MenuAdvicePage() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [notes, setNotes] = useState("");
  const [advice, setAdvice] = useState<MenuAdvice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    setAdvice(null);
    try {
      const form = new FormData();
      for (const f of files.slice(0, 3)) form.append("photos", f);
      if (notes.trim()) form.append("notes", notes.trim());
      setAdvice(await getMenuAdvice(form));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the menu");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      title="What to order"
      subtitle="Photograph the menu; dishes are ranked against your dietitian's goals."
      action={
        <Button asChild variant="ghost" size="sm" className="gap-1">
          <Link to="/meals">
            <ArrowLeft className="h-4 w-4" /> Meals
          </Link>
        </Button>
      }
    >
      <InsetSection label="Menu photos (up to 3)">
        <div className="space-y-3 p-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 3))}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" className="gap-1.5 rounded-full" onClick={() => fileRef.current?.click()}>
              <Camera className="h-4 w-4" /> {files.length ? `${files.length} photo${files.length > 1 ? "s" : ""}` : "Choose photos"}
            </Button>
            <Input placeholder="Anything to know? e.g. not very hungry, sharing starters" value={notes} onChange={(e) => setNotes(e.target.value)} className="h-9 min-w-[220px] flex-1" />
            <Button className="gap-1.5 rounded-full" disabled={!files.length || busy} onClick={run}>
              <Sparkles className="h-4 w-4" /> {busy ? "Reading the menu…" : "Rank dishes"}
            </Button>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </InsetSection>

      {advice && (
        <>
          {advice.pick && (
            <div className="mb-5 rounded-2xl bg-primary/10 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-primary">Pick</p>
              <p className="text-lg font-semibold">{advice.pick.name}</p>
              <p className="text-sm">{advice.pick.why}</p>
              {advice.pick.tweak && <p className="mt-1 text-sm text-muted-foreground">Tip: {advice.pick.tweak}</p>}
              <p className="mt-2 text-xs text-muted-foreground">
                {advice.context.meal_type} at {advice.context.local_time} · eaten today ≈ {advice.context.eaten_today.kcal} kcal,{" "}
                {advice.context.eaten_today.protein_g} g protein
              </p>
            </div>
          )}
          <InsetSection label={`Dishes${advice.restaurant ? ` · ${advice.restaurant}` : ""}`}>
            {advice.dishes.map((d) => (
              <div key={d.name} className="flex items-start gap-3 border-b border-border/60 px-4 py-3 text-sm last:border-b-0">
                <span className={cn("mt-0.5 rounded-full px-2 py-0.5 text-xs font-medium", FIT[d.fit])}>{d.fit}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {d.name}
                    {d.translation && d.translation !== d.name && <span className="font-normal text-muted-foreground"> · {d.translation}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">{d.why}</p>
                </div>
                <div className="shrink-0 text-right text-xs text-muted-foreground">
                  {d.est_kcal != null && <p>~{d.est_kcal} kcal</p>}
                  {d.est_protein_g != null && <p>{d.est_protein_g} g protein</p>}
                  <p className="flex justify-end gap-1">
                    {d.veg_rich && <Leaf className="h-3.5 w-3.5 text-emerald-600" aria-label="vegetable-rich" />}
                    {d.heavy && <Flame className="h-3.5 w-3.5 text-orange-600" aria-label="heavy" />}
                  </p>
                </div>
              </div>
            ))}
          </InsetSection>
          {advice.caveats && <p className="text-xs text-muted-foreground">{advice.caveats} Estimates; nothing was logged.</p>}
        </>
      )}
    </AppShell>
  );
}
