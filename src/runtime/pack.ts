import type { ActiveCategory, ColumnPages, LayoutBlock, MenuItem, ScreenConfig, ScreenLayout } from "../types.js";
import { estimateCategoryHeaderHeight, estimateItemHeight, type OrientationMetrics } from "./metrics.js";

export interface Container {
  capacity: number;
  width: number;
}

interface CatRef {
  id: string;
  name: string;
  accent: string;
  tier: "feature" | "list";
  items: MenuItem[];
}

/**
 * Deterministic streaming fill: walk categories in order, fill the current
 * container until full, splitting a category across containers only when it
 * doesn't fit what's left. Used both to spread categories across screen
 * columns (containers = bins) and, when a single column has more content
 * than one page can hold, to spread that column's own content across time
 * pages (containers = pages of the same panel). Same algorithm either way:
 * a container is just "space," whether spatial or temporal.
 */
function chunkIntoContainers(
  categories: CatRef[],
  containers: Container[],
  m: OrientationMetrics,
  scale: number
): LayoutBlock[][] {
  const out: LayoutBlock[][] = containers.map(() => []);
  const used = containers.map(() => 0);
  let idx = 0;

  for (const cat of categories) {
    let remaining: MenuItem[] = cat.items;
    let isFirstPiece = true;

    while (remaining.length > 0) {
      if (idx >= containers.length) {
        throw new Error(`No room left for "${cat.name}" (${remaining.length} item(s) unplaced at scale ${scale}).`);
      }
      const container = containers[idx];
      const headerH = estimateCategoryHeaderHeight(m, scale, !isFirstPiece);
      let height = headerH;
      const fitted: MenuItem[] = [];
      // A bin already holding other content must not be force-overflowed
      // just because this category's first item doesn't fit -- only an
      // entirely empty container gets the one-item overflow exception
      // (so we always make progress instead of looping forever on a too-
      // small container).
      const containerIsEmpty = used[idx] === 0;

      for (const item of remaining) {
        const itemH = estimateItemHeight(item, container.width, m, scale);
        const wouldOverflow = used[idx] + height + itemH > container.capacity;
        if (wouldOverflow && !(fitted.length === 0 && containerIsEmpty)) break;
        height += itemH;
        fitted.push(item);
        if (wouldOverflow) break; // forced a single item into an empty container; stop here
      }

      if (fitted.length === 0) {
        idx++;
        continue;
      }

      const left = remaining.slice(fitted.length);
      out[idx].push({
        categoryId: cat.id,
        categoryName: cat.name,
        accent: cat.accent,
        tier: cat.tier,
        items: fitted,
        continuedFrom: !isFirstPiece,
        continuesNext: left.length > 0,
        estHeight: height,
      });
      used[idx] += height;
      remaining = left;
      isFirstPiece = false;

      if (remaining.length > 0) idx++;
    }
  }

  return out;
}

function buildBinShape(screens: ScreenConfig[], m: OrientationMetrics, hasFeaturedRail: boolean) {
  const bins: { screenIndex: number; columnIndex: number; width: number; singlePageCapacity: number }[] = [];
  screens.forEach((screen, screenIndex) => {
    const railHeight = screenIndex === 0 && hasFeaturedRail ? m.featuredRailHeight + m.columnGap : 0;
    const contentHeight = screen.height - m.headerHeight - railHeight - m.padding * 2;
    const totalGap = m.columnGap * (m.columns - 1);
    const columnWidth = (screen.width - m.padding * 2 - totalGap) / m.columns;
    for (let c = 0; c < m.columns; c++) {
      bins.push({ screenIndex, columnIndex: c, width: columnWidth, singlePageCapacity: contentHeight });
    }
  });
  return bins;
}

export function estimateTotalHeight(categories: ActiveCategory[], representativeWidth: number, m: OrientationMetrics): number {
  let total = 0;
  for (const cat of categories) {
    total += estimateCategoryHeaderHeight(m, 1, false);
    for (const item of cat.items) total += estimateItemHeight(item, representativeWidth, m, 1);
  }
  return total;
}

export function estimateTotalCapacity(screens: ScreenConfig[], m: OrientationMetrics, hasFeaturedRail: boolean): number {
  return buildBinShape(screens, m, hasFeaturedRail).reduce((s, b) => s + b.singlePageCapacity, 0);
}

/**
 * Pack the whole menu onto the wall. Categories are first streamed across
 * screen columns (spatial bins) with generous per-bin capacity
 * (singlePageCapacity * maxPages), so a column only gets more than it can
 * show in one screenful when the menu genuinely doesn't fit at this scale.
 * Any column that ends up over one page's worth of content is then
 * re-chunked into time-pages of its own (a deterministic, input-seeded
 * carousel) -- never clipped, never duplicated, every item placed once.
 */
export function packWall(
  categories: ActiveCategory[],
  screens: ScreenConfig[],
  m: OrientationMetrics,
  scale: number,
  hasFeaturedRail: boolean,
  maxPages: number
): ScreenLayout[] {
  const binShape = buildBinShape(screens, m, hasFeaturedRail);
  const spatialContainers: Container[] = binShape.map((b) => ({
    width: b.width,
    capacity: b.singlePageCapacity * maxPages,
  }));

  const catRefs: CatRef[] = categories.map((c) => ({
    id: c.id,
    name: c.name,
    accent: c.accent,
    tier: c.tier,
    items: c.items,
  }));

  const binContents = chunkIntoContainers(catRefs, spatialContainers, m, scale);

  const columnsPages: ColumnPages[] = binContents.map((blocks, binIdx) => {
    const bin = binShape[binIdx];
    const totalUsed = blocks.reduce((s, b) => s + b.estHeight, 0);
    if (totalUsed <= bin.singlePageCapacity) return [blocks]; // fits in one page, no carousel needed

    // Re-flatten this bin's blocks back into per-category item lists, then
    // re-chunk into temporal pages sized to a single screenful.
    const asCats: CatRef[] = [];
    for (const b of blocks) {
      const prev = asCats[asCats.length - 1];
      if (prev && prev.id === b.categoryId) prev.items.push(...b.items);
      else asCats.push({ id: b.categoryId, name: b.categoryName, accent: b.accent, tier: b.tier, items: [...b.items] });
    }
    const pageCount = Math.max(1, Math.ceil(totalUsed / bin.singlePageCapacity) + 1); // +1 buffer for estimation slop
    const pageContainers: Container[] = Array.from({ length: pageCount }, () => ({
      width: bin.width,
      capacity: bin.singlePageCapacity,
    }));
    const pages = chunkIntoContainers(asCats, pageContainers, m, scale);
    // Drop trailing empty pages.
    while (pages.length > 1 && pages[pages.length - 1].length === 0) pages.pop();
    return pages;
  });

  return screens.map((screen, screenIndex) => ({
    screenId: screen.id,
    width: screen.width,
    height: screen.height,
    columns: binShape
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => b.screenIndex === screenIndex)
      .sort((a, b) => a.b.columnIndex - b.b.columnIndex)
      .map(({ i }) => columnsPages[i]),
  }));
}

export function selectFeatured(
  categories: ActiveCategory[],
  currency: string,
  maxItems: number
): { item: MenuItem; categoryName: string; accent: string }[] {
  const candidates: { item: MenuItem; categoryName: string; accent: string; priority: number }[] = [];
  for (const cat of categories) {
    for (const item of cat.items) {
      if (item.image) candidates.push({ item, categoryName: cat.name, accent: cat.accent, priority: cat.priority });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority || a.item.id.localeCompare(b.item.id));
  return candidates.slice(0, maxItems).map(({ item, categoryName, accent }) => ({ item, categoryName, accent }));
}
