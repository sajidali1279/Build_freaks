import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, loadDesignSpec, loadMenu, loadState, computeActiveCategories } from "../menu.js";
import { METRICS } from "./metrics.js";
import { estimateTotalCapacity, estimateTotalHeight, packWall, selectFeatured } from "./pack.js";
import { renderScreenHtml } from "../templates/render.js";
import type { DayState, ScreenLayout } from "../types.js";

const ROOT = join(import.meta.dirname, "..", "..");
const SCALES = [1.0, 0.95, 0.9, 0.85, 0.8, 0.75]; // bounded, deterministic shrink ladder

function dayPartLabel(time: string): string {
  const [h] = time.split(":").map(Number);
  if (h < 11) return "Breakfast";
  if (h < 17) return "Lunch";
  return "Dinner";
}

async function measureOverflow(
  page: import("playwright").Page,
  html: string,
  width: number,
  height: number
): Promise<boolean> {
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: "load" });
  const overflowing = await page.evaluate(() => {
    const nodes = document.querySelectorAll<HTMLElement>(".column:not(.carousel), .page, .featured-rail");
    for (const el of Array.from(nodes)) {
      if (el.scrollHeight > el.clientHeight + 1) return true;
    }
    return false;
  });
  return overflowing;
}

/** Core renderer: takes an explicit state object, not a state file name -- used by both the CLI and the admin panel's ad-hoc toggles. */
export async function renderWallWithState(configName: string, state: DayState, outDirArg?: string) {
  const menu = loadMenu();
  const config = loadConfig(configName);
  const design = loadDesignSpec();
  const m = METRICS[config.orientation as "landscape" | "portrait"];

  const activeCategories = computeActiveCategories(menu, state, design);
  const featured = selectFeatured(activeCategories, menu.currency, design.featuredRules.maxItems);
  const hasFeaturedRail = featured.length > 0;

  const browser = await chromium.launch();
  const page = await browser.newPage();

  let chosenScale = SCALES[0];
  let layouts: ScreenLayout[] | null = null;
  let lastError: unknown = null;

  // Cycle depth is computed once from the menu's real size, not guessed:
  // ceil(total content / total single-screen capacity), with slack and a
  // sane upper bound so no panel cycles forever.
  const avgWidth = (config.screens[0].width - m.padding * 2 - m.columnGap * (m.columns - 1)) / m.columns;
  const totalHeight = estimateTotalHeight(activeCategories, avgWidth, m);
  const totalCapacity = estimateTotalCapacity(config.screens, m, hasFeaturedRail);
  const maxPages = Math.min(10, Math.max(1, Math.ceil((totalHeight / totalCapacity) * 1.05)));
  if (process.env.DEBUG_PACK) {
    console.error(`totalHeight=${totalHeight.toFixed(0)} totalCapacity=${totalCapacity.toFixed(0)} maxPages=${maxPages}`);
  }

  for (const scale of SCALES) {
    try {
      const candidate = packWall(activeCategories, config.screens, m, scale, hasFeaturedRail, maxPages);
      let anyOverflow = false;
      for (const layout of candidate) {
        const html = renderScreenHtml(
          layout,
          design,
          m,
          scale,
          menu.restaurant,
          `${state.day.toUpperCase()} · ${state.time} · ${dayPartLabel(state.time)}`,
          menu.currency,
          layout.screenId === config.screens[0].id ? featured : []
        );
        if (await measureOverflow(page, html, layout.width, layout.height)) {
          anyOverflow = true;
          if (process.env.DEBUG_PACK) {
            console.error(`overflow at scale=${scale} on ${layout.screenId}`);
            mkdirSync(join(ROOT, "out", "_debug"), { recursive: true });
            writeFileSync(join(ROOT, "out", "_debug", `${layout.screenId}-scale${scale}.html`), html);
          }
          break;
        }
      }
      if (!anyOverflow) {
        layouts = candidate;
        chosenScale = scale;
        break;
      }
    } catch (err) {
      lastError = err;
      continue;
    }
  }

  if (!layouts) {
    await browser.close();
    throw new Error(
      `Could not fit "${configName}" / "${state.name}" within the shrink ladder ${SCALES.join(", ")}. ` +
        `Last error: ${lastError instanceof Error ? lastError.message : "overflow at all scales"}`
    );
  }

  const outDir = outDirArg ?? join(ROOT, "out", configName, state.name);
  mkdirSync(outDir, { recursive: true });

  const dayLabel = `${state.day.toUpperCase()} · ${state.time} · ${dayPartLabel(state.time)}`;
  for (const layout of layouts) {
    const html = renderScreenHtml(
      layout,
      design,
      m,
      chosenScale,
      menu.restaurant,
      dayLabel,
      menu.currency,
      layout.screenId === config.screens[0].id ? featured : []
    );
    writeFileSync(join(outDir, `${layout.screenId}.html`), html);
  }

  const placedItemIds = new Set<string>();
  let maxPagesUsed = 1;
  for (const layout of layouts)
    for (const pages of layout.columns) {
      maxPagesUsed = Math.max(maxPagesUsed, pages.length);
      for (const blockList of pages) for (const b of blockList) for (const it of b.items) placedItemIds.add(it.id);
    }
  const totalActiveItems = activeCategories.reduce((n, c) => n + c.items.length, 0);

  const manifest = {
    config: configName,
    state: state.name,
    scale: chosenScale,
    maxPagesPlanned: maxPages,
    maxPagesUsed,
    screens: layouts.map((l) => l.screenId),
    activeCategories: activeCategories.length,
    totalActiveItems,
    placedItems: placedItemIds.size,
    integrityOk: placedItemIds.size === totalActiveItems,
    featuredItems: featured.map((f) => f.item.id),
  };
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));

  await browser.close();
  return manifest;
}

/** CLI/file-based entry point: loads a named state from states/<name>.json. */
export async function renderWall(configName: string, stateName: string, outDirArg?: string) {
  const state = loadState(stateName);
  return renderWallWithState(configName, state, outDirArg);
}

async function main() {
  const [configName, stateName, outDir] = process.argv.slice(2);
  if (!configName || !stateName) {
    console.error("Usage: tsx src/runtime/render.ts <config> <state> [outDir]");
    process.exit(1);
  }
  const manifest = await renderWall(configName, stateName, outDir);
  console.log(JSON.stringify(manifest, null, 2));
}

if (process.argv[1] && process.argv[1].endsWith("render.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
