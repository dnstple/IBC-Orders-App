/**
 * The order slip as a print-ready 4×6 inch page for a browser. The design is
 * in order-slip-layout.ts, shared with the shop Mac's PDF. @page fixes the
 * paper size and removes margins (and with them Chrome's header/footer).
 * Pure: content in, string out. Server only: it carries the fonts to measure with.
 */
import type { SlipContent } from '@/lib/order-slip';
import { layoutSlip, SLIP_H, SLIP_W, type FaceName, type SlipOp } from '@/lib/order-slip-layout';
import { SLIP_LOGO_SVG } from '@/lib/slip-logo';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number) => String(Math.round(v * 1000) / 1000);
const CLASS: Record<FaceName, string> = { oswald: 'o', cabin: 'c', bold: 'b' };

function opSvg(o: SlipOp): string {
  if (o.op === 'text') {
    return `<text class="${CLASS[o.face]}" x="${n(o.x)}" y="${n(o.y)}" font-size="${n(o.size)}"${o.spacing ? ` letter-spacing="${n(o.spacing)}"` : ''}>${esc(o.text)}</text>`;
  }
  if (o.op === 'rect') return `<rect x="${n(o.x)}" y="${n(o.y)}" width="${n(o.w)}" height="${n(o.h)}"/>`;
  if (o.op === 'logo') return `<svg x="${n(o.x)}" y="${n(o.y)}" width="${n(o.side)}" height="${n(o.side)}" viewBox="0 0 220 220">${SLIP_LOGO_SVG}</svg>`;
  const path = o.rows.map((row, y) => [...row.matchAll(/1+/g)].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`).join('')).join('');
  return `<svg x="${n(o.x)}" y="${n(o.y)}" width="${n(o.side)}" height="${n(o.side)}" viewBox="0 0 ${o.rows.length} ${o.rows.length}" shape-rendering="crispEdges"><path d="${path}"/></svg>`;
}

export function renderSlipHtml(content: SlipContent, opts: { fontBase?: string } = {}): string {
  const f = (opts.fontBase ?? '/fonts').replace(/\/$/, '');
  const { pages } = layoutSlip(content, { keepUnknown: true });
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<title>Order slip ${esc(content.orderNumber)}</title>
<style>
@font-face { font-family: 'Oswald'; font-weight: 500; src: url('${f}/oswald-latin-500-normal.woff2') format('woff2'); }
@font-face { font-family: 'Cabin'; font-weight: 400; src: url('${f}/cabin-latin-400-normal.woff2') format('woff2'); }
@font-face { font-family: 'Cabin'; font-weight: 600; src: url('${f}/cabin-latin-600-normal.woff2') format('woff2'); }
@page { size: 4in 6in; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 4in; background: #fff; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 4in; height: 5.98in; overflow: hidden; }
.page + .page { break-before: page; page-break-before: always; }
.page > svg { display: block; width: 4in; height: 6in; }
text { white-space: pre; }
.o { font-family: 'Oswald', 'Arial Narrow', sans-serif; font-weight: 500; }
.c { font-family: 'Cabin', Arial, sans-serif; font-weight: 400; }
.b { font-family: 'Cabin', Arial, sans-serif; font-weight: 600; }
</style>
</head>
<body>
${pages.map((ops) => `<div class="page"><svg viewBox="0 0 ${SLIP_W} ${SLIP_H}">${ops.map(opSvg).join('')}</svg></div>`).join('\n')}
</body>
</html>`;
}
