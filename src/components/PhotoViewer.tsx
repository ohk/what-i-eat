import { RotateCcw, RotateCw, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import { fetchAuthPhotoBlob } from "@/components/AuthPhoto";
import { Button } from "@/components/ui/button";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  useCarousel,
} from "@/components/ui/carousel";
import { updatePhoto } from "@/lib/api";

export interface PhotoViewerItem {
  id: string;
  src?: string;
  rotation?: number;
}

interface PhotoViewerProps {
  photos: PhotoViewerItem[];
  initialIndex?: number;
  onClose: () => void;
  /** When true, an owner-only rotate control is shown. */
  canRotate?: boolean;
  /** Called after a rotation is persisted, so parents can sync their state. */
  onRotate?: (photoId: string, rotation: number) => void;
}

function normalizeRotation(rotation: number): number {
  return (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
}

function PhotoSlide({
  src,
  alt,
  rotation,
}: {
  src: string;
  alt: string;
  rotation: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // For 90°/270° we swap the box the image is fit into, so that after the
  // CSS rotation its bounding box exactly matches the container (no crop,
  // no wasted letterboxing). The image lives inside a container-sized wrapper
  // so the zoom/pan layer keeps everything centered.
  const isSide = rotation % 180 !== 0;
  const imgStyle: React.CSSProperties = size
    ? {
        width: isSide ? size.h : size.w,
        height: isSide ? size.w : size.h,
        transform: `rotate(${rotation}deg)`,
      }
    : {
        maxWidth: "100%",
        maxHeight: "100%",
        transform: `rotate(${rotation}deg)`,
      };

  return (
    <div
      ref={containerRef}
      className="flex h-full w-full items-center justify-center"
    >
      <TransformWrapper
        initialScale={1}
        minScale={1}
        maxScale={4}
        doubleClick={{ mode: "toggle", step: 2 }}
        wheel={{ disabled: true }}
        pinch={{ step: 5 }}
      >
        <TransformComponent
          wrapperClass="!h-full !w-full"
          contentClass="!h-full !w-full flex items-center justify-center"
        >
          <div
            className="flex items-center justify-center"
            style={size ? { width: size.w, height: size.h } : undefined}
          >
            <img
              src={src}
              alt={alt}
              className="object-contain transition-transform duration-200"
              style={imgStyle}
              draggable={false}
            />
          </div>
        </TransformComponent>
      </TransformWrapper>
    </div>
  );
}

function RotateControl({
  photos,
  rotations,
  saving,
  onRotate,
}: {
  photos: PhotoViewerItem[];
  rotations: Record<string, number>;
  saving: boolean;
  onRotate: (index: number, delta: number) => void;
}) {
  const { selectedIndex } = useCarousel();
  const photo = photos[selectedIndex];
  if (!photo) return null;
  const rotation = rotations[photo.id] ?? photo.rotation ?? 0;
  return (
    <div className="absolute bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/50 px-2 py-1 text-white safe-bottom">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10 rounded-full text-white hover:bg-white/15 hover:text-white disabled:opacity-60"
        onClick={() => onRotate(selectedIndex, -90)}
        disabled={saving}
        aria-label="Rotate counterclockwise"
      >
        <RotateCcw className="h-5 w-5" />
      </Button>
      <span className="min-w-12 text-center text-sm font-medium tabular-nums">
        {saving ? "Saving…" : `${rotation}°`}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10 rounded-full text-white hover:bg-white/15 hover:text-white disabled:opacity-60"
        onClick={() => onRotate(selectedIndex, 90)}
        disabled={saving}
        aria-label="Rotate clockwise"
      >
        <RotateCw className="h-5 w-5" />
      </Button>
    </div>
  );
}

function PhotoCounter({ total }: { total: number }) {
  const { selectedIndex } = useCarousel();
  if (total <= 1) return null;
  return (
    <div className="absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 text-sm font-medium text-white">
      {selectedIndex + 1} / {total}
    </div>
  );
}

function AuthenticatedSlide({
  photo,
  index,
  rotation,
}: {
  photo: PhotoViewerItem;
  index: number;
  rotation: number;
}) {
  const [src, setSrc] = useState<string | null>(photo.src ?? null);

  useEffect(() => {
    if (photo.src) {
      setSrc(photo.src);
      return;
    }

    let objectUrl: string | null = null;
    let cancelled = false;

    fetchAuthPhotoBlob(photo.id)
      .then((url) => {
        if (!cancelled) {
          objectUrl = url;
          setSrc(url);
        }
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });

    return () => {
      cancelled = true;
      if (objectUrl && !photo.src) URL.revokeObjectURL(objectUrl);
    };
  }, [photo.id, photo.src]);

  if (!src) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="h-12 w-12 animate-pulse rounded-full bg-white/20" />
      </div>
    );
  }

  return (
    <PhotoSlide src={src} alt={`Photo ${index + 1}`} rotation={rotation} />
  );
}

export function PhotoViewer({
  photos,
  initialIndex = 0,
  onClose,
  canRotate = false,
  onRotate,
}: PhotoViewerProps) {
  const [rotations, setRotations] = useState<Record<string, number>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const handleRotate = useCallback(
    async (index: number, delta: number) => {
      const photo = photos[index];
      if (!photo || savingId) return;
      const current = rotations[photo.id] ?? photo.rotation ?? 0;
      const next = normalizeRotation(current + delta);
      setRotations((prev) => ({ ...prev, [photo.id]: next }));
      setSavingId(photo.id);
      try {
        await updatePhoto(photo.id, { rotation: next });
        onRotate?.(photo.id, next);
      } catch {
        setRotations((prev) => ({ ...prev, [photo.id]: current }));
      } finally {
        setSavingId(null);
      }
    },
    [photos, rotations, savingId, onRotate],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    },
    [onClose],
  );

  useEffect(() => {
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [handleKeyDown]);

  if (photos.length === 0) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black safe-top safe-bottom">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute right-3 top-3 z-20 h-10 w-10 rounded-full bg-black/40 text-white hover:bg-black/60 hover:text-white"
        onClick={onClose}
        aria-label="Close"
      >
        <X className="h-5 w-5" />
      </Button>

      <Carousel
        className="flex flex-1 flex-col"
        opts={{ startIndex: initialIndex, loop: false }}
      >
        <PhotoCounter total={photos.length} />
        <CarouselContent className="h-[100dvh]">
          {photos.map((photo, index) => (
            <CarouselItem key={photo.id} className="h-[100dvh]">
              <AuthenticatedSlide
                photo={photo}
                index={index}
                rotation={rotations[photo.id] ?? photo.rotation ?? 0}
              />
            </CarouselItem>
          ))}
        </CarouselContent>
        {canRotate && (
          <RotateControl
            photos={photos}
            rotations={rotations}
            saving={savingId !== null}
            onRotate={handleRotate}
          />
        )}
      </Carousel>
    </div>
  );
}
