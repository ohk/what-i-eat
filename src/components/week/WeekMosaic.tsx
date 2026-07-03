import { AuthPhoto } from "@/components/AuthPhoto";
import type { DayPhotos, WeekPhoto } from "@/lib/week";
import { cn } from "@/lib/utils";

interface WeekMosaicProps {
  days: DayPhotos[];
  onPhotoClick: (photos: WeekPhoto[], index: number) => void;
}

export function WeekMosaic({ days, onPhotoClick }: WeekMosaicProps) {
  return (
    <div className="h-full space-y-3 overflow-y-auto">
      {days.map((day) => (
        <section key={day.date}>
          <div className="sticky top-0 z-10 mb-1.5 flex items-baseline gap-2 bg-background/90 py-1 backdrop-blur-sm">
            <h2
              className={cn(
                "text-xs font-bold tracking-tight",
                day.isToday && "text-primary",
              )}
            >
              {day.label}
            </h2>
            <span className="text-[0.7rem] text-muted-foreground">
              {day.photos.length > 0
                ? `${day.photos.length} photo${day.photos.length === 1 ? "" : "s"}`
                : "No photos"}
            </span>
          </div>

          {day.photos.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5">
              {day.photos.map((photo, index) => (
                <button
                  key={photo.id}
                  type="button"
                  className="relative aspect-square overflow-hidden rounded-xl bg-muted"
                  onClick={() => onPhotoClick(day.photos, index)}
                >
                  <AuthPhoto
                    id={photo.id}
                    rotation={photo.rotation}
                    className="h-full w-full object-contain"
                    loadingClassName="h-full w-full"
                  />
                </button>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
