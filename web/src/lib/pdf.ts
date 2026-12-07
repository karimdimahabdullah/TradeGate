// Minimal PDF writer: one A4 page per JPEG (each page is a rendered canvas). No dependency needed.

const A4 = { w: 595.28, h: 841.89 }; // points

export function jpegPdf(pages: { jpeg: Uint8Array; w: number; h: number }[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const put = (p: string | Uint8Array) => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); size += b.length; };
  const obj = (n: number, body: (string | Uint8Array)[]) => { offsets[n - 1] = size; put(`${n} 0 obj\n`); body.forEach(put); put('\nendobj\n'); };

  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const kids = pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ');
  obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  obj(2, [`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`]);
  pages.forEach((p, i) => {
    const [pg, img, content] = [3 + 3 * i, 4 + 3 * i, 5 + 3 * i];
    // Fit the image to the page width, keep its aspect ratio.
    const h = Math.min(A4.h, (A4.w * p.h) / p.w);
    obj(pg, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${content} 0 R >>`]);
    obj(img, [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
    const ops = `q ${A4.w} 0 0 ${h.toFixed(2)} 0 ${(A4.h - h).toFixed(2)} cm /Im0 Do Q`;
    obj(content, [`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`]);
  });
  const n = 2 + 3 * pages.length;
  const xref = size;
  put(`xref\n0 ${n + 1}\n0000000000 65535 f \n`);
  offsets.forEach((o) => put(`${String(o).padStart(10, '0')} 00000 n \n`));
  put(`trailer\n<< /Size ${n + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
