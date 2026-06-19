import type { MenuItem } from "../types.js";

export interface OrientationMetrics {
  columns: number;
  headerHeight: number;
  padding: number;
  columnGap: number;
  categoryHeaderHeight: number;
  continuedHeaderHeight: number;
  rowVPad: number;
  lineHeight: number;
  nameFontSize: number;
  descFontSize: number;
  featuredRailHeight: number;
  featuredCardWidth: number;
}

// Tuned constants per orientation/screen-count family. Hand-tuning these is
// explicitly allowed by the brief ("font scale, column counts, panel sizing
// per orientation or screen count is fine -- that's engineering").
export const METRICS: Record<"landscape" | "portrait", OrientationMetrics> = {
  landscape: {
    columns: 3,
    headerHeight: 110,
    padding: 40,
    columnGap: 28,
    categoryHeaderHeight: 56,
    continuedHeaderHeight: 40,
    rowVPad: 14,
    lineHeight: 1.22,
    nameFontSize: 27,
    descFontSize: 17,
    featuredRailHeight: 300,
    featuredCardWidth: 300,
  },
  portrait: {
    columns: 2,
    headerHeight: 150,
    padding: 36,
    columnGap: 24,
    categoryHeaderHeight: 58,
    continuedHeaderHeight: 42,
    rowVPad: 14,
    lineHeight: 1.22,
    nameFontSize: 28,
    descFontSize: 17,
    featuredRailHeight: 340,
    featuredCardWidth: 280,
  },
};

const AVG_CHAR_WIDTH_FACTOR = 0.56;
// Safety margin: estimates run slightly hot so the measure-and-shrink pass
// rarely has to intervene, but it's still the backstop that guarantees fit.
const ESTIMATE_SAFETY = 1.35;

function linesFor(text: string, widthPx: number, fontSize: number): number {
  const charWidth = fontSize * AVG_CHAR_WIDTH_FACTOR;
  const charsPerLine = Math.max(8, Math.floor(widthPx / charWidth));
  return Math.max(1, Math.ceil(text.length / charsPerLine));
}

export function priceLabel(item: MenuItem, currency: string): string {
  const symbol = currency === "USD" ? "$" : currency + " ";
  if (item.priceRange) return `${symbol}${item.priceRange.min.toFixed(2)}–${item.priceRange.max.toFixed(2)}`;
  return `${symbol}${(item.price ?? 0).toFixed(2)}`;
}

export function estimateItemHeight(
  item: MenuItem,
  columnWidth: number,
  m: OrientationMetrics,
  scale: number
): number {
  const nameWidth = columnWidth - 130; // reserve space for price pill
  const nameLines = linesFor(item.name, nameWidth, m.nameFontSize * scale);
  let h = nameLines * m.nameFontSize * scale * m.lineHeight + m.rowVPad * scale;
  if (item.description) {
    const descLines = linesFor(item.description, columnWidth - 24, m.descFontSize * scale);
    h += descLines * m.descFontSize * scale * m.lineHeight + 6 * scale;
  }
  return h * ESTIMATE_SAFETY;
}

export function estimateCategoryHeaderHeight(m: OrientationMetrics, scale: number, continued: boolean): number {
  return (continued ? m.continuedHeaderHeight : m.categoryHeaderHeight) * scale;
}
