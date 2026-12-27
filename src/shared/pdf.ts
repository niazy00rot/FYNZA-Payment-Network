/**
 * A small PDF writer: A4 pages of Helvetica text and rules, no dependencies.
 * Enough for a bank-style statement: header block, table rows, footer.
 */

export const A4 = { width: 595.28, height: 841.89 };

function escapeText(value: string): string {
  return value
    .replace(/[\\()]/g, (match) => `\\${match}`)
    .replace(/[^\x20-\x7E]/g, (match) => (match === '—' ? '-' : match === '·' ? '-' : '?'))
    .replace(/[\r\n]+/g, ' ');
}

/** Rough Helvetica advance widths: good enough to right-align a column of numbers. */
function widthOf(value: string, size: number): number {
  let units = 0;
  for (const char of value) {
    if (/[0-9]/.test(char)) units += 0.556;
    else if (/[A-Z]/.test(char)) units += 0.667;
    else if (/[a-z]/.test(char)) units += 0.5;
    else if (char === ' ') units += 0.278;
    else units += 0.5;
  }
  return units * size;
}

export interface TextOptions {
  size?: number;
  bold?: boolean;
  gray?: number;
  rgb?: [number, number, number];
  align?: 'left' | 'right' | 'center';
  width?: number;
}

export function text(value: string, x: number, y: number, options: TextOptions = {}): string {
  const size = options.size ?? 10;
  const gray = options.gray ?? 0;
  const color = options.rgb
    ? options.rgb.map((value) => value.toFixed(3)).join(' ')
    : `${gray.toFixed(3)} ${gray.toFixed(3)} ${gray.toFixed(3)}`;
  const font = options.bold ? '/F2' : '/F1';
  // for align right, x is the right edge; for center, x is the middle
  let left = x;
  if (options.align === 'right') left = x - widthOf(value, size);
  if (options.align === 'center') left = x - widthOf(value, size) / 2;
  return `BT ${font} ${size} Tf ${color} rg 1 0 0 1 ${left.toFixed(2)} ${y.toFixed(2)} Tm (${escapeText(value)}) Tj ET`;
}

export function rule(x: number, y: number, width: number, thickness = 0.6, gray = 0.75): string {
  return `${gray} ${gray} ${gray} rg ${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${thickness.toFixed(2)} re f`;
}

export function box(x: number, y: number, width: number, height: number, gray = 0.96): string {
  return `${gray} ${gray} ${gray} rg ${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`;
}

export function buildPdf(pages: string[]): Buffer {
  const objects: string[] = [];
  const pageIds = pages.map((_, index) => 5 + index * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

  pages.forEach((stream, index) => {
    const pageId = pageIds[index];
    const contentId = pageId + 1;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width.toFixed(2)} ${A4.height.toFixed(2)}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
  });

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(out, 'latin1');
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const startxref = Buffer.byteLength(out, 'latin1');
  const size = objects.length;
  out += `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let id = 1; id < size; id += 1) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
