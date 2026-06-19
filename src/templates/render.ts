import type { ColumnPages, DesignSpec, LayoutBlock, MenuItem, ScreenLayout } from "../types.js";
import { priceLabel } from "../runtime/metrics.js";
import type { OrientationMetrics } from "../runtime/metrics.js";

const SECONDS_PER_PAGE = 7;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function itemRow(item: MenuItem, currency: string): string {
  return `<li class="item">
    <div class="item-main">
      <span class="item-name">${esc(item.name)}</span>
      <span class="item-price">${esc(priceLabel(item, currency))}</span>
    </div>
    ${item.description ? `<div class="item-desc">${esc(item.description)}</div>` : ""}
  </li>`;
}

function blockHtml(block: LayoutBlock, currency: string): string {
  const title = block.continuedFrom ? `${esc(block.categoryName)} (continued)` : esc(block.categoryName);
  return `<section class="category" style="--accent:${block.accent}">
    <h3 class="category-title">${title}${block.continuesNext ? '<span class="continues">continued →</span>' : ""}</h3>
    <ul class="items">${block.items.map((i) => itemRow(i, currency)).join("")}</ul>
  </section>`;
}

/**
 * Renders one column as a deterministic carousel: each page is an
 * absolutely-positioned layer; a generated @keyframes rule shows exactly one
 * page at a time, cycling forever from t=0 (page load). No randomness, no
 * clock dependency -- same input produces the same sequence every time.
 * Keyframe names are derived from the column's own position, not a counter,
 * so output is identical whether this runs in a fresh process or a
 * long-lived server handling many renders.
 */
function columnHtml(pages: ColumnPages, currency: string, styleSink: string[], columnKey: string): string {
  if (pages.length <= 1) {
    const blocks = pages[0] ?? [];
    return `<div class="column">${blocks.map((b) => blockHtml(b, currency)).join("")}</div>`;
  }

  const n = pages.length;
  const duration = n * SECONDS_PER_PAGE;
  const layers = pages
    .map((blocks, i) => {
      const name = `carousel-${columnKey}-${i}`;
      const startPct = (i / n) * 100;
      const endPct = ((i + 1) / n) * 100;
      const eps = 0.15;
      styleSink.push(`@keyframes ${name} {
        0% { opacity: 0; }
        ${startPct.toFixed(3)}% { opacity: 0; }
        ${(startPct + eps).toFixed(3)}% { opacity: 1; }
        ${endPct.toFixed(3)}% { opacity: 1; }
        ${(endPct + eps).toFixed(3)}% { opacity: 0; }
        100% { opacity: 0; }
      }`);
      return `<div class="page" style="animation: ${name} ${duration}s steps(1, end) infinite;">
        ${blocks.map((b) => blockHtml(b, currency)).join("")}
      </div>`;
    })
    .join("");

  return `<div class="column carousel" data-pages="${n}">${layers}<div class="page-dots">${pages
    .map(() => `<span class="dot"></span>`)
    .join("")}</div></div>`;
}

function featuredHtml(
  featured: { item: MenuItem; categoryName: string; accent: string }[],
  currency: string,
  m: OrientationMetrics
): string {
  if (featured.length === 0) return "";
  const cards = featured
    .map(
      (f) => `<div class="feature-card" style="--accent:${f.accent}">
      <img src="${esc(f.item.image!)}" alt="${esc(f.item.name)}" loading="eager" />
      <div class="feature-info">
        <div class="feature-name">${esc(f.item.name)}</div>
        <div class="feature-cat">${esc(f.categoryName)}</div>
        <div class="feature-price">${esc(priceLabel(f.item, currency))}</div>
      </div>
    </div>`
    )
    .join("");
  return `<div class="featured-rail" style="height:${m.featuredRailHeight}px">${cards}</div>`;
}

export function renderScreenHtml(
  layout: ScreenLayout,
  design: DesignSpec,
  m: OrientationMetrics,
  scale: number,
  restaurant: string,
  dayLabel: string,
  currency: string,
  featured: { item: MenuItem; categoryName: string; accent: string }[]
): string {
  const dynamicStyles: string[] = [];
  const columnsHtml = layout.columns
    .map((pages, colIndex) => columnHtml(pages, currency, dynamicStyles, `${layout.screenId}-${colIndex}`))
    .join("");

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(restaurant)} — ${esc(layout.screenId)}</title>
<style>
  :root {
    --bg: ${design.palette.bg};
    --panel: ${design.palette.panel};
    --text: ${design.palette.text};
    --muted: ${design.palette.muted};
    --scale: ${scale};
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${layout.width}px;
    height: ${layout.height}px;
    background: var(--bg);
    color: var(--text);
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    overflow: hidden;
  }
  .wall {
    width: ${layout.width}px;
    height: ${layout.height}px;
    padding: ${m.padding}px;
    display: flex;
    flex-direction: column;
    gap: ${m.columnGap}px;
  }
  .header {
    height: ${m.headerHeight - m.padding}px;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    border-bottom: 3px solid ${design.palette.accentDefault};
    padding-bottom: 10px;
  }
  .header .brand { font-size: 38px; font-weight: 700; letter-spacing: 0.5px; }
  .header .daypart { font-size: 20px; color: var(--muted); }
  .featured-rail { display: flex; gap: ${m.columnGap}px; overflow: hidden; }
  .feature-card {
    flex: 1;
    position: relative;
    border-radius: 14px;
    overflow: hidden;
    background: var(--panel);
    border-bottom: 6px solid var(--accent);
  }
  .feature-card img { width: 100%; height: 65%; object-fit: cover; display: block; }
  .feature-info { padding: 10px 14px; }
  .feature-name { font-size: 20px; font-weight: 700; }
  .feature-cat { font-size: 13px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.5px; }
  .feature-price { font-size: 17px; color: var(--accent); font-weight: 700; margin-top: 2px; }
  .columns { flex: 1; display: flex; gap: ${m.columnGap}px; min-height: 0; }
  .column { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: ${m.columnGap * 0.6}px; position: relative; }
  .column.carousel { display: block; }
  .page {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: ${m.columnGap * 0.6}px;
    opacity: 0;
  }
  .page-dots { position: absolute; bottom: -4px; left: 0; display: flex; gap: 6px; }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: rgba(255,255,255,0.18); }
  .category { background: var(--panel); border-radius: 10px; padding: 8px 14px 12px; border-left: 5px solid var(--accent); }
  .category-title {
    font-size: ${m.categoryHeaderHeight * 0.42 * scale}px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--accent);
    padding: 6px 0;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  .continues { font-size: 13px; color: var(--muted); text-transform: none; font-weight: 400; }
  .items { list-style: none; }
  .item { padding: ${7 * scale}px 0; border-top: 1px solid rgba(255,255,255,0.06); }
  .item:first-child { border-top: none; }
  .item-main { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
  .item-name { font-size: ${m.nameFontSize * scale}px; line-height: ${m.lineHeight}; }
  .item-price { font-size: ${m.nameFontSize * scale * 0.92}px; color: var(--accent); font-weight: 700; white-space: nowrap; }
  .item-desc { font-size: ${m.descFontSize * scale}px; color: var(--muted); margin-top: 2px; }
  ${dynamicStyles.join("\n  ")}
</style>
</head>
<body>
  <div class="wall">
    <div class="header">
      <span class="brand">${esc(restaurant)}</span>
      <span class="daypart">${esc(dayLabel)}</span>
    </div>
    ${featuredHtml(featured, currency, m)}
    <div class="columns">${columnsHtml}</div>
  </div>
</body>
</html>`;
}
