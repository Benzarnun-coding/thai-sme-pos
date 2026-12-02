// One PDF page per JPEG, full-bleed. No font: the page image already has the Thai text (drawn on a canvas).

function jpegSize(jpeg: Uint8Array): { w: number; h: number } {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('not a jpeg');
  let i = 2;
  while (i + 9 < jpeg.length) {
    if (jpeg[i] !== 0xff) { i++; continue; }
    const marker = jpeg[i + 1];
    // Standalone markers (no length): SOI, EOI, restart.
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = (jpeg[i + 2] << 8) | jpeg[i + 3];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { h: (jpeg[i + 5] << 8) | jpeg[i + 6], w: (jpeg[i + 7] << 8) | jpeg[i + 8] };
    }
    if (len < 2) break;
    i += 2 + len;
  }
  throw new Error('jpeg has no size');
}

/** A4 (or any page box) with each JPEG drawn to fill one page. */
export function jpegPagesPdf(pages: { jpeg: Uint8Array; pageWidth?: number; pageHeight?: number }[]): Uint8Array {
  if (!pages.length) throw new Error('no pages');
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let at = 0;
  const pushStr = (s: string) => { const b = enc.encode(s); chunks.push(b); at += b.length; };
  const pushBin = (b: Uint8Array) => { chunks.push(b); at += b.length; };
  const offsets: number[] = [];
  const startObj = () => { offsets.push(at); pushStr(`${offsets.length} 0 obj\n`); };

  pushStr('%PDF-1.4\n');
  const n = pages.length;
  // 1 catalog, 2 pages, then per page: page, content, image.
  const pageObj = (i: number) => 3 + i * 3;
  startObj();
  pushStr(`<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  startObj();
  pushStr(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] >>\nendobj\n`);
  pages.forEach((p, i) => {
    const pw = p.pageWidth ?? 595;
    const ph = p.pageHeight ?? 842;
    const size = jpegSize(p.jpeg);
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im Do Q\n`;
    startObj();
    pushStr(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Contents ${pageObj(i) + 1} 0 R /Resources << /XObject << /Im ${pageObj(i) + 2} 0 R >> >> >>\nendobj\n`);
    startObj();
    pushStr(`<< /Length ${enc.encode(content).length} >>\nstream\n${content}endstream\nendobj\n`);
    startObj();
    pushStr(`<< /Type /XObject /Subtype /Image /Width ${size.w} /Height ${size.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
    pushBin(p.jpeg);
    pushStr(`\nendstream\nendobj\n`);
  });
  const xref = at;
  pushStr(`xref\n0 ${offsets.length + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (const o of offsets) pushStr(`${String(o).padStart(10, '0')} 00000 n \n`);
  pushStr(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(at);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}
