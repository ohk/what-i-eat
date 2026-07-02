/**
 * Quick, synchronous guess based on file name / reported MIME type. Mobile
 * browsers often lie or omit the type, so this is only a hint — the byte-based
 * check below is authoritative.
 */
export function isHeicFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return (
    name.endsWith(".heic") ||
    name.endsWith(".heif") ||
    file.type === "image/heic" ||
    file.type === "image/heif"
  );
}

// ISO-BMFF "ftyp" brands used by HEIC/HEIF containers.
const HEIC_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "hevm",
  "hevs",
  "mif1",
  "msf1",
]);

/**
 * Authoritative HEIC/HEIF detection by inspecting the file's magic bytes. Kept
 * dependency-free (no wasm) so it can run on every upload without pulling in the
 * heavy libheif bundle.
 */
async function detectHeic(file: File): Promise<boolean> {
  try {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const ascii = String.fromCharCode(...header);
    if (ascii.slice(4, 8) === "ftyp" && HEIC_BRANDS.has(ascii.slice(8, 12))) {
      return true;
    }
  } catch {
    // Fall back to the name/MIME hint if byte inspection fails.
  }
  return isHeicFile(file);
}

function isJpegFile(file: File): boolean {
  return file.type === "image/jpeg" || /\.(jpe?g)$/i.test(file.name);
}

function jpegFileName(originalName: string): string {
  const base = originalName.replace(/\.[a-z0-9]+$/i, "");
  return `${base || "photo"}.jpg`;
}

/**
 * Primary HEIC converter. Uses heic-to (a maintained wrapper around a recent
 * libheif) which handles modern iPhone HEIC variants that the older heic2any
 * build fails on with "Could not parse HEIF file".
 */
async function convertHeicWithHeicTo(file: File): Promise<File | null> {
  try {
    const { heicTo } = await import("heic-to");
    const blob = await heicTo({
      blob: file,
      type: "image/jpeg",
      quality: 0.92,
    });
    if (!(blob instanceof Blob)) return null;
    return new File([blob], jpegFileName(file.name), { type: "image/jpeg" });
  } catch {
    return null;
  }
}

/** Legacy fallback converter. */
async function convertHeicWithHeic2Any(file: File): Promise<File | null> {
  try {
    const { default: heic2any } = await import("heic2any");
    const converted = await heic2any({
      blob: file,
      toType: "image/jpeg",
      quality: 0.92,
    });
    const blob = Array.isArray(converted) ? converted[0] : converted;
    if (!(blob instanceof Blob)) return null;
    return new File([blob], jpegFileName(file.name), { type: "image/jpeg" });
  } catch {
    return null;
  }
}

async function convertWithCanvas(file: File): Promise<File | null> {
  if (typeof createImageBitmap !== "function") return null;

  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;

    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.92);
    });
    if (!blob) return null;

    return new File([blob], jpegFileName(file.name), { type: "image/jpeg" });
  } finally {
    bitmap.close?.();
  }
}

/**
 * Normalize any uploaded image to JPEG so it stores consistently and vision
 * models (e.g. Kimi) can read it. HEIC/HEIF must convert or we reject the file;
 * other non-JPEG formats fall back to the original if conversion fails.
 */
export async function prepareImageForUpload(file: File): Promise<File> {
  if (isJpegFile(file)) return file;

  if (await detectHeic(file)) {
    const viaHeicTo = await convertHeicWithHeicTo(file);
    if (viaHeicTo) return viaHeicTo;

    const viaHeic2Any = await convertHeicWithHeic2Any(file);
    if (viaHeic2Any) return viaHeic2Any;

    try {
      const viaCanvas = await convertWithCanvas(file);
      if (viaCanvas) return viaCanvas;
    } catch {
      // fall through to error
    }

    throw new Error(
      "Could not convert HEIC image. Try saving the photo as JPEG or PNG, then upload again.",
    );
  }

  try {
    const viaCanvas = await convertWithCanvas(file);
    if (viaCanvas) return viaCanvas;
  } catch {
    // fall through
  }

  return file;
}
