# Running the Menu Wall renderer

## Setup (once)

```
npm install
npx playwright install chromium
$env:FEATHERLESS_API_KEY="..."   # optional: enables the real LLM call in the design step
npm run design        # build-time AI step -> writes design-spec.json
```

Without `FEATHERLESS_API_KEY` set, `npm run design` falls back to an equivalent
deterministic stub automatically (see COSTS.md §3) — the rest of the pipeline
is unaffected either way.

## Render a wall

```
npm run render <config> <state> [outDir]
# e.g.
npm run render wall weekday-lunch-rush
```

Writes one HTML file per screen plus `manifest.json` (item-integrity check,
scale used, pages-per-column used) to `out/<config>/<state>/`.

Configs: `solo` `duo` `wall` `tower` `twins` `totem` (in `configs/`)
States: `weekday-morning` `weekday-lunch-rush` `weekend-evening` (in `states/`)

## Demo it live (judges' walkthrough)

```
npm run serve <config> <state>
```

Opens one real browser window per screen, each sized to exactly that
screen's resolution (file:// URLs — the rendered HTML is self-contained
except for the remote photo URLs). Re-run with a different state and a
fresh `serve` call to show the wall reflow; re-run the same config+state
twice and diff `out/.../*.html` to confirm the determinism guarantee.

## How it works (short version — see COSTS.md for the economics)

1. **Filter** — `src/menu.ts` drops out-of-stock items and out-of-window
   categories for the given state. Pure function, no AI.
2. **Pack** — `src/runtime/pack.ts` streams categories across screen columns
   in priority order, splitting a category across columns/screens only when
   it doesn't fit ("continued"). If the whole menu doesn't fit one screenful
   at any column, it computes a deterministic cycle depth and paginates that
   column into a CSS-only carousel (same input ⇒ same sequence from t=0).
3. **Render** — `src/templates/render.ts` emits self-contained HTML/CSS per
   screen.
4. **Verify** — `src/runtime/render.ts` opens each screen in headless
   Chromium, measures real layout, and walks a small font-scale shrink
   ladder if anything overflows — a deterministic backstop, not a guess.
5. **Design (build-time only)** — `src/build/designSpec.ts` is the one place
   an LLM call belongs: once, to classify category tiers/order/accents into
   `design-spec.json`. The runtime path never calls it again.
