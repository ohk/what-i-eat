import { format } from "date-fns";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PhotoViewer, type PhotoViewerItem } from "@/components/PhotoViewer";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WeekColumns } from "@/components/week/WeekColumns";
import { WeekMosaic } from "@/components/week/WeekMosaic";
import { WeekStrips } from "@/components/week/WeekStrips";
import { getRole, listMeals, type Meal } from "@/lib/api";
import { buildWeekPhotos, type WeekPhoto } from "@/lib/week";
import { cn } from "@/lib/utils";

type Template = "mosaic" | "strips" | "columns";

const TEMPLATES: { id: Template; label: string }[] = [
  { id: "mosaic", label: "Mosaic" },
  { id: "strips", label: "Strips" },
  { id: "columns", label: "Columns" },
];

/** Local (not UTC) Monday for the week containing `date`, at 00:00 local. */
function mondayOf(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return d;
}

function endOfWeek(monday: Date): Date {
  const d = new Date(monday);
  d.setDate(d.getDate() + 6);
  return d;
}

export function WeekViewPage() {
  const navigate = useNavigate();
  const role = getRole();
  const [weekStart, setWeekStart] = useState<Date>(() => mondayOf(new Date()));
  const [template, setTemplate] = useState<Template>("mosaic");
  const [meals, setMeals] = useState<Meal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{
    photos: PhotoViewerItem[];
    index: number;
  } | null>(null);

  useEffect(() => {
    if (!role) {
      navigate("/");
      return;
    }
    setLoading(true);
    const end = endOfWeek(weekStart);
    listMeals({
      from: `${format(weekStart, "yyyy-MM-dd")}T00:00:00`,
      to: `${format(end, "yyyy-MM-dd")}T23:59:59.999`,
    })
      .then(setMeals)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [role, navigate, weekStart]);

  const days = useMemo(
    () => buildWeekPhotos(meals, weekStart),
    [meals, weekStart],
  );

  const totalPhotos = useMemo(
    () => days.reduce((sum, d) => sum + d.photos.length, 0),
    [days],
  );

  function shiftWeek(offset: number) {
    setWeekStart((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() + offset * 7);
      return next;
    });
  }

  const isCurrentWeek =
    format(weekStart, "yyyy-MM-dd") ===
    format(mondayOf(new Date()), "yyyy-MM-dd");

  function openViewer(photos: WeekPhoto[], index: number) {
    setViewer({
      photos: photos.map((p) => ({ id: p.id, rotation: p.rotation })),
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

  const rangeLabel = `${format(weekStart, "MMM d")} – ${format(
    endOfWeek(weekStart),
    "MMM d",
  )}`;

  return (
    <>
      <div className="fixed inset-0 z-40 flex flex-col bg-background safe-top safe-bottom">
        <header className="shrink-0 border-b border-border/60 bg-background/95 backdrop-blur-sm">
          <div className="flex items-center gap-1 px-2 py-2">
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0"
              aria-label="Close"
              onClick={() => navigate("/meals")}
            >
              <X className="h-5 w-5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0"
              aria-label="Previous week"
              onClick={() => shiftWeek(-1)}
            >
              <ChevronLeft className="h-5 w-5" />
            </Button>
            <p className="flex-1 text-center text-sm font-semibold tabular-nums">
              {rangeLabel}
            </p>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0"
              aria-label="Next week"
              disabled={isCurrentWeek}
              onClick={() => shiftWeek(1)}
            >
              <ChevronRight className="h-5 w-5" />
            </Button>
          </div>
          <div className="flex gap-1 px-2 pb-2">
            {TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTemplate(t.id)}
                className={cn(
                  "flex-1 rounded-full py-1.5 text-xs font-semibold transition-colors",
                  template === t.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-hidden p-3">
          {loading ? (
            <div className="grid h-full grid-cols-3 gap-2">
              {Array.from({ length: 9 }).map((_, i) => (
                <Skeleton key={i} className="h-full w-full rounded-xl" />
              ))}
            </div>
          ) : error ? (
            <p className="p-6 text-center text-sm text-destructive">{error}</p>
          ) : totalPhotos === 0 ? (
            <p className="flex h-full items-center justify-center text-muted-foreground">
              No meal photos this week.
            </p>
          ) : template === "mosaic" ? (
            <WeekMosaic days={days} onPhotoClick={openViewer} />
          ) : template === "strips" ? (
            <WeekStrips days={days} onPhotoClick={openViewer} />
          ) : (
            <WeekColumns days={days} onPhotoClick={openViewer} />
          )}
        </main>
      </div>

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
