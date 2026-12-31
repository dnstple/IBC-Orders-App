/** Draws the order slip as a PDF, so the shop Mac can print it without a browser. The design is in order-slip-layout.ts. */
import { PDFDocument, PDFFont, PDFPage, rgb, setCharacterSpacing, setCharacterSqueeze } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { SlipContent } from '@/lib/order-slip';
import { layoutSlip, SLIP_H as H, SLIP_W as W, type FaceName } from '@/lib/order-slip-layout';
import { CABIN_400, CABIN_600, OSWALD_500 } from '@/lib/slip-fonts';

const BLACK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);

export interface SlipPdf {
  bytes: Uint8Array;
  /** Characters the slip's fonts can't print (emoji and so on), left out of the PDF. */
  unprintable: string[];
}

export async function renderSlipPdf(content: SlipContent): Promise<SlipPdf> {
  const layout = layoutSlip(content);
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`Order slip ${content.orderNumber}`);
  const load = (f: { ttf: string }) => doc.embedFont(Buffer.from(f.ttf, 'base64'), { subset: true });
  const fonts: Record<FaceName, PDFFont> = { oswald: await load(OSWALD_500), cabin: await load(CABIN_400), bold: await load(CABIN_600) };

  for (const ops of layout.pages) {
    const page = doc.addPage([W, H]);
    for (const o of ops) {
      if (o.op === 'text') {
        page.pushOperators(setCharacterSpacing(o.spacing));
        page.drawText(o.text, { x: o.x, y: H - o.y, size: o.size, font: fonts[o.face], color: BLACK });
        page.pushOperators(setCharacterSpacing(0));
      } else if (o.op === 'rect') {
        page.drawRectangle({ x: o.x, y: H - o.y - o.h, width: o.w, height: o.h, color: BLACK });
      } else if (o.op === 'logo') {
        drawLogo(page, fonts.oswald, o.x, o.y, o.side);
      } else {
        // One shape for the whole code, so no white hairlines between its rows.
        const path = o.rows.map((row, y) => [...row.matchAll(/1+/g)].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`).join('')).join('');
        page.drawSvgPath(path, { x: o.x, y: H - o.y, scale: o.side / o.rows.length, color: BLACK });
      }
    }
  }
  return { bytes: await doc.save(), unprintable: layout.unprintable };
}

function drawLogo(page: PDFPage, oswald: PDFFont, left: number, top: number, side: number) {
  const k = side / 220;
  const rect = (x: number, y: number, w: number, h: number, color = BLACK) =>
    page.drawRectangle({ x: left + x * k, y: H - top - (y + h) * k, width: w * k, height: h * k, color });
  const word = (text: string, base: number, size: number, width: number, color = BLACK) => {
    const natural = oswald.widthOfTextAtSize(text, size);
    page.pushOperators(setCharacterSqueeze((width / natural) * 100));
    page.drawText(text, { x: left + (110 - width / 2) * k, y: H - top - base * k, size: size * k, font: oswald, color });
    page.pushOperators(setCharacterSqueeze(100));
  };
  rect(0, 0, 220, 220);
  rect(3, 3, 214, 214, WHITE);
  word('ITALIAN', 61, 50, 104);
  rect(9, 74, 202, 68);
  rect(9, 104.5, 12, 5.5, WHITE);
  rect(199, 104.5, 12, 5.5, WHITE);
  word('BEAR', 128.5, 45, 68, WHITE);
  rect(9, 144.5, 202, 66.5);
  word('CHOCOLATE', 198.5, 46, 152, WHITE);
}
