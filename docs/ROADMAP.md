# Dargroth Atlas roadmap

## Now

- **Smooth out the desktop map.** [Measure](../bench/README.md) sustained pans, turns and zooms on all four tiers with hardware acceleration. Target a p95 frame interval of 16.7 ms on a 60 Hz display. Repeat the [tier IV comparison](../bench/README.md#full-tier-iv-with-500-notes) with 500 personal notes on a desktop GPU. Aim to halve p95 paint time and cut p95 frame intervals by a quarter against the latest published map. Check the default route and full tier with a real trackpad, including reversals at each zoom limit. Record the first frame separately. For 3D, measure how long the destination takes to appear after a jump on a slow connection with other rooms still loading. On phones, check touch accuracy and readability in both orientations.

- **Measure 3D on a desktop GPU.** Compare frame times and memory use while crossing the 17–22 m transition in Orbit on each tier. Check that moving the camera through that range keeps the rooms lit without a visible jump.

- **Measure Live during play.** Check the [update callback](../companion/TESTING.md#measure-the-update-callback) on Windows and macOS with loot and creature layers on and off. Target a p95 of at most 1 ms and check recovery after a suspended tab.

## Next

- **Complete the game data for both guides.** Check the 183 name-only entries against item definitions from the matching game build. Verify the mapping from journal variants to creature placements before adding more specific map links. Keep the [coverage checks](DATA.md#bestiary-and-item-guide) in sync.

- **Check variable loot in the game.** Compare chest [324458](LOOT.md#scene-lists) before and after opening it with different characters. Record which of its nine candidates appear in each run.
- **Verify [rest, water and hazards](DATA.md#rest-water-and-hazards) in a new run.** Test both doors at bed 273263 on tier II. Check the cave boundaries around beds 404681 (III) and 464221 (IV) before drawing room outlines. Compare the nine taps with the handles found nearby after starting and reloading.
- **Check the map against the game.** Compare the reconstructed ground on all four tiers with the original terrain. Use a fresh [0.4.0.2 scene export](../tools/README.md#selective-map-and-icon-export) to verify the tier I Astral Collider, its three consoles and the secret entrance against their models. Check cave edges, moving bridges, the lift shaft at the tier I camp and the two angled chests on tier III (275826 and 253521). Compare lower floors, stairs, hidden doors and the [five uncertain pickup heights](DATA.md#hidden-geometry-and-pickup-heights) in a running game with the [scene data](DATA.md#passages-and-geometry). Start on tier I at X 152.56, Z 220.59, where the gap is largest. On tier IV, verify both ends of the new rope, the effect of the Beacon on nearby curses and the first and return crossings between tiers.
- **Verify Live in real games.** Follow the [session checklist](../companion/TESTING.md#what-to-verify-in-the-game) on Windows and macOS. Compare the public and local maps after changing heroes, loading a save, switching tiers and returning from a suspended tab. Keep personal session data private.

## Before distributing game content

Confirm which assets the rights holders allow on the website, in the repository and in downloadable packages. Only the standalone Live mod belongs in Releases. Keep offline packages private pending clarification. [MIT](../LICENSE) applies only to original code.
