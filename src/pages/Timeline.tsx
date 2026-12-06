import { format, parseISO } from "date-fns";
import { BookOpenText, LayoutGrid, Plus, Search, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AppShell, InsetSection } from "@/components/AppShell";
import { DraftMeals } from "@/components/DraftMeals";
import { CoreMetricsBar } from "@/components/CoreMetricsBar";
import { MealAiNotes } from "@/components/MealAiNotes";
import { MealComments } from "@/components/MealComments";
import { PhotoGrid } from "@/components/PhotoGrid";
import { PhotoViewer, type PhotoViewerItem } from "@/components/PhotoViewer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  analyzeMeal,
  browserTimeZone,
  clearAccessKey,
  getRole,
  listMeals,
  parseMealAnalysis,
  updateMeal,
  type Meal,
  type MealFilters,
} from "@/lib/api";
import { groupMealsByDay } from "@/lib/group-meals";
import { PRESET_MEAL_TYPES } from "@/lib/meal-types";
import { WaterDayTotal } from "@/components/WaterDayTotal";
import { cn } from "@/lib/utils";

function MealRow({
  meal,
  role,
  draftNotes,
  savingId,
  analyzingId,
  onDraftChange,
  onSaveNotes,
  onReanalyze,
  onEdit,
  onPhotoClick,
}: {
  meal: Meal;
  role: "owner" | "dietitian";
  draftNotes: string;
  savingId: string | null;
  analyzingId: string | null;
  onDraftChange: (value: string) => void;
  onSaveNotes: () => void;
  onReanalyze: () => void;
  onEdit: () => void;
  onPhotoClick: (index: number) => void;
}) {
  const analysis = parseMealAnalysis(meal);
  const isAnalyzing = analyzingId === meal.id;
  return (
    <div
      className={`inset-group-row px-4 py-3 ${role === "owner" ? "active:bg-muted/40" : ""}`}
      onClick={role === "owner" ? onEdit : undefined}
      onKeyDown={
        role === "owner"
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") onEdit();
            }
          : undefined
      }
      role={role === "owner" ? "button" : undefined}
      tabIndex={role === "owner" ? 0 : undefined}
    >
      <p className="mb-2 text-sm font-semibold">
        {format(parseISO(meal.eaten_at), "h:mm a")}
        {meal.tz && meal.tz !== browserTimeZone() && (
          <span className="ml-2 text-xs font-medium text-sky-700">
            {new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: meal.tz }).format(
              parseISO(meal.eaten_at),
            )}{" "}
            in {meal.city ?? meal.tz.split("/").pop()?.replace(/_/g, " ")}
          </span>
        )}
      </p>

      <PhotoGrid photos={meal.photos} onPhotoClick={onPhotoClick} />

      {meal.user_notes && (
        <p className="text-sm leading-relaxed text-foreground">{meal.user_notes}</p>
      )}

      {analysis && <MealAiNotes analysis={analysis} />}

      {meal.nutrition_override && (
        <p className="mt-2 rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs text-primary">
          <span className="font-semibold">Corrected by {meal.nutrition_override.by === "dietitian" ? "dietitian" : "you"}:</span>{" "}
          {[
            meal.nutrition_override.kcal != null ? `${meal.nutrition_override.kcal} kcal` : null,
            meal.nutrition_override.protein_g != null ? `P ${meal.nutrition_override.protein_g} g` : null,
            meal.nutrition_override.carb_g != null ? `C ${meal.nutrition_override.carb_g} g` : null,
            meal.nutrition_override.fat_g != null ? `F ${meal.nutrition_override.fat_g} g` : null,
            meal.nutrition_override.fiber_g != null ? `fiber ${meal.nutrition_override.fiber_g} g` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          {meal.nutrition_override.note && <span className="text-primary/80"> — {meal.nutrition_override.note}</span>}
          <span className="block text-primary/70">Totals use these numbers; the AI estimate above is kept for reference.</span>
        </p>
      )}

      {!analysis && meal.ai_error && meal.photos.length > 0 && (
        <p className="mt-2 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-900">
          Analysis failed{meal.ai_attempts ? ` (${meal.ai_attempts} attempt${meal.ai_attempts === 1 ? "" : "s"})` : ""}: {meal.ai_error}
          {(meal.ai_attempts ?? 0) < 6 && " It retries automatically."}
        </p>
      )}

      {role === "owner" && meal.photos.length > 0 && (
        <div className="mt-2" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
            disabled={isAnalyzing}
            onClick={onReanalyze}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isAnalyzing
              ? "Analyzing…"
              : analysis
                ? "Re-analyze"
                : "Analyze with AI"}
          </Button>
        </div>
      )}

      {role === "dietitian" ? (
        <div className="mt-3 space-y-2" onClick={(e) => e.stopPropagation()}>
          <Textarea
            placeholder="Dietitian notes"
            value={draftNotes}
            onChange={(e) => onDraftChange(e.target.value)}
            className="min-h-[80px] rounded-xl border-0 bg-muted"
          />
          <Button
            size="sm"
            className="rounded-full"
            disabled={savingId === meal.id}
            onClick={onSaveNotes}
          >
            {savingId === meal.id ? "Saving…" : "Save notes"}
          </Button>
        </div>
      ) : (
        meal.dietitian_notes && (
          <p className="mt-2 text-sm text-muted-foreground">
            <span className="font-medium">Dietitian:</span> {meal.dietitian_notes}
          </p>
        )
      )}

      <div onClick={(e) => e.stopPropagation()}>
        <MealComments mealId={meal.id} role={role} />
      </div>
    </div>
  );
}

const MEAL_TYPE_FILTERS = [...PRESET_MEAL_TYPES] as const;

function MealFilterBar({
  filters,
  onChange,
}: {
  filters: MealFilters;
  onChange: (next: MealFilters) => void;
}) {
  const hasActive = Boolean(
    filters.q || filters.meal_type || filters.from || filters.to,
  );

  return (
    <div className="mb-4 space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={filters.q ?? ""}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
          placeholder="Search notes and AI analysis"
          className="rounded-full border-0 bg-muted pl-9"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {MEAL_TYPE_FILTERS.map((type) => {
          const active = filters.meal_type === type;
          return (
            <button
              key={type}
              type="button"
              onClick={() =>
                onChange({ ...filters, meal_type: active ? undefined : type })
              }
              className={cn(
                "rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground hover:bg-muted/80",
              )}
            >
              {type}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          From
          <Input
            type="date"
            value={filters.from ?? ""}
            onChange={(e) =>
              onChange({ ...filters, from: e.target.value || undefined })
            }
            className="h-8 w-auto rounded-lg border-0 bg-muted px-2 text-xs"
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          To
          <Input
            type="date"
            value={filters.to ?? ""}
            onChange={(e) =>
              onChange({ ...filters, to: e.target.value || undefined })
            }
            className="h-8 w-auto rounded-lg border-0 bg-muted px-2 text-xs"
          />
        </label>
        {hasActive && (
          <button
            type="button"
            onClick={() => onChange({})}
            className="flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

export function TimelinePage() {
  const navigate = useNavigate();
  const role = getRole();
  const [reloadKey, setReloadKey] = useState(0);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [filters, setFilters] = useState<MealFilters>({});
  const [viewer, setViewer] = useState<{
    photos: PhotoViewerItem[];
    index: number;
  } | null>(null);

  useEffect(() => {
    if (!role) {
      navigate("/");
      return;
    }
    const query: MealFilters = {
      q: filters.q,
      meal_type: filters.meal_type,
      from: filters.from ? `${filters.from}T00:00:00` : undefined,
      to: filters.to ? `${filters.to}T23:59:59.999` : undefined,
    };
    const handle = setTimeout(() => {
      listMeals(query)
        .then((data) => {
          setMeals(data);
          setDraftNotes(
            Object.fromEntries(data.map((m) => [m.id, m.dietitian_notes ?? ""])),
          );
        })
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(handle);
  }, [role, navigate, filters, reloadKey]);

  const grouped = groupMealsByDay(meals);

  async function saveDietitianNotes(mealId: string) {
    setSavingId(mealId);
    try {
      const updated = await updateMeal(mealId, {
        dietitian_notes: draftNotes[mealId] || null,
      });
      setMeals((prev) => prev.map((m) => (m.id === mealId ? updated : m)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSavingId(null);
    }
  }

  async function reanalyzeMeal(mealId: string) {
    setAnalyzingId(mealId);
    try {
      const updated = await analyzeMeal(mealId);
      setMeals((prev) => prev.map((m) => (m.id === mealId ? updated : m)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed");
    } finally {
      setAnalyzingId(null);
    }
  }

  function openViewer(meal: Meal, index: number) {
    setViewer({
      photos: meal.photos.map((p) => ({ id: p.id, rotation: p.rotation })),
      index,
    });
  }

  function handlePhotoRotate(photoId: string, rotation: number) {
    setMeals((prev) =>
      prev.map((meal) => ({
        ...meal,
        photos: meal.photos.map((p) =>
          p.id === photoId ? { ...p, rotation } : p,
        ),
      })),
    );
  }

  function logout() {
    clearAccessKey();
    navigate("/");
  }

  if (loading) {
    return (
      <AppShell title="Meals">
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-40 w-full rounded-xl" />
      </AppShell>
    );
  }

  return (
    <>
      <AppShell
        title="Meals"
        subtitle={role ?? undefined}
        showUnits
        action={
          <div className="flex items-center gap-2">
            {role === "owner" && (
              <Button asChild variant="ghost" size="icon" aria-label="What to order (menu photo)">
                <Link to="/menu">
                  <BookOpenText className="h-5 w-5" />
                </Link>
              </Button>
            )}
            <Button
              asChild
              variant="ghost"
              size="icon"
              aria-label="Week of photos"
            >
              <Link to="/week">
                <LayoutGrid className="h-5 w-5" />
              </Link>
            </Button>
            <Badge variant="outline" className="capitalize">
              {role}
            </Badge>
            <Button variant="ghost" size="sm" onClick={logout}>
              Lock
            </Button>
          </div>
        }
        fab={
          role === "owner" ? (
            <Button
              asChild
              className="fixed bottom-20 right-6 z-30 h-14 w-14 rounded-full p-0 shadow-lg safe-bottom"
              style={{ marginBottom: "env(safe-area-inset-bottom)" }}
            >
              <Link to="/meals/new" aria-label="Log meal">
                <Plus className="h-6 w-6" />
              </Link>
            </Button>
          ) : undefined
        }
      >
        <div className="sticky top-[4.75rem] z-30 -mx-4 bg-background/95 px-4 pb-3 pt-1 backdrop-blur-sm lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:pb-0 lg:pt-0 lg:backdrop-blur-none">
          <CoreMetricsBar />
        </div>

        {role === "owner" && <DraftMeals onConfirmed={() => setReloadKey((k) => k + 1)} />}

        <MealFilterBar filters={filters} onChange={setFilters} />

        {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

        {grouped.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">
            No meals match your filters.
          </p>
        ) : (
          grouped.map((day) => (
            <section key={day.day} className="mb-8">
              <div className="mb-4 flex items-center justify-between gap-3 px-1">
                <h2 className="day-header">{day.label}</h2>
                <WaterDayTotal day={day.day} role={role!} />
              </div>
              {day.sections.map((section) => (
                <InsetSection key={section.sectionKey} label={section.label}>
                  {section.meals.map((meal) => (
                    <MealRow
                      key={meal.id}
                      meal={meal}
                      role={role!}
                      draftNotes={draftNotes[meal.id] ?? ""}
                      savingId={savingId}
                      analyzingId={analyzingId}
                      onDraftChange={(value) =>
                        setDraftNotes((prev) => ({
                          ...prev,
                          [meal.id]: value,
                        }))
                      }
                      onSaveNotes={() => saveDietitianNotes(meal.id)}
                      onReanalyze={() => reanalyzeMeal(meal.id)}
                      onEdit={() => navigate(`/meals/${meal.id}/edit`)}
                      onPhotoClick={(index) => openViewer(meal, index)}
                    />
                  ))}
                </InsetSection>
              ))}
            </section>
          ))
        )}
      </AppShell>

      {viewer && (
        <PhotoViewer
          photos={viewer.photos}
          initialIndex={viewer.index}
          onClose={() => setViewer(null)}
          canRotate={role === "owner"}
          onRotate={handlePhotoRotate}
        />
      )}
    </>
  );
}
