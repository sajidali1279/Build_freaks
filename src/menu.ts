import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ActiveCategory, DayState, DesignSpec, Menu } from "./types.js";

const ROOT = join(import.meta.dirname, "..");

export function loadMenu(): Menu {
  return JSON.parse(readFileSync(join(ROOT, "menu.json"), "utf-8"));
}

export function loadConfig(name: string) {
  return JSON.parse(readFileSync(join(ROOT, "configs", `${name}.json`), "utf-8"));
}

export function loadState(name: string): DayState {
  return JSON.parse(readFileSync(join(ROOT, "states", `${name}.json`), "utf-8"));
}

export function loadDesignSpec(): DesignSpec {
  return JSON.parse(readFileSync(join(ROOT, "design-spec.json"), "utf-8"));
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function categoryIsAvailable(
  availability: { from?: string; to?: string; days?: string[] } | undefined,
  day: string,
  time: string
): boolean {
  if (!availability) return true;
  if (availability.days && !availability.days.includes(day)) return false;
  if (availability.from && availability.to) {
    const t = toMinutes(time);
    const from = toMinutes(availability.from);
    const to = toMinutes(availability.to);
    if (t < from || t >= to) return false;
  }
  return true;
}

/**
 * Pure function: same menu + state => same active category list, same order.
 * Out-of-stock items and out-of-window categories are dropped (not flagged).
 */
export function computeActiveCategories(
  menu: Menu,
  state: DayState,
  design: DesignSpec
): ActiveCategory[] {
  const outOfStock = new Set(state.outOfStock);
  const designById = new Map(design.categories.map((c) => [c.id, c]));

  const active: ActiveCategory[] = [];
  for (const cat of menu.categories) {
    if (!categoryIsAvailable(cat.availability, state.day, state.time)) continue;
    const items = cat.items.filter((i) => !outOfStock.has(i.id));
    if (items.length === 0) continue;
    const d = designById.get(cat.id);
    active.push({
      id: cat.id,
      name: cat.name,
      tier: d?.tier ?? "list",
      priority: d?.priority ?? 999,
      accent: d?.accent ?? design.palette.accentDefault,
      items,
    });
  }

  // Deterministic order: design priority first, tie-broken by category id (stable).
  active.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  return active;
}
