import { Sparkles } from "lucide-react";
import type { MealAiAnalysis } from "@/lib/api";
import { cn } from "@/lib/utils";

const PLATE_SEGMENTS: {
  key: keyof MealAiAnalysis["plate"];
  label: string;
  bar: string;
  dot: string;
}[] = [
  { key: "veggie", label: "Veggie", bar: "bg-emerald-500", dot: "bg-emerald-500" },
  { key: "protein", label: "Protein", bar: "bg-rose-500", dot: "bg-rose-500" },
  { key: "grain", label: "Grain", bar: "bg-amber-500", dot: "bg-amber-500" },
  { key: "other", label: "Other", bar: "bg-slate-400", dot: "bg-slate-400" },
];

const MACRO_LABELS: Record<MealAiAnalysis["dominant_macro"], string> = {
  carb: "Carb-heavy",
  protein: "Protein-forward",
  fat: "Fat-heavy",
};

export function MealAiNotes({
  analysis,
  className,
}: {
  analysis: MealAiAnalysis;
  className?: string;
}) {
  const plateTotal =
    analysis.plate.veggie +
    analysis.plate.protein +
    analysis.plate.grain +
    analysis.plate.other;

  return (
    <div
      className={cn(
        "mt-3 space-y-3 rounded-xl border border-border/60 bg-muted/40 p-3",
        className,
      )}
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        AI notes
      </div>

      {analysis.description && (
        <p className="text-sm leading-relaxed text-foreground">
          {analysis.description}
        </p>
      )}

      {plateTotal > 0 && (
        <div className="space-y-2">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
            {PLATE_SEGMENTS.map((seg) => {
              const value = analysis.plate[seg.key];
              if (value <= 0) return null;
              return (
                <div
                  key={seg.key}
                  className={seg.bar}
                  style={{ width: `${(value / plateTotal) * 100}%` }}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {PLATE_SEGMENTS.map((seg) => (
              <span
                key={seg.key}
                className="flex items-center gap-1.5 text-xs text-muted-foreground"
              >
                <span className={cn("h-2 w-2 rounded-full", seg.dot)} />
                {seg.label} {Math.round(analysis.plate[seg.key])}%
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
          {MACRO_LABELS[analysis.dominant_macro]}
        </span>
        {analysis.balance_score > 0 && (
          <span className="inline-flex items-center rounded-full border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
            Balance {analysis.balance_score}/5
          </span>
        )}
        {typeof analysis.calories_kcal === "number" &&
          analysis.calories_kcal > 0 && (
            <span className="inline-flex items-center rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-600">
              ~{analysis.calories_kcal} kcal
            </span>
          )}
      </div>

      {analysis.macros_grams &&
        (analysis.macros_grams.carb > 0 ||
          analysis.macros_grams.protein > 0 ||
          analysis.macros_grams.fat > 0) && (
          <p className="text-xs text-muted-foreground">
            Est. grams · Carbs {Math.round(analysis.macros_grams.carb)}g ·
            Protein {Math.round(analysis.macros_grams.protein)}g · Fat{" "}
            {Math.round(analysis.macros_grams.fat)}g
          </p>
        )}

      {(analysis.macros.carb > 0 ||
        analysis.macros.protein > 0 ||
        analysis.macros.fat > 0) && (
        <p className="text-xs text-muted-foreground">
          Carbs {Math.round(analysis.macros.carb)}% · Protein{" "}
          {Math.round(analysis.macros.protein)}% · Fat{" "}
          {Math.round(analysis.macros.fat)}%
        </p>
      )}

      {analysis.balance && (
        <p className="text-sm text-foreground">{analysis.balance}</p>
      )}

      {analysis.recommendations.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Recommendations
          </p>
          <ul className="list-disc space-y-1 pl-4 text-sm text-foreground">
            {analysis.recommendations.map((rec, i) => (
              <li key={i}>{rec}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
