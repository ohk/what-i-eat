const EXTENSION_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
};

export function extensionFromFileName(fileName: string): string | null {
  const match = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] ?? null;
}

export function resolveImageMimeType(file: File): string {
  const type = file.type?.toLowerCase();
  if (type && type !== "application/octet-stream") {
    return type;
  }

  const ext = extensionFromFileName(file.name);
  if (ext && EXTENSION_MIME[ext]) {
    return EXTENSION_MIME[ext];
  }

  return "image/jpeg";
}

export function isHeicMimeType(mimeType: string): boolean {
  const normalized = mimeType.toLowerCase();
  return normalized === "image/heic" || normalized === "image/heif";
}
