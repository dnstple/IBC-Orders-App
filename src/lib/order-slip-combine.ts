/**
 * Several slips as one print job: the first slip's page setup and styles,
 * then each slip's page, every one starting on a fresh 4×6 label.
 */
export function combineSlipHtml(htmls: string[]): string {
  if (htmls.length === 0) return '';
  if (htmls.length === 1) return htmls[0];
  const head = htmls[0].match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? '';
  const bodies = htmls.map((h) => h.match(/<body>([\s\S]*?)<\/body>/)?.[1]?.trim() ?? '');
  return `<!doctype html>
<html lang="en-GB">
<head>${head.replace(/<title>[\s\S]*?<\/title>/, '<title>Order slips</title>')}
<style>.slip + .slip { break-before: page; }</style>
</head>
<body>
${bodies.map((b) => `<div class="slip">${b}</div>`).join('\n')}
</body>
</html>`;
}
