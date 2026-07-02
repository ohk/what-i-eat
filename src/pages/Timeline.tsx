import { format, parseISO } from "date-fns";
import { Plus, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AppShell, InsetSection } from "@/components/AppShell";
import { CoreMetricsBar } from "@/components/CoreMetricsBar";
import { MealAiNotes } from "@/components/MealAiNotes";
import { PhotoGrid } from "@/components/PhotoGrid";
import { PhotoViewer, type PhotoViewerItem } from "@/components/PhotoViewer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  analyzeMeal,
  clearAccessKey,
  getRole,
  listMeals,
  parseMealAnalysis,
  updateMeal,
  type Meal,
} from "@/lib/api";
import { groupMealsByDay } from "@/lib/group-meals";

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
      </p>

      <PhotoGrid photos={meal.photos} onPhotoClick={onPhotoClick} />

      {meal.user_notes && (
        <p className="text-sm leading-relaxed text-foreground">{meal.user_notes}</p>
      )}

      {analysis && <MealAiNotes analysis={analysis} />}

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
    </div>
  );
}

export function TimelinePage() {
  const navigate = useNavigate();
  const role = getRole();
  const [meals, setMeals] = useState<Meal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [viewer, setViewer] = useState<{
    photos: PhotoViewerItem[];
    index: number;
  } | null>(null);

  useEffect(() => {
    if (!role) {
      navigate("/");
      return;
    }
    listMeals()
      .then((data) => {
        setMeals(data);
        setDraftNotes(
          Object.fromEntries(
            data.map((m) => [m.id, m.dietitian_notes ?? ""]),
          ),
        );
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [role, navigate]);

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
      photos: meal.photos.map((p) => ({ id: p.id })),
      index,
    });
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

        {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

        {grouped.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">
            No meals logged yet.
          </p>
        ) : (
          grouped.map((day) => (
            <section key={day.day} className="mb-8">
              <h2 className="day-header mb-4 px-1">{day.label}</h2>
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
        />
      )}
    </>
  );
}
