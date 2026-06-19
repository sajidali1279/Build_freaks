# TODO — pick up here next time

Core renderer + admin panel are functional and pass all checks (6 configs ×
3 states, determinism, item integrity). Everything below is polish, not
correctness — the submission works without it, but it'd score better on
**Visual design (20 pts)** and the live judging demo with it.

## UI/UX upgrades (visual design score)

- [ ] Current styling is functional but plain (flat dark theme, no texture/depth).
      Worth a real pass: better typography pairing, subtle gradients/shadows on
      category cards, a more distinctive header/brand treatment.
- [ ] Featured rail cards are basic — bigger imagery, a price badge overlay on
      the photo itself, maybe a subtle ken-burns pan on the image (still
      deterministic — CSS animation seeded by t=0, not random).
- [ ] No loading/transition treatment when the carousel flips pages — a
      crossfade exists but could use a subtler easing curve, currently a hard
      `steps(1, end)` cut.
- [ ] Category accent colors are assigned by LLM-classified theme group —
      worth eyeballing the actual palette against real Indian-restaurant
      branding (currently saffron/turmeric/curry-leaf-green/purple/blue, see
      `GROUP_ACCENT` in `src/build/designSpec.ts`) to make sure groups read as
      visually distinct from across a room, not just different.
- [ ] No empty/edge-case visual treatment if a state leaves a screen very
      sparse (e.g. very early morning with only breakfast combos) — check
      `weekday-morning` on `wall` (4 screens) for how thin it looks.

## Admin panel — more functional buttons (better demo/admin experience)

- [ ] **"Toggle all in category"** — one click to 86 (or restore) an entire
      category instead of checking every item by hand.
- [ ] **Quick presets** — buttons for "Reset all in stock", "Simulate lunch
      rush" (load `weekday-lunch-rush` state file), "Simulate weekend evening",
      etc., so judges/demo doesn't require manual checkbox-hunting.
- [ ] **Time scrubber** — a slider/play button that steps time forward in
      increments (e.g. every 30 min) and auto re-renders, to visually show
      categories appearing/disappearing across availability windows live,
      instead of manually typing times.
- [ ] **Side-by-side state diff** — render two states and show both walls at
      once to visually confirm "reflow" behavior (what judging step 2 asks for).
- [ ] **Copy state as JSON** button — export the current admin panel
      selection (day/time/outOfStock) as a `states/*.json`-shaped file, so a
      good demo moment can be saved as a real fixture.
- [ ] **Verify button feedback** — currently text-only; could highlight which
      screen mismatched directly in the preview pane if a determinism check
      ever fails again.

## Already fixed / verified (don't re-litigate)

- Real Featherless LLM call wired into the build-time design step, with
  deterministic backfill for categories the model misses — see COSTS.md §3.
- Module-global `keyframeCounter` bug that broke determinism in the
  long-lived admin server (fine in fresh CLI processes) — fixed by deriving
  keyframe names from screen+column position instead. Verified via the
  admin panel's own "Verify determinism" button across `solo`, `wall`, `tower`.
