# Dargroth Atlas roadmap

## Now

- **Check indexed access and optional values.** Enable `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` in the [main TypeScript project](../tsconfig.json). Verify array bounds and distinguish absent fields from explicit values in saved plans and Live data. Repeat the [camera and picking checks](../bench/README.md#compare-builds).

- **Smooth out the desktop map.** [Measure](../bench/README.md) sustained pans, turns and zooms on all four tiers with hardware acceleration. Target a p95 frame interval of 16.7 ms on a 60 Hz display. Repeat the [tier IV comparison](../bench/README.md#full-tier-iv-with-500-notes) with 500 personal notes on a desktop GPU. Aim to halve p95 paint time and cut p95 frame intervals by a quarter against the latest published map. Check the default route and full tier with a real trackpad, including reversals at each zoom limit. Record the first frame separately. For 3D, measure how long the destination takes to appear after a jump on a slow connection with other rooms still loading. On phones, check touch accuracy and readability in both orientations.

## Next

- **Check variable loot in the game.** Compare chest [324458](LOOT.md#scene-lists) before and after opening it with different characters. Record which of its nine candidates appear in each run.
- **Check the map against the game.** Compare lower floors, stairs, hidden doors and the [five uncertain pickup heights](DATA.md#hidden-geometry-and-pickup-heights) in a running game with the [scene data](DATA.md#passages-and-geometry). Start on tier I at X 152.56, Z 220.59, where the gap is largest. On tier IV, verify both ends of the new rope, the effect of the Beacon on nearby curses and the first and return crossings between tiers.

## Later

- **Verify Live in real games.** Follow the [session checklist](../companion/TESTING.md#what-to-verify-in-the-game) on Windows and macOS. Compare the public and local maps after changing heroes, loading a save, switching tiers and returning from a suspended tab. Keep personal session data private.

## Before distributing game content

Confirm which assets the rights holders allow on the website, in the repository and in downloadable packages. Keep Live packages private pending clarification. [MIT](../LICENSE) applies only to original code.
