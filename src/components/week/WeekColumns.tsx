import { AuthPhoto } from "@/components/AuthPhoto";
import type { DayPhotos, WeekPhoto } from "@/lib/week";
import { cn } from "@/lib/utils";

interface WeekColumnsProps {
  days: DayPhotos[];
  onPhotoClick: (photos: WeekPhoto[], index: number) => void;
}

export function WeekColumns({ days, onPhotoClick }: WeekColumnsProps) {
  return (
    <div
      className="grid h-full gap-1.5"
      style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
    >
      {days.map((day) => (
        <div key={day.date} className="flex min-h-0 min-w-0 flex-col gap-1.5">
          <div
            className={cn(
              "flex shrink-0 flex-col items-center rounded-lg py-1",
              day.isToday ? "bg-primary text-primary-foreground" : "bg-muted",
            )}
          >
            <span className="text-[0.6rem] font-semibold uppercase leading-none">
              {day.dow}
            </span>
            <span className="text-[0.7rem] font-bold leading-tight">
              {day.dayNum}
            </span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-1.5">
            {day.photos.length > 0 ? (
              day.photos.map((photo, index) => (
                <button
                  key={photo.id}
                  type="button"
                  className="relative min-h-0 w-full flex-1 overflow-hidden rounded-lg bg-muted"
                  onClick={() => onPhotoClick(day.photos, index)}
                >
                  <AuthPhoto
                    id={photo.id}
                    rotation={photo.rotation}
                    className="h-full w-full object-contain"
                    loadingClassName="h-full w-full"
                  />
                </button>
              ))
            ) : (
              <div className="min-h-0 flex-1 rounded-lg border border-dashed border-border/70" />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
