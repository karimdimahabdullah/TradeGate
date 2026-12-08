// Screenshot upload checks. The type comes from the file's magic bytes, never from the client's header,
// and only raster formats are accepted (no SVG/HTML that could carry script).
// Called by api/images/[id].ts before a screenshot is stored in D1, and by src/lib/backup.ts when restoring a backup.
export const MAX_IMAGE_BYTES = 1_900_000; // D1 row limit is 2 MB; the client compresses to ~150–400 KB

export function sniffImage(b: Uint8Array): 'image/webp' | 'image/png' | 'image/jpeg' {
  if (b.length === 0) throw new Error('image: empty upload');
  if (b.length > MAX_IMAGE_BYTES) throw new Error(`image: too large (max ${MAX_IMAGE_BYTES} bytes)`);
  // at(i, ...bytes): do the bytes starting at position i match? Each format starts with a fixed signature.
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  // WebP = "RIFF" at 0 and "WEBP" at 8; PNG = its 8-byte signature; JPEG = FF D8 FF.
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  throw new Error('image: not a PNG, JPEG or WebP file');
}
