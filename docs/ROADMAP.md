# Dargroth Atlas roadmap

## Atlas and Live 0.26.1 · Spark in the Dark 0.4.0.2

- **Connect to Live.** The same DLL opens the [public map](https://fadeddexofan.github.io/dargroth-atlas/), a trusted local site or the optional offline map. Start with [Layers → Connect to Live](../companion/INSTALL.md#connect-a-map). A failed request now releases its slot. The [browser test](../tests/live/web_session.py) checks pairing, tab isolation, loot and disconnects. The [server tests](../tests/live/AssetChecks.cs) cover missing, corrupt and incompatible local maps.
- **3D placement.** Removing hidden bodies left some equipment in midair. Of 222 candidates near those bodies, 180 needed a downward shift. The [contact builder](../tools/build_contacts.py) records 366 vertex ranges in 103 tiles. The [decoder check](../tests/verify-world.mjs) read all 714 tiles on four tiers and verified that horizontal positions stayed fixed. [Two tier I examples](../tests/world.test.mjs) also check the resulting height and the picking index. The correction affects the static model. The game still supplies Live coordinates.
- **Route and containers.** Step numbers now avoid the actual toolbar bounds in short windows. The [walkthrough check](../tests/release_view.py) covers all 47 destinations in both languages. The [exporter](../tools/build_prefills.py) keeps identifiable items even if another slot has no name. The existing [scene lists](LOOT.md) still have 59 unidentified slots. Resolving them requires the referenced game assets.
- **Documentation and checks.** Both READMEs put the language links above the logo and all badges together below it. The [documentation tests](../tests/readme.test.mjs) check links and versions. [Strict TypeScript](WEB.md#type-coverage) covers 37 of 60 application modules and the service worker. [Rust checks](RUST.md) compare the mutation inventory before running in a temporary workspace.

### What still needs evidence

The repository had no GitHub issues on 14 December 2026. The list below also draws on [regression history](REGRESSIONS.md), [performance runs](PERFORMANCE.md), [UI checks](UI.md) and [Live tests](LIVE-CHECKS.md). It covers known gaps in those sources.

- Pair the published site with the running game on Windows and macOS. The HTTP checks used the compiled DLL with simulated characters and an intercepted Pages address. Verify tab suspension, a restart and a real tier transition.
- Compare the corrected pickups, lower rooms and tier IV changes below against a running game. A supporting surface in the exported mesh cannot show how physics settles an item in a particular save.
- Finish checking the remaining 23 browser modules and the cycle between the map, route and profile modules. [List the outstanding files](WEB.md#type-coverage) before changing their ownership.
- Confirm redistribution terms with the rights holders. Keep mod packages private. The [code license](../LICENSE) grants no rights to the game's data or artwork.

## Atlas and Live 0.26.0

- **Map geometry.** The filter excludes 592 helper polygons from the raw plan across tiers I–IV (158, 124, 182, 128). Of those, 132 were still in the relief and navigation masks (123, 2, 7, 0). Checks cover the strip below the tier I stairs and two real lower floors. [Rebuild the filter](../tools/README.md#hidden-navigation-platforms). Compare the remaining lower rooms against a running game before classifying more surfaces.
- **3D scenery.** Removed 95 attachments belonging to hidden characters across 13 cells. The tier I hall at X 124, Z 197 was checked in Chromium before and after the fix. All remaining batches in the 13 cells match the previous geometry byte for byte. The two tier I examples at X 168.49, Z 209.80 and X 117.05, Z 233.38 now have placement checks in 0.26.1.
- **Web Live.** The lightweight DLL serves a local connection prompt. The map loads scenery from Pages. [Browser checks](../tests/live/web_session.py) cover explicit connection, isolation from an unpaired tab, a tier change, loot and disconnection. The local HTTP server was tested with a simulated hero. Verify the published map with a real character on Windows and macOS, including tab suspension and restarting the game.
- **Documentation.** The 0.26.0 READMEs grouped version badges under the logo and listed technologies in Development. Six screenshots show the current interface. Recheck the screenshots when controls or map views change.

## Atlas and Live 0.25.2

- **Verified locally.** Both versions appear in the map header and Guide. Chromium loaded the updated cache offline. The Live build embeds the same 243 site files. The private package passed all 1,173 checksum checks. Hero movement and disconnects were simulated.
- **Checked in the repository.** The six English and Russian examples show the updated map, relief and 3D views. [Badge checks](../tools/readme-badges.mjs) compare versions against the site, package, toolchain and Live project. The [UI notes](UI.md) describe the small-screen regression.
- **Open rights question.** Confirm what the rights holders allow for screenshots, the public repository, Pages and any Live distribution. Ask specifically about icons, translated text, meshes and textures. Keep the Live archive private. [MIT](../LICENSE) covers the original code only. See [notices](../web/NOTICE.txt).

## Hotfix 0.4.0.2

Compared the four scene indices against the previous export. The new Mono assembly has SHA-256 `892a12894170c4633feca30b5170cb377995e459990ac6c0f5ca525f89b19159`. All 38,306 navigation polygons matched. Container references matched, so the existing item lists were retained. Item names, detailed meshes and textures still need comparison with a fresh asset export.

- Check both ends of the new tier IV rope in a fresh run and an older save.
- Compare nearby curses before and after lighting the Beacon.
- Test a first crossing and a return trip through a grate. The game places creatures at runtime on the first trip. The static spawn layer cannot predict their positions.

## Devices and rendering

- Measure the same path in Safari on a physical iPhone and desktop browsers. Record model, OS, view, tier, camera position and renderer. Compare stationary readings with a continuous pan or turn. Keep the 60 FPS target open until measurements support it.
- Compare the same chest and stairs in 2D, 2.5D and 3D with identical layer settings. Check selected markers, camera controls and cut heights in both phone orientations.

## Scene and route coverage

Run `python tests/data_coverage.py` with Node.js 22 to check these counts against the published catalog, model packs and route logic. To compare the map with the four matching private scene indices and typed lists, run `python tests/data_coverage.py --exports /path/to/export`. See [how to export the lists](../tools/README.md#scene-items).

| Record | I | II | III | IV | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pickup positions | 203 | 165 | 218 | 165 | 751 |
| Mapped boxes with model IDs | 139 | 217 | 178 | 211 | 745 |
| Active boxes without a placement flag | 120 | 188 | 175 | 189 | 672 |
| Mounted compartments in that group | 10 | 0 | 4 | 0 | 14 |
| Nonempty scene lists | 30 | 28 | 18 | 0 | 76 |
| Fully identified lists | 24 | 20 | 12 | 0 | 56 |
| Hidden doors | 10 | 8 | 7 | 14 | 39 |
| Doors with a reciprocal link | 6 | 0 | 2 | 2 | 10 |
| Spawn points | 10 | 12 | 12 | 14 | 48 |
| Creature placements | 190 | 249 | 232 | 268 | 939 |
| Call zones | 63 | 68 | 55 | 45 | 231 |
| Route steps | 14 | 9 | 8 | 16 | 47 |
| Steps with a Live signal | 6 | 4 | 3 | 2 | 15 |

The four indices contain 3,263 `Container` components and 755 box actions. The ten extra box actions, one extra hidden door and seven extra call zones on tier I belong to the start menu. The 3D packs include game models for all 745 mapped boxes. The default view selects 672 of them before spoiler filters. The fallback geometry supplies bodies or panels for 658 and keeps existing housings for the 14 mounted compartments. A cabinet can contain several points.

The private check compares 4,913 catalog rows with their scene components, active state and coordinates. It also checks 334 light positions and 47 route locations. At eight tier II and III points, one coordinate differs by more than 5.01 mm from the transformed scene origin. The largest difference is 5.061 mm. All differences are at most 5 mm after rounding both positions to millimetres. These checks cover transform origins. A player's interaction target can be elsewhere on the same object.

## Map checks in the game

- Compare the same rooms across runs. The 751 pickup positions passed the placement filters in [build_interiors.py](../tools/build_interiors.py). Their persistence is unverified.
- Check cabinet compartments, shelves and chests for heights, clearances and camera angles. A missing list gives no evidence that a box is empty. Tier IV has no authored list in this export.
- Compare overlapping stairways, door links and keys with the game. Five pairs of hidden doors have reciprocal references. The planner cannot determine whether a passage is open.
- Check call zones and possible creature positions across runs, including the effect of a blocked path. A creature placement does not establish a live spawn or hostility.

## Live

Test the latest build on macOS and Windows with MelonLoader 0.7.3, both with and without Cartography.

- Compare unopened containers, a loose pickup and the loaded scene after restoring a save. Record missing items separately from empty containers. See [loot verification](LOOT.md) and [update timing](../companion/TIMING.md).
- Compare positions at a landmark, switch tiers, return to the menu and load a different character. Check that trails and goals stay separate.
- Compare the trait queue before and after rest, then reload the save.
- Verify the 15 automatic route steps in a real session. Twelve use HeroEvent names and three use signals from memory groups or the bell ringer’s note. Check notes, book returns and reward collection separately.
- Compare the calculator with equipped armor and temporary effects.

When [reporting a problem](https://github.com/fadedDexofan/dargroth-atlas/issues), include the game and Atlas versions, tier, landmark and steps to reproduce it. For interface issues, add the browser and a screenshot with private information removed.
