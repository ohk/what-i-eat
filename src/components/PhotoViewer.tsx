import { X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import { fetchAuthPhotoBlob } from "@/components/AuthPhoto";
import { Button } from "@/components/ui/button";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  useCarousel,
} from "@/components/ui/carousel";

export interface PhotoViewerItem {
  id: string;
  src?: string;
}

interface PhotoViewerProps {
  photos: PhotoViewerItem[];
  initialIndex?: number;
  onClose: () => void;
}

function PhotoSlide({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center">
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
          <img
            src={src}
            alt={alt}
            className="max-h-full max-w-full object-contain"
            draggable={false}
          />
        </TransformComponent>
      </TransformWrapper>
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
}: {
  photo: PhotoViewerItem;
  index: number;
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

  return <PhotoSlide src={src} alt={`Photo ${index + 1}`} />;
}

export function PhotoViewer({
  photos,
  initialIndex = 0,
  onClose,
}: PhotoViewerProps) {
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
              <AuthenticatedSlide photo={photo} index={index} />
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
    </div>
  );
}
