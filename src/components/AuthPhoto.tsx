import { useEffect, useState } from "react";
import { getAccessKey } from "@/lib/api";
import { cn } from "@/lib/utils";

interface AuthPhotoProps {
  id: string;
  alt?: string;
  className?: string;
  /** Class applied to the loading placeholder (e.g. to reserve space). */
  loadingClassName?: string;
  rotation?: number;
  onClick?: (e: React.MouseEvent) => void;
}

export function AuthPhoto({
  id,
  alt = "",
  className,
  loadingClassName,
  rotation = 0,
  onClick,
}: AuthPhotoProps) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    const key = getAccessKey();
    if (!key) return;

    let objectUrl: string | null = null;
    let cancelled = false;

    fetch(`/api/photos/${id}`, {
      headers: { "X-Access-Key": key },
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load photo");
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  if (!src) {
    return (
      <div
        className={cn("animate-pulse bg-muted", loadingClassName ?? className)}
        aria-hidden
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined}
      onClick={onClick}
      draggable={false}
    />
  );
}

export function useAuthPhotoUrl(id: string | null): string | null {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      setSrc(null);
      return;
    }

    const key = getAccessKey();
    if (!key) return;

    let objectUrl: string | null = null;
    let cancelled = false;

    fetch(`/api/photos/${id}`, {
      headers: { "X-Access-Key": key },
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load photo");
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  return src;
}

export async function fetchAuthPhotoBlob(id: string): Promise<string> {
  const key = getAccessKey();
  if (!key) throw new Error("Not authenticated");
  const res = await fetch(`/api/photos/${id}`, {
    headers: { "X-Access-Key": key },
  });
  if (!res.ok) throw new Error("Failed to load photo");
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
