export function parseExifDateTimeOriginal(buffer: ArrayBuffer): string | null {
  const view = new DataView(buffer);
  if (view.byteLength < 4) return null;

  const isJpeg =
    view.getUint8(0) === 0xff && view.getUint8(1) === 0xd8;
  if (!isJpeg) return null;

  let offset = 2;
  while (offset + 4 < view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xe1) {
      const exifStart = offset + 4;
      if (exifStart + 6 > view.byteLength) break;
      const header = String.fromCharCode(
        view.getUint8(exifStart),
        view.getUint8(exifStart + 1),
        view.getUint8(exifStart + 2),
        view.getUint8(exifStart + 3),
      );
      if (header !== "Exif") break;
      const tiffStart = exifStart + 6;
      const little = view.getUint16(tiffStart) === 0x4949;
      const readU16 = (pos: number) =>
        little ? view.getUint16(pos, true) : view.getUint16(pos, false);
      const readU32 = (pos: number) =>
        little ? view.getUint32(pos, true) : view.getUint32(pos, false);

      const ifd0Offset = tiffStart + readU32(tiffStart + 4);
      const count = readU16(ifd0Offset);
      for (let i = 0; i < count; i++) {
        const entry = ifd0Offset + 2 + i * 12;
        const tag = readU16(entry);
        if (tag === 0x8769) {
          const exifIfdOffset = tiffStart + readU32(entry + 8);
          const exifCount = readU16(exifIfdOffset);
          for (let j = 0; j < exifCount; j++) {
            const exifEntry = exifIfdOffset + 2 + j * 12;
            if (readU16(exifEntry) === 0x9003) {
              const type = readU16(exifEntry + 2);
              const valueCount = readU32(exifEntry + 4);
              if (type !== 2 || valueCount < 10) return null;
              let valueOffset = exifEntry + 8;
              if (valueCount > 4) {
                valueOffset = tiffStart + readU32(exifEntry + 8);
              }
              let raw = "";
              for (let k = 0; k < valueCount - 1; k++) {
                raw += String.fromCharCode(view.getUint8(valueOffset + k));
              }
              const match = raw.match(
                /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/,
              );
              if (!match) return null;
              const [, y, mo, d, h, mi, s] = match;
              return new Date(
                Number(y),
                Number(mo) - 1,
                Number(d),
                Number(h),
                Number(mi),
                Number(s),
              ).toISOString();
            }
          }
        }
      }
      break;
    }
    const segLen = view.getUint16(offset + 2);
    offset += 2 + segLen;
  }
  return null;
}

/**
 * Returns the photo's EXIF "date taken" as an ISO string, or `null` when the
 * file has no readable EXIF timestamp (e.g. non-JPEG or stripped metadata).
 */
export async function readPhotoExifTakenAt(file: File): Promise<string | null> {
  try {
    const buffer = await file.slice(0, 128 * 1024).arrayBuffer();
    return parseExifDateTimeOriginal(buffer);
  } catch {
    return null;
  }
}

export async function readPhotoTakenAt(file: File): Promise<string> {
  const exif = await readPhotoExifTakenAt(file);
  return exif ?? new Date().toISOString();
}
