import { AuthPhoto } from "@/components/AuthPhoto";
import { cn } from "@/lib/utils";

const MAX_VISIBLE = 4;

interface PhotoGridProps {
  photos: { id: string; rotation?: number }[];
  onPhotoClick: (index: number) => void;
  className?: string;
}

export function PhotoGrid({ photos, onPhotoClick, className }: PhotoGridProps) {
  if (photos.length === 0) return null;

  if (photos.length === 1) {
    return (
      <button
        type="button"
        className={cn(
          "mb-2 block w-full overflow-hidden rounded-xl bg-muted",
          className,
        )}
        onClick={(e) => {
          e.stopPropagation();
          onPhotoClick(0);
        }}
      >
        <AuthPhoto
          id={photos[0].id}
          rotation={photos[0].rotation ?? 0}
          className="h-auto max-h-[70vh] w-full object-contain"
          loadingClassName="aspect-[16/10] w-full"
        />
      </button>
    );
  }

  const visible = photos.slice(0, MAX_VISIBLE);
  const overflow = photos.length - MAX_VISIBLE;

  return (
    <div
      className={cn(
        "mb-2 grid grid-cols-2 gap-1 overflow-hidden rounded-xl",
        className,
      )}
    >
      {visible.map((photo, index) => {
        const isLastWithOverflow = overflow > 0 && index === MAX_VISIBLE - 1;

        return (
          <button
            key={photo.id}
            type="button"
            className={cn(
              "relative overflow-hidden bg-muted",
              photos.length === 3 && index === 2
                ? "col-span-2 aspect-[2/1]"
                : "aspect-square",
            )}
            onClick={(e) => {
              e.stopPropagation();
              onPhotoClick(index);
            }}
          >
            <AuthPhoto
              id={photo.id}
              rotation={photo.rotation ?? 0}
              className="h-full w-full object-cover"
            />
            {isLastWithOverflow && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-xl font-semibold text-white">
                +{overflow}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
