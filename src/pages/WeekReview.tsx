import { format, formatDistanceToNow, parseISO } from "date-fns";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Lightbulb,
  Sparkles,
  ThumbsUp,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AppShell, InsetSection } from "@/components/AppShell";
import { CHART_COLORS } from "@/components/charts/theme";
import { FoodDiary, mealRefs } from "@/components/review/FoodDiary";
import { dayDate } from "@/components/review/format";
import { GoalsEditor } from "@/components/review/GoalsEditor";
import { MealPlanEditor, PlanAdherence } from "@/components/review/MealPlan";
import { HabitsCard, HabitsEditor } from "@/components/review/Habits";
import { PortionLibrary } from "@/components/review/Portions";
import { LoggingAdherenceCard, MedicationsBrief } from "@/components/review/Adherence";
import { MealDetailDialog, PlateBar, type MealRef } from "@/components/review/MealDetail";
import {
  AttentionList,
  KeyNumbers,
  ReflectionCard,
  WellbeingCard,
} from "@/components/review/Overview";
import { EnergyChart } from "@/components/review/ReviewCharts";
import { GoalScore, GoalScorecard } from "@/components/review/Scorecard";
import { TrendsView } from "@/components/review/TrendsView";
import { CheckinTrendsView } from "@/components/review/CheckinTrends";
import { VisitsCard } from "@/components/review/Visits";
import { EnergyBalanceCard } from "@/components/review/EnergyBalance";
import {
  GlassActionButton,
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassTabs,
} from "@/components/liquid-glass";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  clearAccessKey,
  generateWeekSummary,
  getRole,
  getWeekReview,
  reanalyzeMeals,
  saveWeekNote,
  generateNoteDraft,
  type AttentionItem,
  type WeekAiSummary,
  type WeekMealReview,
  type WeekReview,
} from "@/lib/api";
import { cn } from "@/lib/utils";

/** Shown when meals in the window have photos but no nutrition estimate. */
function AnalysisBanner({ review, role, onDone }: { review: WeekReview; role: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const n = review.summary.meals_unanalyzed;
  if (!n) return null;
  async function retry() {
    setBusy(true);
    setResult(null);
    try {
      const r = await reanalyzeMeals({
        from: `${review.week_start}T00:00:00Z`,
        to: `${review.week_end}T23:59:59Z`,
        limit: 10,
      });
      const failed = r.results.find((x) => !x.ok);
      setResult(
        `${r.analyzed} analyzed${r.failed ? `, ${r.failed} failed${failed?.error ? ` (${failed.error})` : ""}` : ""}${r.remaining ? `, ${r.remaining} left` : ""}.`,
      );
      if (r.analyzed) onDone();
    } catch (e) {
      setResult(e instanceof Error ? e.message : "Retry failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-500/10 px-4 py-3 text-sm text-amber-950">
      <p className="min-w-0 flex-1">
        <b>
          {n} meal{n === 1 ? "" : "s"} with photos {n === 1 ? "has" : "have"} no nutrition estimate
        </b>{" "}
        — calories, protein, fiber and veg goals are undercounted.{" "}
        {role === "owner" ? "Failed analyses retry automatically every few hours." : "The client's analyses retry automatically; you can also correct numbers per meal."}
        {result && <span className="block text-xs">{result}</span>}
      </p>
      {role === "owner" && (
        <Button size="sm" className="rounded-full" disabled={busy} onClick={retry}>
          {busy ? "Analyzing…" : "Retry now"}
        </Button>
      )}
    </div>
  );
}

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "diary", label: "Food diary" },
  { key: "trends", label: "Trends" },
  { key: "goals", label: "Goals" },
] as const;
type Tab = (typeof TABS)[number]["key"];

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function SummaryList({
  title,
  icon: Icon,
  items,
  iconClass,
}: {
  title: string;
  icon: typeof ThumbsUp;
  items: string[];
  iconClass: string;
}) {
  if (!items.length) return null;
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <Icon className={cn("h-3.5 w-3.5", iconClass)} aria-hidden />
        {title}
      </p>
      <ul className="space-y-1.5 text-sm leading-snug">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AiDetails({ summary }: { summary: WeekAiSummary | null }) {
  if (!summary) {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        Generate the AI analysis to get wins, concerns, suggestions and questions to ask, based on
        the goals, meals, check-ins and health data.
      </p>
    );
  }
  return (
    <div className="grid gap-4 p-4 sm:grid-cols-2">
      <SummaryList title="Going well" icon={ThumbsUp} iconClass="text-emerald-600" items={summary.wins} />
      <SummaryList title="Worth discussing" icon={AlertTriangle} iconClass="text-amber-600" items={summary.concerns} />
      <SummaryList title="Suggestions" icon={Lightbulb} iconClass="text-primary" items={summary.suggestions} />
      <SummaryList title="Questions for the client" icon={HelpCircle} iconClass="text-muted-foreground" items={summary.questions_for_client} />
    </div>
  );
}

function Verdict({
  review,
  onGenerate,
}: {
  review: WeekReview;
  onGenerate: () => Promise<void>;
}) {
  const s = review.summary;
  const ai = review.review.ai_summary;
  const high = review.attention.filter((a) => a.severity !== "info").length;
  return (
    <div className="inset-group enter mb-6 grid gap-5 p-5 sm:p-6 md:grid-cols-[auto_1fr] md:items-center">
      <GoalScore review={review} />
      <div className="min-w-0 space-y-2 md:border-l md:border-border/60 md:pl-5">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
          <Sparkles className="h-3.5 w-3.5" aria-hidden /> 7 days in one line
        </p>
        {ai?.headline ? (
          <p className="text-lg font-semibold leading-snug tracking-[-0.02em] sm:text-xl">{ai.headline}</p>
        ) : (
          <p className="text-lg font-semibold leading-snug tracking-[-0.02em] text-muted-foreground">
            No AI summary for these 7 days yet.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Logged {s.days_logged} of {s.days_elapsed} days · {s.meals_total} meals
          {high ? ` · ${high} flag${high === 1 ? "" : "s"} to review` : " · nothing major flagged"}
          {review.review.ai_summary_at &&
            ` · AI summary ${formatDistanceToNow(parseISO(review.review.ai_summary_at), { addSuffix: true })}`}
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <GlassActionButton
            material="tinted"
            className="bg-primary text-white"
            disabled={s.meals_total === 0}
            pendingLabel="Analyzing week"
            successLabel="Summary updated"
            errorLabel="Failed, tap to retry"
            resetAfter={2600}
            resetKey={review.week_start}
            onAction={onGenerate}
          >
            {ai ? "Regenerate AI summary" : "Generate AI summary"}
          </GlassActionButton>
        </div>
      </div>
    </div>
  );
}

function WeekNoteCard({
  review,
  role,
  onSaved,
}: {
  review: WeekReview;
  role: "owner" | "dietitian";
  onSaved: (note: string | null, at: string) => void;
}) {
  const saved = review.review.dietitian_note ?? "";
  const [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [aiDraft, setAiDraft] = useState<{ text: string; at: string } | null>(
    review.review.note_draft && review.review.note_draft_at ? { text: review.review.note_draft, at: review.review.note_draft_at } : null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => setAiDraft(review.review.note_draft && review.review.note_draft_at ? { text: review.review.note_draft, at: review.review.note_draft_at } : null),
    [review.review.note_draft, review.review.note_draft_at],
  );

  async function makeDraft() {
    setDrafting(true);
    setError(null);
    try {
      const d = await generateNoteDraft(review.week_start);
      setAiDraft({ text: d.note_draft, at: d.note_draft_at });
      if (!draft.trim()) setDraft(d.note_draft);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not draft");
    } finally {
      setDrafting(false);
    }
  }

  useEffect(() => setDraft(saved), [saved, review.week_start]);

  if (role !== "dietitian") {
    return (
      <InsetSection label="Dietitian feedback">
        <p className="whitespace-pre-wrap p-4 text-sm leading-relaxed">
          {saved || <span className="text-muted-foreground">No feedback yet.</span>}
        </p>
      </InsetSection>
    );
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await saveWeekNote(review.week_start, draft);
      onSaved(res.dietitian_note, res.dietitian_note_updated_at);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <InsetSection label="Your feedback on these 7 days">
      <div className="space-y-2 p-4">
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="What went well, what to change next week… The client's agent reads this."
          className="min-h-[120px] rounded-xl border-0 bg-muted"
        />
        {aiDraft && draft.trim() !== aiDraft.text.trim() && (
          <div className="rounded-xl border border-dashed border-primary/40 bg-primary/5 p-3 text-sm">
            <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-primary">
              <Sparkles className="h-3.5 w-3.5" /> AI draft · {formatDistanceToNow(parseISO(aiDraft.at), { addSuffix: true })} · only you see this
            </p>
            <p className="line-clamp-4 whitespace-pre-wrap text-muted-foreground">{aiDraft.text}</p>
            <Button size="sm" variant="secondary" className="mt-2 h-7 rounded-full text-xs" onClick={() => setDraft(aiDraft.text)}>
              Use this draft
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" className="rounded-full" disabled={saving || draft.trim() === saved.trim()} onClick={save}>
            {saving ? "Saving…" : "Save feedback"}
          </Button>
          <Button size="sm" variant="ghost" className="gap-1 rounded-full" disabled={drafting} onClick={makeDraft}>
            <Sparkles className="h-3.5 w-3.5" /> {drafting ? "Drafting…" : aiDraft ? "New AI draft" : "Draft with AI"}
          </Button>
          {review.review.dietitian_note_updated_at && (
            <p className="text-xs text-muted-foreground">
              Saved {formatDistanceToNow(parseISO(review.review.dietitian_note_updated_at), { addSuffix: true })}
            </p>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
      </div>
    </InsetSection>
  );
}

function PlateAndMacros({ review }: { review: WeekReview }) {
  const { plate_avg, macro_pct } = review.summary;
  if (!plate_avg && !macro_pct) return null;
  return (
    <div className="space-y-4 p-4">
      {plate_avg && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Average plate by volume</p>
          <PlateBar plate={plate_avg} />
        </div>
      )}
      {macro_pct && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Calories by macro</p>
          <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full">
            {(
              [
                ["protein", CHART_COLORS.protein],
                ["carb", CHART_COLORS.carb],
                ["fat", CHART_COLORS.fat],
              ] as const
            ).map(([k, color]) => (
              <div key={k} style={{ width: `${macro_pct[k]}%`, background: color }} />
            ))}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
            {(
              [
                ["protein", "Protein", CHART_COLORS.protein, review.summary.avg_protein_g],
                ["carb", "Carbs", CHART_COLORS.carb, review.summary.avg_carb_g],
                ["fat", "Fat", CHART_COLORS.fat, review.summary.avg_fat_g],
              ] as const
            ).map(([k, label, color, grams]) => (
              <span key={k} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="h-2 w-2 rounded-full" style={{ background: color }} />
                {label} {macro_pct[k]}%{grams != null ? ` · ${grams} g/day` : ""}
              </span>
            ))}
          </div>
        </div>
      )}
      {(review.summary.avg_sugar_g != null || review.summary.ultra_processed_meals > 0) && (
        <p className="text-xs text-muted-foreground">
          {review.summary.avg_sugar_g != null && `Sugar ~${review.summary.avg_sugar_g} g/day · `}
          {review.summary.avg_sodium_mg != null && `Sodium ~${review.summary.avg_sodium_mg.toLocaleString()} mg/day · `}
          {review.summary.ultra_processed_meals} ultra-processed meal{review.summary.ultra_processed_meals === 1 ? "" : "s"}
        </p>
      )}
      {review.top_items.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Most eaten</p>
          <div className="flex flex-wrap gap-1.5">
            {review.top_items.map((item) => (
              <span key={item.name} className="rounded-full bg-muted px-2.5 py-1 text-xs">
                {item.name}
                {item.count > 1 && <span className="ml-1 font-semibold text-muted-foreground">×{item.count}</span>}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function WeekReviewPage() {
  const navigate = useNavigate();
  const role = getRole();
  const [params, setParams] = useSearchParams();
  const tab: Tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "overview") as Tab;
  const weekStart = params.get("week") ?? undefined;

  const [review, setReview] = useState<WeekReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentWeek, setCurrentWeek] = useState<string | null>(null);
  const [openMeal, setOpenMeal] = useState<MealRef | null>(null);
  const [highlight, setHighlight] = useState<{ ids: Set<string>; label: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const setQuery = useCallback(
    (patch: Record<string, string | null>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v == null) next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  useEffect(() => {
    if (!role) {
      navigate("/");
      return;
    }
    setLoading(true);
    setError(null);
    getWeekReview(weekStart)
      .then((data) => {
        setReview(data);
        if (!weekStart) setCurrentWeek(data.week_start);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [role, navigate, weekStart, reloadKey]);

  useEffect(() => {
    if (currentWeek == null && weekStart) {
      // Learn which window is the latest one without changing the view.
      getWeekReview().then((d) => setCurrentWeek(d.week_start)).catch(() => {});
    }
  }, [currentWeek, weekStart]);

  const updateMeal = useCallback((meal: WeekMealReview) => {
    setReview((prev) =>
      prev
        ? {
            ...prev,
            days: prev.days.map((d) => ({
              ...d,
              meals: d.meals.map((m) => (m.id === meal.id ? meal : m)),
            })),
          }
        : prev,
    );
    setOpenMeal((cur) => (cur && cur.meal.id === meal.id ? { ...cur, meal } : cur));
  }, []);

  const refs = useMemo(() => (review ? mealRefs(review) : []), [review]);

  // Deep link from the inbox / a notification: ?meal=<id> opens that meal.
  const mealParam = params.get("meal");
  useEffect(() => {
    if (!mealParam || !refs.length) return;
    const ref = refs.find((r) => r.meal.id === mealParam);
    if (ref) {
      setOpenMeal(ref);
      setHighlight({ ids: new Set([ref.meal.id]), label: `${ref.meal.meal_type} on ${ref.date}` });
    }
    setQuery({ meal: null });
  }, [mealParam, refs, setQuery]);

  if (!role) return null;

  function shiftWeek(days: number) {
    if (!review) return;
    setHighlight(null);
    const target = addDays(review.week_start, days);
    setQuery({ week: target === currentWeek ? null : target });
  }

  function openAttention(item: AttentionItem) {
    setHighlight({ ids: new Set([...item.dates, ...item.meal_ids]), label: item.title });
    setQuery({ tab: "diary" });
    if (item.meal_ids.length === 1) {
      const ref = refs.find((r) => r.meal.id === item.meal_ids[0]);
      if (ref) setOpenMeal(ref);
    }
  }

  async function generate() {
    if (!review) return;
    // Errors propagate so the action button shows its retry state.
    const res = await generateWeekSummary(review.week_start);
    setReview((prev) =>
      prev ? { ...prev, review: { ...prev.review, ai_summary: res.ai_summary, ai_summary_at: res.ai_summary_at } } : prev,
    );
  }

  const isCurrentWeek = !weekStart;

  return (
    <AppShell
      wide
      title="Week review"
      subtitle={
        review
          ? `${format(dayDate(review.week_start), "MMM d")} – ${format(dayDate(review.week_end), "MMM d, yyyy")}`
          : "Weekly review"
      }
      showUnits
      action={
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="hidden capitalize sm:inline-flex">
            {role}
          </Badge>
          <GlassButton
            size="sm"
            onClick={() => {
              clearAccessKey();
              navigate("/");
            }}
          >
            Lock
          </GlassButton>
        </div>
      }
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <GlassButtonGroup aria-label="Change week">
            <GlassButtonGroupItem aria-label="Previous week" className="px-0" disabled={!review || loading} onClick={() => shiftWeek(-7)}>
              <ChevronLeft />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem aria-label="Next week" className="px-0" disabled={!review || loading || isCurrentWeek} onClick={() => shiftWeek(7)}>
              <ChevronRight />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
          {!isCurrentWeek && review && (
            <GlassButton
              onClick={() => {
                setHighlight(null);
                setQuery({ week: null });
              }}
            >
              Latest 7 days
            </GlassButton>
          )}
        </div>
        <div className="flex items-center gap-2">
        {review && (
          <Link
            to={`/review/print${params.get("week") ? `?week=${params.get("week")}` : ""}`}
            className="hidden text-sm font-medium text-primary hover:underline sm:inline"
          >
            Print / PDF
          </Link>
        )}
        <GlassTabs
          aria-label="Review sections"
          size="lg"
          value={tab}
          onValueChange={(t) => {
            if (t !== "diary") setHighlight(null);
            setQuery({ tab: t === "overview" ? null : t });
          }}
          options={TABS.map((t) => ({
            value: t.key,
            label:
              t.key === "overview" && review?.attention.some((a) => a.severity === "high") ? (
                <span className="inline-flex items-center gap-1.5">
                  {t.label}
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500" aria-label="has high-priority flags" />
                </span>
              ) : (
                t.label
              ),
          }))}
        />
        </div>
      </div>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {tab === "goals" ? (
        <>
          <GoalsEditor onSaved={() => setReloadKey((k) => k + 1)} />
          <section className="mt-8">
            <p className="section-label">Habits (streak goals)</p>
            <HabitsEditor onSaved={() => setReloadKey((k) => k + 1)} />
          </section>
          <section className="mt-8">
            <p className="section-label">Meal plan</p>
            <MealPlanEditor onSaved={() => setReloadKey((k) => k + 1)} />
          </section>
          <section className="mt-8">
            <p className="section-label">Portion library</p>
            <PortionLibrary />
          </section>
        </>
      ) : tab === "trends" ? (
        review ? (
          <>
            <TrendsView end={addDays(review.week_start, 7)} />
            <CheckinTrendsView />
          </>
        ) : (
          <Skeleton className="h-96 rounded-xl" />
        )
      ) : loading && !review ? (
        <div className="space-y-3">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      ) : review ? (
        <div className={cn("transition-opacity", loading && "opacity-50")}>
          <AnalysisBanner review={review} role={role} onDone={() => setReloadKey((k) => k + 1)} />
          {tab === "overview" ? (
            <>
              <Verdict review={review} onGenerate={generate} />

              <InsetSection label="Goals · last 7 days">
                <GoalScorecard review={review} />
              </InsetSection>

              {review.habits && review.habits.length > 0 && (
                <InsetSection label="Habits · days done and streaks">
                  <HabitsCard habits={review.habits} />
                </InsetSection>
              )}

              {review.plan && review.plan.templates.length + review.plan.favour.length + review.plan.limit.length > 0 && (
                <InsetSection label="Meal plan · last 7 days">
                  <PlanAdherence
                    plan={review.plan}
                    onOpenMeal={(id) => {
                      const ref = refs.find((r) => r.meal.id === id);
                      if (ref) setOpenMeal(ref);
                    }}
                  />
                </InsetSection>
              )}

              <div className="grid gap-x-5 lg:grid-cols-2">
                <InsetSection label={`Needs attention (${review.attention.length})`}>
                  <AttentionList items={review.attention} onOpen={openAttention} />
                </InsetSection>
                <InsetSection label="AI analysis">
                  <AiDetails summary={review.review.ai_summary} />
                </InsetSection>
              </div>

              {review.summary.logging && review.summary.logging.days > 0 && (
                <div className="grid gap-x-5 lg:grid-cols-2">
                  <InsetSection label="Logging adherence">
                    <LoggingAdherenceCard logging={review.summary.logging} />
                  </InsetSection>
                  {review.medications && review.medications.length > 0 && (
                    <InsetSection label="Medications & supplements">
                      <MedicationsBrief meds={review.medications} />
                    </InsetSection>
                  )}
                </div>
              )}

              <section className="mb-5">
                <p className="section-label">Key numbers · daily averages vs previous 7 days</p>
                <KeyNumbers review={review} />
              </section>

              <InsetSection label="Energy balance & weight trajectory">
                <EnergyBalanceCard role={role} />
              </InsetSection>

              <div className="grid gap-x-5 lg:grid-cols-2">
                <InsetSection label="Daily intake by macro (kcal)">
                  <EnergyChart days={review.days} />
                </InsetSection>
                <InsetSection label="Food quality">
                  <PlateAndMacros review={review} />
                </InsetSection>
              </div>

              <div className="grid gap-x-5 lg:grid-cols-2">
                <InsetSection label="How the days felt">
                  <WellbeingCard review={review} />
                </InsetSection>
                <InsetSection label="Visits">
                  <VisitsCard start={review.week_start} end={review.week_end} role={role} />
                </InsetSection>
              </div>

              <div className="grid gap-x-5 lg:grid-cols-2">
                <InsetSection label="Client's reflection">
                  <ReflectionCard review={review} />
                </InsetSection>
                <WeekNoteCard
                  review={review}
                  role={role}
                  onSaved={(note, at) =>
                    setReview((prev) =>
                      prev ? { ...prev, review: { ...prev.review, dietitian_note: note, dietitian_note_updated_at: at } } : prev,
                    )
                  }
                />
              </div>
            </>
          ) : (
            <>
              {highlight && (
                <div className="mb-3 flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    Highlighting: <span className="font-medium">{highlight.label}</span>
                  </span>
                  <Button variant="ghost" size="sm" className="h-7 gap-1 rounded-full" onClick={() => setHighlight(null)}>
                    <X className="h-3.5 w-3.5" /> Clear
                  </Button>
                </div>
              )}
              <div className="inset-group">
                <FoodDiary review={review} highlight={highlight?.ids ?? new Set()} onOpen={setOpenMeal} />
              </div>
              <p className="mt-2 px-1 text-xs text-muted-foreground">
                Click a meal for photos, nutrients, context and notes (← → to move between meals).
                Yellow time = after {review.summary.late_cutoff}; leaf = vegetable-rich; UPF = mostly
                ultra-processed; H4/H5 = arrived very hungry.
              </p>
            </>
          )}
          <p className="pb-2 pt-4 text-center text-xs text-muted-foreground">
            Days follow {review.timezone}. Calories and nutrients are AI estimates from photos unless corrected by hand.
          </p>
        </div>
      ) : null}

      <MealDetailDialog
        current={openMeal}
        list={refs}
        role={role}
        onNavigate={setOpenMeal}
        onClose={() => setOpenMeal(null)}
        onMealUpdated={updateMeal}
        onNutritionChanged={() => setReloadKey((k) => k + 1)}
      />
    </AppShell>
  );
}
