# Dargroth Atlas roadmap

## Atlas and Live 0.26.0

- **Map geometry.** The filter excludes 592 helper polygons from the raw plan across tiers I–IV (158, 124, 182, 128). Of those, 132 were still in the relief and navigation masks (123, 2, 7, 0). Checks cover the strip below the tier I stairs and two real lower floors. [Rebuild the filter](../tools/README.md#hidden-navigation-platforms). Compare the remaining lower rooms against a running game before classifying more surfaces.
- **3D scenery.** Removed 95 attachments belonging to hidden characters across 13 cells. The tier I hall at X 124, Z 197 was checked in Chromium before and after the fix. All remaining batches in the 13 cells match the previous geometry byte for byte. Check real pickups near omitted bodies at X 168.49, Z 209.80 and X 117.05, Z 233.38 in the game. Their scene coordinates are preserved.
- **Web Live.** The lightweight DLL serves a local connection prompt. The map loads scenery from Pages. [Browser checks](../tests/live/web_session.py) cover explicit connection, isolation from an unpaired tab, a tier change, loot and disconnection. The local HTTP server was tested with a simulated hero. Verify the published map with a real character on Windows and macOS, including tab suspension and restarting the game.
- **Documentation.** Both READMEs group the version badges under the logo and list technologies in Development. Six screenshots show the current interface. Recheck the screenshots when controls or map views change.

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
