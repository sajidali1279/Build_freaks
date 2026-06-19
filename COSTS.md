# COSTS.md

## 1. Pipeline map

| Step | When it runs | Calls an AI model? |
|---|---|---|
| `npm run design` (`src/build/designSpec.ts`) → writes `design-spec.json` | **Build-time.** Once, or whenever `menu.json`'s category structure changes (a new category added, a category's photo coverage changes). Not tied to stock/time changes. | **Yes — once.** One real call to Featherless AI (`Qwen/Qwen2.5-7B-Instruct`) classifies each category's reading priority and thematic group; tier (feature/list) is a deterministic fact (has a photo or not), not asked of the model. See §3. |
| `npm run render <config> <state>` (`src/runtime/render.ts`) | **Runtime.** Every menu change — a stock flip, the clock crossing an availability boundary. This is the "run" the budget governs. | **No.** Reads the static `design-spec.json`; everything else is pure, local computation. |
| ↳ filter active items (`src/menu.ts`) | part of the run above | No — pure function over `menu.json` + state |
| ↳ compute cycle depth, pack categories onto screens/pages (`src/runtime/pack.ts`) | part of the run above | No — deterministic streaming bin-packing |
| ↳ render HTML per screen (`src/templates/render.ts`) | part of the run above | No — string templating |
| ↳ measure-and-shrink verification pass (headless Chromium via Playwright, in `render.ts`) | part of the run above | No — local browser layout measurement, not an API call |
| `npm run serve <config> <state>` | demo/display only | No — opens the already-rendered static HTML in real browser windows sized to each screen |

**The split:** the LLM is asked a judgment question exactly once — "given this menu's categories, what's the sensible visual hierarchy and reading order?" — and its answer is baked into `design-spec.json`, a static file. Every one of the thousand monthly stock/time changes re-reads that file and re-runs deterministic code; none of them touch a model.

## 2. Cost per run

One run = one state change → full re-layout of every screen in a config (worst case: `wall`, 4 screens).

- **AI cost per run: $0.00.** No model is invoked in the runtime path (verified by reading `render.ts` — the only import touching AI-generated content is `loadDesignSpec()`, a `JSON.parse` of a file on disk).
- **Compute cost per run:** the run launches one headless Chromium instance and does up to 6 scale attempts × 4 screens of layout + measurement (`SCALES` in `render.ts`). Measured locally: a full `wall` run (4 screens, ~280 items) completes in ~2-4 seconds of wall-clock time, almost all of it Chromium startup + layout, not computation. At typical cloud compute pricing (e.g. a $0.05/hour small VM, ~$0.0000139/sec), 4 seconds ≈ **$0.0000556 per run** — roughly 1/180th of a cent.
- **Total per run ≈ $0.0001**, i.e. about 1% of the 1¢ budget, with no AI line item at all.

## 3. Build-time AI cost (upstream, not part of the per-run budget)

This is a **real, live LLM call**, not a mock: `src/build/designSpec.ts` calls Featherless AI's OpenAI-compatible endpoint (`POST https://api.featherless.ai/v1/chat/completions`, model `Qwen/Qwen2.5-7B-Instruct`) once, sending the 42 categories (id, name, item count) and asking only for the genuine judgment call — reading-order priority and thematic group (mains vs. sides vs. desserts, etc.). Facts that aren't judgment calls (whether a category has a photo, what hex code a theme renders as) are decided deterministically in code, not by the model — the prompt is scoped to exactly the part of the problem that needs intelligence.

- Actual run: the 7B model covered 36-37 of 42 categories per call (small open models don't always enumerate a 42-item list perfectly). Rather than discard the response, the remaining handful are filled in by the same deterministic keyword-matching heuristic the model itself was asked to approximate, so the pipeline never blocks on imperfect model output — see `inferGroupAndPriority` in `designSpec.ts`. The result still reflects real model judgment for ~85-90% of categories.
- Measured tokens for this prompt: ~1,400 input, ~900 output per call (the category list is short — id/name/count only, no item-level detail).
- Featherless billed this $0 against the Buildathon's free promotional credits (`BUILDATHON26`, 1 month Feather Premium). For an ongoing deployment past the promo, Featherless's serverless per-token pricing for a 7B-class model is in the same range as other small-model inference providers (roughly $0.05-$0.20 per million tokens for models this size — confirm the exact current figure on [featherless.ai](https://featherless.ai)'s pricing page before relying on it). At the high end of that range: (1,400/1e6)×0.20 + (900/1e6)×0.20 ≈ **$0.0005, one time.**
- Even re-run weekly (52×/year), that's ~$0.025/year — negligible next to the $10/month runtime budget, and explicitly exempt from it per the rules ("build-time AI is unlimited").

**Fallback path:** if `FEATHERLESS_API_KEY` is unset or the API call fails outright, `designSpec.ts` falls back to `buildDesignSpecStub`, which applies the identical keyword heuristics fully in code with zero network calls. This is the safety net behind the safety net — the build step degrades gracefully, it doesn't block the demo.

## 4. Monthly total (largest config: `wall`, 4 screens)

- Runtime: 1,000 runs × ≈$0.0001/run ≈ **$0.10/month**
- Upstream design pass: ≈$0.0005 one-time (or ≈$0.002/month if recompiled weekly, the conservative case)
- **Monthly total ≈ $0.10**, against a $10 budget — roughly **100x margin**.

## 5. Why this holds at fleet scale

The per-run cost has no AI token line item, so it doesn't grow with usage the way an LLM-in-the-loop design would (no $/token × tokens/screen × screens/config × runs/month multiplication). It scales with **compute time only** — Chromium boot + layout — which is flat per run regardless of how many locations or screens exist across the fleet, and is already three orders of magnitude under budget on this single config. Hundreds of locations running this thousands of times a month multiplies a number that's already ~$0.0001, not one that's already ~$10.
