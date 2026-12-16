# Dargroth Atlas roadmap

## Now

- **Smooth out the desktop map.** [Measure](../bench/README.md) sustained pans, turns and zooms on all four tiers with hardware acceleration. Target a p95 frame interval of 16.7 ms on a 60 Hz display. Repeat the [tier IV comparison](../bench/README.md#full-tier-iv-with-500-notes) with 500 personal notes on a desktop GPU. Aim to halve p95 paint time and cut p95 frame intervals by a quarter against the latest published map. Check the default route and full tier with a real trackpad, including reversals at each zoom limit. Record the first frame separately. For 3D, measure how long the destination takes to appear after a jump on a slow connection with other rooms still loading. On phones, check touch accuracy and readability in both orientations.

- **Measure 3D on a desktop GPU.** Compare frame times and memory use while crossing the 17–22 m transition in Orbit on each tier. Check that moving the camera through that range keeps the rooms lit without a visible jump.

- **Measure Live during play.** Check the [update callback](../companion/TESTING.md#measure-the-update-callback) on Windows and macOS with loot and creature layers on and off. Target a p95 of at most 1 ms and check recovery after a suspended tab.

## Next

- **Verify item and creature encounters in a run.** Compare the four [unconfirmed names](DATA.md#names-without-an-item-definition) with actual inventory entries. Check the pouches near bodies on tier I (256252, 256254 and 256257), the tap handles and the three initially inactive creature locations on IV. Compare manual and automatic pickup at the four stuck items. Compare the two item sizes listed for the same name on a single tier with the items you find there. Check the tier I barracks across the broken corridor and compare a Bile Matriarch sighting with its marker. Record the tier and ID for any mismatches.

- **Check variable loot in the game.** Compare chest [324474](LOOT.md#scene-lists) before and after opening it with different characters. Record which of its nine candidates appear in each run.
- **Verify [rest, water and hazards](DATA.md#rest-water-and-hazards) in a new run.** Test both doors at bed 273279 on tier II. Check the cave boundaries around beds 404692 (III) and 463824 (IV) before drawing room outlines. Compare the nine taps with the handles found nearby after starting and reloading.
- **Verify the Astral Collider on tier I.** Use a fresh [0.4.0.3 scene export](../tools/README.md#selective-map-and-icon-export) to compare the capsule, three consoles and grate with their models. Check the nine active containers in the same group and the bounds of secret door 274626. The smaller guide export omits models and collision data.
- **Check ground and object heights on all four tiers.** Compare the [scene data](DATA.md#passages-and-geometry) with the game at cave edges, stairs, moving bridges, the tier I camp lift and the angled chests on tier III (275834 and 253529). Check the [five uncertain pickup heights](DATA.md#hidden-geometry-and-pickup-heights) starting on tier I at X 152.56, Z 220.59, where the gap is largest.
- **Test the Great Librarium in both directions.** On tier IV, check both ends of the rope, the effect of the Beacon on nearby curses and the first and return crossings between tiers.
- **Verify Live in real games.** Follow the [session checklist](../companion/TESTING.md#what-to-verify-in-the-game) on Windows and macOS. Compare the public and local maps after changing heroes, loading a save, switching tiers and returning from a suspended tab. Keep personal session data private.

## Before distributing game content

Confirm which assets the rights holders allow on the website, in the repository and in downloadable packages. Only the standalone Live mod belongs in Releases. Keep offline packages private pending clarification. [MIT](../LICENSE) applies only to original code.
