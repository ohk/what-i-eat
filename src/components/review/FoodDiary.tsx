import { Check, Leaf, MessageCircle, Moon, X, MapPin } from "lucide-react";
import { AuthPhoto } from "@/components/AuthPhoto";
import type { GoalKey, GoalWeek, WeekDayReview, WeekMealReview, WeekReview } from "@/lib/api";
import { cn } from "@/lib/utils";
import { fmtGoalValue, weekday, awayLabel } from "./format";
import type { MealRef } from "./MealDetail";

const SLOTS = ["Breakfast", "Lunch", "Snack", "Dinner"] as const;

function slotOf(meal: WeekMealReview): string {
  return (SLOTS as readonly string[]).includes(meal.meal_type) ? meal.meal_type : "Other";
}

function MealCell({
  meal,
  highlighted,
  viewerTz,
  onOpen,
}: {
  meal: WeekMealReview;
  highlighted: boolean;
  viewerTz: string;
  onOpen: () => void;
}) {
  const cover = meal.photos[0];
  const away = awayLabel(meal, viewerTz);
  if (meal.skipped) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="w-full rounded-lg border border-dashed border-border px-2 py-2 text-left text-xs text-muted-foreground hover:bg-muted/50"
      >
        <span className="font-medium tabular-nums">{meal.time}</span> · Skipped
        {away && <span className="block text-[0.625rem]">{away}</span>}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "group w-full overflow-hidden rounded-lg bg-background text-left ring-1 ring-border/60 transition hover:ring-primary/60",
        highlighted && "ring-2 ring-primary",
      )}
      title={meal.description ?? meal.user_notes ?? meal.meal_type}
    >
      <div className="relative aspect-[4/3] w-full bg-muted">
        {cover ? (
          <AuthPhoto id={cover.id} rotation={cover.rotation} className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full items-center justify-center px-1 text-center text-[0.6875rem] leading-tight text-muted-foreground">
            {meal.description ?? meal.user_notes ?? "No photo"}
          </span>
        )}
        <span
          className={cn(
            "absolute left-1 top-1 rounded px-1 py-px text-[0.625rem] font-semibold tabular-nums",
            meal.late ? "bg-amber-400 text-amber-950" : "bg-black/60 text-white",
          )}
        >
          {meal.late && <Moon className="mr-0.5 inline h-2.5 w-2.5 align-[-1px]" aria-label="Late" />}
          {meal.time}
        </span>
        {meal.comment_count > 0 && (
          <span className="absolute right-1 top-1 inline-flex items-center gap-0.5 rounded bg-black/60 px-1 py-px text-[0.625rem] font-semibold text-white">
            <MessageCircle className="h-2.5 w-2.5" />
            {meal.comment_count}
          </span>
        )}
      </div>
      <div className="px-1.5 py-1">
        {meal.analyzed && meal.kcal != null ? (
          <p className="truncate text-[0.6875rem] tabular-nums">
            <span className="font-semibold">{meal.kcal}</span>
            <span className="text-muted-foreground"> kcal · P{meal.protein_g ?? "–"}</span>
          </p>
        ) : (
          <p className="text-[0.6875rem] text-muted-foreground">No estimate</p>
        )}
        {away && (
          <p className="flex items-center gap-0.5 truncate text-[0.625rem] text-sky-700" title={`Eaten at ${away} (local time there)`}>
            <MapPin className="h-2.5 w-2.5 shrink-0" aria-hidden />
            {away}
          </p>
        )}
        <div className="flex items-center gap-1">
          {meal.veg_rich && <Leaf className="h-3 w-3 text-emerald-600" aria-label="Vegetable-rich" />}
          {meal.ultra_processed && (
            <span className="rounded bg-rose-500/10 px-1 text-[0.5625rem] font-semibold text-rose-800" title="Mostly ultra-processed">
              UPF
            </span>
          )}
          {(meal.nutrition_source === "dietitian" || meal.nutrition_source === "owner") && (
            <span
              className="rounded bg-sky-500/15 px-1 text-[0.5625rem] font-semibold text-sky-800"
              title={`Numbers corrected by ${meal.nutrition_source}${meal.ai_estimate?.kcal != null ? ` (AI: ${meal.ai_estimate.kcal} kcal)` : ""}`}
            >
              Fixed
            </span>
          )}
          {meal.estimate_source === "text" && meal.nutrition_source === "ai" && (
            <span className="rounded bg-violet-500/15 px-1 text-[0.5625rem] font-semibold text-violet-900" title="No photo: estimated from the description (low confidence)">
              Text
            </span>
          )}
          {meal.created_by === "agent" && (
            <span className="rounded bg-muted px-1 text-[0.5625rem] font-semibold text-foreground/70" title="Logged by the AI agent">
              Agent
            </span>
          )}
          {meal.dietitian_notes && (
            <span className="rounded bg-primary/10 px-1 text-[0.5625rem] font-semibold text-primary" title="Has your note">
              Note
            </span>
          )}
          {meal.hunger_before != null && meal.hunger_before >= 4 && (
            <span className="rounded bg-amber-500/15 px-1 text-[0.5625rem] font-semibold text-amber-900" title={`Hunger before ${meal.hunger_before}/5`}>
              H{meal.hunger_before}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

function GoalCell({ day, goal, text }: { day: WeekDayReview; goal?: GoalWeek; text: string }) {
  const status = goal ? day.goals[goal.key] : undefined;
  const met = status?.met;
  return (
    <span className="inline-flex items-center justify-center gap-1 tabular-nums">
      {text}
      {met === true && <Check className="h-3 w-3 text-emerald-600" strokeWidth={3} aria-label="met" />}
      {met === false && <X className="h-3 w-3 text-rose-600" strokeWidth={3} aria-label="missed" />}
    </span>
  );
}

interface TotalRow {
  label: string;
  goal?: GoalKey;
  value: (d: WeekDayReview) => string | null;
}

const TOTAL_ROWS: TotalRow[] = [
  {
    label: "Calories",
    goal: "kcal_max",
    // "≥" marks an incomplete day (fewer meals than the target, or some unanalyzed): a floor, not the full intake.
    value: (d) => (d.analyzed_meals ? `${d.intake_complete === false && !d.is_today ? "≥" : ""}${d.totals.kcal.toLocaleString()}` : null),
  },
  { label: "Protein", goal: "protein_g", value: (d) => (d.analyzed_meals ? `${d.totals.protein_g} g` : null) },
  { label: "Carbs / Fat", value: (d) => (d.analyzed_meals ? `${d.totals.carb_g} / ${d.totals.fat_g} g` : null) },
  { label: "Fiber", goal: "fiber_g", value: (d) => (d.fiber_meals ? `${d.totals.fiber_g} g` : null) },
  { label: "Veg-rich meals", goal: "veg_meals", value: (d) => (d.meals.length ? String(d.veg_meals) : null) },
  { label: "Last meal", goal: "last_meal_by", value: (d) => d.last_meal },
  { label: "Water", goal: "water_ml", value: (d) => (d.water_ml != null ? `${(d.water_ml / 1000).toFixed(1)} L` : null) },
  { label: "Steps", goal: "steps", value: (d) => (d.health.steps != null ? Math.round(d.health.steps).toLocaleString() : null) },
  { label: "Sleep", goal: "sleep_h", value: (d) => (d.health.sleep_hours != null ? `${d.health.sleep_hours.toFixed(1)} h` : null) },
  {
    label: "Workout",
    value: (d) =>
      d.workouts.length
        ? d.workouts.map((w) => `${w.type}${w.duration_min ? ` ${Math.round(w.duration_min)}′` : ""}`).join(", ")
        : null,
  },
  {
    label: "Check-in",
    value: (d) => {
      const c = d.checkin;
      if (!c) return null;
      const parts = [
        c.energy != null ? `Energy ${c.energy}` : null,
        c.stress != null ? `Stress ${c.stress}` : null,
        c.digestion != null ? `Gut ${c.digestion}` : null,
        c.alcohol_drinks ? `Alcohol ${c.alcohol_drinks}` : null,
        ...c.symptoms,
      ].filter(Boolean);
      return parts.join(" · ") || "✓";
    },
  },
];

export function FoodDiary({
  review,
  highlight,
  onOpen,
}: {
  review: WeekReview;
  highlight: Set<string>;
  onOpen: (ref: MealRef) => void;
}) {
  const days = review.days;
  const slots = [...SLOTS, ...(days.some((d) => d.meals.some((m) => slotOf(m) === "Other")) ? ["Other"] : [])];
  const goalByKey = new Map(review.goals.map((g) => [g.key, g]));
  const labelCol = "sticky left-0 z-10 bg-card";

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[920px] table-fixed border-collapse">
        <colgroup>
          <col className="w-[104px]" />
          {days.map((d) => (
            <col key={d.date} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th className={cn(labelCol, "px-3 py-2")} />
            {days.map((d) => {
              const hl = highlight.has(d.date);
              return (
                <th
                  key={d.date}
                  className={cn(
                    "px-1 py-2 text-left align-bottom",
                    hl && "bg-primary/10",
                    d.is_future && "opacity-40",
                  )}
                >
                  <p className={cn("text-sm font-semibold", d.is_today && "text-primary")}>
                    {weekday(d.date)} {d.is_today && <span className="text-[0.6875rem] font-medium">· today</span>}
                  </p>
                  <p className="text-xs font-normal text-muted-foreground">{weekday(d.date, "MMM d")}</p>
                  {d.meals.some((m) => m.tz && m.tz !== review.timezone) && d.cities.length > 0 && (
                    <p className="flex items-center gap-0.5 truncate text-[0.6875rem] font-medium text-sky-700">
                      <MapPin className="h-3 w-3 shrink-0" aria-hidden />
                      {d.cities.join(" → ")}
                    </p>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => (
            <tr key={slot} className="border-t border-border/60 align-top">
              <th scope="row" className={cn(labelCol, "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground")}>
                {slot}
              </th>
              {days.map((d) => {
                const meals = d.meals.filter((m) => slotOf(m) === slot);
                const hl = highlight.has(d.date);
                return (
                  <td key={d.date} className={cn("px-1 py-1.5", hl && "bg-primary/10", d.is_future && "opacity-40")}>
                    <div className="space-y-1.5">
                      {meals.map((m) => (
                        <MealCell
                          key={m.id}
                          meal={m}
                          highlighted={highlight.has(m.id)}
                          viewerTz={review.timezone}
                          onOpen={() => onOpen({ meal: m, date: d.date })}
                        />
                      ))}
                      {!meals.length && !d.is_future && (
                        <span className="block py-3 text-center text-xs text-muted-foreground/60">—</span>
                      )}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
          {TOTAL_ROWS.map((row, i) => {
            // Disabled goals still show the raw number, just without ✓/✗.
            const goal = row.goal ? goalByKey.get(row.goal) : undefined;
            const values = days.map((d) => (d.is_future ? null : row.value(d)));
            if (values.every((v) => v == null)) return null;
            return (
              <tr key={row.label} className={cn("border-t border-border/60 text-xs", i === 0 && "border-t-2 border-border")}>
                <th scope="row" className={cn(labelCol, "px-3 py-1.5 text-left font-medium text-muted-foreground")}>
                  {row.label}
                  {goal && (
                    <span className="block text-[0.625rem] font-normal">
                      goal {goal.direction === "min" ? "≥" : "≤"} {fmtGoalValue(goal, goal.target)}
                    </span>
                  )}
                </th>
                {days.map((d, j) => (
                  <td key={d.date} className={cn("px-1 py-1.5 text-center leading-tight", highlight.has(d.date) && "bg-primary/10")}>
                    {values[j] == null ? (
                      <span className="text-muted-foreground/60">—</span>
                    ) : (
                      <GoalCell day={d} goal={goal} text={values[j]!} />
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Meals of the week in chronological order (for prev/next in the detail view). */
export function mealRefs(review: WeekReview): MealRef[] {
  return review.days.flatMap((d) => d.meals.map((meal) => ({ meal, date: d.date })));
}
