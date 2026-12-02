// One PDF per store card, same columns as the printed sheet. Thai text is drawn by the browser (no embedded font).

import { jpegPagesPdf } from './jpegPdf.ts';
import { orderText, roundLabel, sheetRows, thaiShortDate, type PurchaseGroup } from './purchase.ts';

const PW = 595;
const PH = 842;
const SCALE = 2;
const M = 28;

/** Browser-only. One A4 page (or more, if the card is long) matching the พิมพ์ sheet. */
export async function storeSheetPdf(g: PurchaseGroup, date: string, round: number): Promise<Uint8Array> {
  const rows = sheetRows(g);
  const perPage = 36;
  const chunks: typeof rows[] = [];
  for (let i = 0; i < Math.max(rows.length, 1); i += perPage) chunks.push(rows.slice(i, i + perPage));
  const pages: { jpeg: Uint8Array; pageWidth: number; pageHeight: number }[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = PW * SCALE;
    canvas.height = PH * SCALE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('วาดใบสั่งไม่ได้');
    ctx.scale(SCALE, SCALE);
    drawPage(ctx, g, chunks[i], date, round, i === chunks.length - 1);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    if (!blob) throw new Error('สร้าง PDF ไม่ได้');
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), pageWidth: PW, pageHeight: PH });
  }
  return jpegPagesPdf(pages);
}

function drawPage(ctx: CanvasRenderingContext2D, g: PurchaseGroup, rows: ReturnType<typeof sheetRows>, date: string, round: number, last: boolean) {
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, PW, PH);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'middle';
  ctx.font = '16px Tahoma, "Noto Sans Thai", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(thaiShortDate(date), M, M + 8);
  ctx.textAlign = 'right';
  ctx.fillText(roundLabel(round), PW - M, M + 8);
  ctx.textAlign = 'center';
  const name = g.name;
  const nw = Math.min(ctx.measureText(name).width + 16, PW - 2 * M - 160);
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect((PW - nw) / 2, M - 6, nw, 28);
  ctx.fillStyle = '#000';
  ctx.font = 'bold 16px Tahoma, "Noto Sans Thai", sans-serif';
  ctx.fillText(name, PW / 2, M + 8, nw - 8);

  const cols = [150, 40, 40, 230, 79]; // code, size, qty, orders, note — sums to PW - 2M = 539
  const head = ['รหัสสินค้า', 'ไซส์', 'จำนวน', 'ร้านขาย · เลขคำสั่งซื้อ', 'หมายเหตุ'];
  let y = M + 36;
  const rowH = 18;
  const drawRow = (cells: string[], shade: boolean, bold = false) => {
    ctx.font = `${bold ? 'bold ' : ''}11px Tahoma, "Noto Sans Thai", sans-serif`;
    let x = M;
    cells.forEach((cell, i) => {
      ctx.fillStyle = shade ? '#bfbfbf' : '#fff';
      ctx.fillRect(x, y, cols[i], rowH);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 0.6;
      ctx.strokeRect(x, y, cols[i], rowH);
      ctx.fillStyle = '#000';
      ctx.textAlign = i === 3 ? 'left' : 'center';
      const pad = i === 3 ? 4 : 0;
      ctx.fillText(cell, i === 3 ? x + pad : x + cols[i] / 2, y + rowH / 2, cols[i] - 6);
      x += cols[i];
    });
    y += rowH;
  };
  ctx.font = 'bold 11px Tahoma, "Noto Sans Thai", sans-serif';
  drawRow(head, false, true);
  for (const r of rows) {
    const orders = r.orders.map((o) => orderText(o, r.stores)).join(', ');
    drawRow([r.label, r.size, String(r.qty), orders, r.note], r.band % 2 === 0);
  }
  if (last) drawRow(['รวม', '', String(g.pieces), '', ''], false, true);
}
