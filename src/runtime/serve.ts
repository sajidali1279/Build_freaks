/**
 * Demo launcher: renders a config+state, then opens one real browser window
 * per screen, each sized to exactly that screen's resolution -- this is the
 * "final output opens in a browser" requirement, satisfied literally.
 * Pages are local files (HTML is self-contained, only photos are remote
 * https URLs), so no server is needed.
 */
import { chromium } from "playwright";
import { join } from "node:path";
import { loadConfig } from "../menu.js";
import { renderWall } from "./render.js";

const ROOT = join(import.meta.dirname, "..", "..");

async function main() {
  const [configName, stateName] = process.argv.slice(2);
  if (!configName || !stateName) {
    console.error("Usage: tsx src/runtime/serve.ts <config> <state>");
    process.exit(1);
  }

  await renderWall(configName, stateName);
  const config = loadConfig(configName);
  const outDir = join(ROOT, "out", configName, stateName);

  let xOffset = 0;
  for (const screen of config.screens) {
    const browser = await chromium.launch({
      headless: false,
      args: [`--window-position=${xOffset},0`, `--window-size=${screen.width},${screen.height}`],
    });
    const context = await browser.newContext({ viewport: null });
    const page = await context.newPage();
    await page.goto(`file://${join(outDir, `${screen.id}.html`)}`);
    xOffset += 60; // cascade windows so they don't fully overlap on a single monitor
  }

  console.log(`Opened ${config.screens.length} screen(s) for "${configName}" / "${stateName}". Ctrl+C to close.`);
  await new Promise(() => {});
}

main();
