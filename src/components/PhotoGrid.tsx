import { useLayoutEffect, useRef, useState } from "react";
import { AuthPhoto, useAuthPhotoUrl } from "@/components/AuthPhoto";
import { cn } from "@/lib/utils";

const MAX_VISIBLE = 4;
const MAX_HEIGHT_RATIO = 0.7;

interface PhotoGridProps {
  photos: { id: string; rotation?: number }[];
  onPhotoClick: (index: number) => void;
  className?: string;
}

function SinglePhoto({
  photo,
  onClick,
  className,
}: {
  photo: { id: string; rotation?: number };
  onClick: () => void;
  className?: string;
}) {
  const src = useAuthPhotoUrl(photo.id);
  const containerRef = useRef<HTMLButtonElement>(null);
  const [containerW, setContainerW] = useState(0);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerW(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rotation = (((photo.rotation ?? 0) % 360) + 360) % 360;
  const isSide = rotation % 180 !== 0;

  // Aspect ratio (width / height) as the image is actually displayed, i.e.
  // after any 90°/270° rotation swaps its sides.
  const displayedAspect = natural
    ? isSide
      ? natural.h / natural.w
      : natural.w / natural.h
    : null;

  // Size the box to the rotated image so no `bg-muted` letterboxing shows.
  let boxW = 0;
  let boxH = 0;
  if (displayedAspect && containerW) {
    boxW = containerW;
    boxH = containerW / displayedAspect;
    const maxH =
      typeof window !== "undefined"
        ? window.innerHeight * MAX_HEIGHT_RATIO
        : Infinity;
    if (boxH > maxH) {
      boxH = maxH;
      boxW = maxH * displayedAspect;
    }
  }

  // CSS `transform: rotate` does not affect layout, so for 90°/270° we swap the
  // image's own width/height so its post-rotation bounding box fills the box.
  const imgStyle: React.CSSProperties = boxH
    ? {
        width: isSide ? boxH : boxW,
        height: isSide ? boxW : boxH,
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
      }
    : { maxWidth: "100%", maxHeight: "100%" };

  return (
    <button
      ref={containerRef}
      type="button"
      className={cn(
        "mb-2 flex w-full items-center justify-center overflow-hidden rounded-xl bg-muted",
        className,
      )}
      style={boxH ? { height: boxH } : undefined}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {src ? (
        <img
          src={src}
          alt=""
          className="object-contain"
          style={imgStyle}
          draggable={false}
          onLoad={(e) =>
            setNatural({
              w: e.currentTarget.naturalWidth,
              h: e.currentTarget.naturalHeight,
            })
          }
        />
      ) : (
        <div className="aspect-[16/10] w-full animate-pulse bg-muted" />
      )}
    </button>
  );
}

export function PhotoGrid({ photos, onPhotoClick, className }: PhotoGridProps) {
  if (photos.length === 0) return null;

  if (photos.length === 1) {
    return (
      <SinglePhoto
        photo={photos[0]}
        onClick={() => onPhotoClick(0)}
        className={className}
      />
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
