import { AuthPhoto } from "@/components/AuthPhoto";
import type { DayPhotos, WeekPhoto } from "@/lib/week";
import { cn } from "@/lib/utils";

interface WeekStripsProps {
  days: DayPhotos[];
  onPhotoClick: (photos: WeekPhoto[], index: number) => void;
}

export function WeekStrips({ days, onPhotoClick }: WeekStripsProps) {
  return (
    <div className="flex h-full flex-col gap-2">
      {days.map((day) => (
        <section
          key={day.date}
          className={cn(
            "flex min-h-0 flex-1 items-stretch gap-2 rounded-2xl p-1.5",
            day.isToday ? "bg-primary/10" : "bg-card",
          )}
        >
          <div
            className={cn(
              "flex w-11 shrink-0 flex-col items-center justify-center rounded-xl",
              day.isToday ? "bg-primary text-primary-foreground" : "bg-muted",
            )}
          >
            <span className="text-[0.6rem] font-semibold uppercase leading-none">
              {day.dow}
            </span>
            <span className="text-base font-bold leading-tight">
              {day.dayNum}
            </span>
          </div>

          {day.photos.length > 0 ? (
            <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
              {day.photos.map((photo, index) => (
                <button
                  key={photo.id}
                  type="button"
                  className="relative h-full aspect-square shrink-0 overflow-hidden rounded-xl bg-muted"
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
          ) : (
            <div className="flex min-w-0 flex-1 items-center justify-center rounded-xl bg-muted/40 text-xs text-muted-foreground">
              No photos
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
