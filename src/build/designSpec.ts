/**
 * BUILD-TIME step. Runs once (or whenever menu.json's category structure
 * changes), never in the per-state-change runtime path. This is the only
 * place an LLM call belongs in this pipeline -- see COSTS.md.
 *
 * The model is asked exactly one judgment question per category: where does
 * it sit in reading order, and what thematic group is it ("mains before
 * desserts" rather than alphabetical). Facts that aren't judgment calls --
 * whether a category has a photo, what hex code a theme group renders as --
 * stay deterministic in code, not in the prompt.
 *
 * If FEATHERLESS_API_KEY is set, this calls Featherless AI's OpenAI-compatible
 * chat completions endpoint once. Without a key, it falls back to
 * `buildDesignSpecStub`, which applies the identical keyword heuristics in
 * code so the pipeline shape and cost model are unaffected either way.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadMenu } from "../menu.js";
import type { CategoryDesign, DesignSpec, MenuCategory } from "../types.js";

const ROOT = join(import.meta.dirname, "..", "..");

const THEME_GROUPS = [
  "combo",
  "biryani-mains",
  "platters",
  "tandoori",
  "curries",
  "tiffin",
  "appetizers",
  "thali-snack",
  "rice",
  "bread",
  "dessert",
  "drink",
  "water",
  "other",
] as const;
type ThemeGroup = (typeof THEME_GROUPS)[number];

const GROUP_ACCENT: Record<ThemeGroup, string> = {
  combo: "#8e44ad",
  "biryani-mains": "#c0392b",
  platters: "#c0392b",
  tandoori: "#d68910",
  curries: "#d68910",
  tiffin: "#1e8449",
  appetizers: "#1e8449",
  "thali-snack": "#8e44ad",
  rice: "#1e8449",
  bread: "#d68910",
  dessert: "#1b6ca8",
  drink: "#1b6ca8",
  water: "#1b6ca8",
  other: "#c0392b",
};

// Thematic priority groups -- the same judgment call we ask the LLM to make
// ("group mains before desserts, sides last"), kept here as a deterministic
// fallback for any category the model's response doesn't cover.
const PRIORITY_GROUPS: { match: RegExp; base: number; group: ThemeGroup }[] = [
  { match: /combo|chai combo|dinner feast/i, base: 0, group: "combo" },
  { match: /weekend special/i, base: 5, group: "other" },
  { match: /biryani|pulav/i, base: 10, group: "biryani-mains" },
  { match: /platter/i, base: 15, group: "platters" },
  { match: /tandoori|kebab/i, base: 20, group: "tandoori" },
  { match: /curr(y|ies)/i, base: 25, group: "curries" },
  { match: /tiffin|dosa/i, base: 30, group: "tiffin" },
  { match: /appetizer|momo|frankie|sandwich|pasta|burger|quick bites|chat/i, base: 40, group: "appetizers" },
  { match: /thali|lunch box|snack box|street mix|festival/i, base: 50, group: "thali-snack" },
  { match: /rice/i, base: 55, group: "rice" },
  { match: /naan|bread/i, base: 60, group: "bread" },
  { match: /dessert|pastry|pastries|falooda/i, base: 70, group: "dessert" },
  { match: /drink|beverage/i, base: 80, group: "drink" },
  { match: /water/i, base: 90, group: "water" },
];

function inferGroupAndPriority(cat: MenuCategory, index: number): { priority: number; group: ThemeGroup } {
  for (const g of PRIORITY_GROUPS) {
    if (g.match.test(cat.name)) return { priority: g.base + index * 0.01, group: g.group };
  }
  return { priority: 65 + index * 0.01, group: "other" }; // unmatched categories settle mid-order
}

function buildDesignSpecStub(categories: MenuCategory[]): DesignSpec {
  const categoryDesigns: CategoryDesign[] = categories.map((cat, i) => {
    const hasImage = cat.items.some((it) => it.image);
    const { priority, group } = inferGroupAndPriority(cat, i);
    return {
      id: cat.id,
      tier: hasImage ? "feature" : "list",
      priority,
      accent: GROUP_ACCENT[group],
    };
  });

  return {
    generatedAt: new Date(0).toISOString(), // fixed: spec content is what matters, not wall-clock
    source: "llm-stub",
    palette: {
      bg: "#1a1410",
      panel: "#241c16",
      text: "#f5ecdf",
      muted: "#b8a890",
      accentDefault: "#c0392b",
    },
    categories: categoryDesigns,
    featuredRules: {
      maxItems: 6,
      requireImage: true,
    },
  };
}

interface LlmCategoryVerdict {
  id: string;
  priority: number;
  group: ThemeGroup;
}

const FEATHERLESS_URL = "https://api.featherless.ai/v1/chat/completions";
const FEATHERLESS_MODEL = process.env.FEATHERLESS_MODEL ?? "Qwen/Qwen2.5-7B-Instruct";

function buildPrompt(categories: MenuCategory[]): string {
  const list = categories.map((c) => ({ id: c.id, name: c.name, itemCount: c.items.length }));
  return `You are designing the reading order for a restaurant digital menu board.
Given this JSON list of menu categories, return a JSON array (and nothing else --
no markdown fences, no commentary) with one object per category id:
  { "id": "<category id>", "priority": <integer, lower = shown earlier>, "group": "<one of: ${THEME_GROUPS.join(", ")}>" }

Order so combos/specials come first, then mains (biryani/platters/tandoori/curries),
then tiffin/appetizers, then sides (rice/bread), then desserts/drinks/water last.
Every id in the input must appear exactly once in the output, with no extra ids.

Categories:
${JSON.stringify(list, null, 2)}`;
}

function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : text).trim();
}

async function callLLM(categories: MenuCategory[]): Promise<LlmCategoryVerdict[]> {
  const apiKey = process.env.FEATHERLESS_API_KEY;
  if (!apiKey) throw new Error("FEATHERLESS_API_KEY not set");

  const res = await fetch(FEATHERLESS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: FEATHERLESS_MODEL,
      messages: [{ role: "user", content: buildPrompt(categories) }],
      temperature: 0,
      max_tokens: 4000,
    }),
  });
  if (!res.ok) throw new Error(`Featherless API error ${res.status}: ${await res.text()}`);

  const data = await res.json();
  const content: string = data.choices?.[0]?.message?.content ?? "";
  const parsed = JSON.parse(extractJson(content));
  if (!Array.isArray(parsed)) throw new Error("Featherless response was not a JSON array");

  const ids = new Set(categories.map((c) => c.id));
  const verdicts: LlmCategoryVerdict[] = parsed.filter(
    (v: unknown): v is LlmCategoryVerdict =>
      !!v &&
      typeof v === "object" &&
      ids.has((v as LlmCategoryVerdict).id) &&
      typeof (v as LlmCategoryVerdict).priority === "number" &&
      THEME_GROUPS.includes((v as LlmCategoryVerdict).group)
  );
  // A small instruct model won't always cover every id in one pass; partial
  // coverage is still useful judgment and gets backfilled deterministically
  // in main(). Only a near-empty response means the call wasn't usable.
  if (verdicts.length < categories.length * 0.3) {
    throw new Error(`Featherless response only covered ${verdicts.length}/${categories.length} categories`);
  }
  if (process.env.DEBUG_LLM && verdicts.length !== categories.length) {
    const got = new Set(verdicts.map((v) => v.id));
    console.error("LLM left uncovered (will backfill deterministically):", categories.map((c) => c.id).filter((id) => !got.has(id)));
  }
  return verdicts;
}

function buildDesignSpecFromLlm(categories: MenuCategory[], verdicts: LlmCategoryVerdict[]): DesignSpec {
  const byId = new Map(verdicts.map((v) => [v.id, v]));
  const categoryDesigns: CategoryDesign[] = categories.map((cat) => {
    const v = byId.get(cat.id)!;
    const hasImage = cat.items.some((it) => it.image);
    return {
      id: cat.id,
      tier: hasImage ? "feature" : "list",
      priority: v.priority,
      accent: GROUP_ACCENT[v.group],
    };
  });

  return {
    generatedAt: new Date(0).toISOString(),
    source: "llm",
    palette: {
      bg: "#1a1410",
      panel: "#241c16",
      text: "#f5ecdf",
      muted: "#b8a890",
      accentDefault: "#c0392b",
    },
    categories: categoryDesigns,
    featuredRules: { maxItems: 6, requireImage: true },
  };
}

async function main() {
  const menu = loadMenu();
  let spec: DesignSpec;
  try {
    const verdicts = await callLLM(menu.categories);
    const covered = new Set(verdicts.map((v) => v.id));
    const backfilled = menu.categories
      .filter((c) => !covered.has(c.id))
      .map((c, i) => {
        const { priority, group } = inferGroupAndPriority(c, i);
        return { id: c.id, priority, group };
      });
    spec = buildDesignSpecFromLlm(menu.categories, [...verdicts, ...backfilled]);
    console.log(
      `design-spec.json written via Featherless (${FEATHERLESS_MODEL}): ${covered.size}/${menu.categories.length} ` +
        `categories classified by the model, ${backfilled.length} backfilled deterministically.`
    );
  } catch (err) {
    console.warn(`LLM design step unavailable (${(err as Error).message}); falling back to deterministic stub.`);
    spec = buildDesignSpecStub(menu.categories);
    console.log(`design-spec.json written via stub: ${spec.categories.length} categories classified.`);
  }
  writeFileSync(join(ROOT, "design-spec.json"), JSON.stringify(spec, null, 2));
}

main();
