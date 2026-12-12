// Journal screenshots in the browser: shrink them before upload, store them locally, and show them.
// Upload happens later through sync.ts (imageOutbox), so adding a picture works offline.
import { useEffect, useState } from 'react';
import { db } from './db';
import { queueImage } from './sync';

const MAX_SIDE = 2400; // keeps chart detail readable on a full-width view
const TARGET_BYTES = 1_200_000; // well under the server's 1.9 MB limit

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not encode image'))), 'image/webp', quality));
}

/** Screenshot → WebP, longest side ≤ 2400 px, stepping quality/size down until it fits. */
export async function compressImage(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('That file is not an image (use PNG, JPEG or WebP).');
  }
  let scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  // Each failed try lowers quality and shrinks the image to 80% size; after 5 tries we give up.
  for (const quality of [0.85, 0.75, 0.65, 0.65, 0.6]) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await toBlob(canvas, quality);
    if (blob.size <= TARGET_BYTES) return blob;
    scale *= 0.8;
  }
  throw new Error('Screenshot is too large even after compression.');
}

/** Compresses, stores locally (works offline) and queues the upload. Returns the new screenshot id. */
export async function addScreenshot(file: Blob, weekId: string): Promise<string> {
  const blob = await compressImage(file);
  const id = crypto.randomUUID();
  await queueImage(id, blob, weekId);
  return id;
}

/** Local blob if this device has it, otherwise the server copy (cached by the service worker). */
export function useImageUrl(id: string): string {
  const [url, setUrl] = useState(`/api/images/${id}`);
  useEffect(() => {
    let objectUrl: string | null = null;
    let live = true;
    setUrl(`/api/images/${id}`); // a new id must not keep showing the previous picture (or its revoked blob URL)
    void db.images.get(id).then((img) => {
      if (img && live) setUrl((objectUrl = URL.createObjectURL(img.blob)));
    });
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [id]);
  return url;
}
