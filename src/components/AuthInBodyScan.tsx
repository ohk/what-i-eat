import { useEffect, useState } from "react";
import { getAccessKey } from "@/lib/api";
import { cn } from "@/lib/utils";

export function AuthInBodyScan({
  id,
  alt = "InBody scan",
  className,
}: {
  id: string;
  alt?: string;
  className?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    const key = getAccessKey();
    if (!key) return;

    let objectUrl: string | null = null;
    let cancelled = false;

    fetch(`/api/inbody/${id}/scan`, {
      headers: { "X-Access-Key": key },
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load scan");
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
      <div className={cn("animate-pulse bg-muted", className)} aria-hidden />
    );
  }

  return <img src={src} alt={alt} className={className} draggable={false} />;
}
