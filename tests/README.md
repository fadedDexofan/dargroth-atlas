# Testing Dargroth Atlas

Run from the repository root after [setting up mise](../CONTRIBUTING.md#website). The browser tests start their own HTTP servers.

```sh
mise run test
uv run --locked python -m playwright install chromium
BROWSER=chromium mise run test:browser
```

Use `uv run --locked python` for individual scripts or activate the project environment with `source .venv/bin/activate` in a POSIX shell.

Run `mise run test:chromium` for both sets of browser checks. To focus on one set, use `mise run test:chromium:guides` for dialogs, search, walkthroughs and the item guide, or `mise run test:chromium:map` for map interaction, rendering and Live. GitHub Actions runs these on separate machines. Run `mise run test:data` to include the item and interaction export tests. Their small fixtures need no game files.

If Chromium Guides fails on a pull request, download `atlas-guides-failure-trace` from that run within two days. It contains the last part of the job log and, for failures in View Switch or Items, a browser trace and timed actions. A trace that reports dropped events may be incomplete.

Vitest imports the same JavaScript the browser loads. In TypeScript tests, import modules with a path such as `#atlas/rooms`. TypeScript resolves it to `src/rooms.ts` and Node loads `web/src/rooms.js`. Rebuild after editing TypeScript, including when using `mise run test:watch`. Test helpers under `#tests/` resolve directly to TypeScript. To run a single file, use `npm test -- tests/wasm.test.ts`. Run `mise run test:coverage` to see V8 coverage by module. The [thresholds](../vitest.config.ts) cover all first-party files in `web/src/`, including modules with no unit tests. Geometry, markers, guides and the Live connection have higher thresholds. Browser journeys and the service worker run separately and do not contribute to this report.

Run `uv run --locked python tests/rest_sites.py` to check bed and door links, taps and hidden rooms. Use `DISTANT_TIERS=1234 DISTANT_CAPTURES=/tmp/atlas-orbit uv run --locked python tests/distant.py` for zoom, exposure and switching between Fly and Orbit in Chromium. The test delays the overview on tier IV and returns a 404 on tier I. Check that both show the floor plan, the loaded overview replaces it on IV and you can return to 2.5D on I. Set `DISTANT_DELAY=1` to check panning while the distant scenery loads. Run `uv run --locked python tests/lamp.py --software` to check lighting transitions with SwiftShader.

The [smoke test](smoke.py) covers the project URL, offline reload, named runs, plan transfer and private backups. When changing storage, check each of these cases.

- Share a plan. The recipient should get the build without private progress or notes.
- Restore a private backup. It should recover progress and notes. A duplicate key must cancel the restore before any write.
- Break one saved build, then open **My builds**. Other builds should still open. Check that saving and deleting are unavailable, that a partial download needs confirmation and that restoring it warns about replacing the full list.
- Disconnect after clearing a trail and marking a step. Keep the mod tab open for a temporary failure, then close it to end the session. Both times, the map should show the backup instructions. In a fresh tab without a hero or stored data it should ask for a connection instead.
- Read a damaged profile. `test_storage_shape` checks 14 kinds of data, including valid JSON with invalid values. The map should use the default and leave the original entry untouched.

For cross-browser checks, install Firefox and WebKit with `python -m playwright install firefox webkit`. Repeat the smoke command with `BROWSER=firefox` and `BROWSER=webkit`. See [Rust tests](../crates/README.md) for the renderer contracts and [benchmarks](../bench/README.md) for frame timings.

For 2.5D changes, compare the [crowded views](../bench/README.md#check-crowded-25d-views) and run `npm test -- tests/layout.test.ts` after building. For 3D pickup positions, run `uv run --python 3.12 tests/world_contacts.py`. It checks the corrected models and reproduces the [five gaps that need an in-game check](../docs/DATA.md#hidden-geometry-and-pickup-heights).

## Choose a browser check

Run each Python script as `python tests/<filename>.py`. Use the table to pick a check and interpret the result.

| Area | Script | What to verify |
| --- | --- | --- |
| First launch | [startup.py](startup.py) | Interrupt a module, WASM or a data file. Retry by touch and keyboard. The map must reopen with the same language, query and fragment. Block the 3D engine and use 2D. Fail the first installation, retry and interrupt an update. Check that a mixed release with all HTTP 200 responses cannot replace the saved version. Stop the service worker and load tier IV. When only the page returns a 503, check that the floor and room workers keep using the saved modules, even after the service worker restarts. Restore files with older timestamps. Check the new version offline after a stale HTTP 304. |
| Mobile layout | [ui_review.py](ui_review.py), [guide_terms.py](guide_terms.py) | Open dialogs, check text at narrow widths, inspect version labels and follow route hints. |
| Collections and items | [bestiary.py](bestiary.py), [item_journey.py](item_journey.py) | Check all 939 placements against the selected creature, verify filters and keyboard return, and hide spoilers. Check that a 320 × 480 screen shows the first location button in full. Search all items in another game language and follow the chest links from a shopping list. |
| Place names | [place_search.py](place_search.py), [places.test.ts](places.test.ts) | Match all 34 map labels and 47 steps in both languages. Check shared names, the selected ring and label on a crowded phone screen, custom step order and spoiler controls. |
| Search | [search_journey.py](search_journey.py) | Find chest 205877 by touch and keyboard. Paste an exact ID, expand to all tiers and clear the query. Check that matching rows survive edits and the count stays correct after a Live refresh. Check its contents across all views and the action above a simulated phone keyboard. Mark entries in Collections, open a note on the map and check where focus returns. |
| Help | [help.py](help.py) | Open help from the map, Guide and both 3D settings panels. Check keyboard focus, the selected topic, header layout and the offline indicator in both languages. |
| Dialogs | [dialog_tabs.py](dialog_tabs.py) | Switch tabs by keyboard and touch. Check focus, selected state and panel IDs. Check all five attribute names at 320, 568, 850 and 1280 px, follow a pinned stat back to its card, unpin it and switch grimoire outcomes. Check that editing a skill preserves its selector and that rejected writes leave the previous values in place. |
| Calculator | [calculator.py](calculator.py) | Compare two builds at 100% Darkness resistance, try a long build name and a failed storage write, then jump from the mobile settings to the result. [Measure input cost](../bench/README.md#calculator). |
| Items | [item_journey.py](item_journey.py) | Check armor names, icons, alignment and card reuse. Choose a grimoire and check the route destination and completion state. Find pouches, loose coins and water taps separately. Open two locations on the same tier with different sizes of the same item. Compare the size on each marker with the size in the guide. Return to a pouch after switching between all three views. Follow a location to the map and return to the same item or saved list, including after a Live update. |
| Map panels | [panel_focus.py](panel_focus.py), [view_switch.py](view_switch.py) | Use Tab in Layers, Route and both camera settings panels. Check that covered controls are skipped and Escape restores focus. |
| Personal markers and saved builds | [personal_notes.py](personal_notes.py) | Pick the nearest of two notes, simulate failed edits and retry a failed deletion. Verify that the second build survives. |
| Runs | [runs_journey.py](runs_journey.py) | Create, rename and switch runs. Check for duplicate names and restore a backup with two matching names. Simulate failed writes and verify that the active run survives. |
| Map updates | [changelog.py](changelog.py) | Check upgrades from the old offline cache, one automatic display per version, access through Guide, shared links, language changes and blocked storage. Check scrolling, close buttons, focus, nested dialogs and backdrop clicks with and without native support. |
| 2D marker positions | [markers_views.py](markers_views.py) | Move route numbers and items under the ruler or the add-marker hint. Verify mouse and touch hits, group membership and the return from PNG export. |
| Moving markers | [relief_pan.py](../bench/relief_pan.py) | Run `python bench/relief_pan.py --docs web --output <new-directory>`. Drag across each tier, reverse, select a point before the next draw and check again after settling. The desktop run also checks reuse of the WebGL terrain. |
| Switching with an item selected | [selected_views.py](selected_views.py) | Run `python tests/selected_views.py web` to follow four containers through 2D, 2.5D, 3D and back in both languages. Add `--pending` to return while 3D is loading or `--shots <directory>` for screenshots. CI runs both loading states in each Chromium job. Use `--input keyboard` to match the guides job or `--input touch` to match the map job. |
| Crowded relief | [relief_targets.py](../bench/relief_targets.py) | Run `python bench/relief_targets.py --output <new-directory>` for the four tiers in English and Russian. Check counts, draw order, tap targets and cycling through every note group. |
| Items | [item_layout.py](item_layout.py) | Check grid columns, long names, actions and keyboard return from the calculator. |
| 3D route numbers | [scene_leaders.py](scene_leaders.py) | Place a simulated Live hero on the first step and check that neither line covers the other symbol. Set `SCENE_SHOTS` to keep the images. |
| Orbit close-ups | [orbit_distance.py](orbit_distance.py) | Check distance and exposure in four scenes with mouse and touch input. Set `ORBIT_CAPTURES` to keep the images. |
| Map readability | [visual_layout.py](visual_layout.py) | Check both languages for captions covered by controls, ruler contrast and room to scroll through items on short screens. |
| Walkthrough | [walkthrough.py](walkthrough.py), [release_view.py](release_view.py) | Open all 47 steps with a desktop keyboard and on a narrow touch screen. Check the instructions and keyboard focus after marking a step. In both languages, **Show on map** centres the intended step within one CSS pixel without changing progress. |
| Route numbers | [route_order.py](route_order.py) | At 390 × 844 on tier I in Russian, connectors must leave numbers intact. At 460 × 320, check steps 9 and 12 against the toolbar. |
| 3D startup | [room_worker.py](room_worker.py), [model benchmark](../bench/models.py) | Delay WASM startup, cancel a queued job and compare container geometry and picking with the main-thread fallback. Stall three room requests and jump away. Check that the destination loads, missing rooms still report an error and returning starts fresh requests. |
| Changing views | [view_switch.py](view_switch.py), [compare_view.py](compare_view.py) | Switch from the plan, an inspected point and a comparison. Check the selected point after returning. |
| Markers | [layers_view.py](layers_view.py), [interaction_view.py](interaction_view.py) | Pick a marker in a cluster, follow a hidden door and return. |
| Containers | [scene_contents.py](scene_contents.py), [release_view.py](release_view.py) | Search for every scene item in all 14 game languages, check quantities, toggle spoilers and repeat a tap during a resize. |
| 3D passages | [interaction_view.py](interaction_view.py) | Find rope 308594 on tier IV. Enter Walk, inspect both ends, walk forward and return to the original landing. The pin stays on the rope in Orbit. |
| 3D floors | [terrain_views.py](terrain_views.py) | Run `uv run --locked python tests/terrain_views.py --output /tmp/atlas-floors` to save the same camera views on all four tiers. Check the surface under the centre of the frame and inspect nearby walls and shafts. Use `--web` to test the latest published build with the same cameras. |
| 3D camera input | [camera_input.py](camera_input.py) | Start with a redraw already queued. Simulate a long pause, a short key press between frames and opening help while moving. Check that Walk stays idle when you press E. |
| 3D | [explorer.py](explorer.py), [navigation_empty.py](navigation_empty.py) | Fly, orbit, walk and move by mini-map. Measure keyboard movement from the first frame in the selected mode so a turn or a change of floor alone cannot pass the test. With an injected empty navigation mesh, Walk stays disabled and the plan remains available. |
| Rendering | [frame_stats.py](frame_stats.py), [relief_gpu.py](relief_gpu.py) | Check FPS in motion, at rest and while rooms load. Exercise graphics fallback. At both 2.5D zoom limits, send eight more wheel events and check for unnecessary redraws. |
| Live containers | [live/sessions.py](live/sessions.py) | Open a live container in 3D and stall the browser for 2.2 seconds. Return to the current container on the plan. Disconnect and check that the old contents disappear. |
| Live recovery | [live/map_recovery.py](live/map_recovery.py) | Reconnect from a stale tab, lose the game server, then recover. Check that help matches the connection state. Confirm that polling waits for consent. Back up a note and trail, open a fresh tab and restore them for the same hero after moving. |
| Live | [live/web_session.py](live/web_session.py) | Pair a web or local map. A separate tab opened from a shared link must have no access to position or inventory. This test simulates the mod. |

For a manual container check, search for `205877` on tier I. Switch to **2.5D**, close the inventory and tap the lid again as the map expands. The picker must use the frame still on screen. A floor height in place of the inventory indicates a missed tap. Expect one grindstone and five bolts in the scene data. Live contents can differ.

For relief filtering, look beneath the stairs near step 14 on tier I. A creature helper at X 168, Z 245.6, Y −11.95 m should be hidden. The lower room near X 88, Z 218 and the tower floor near X 247, Z 198 should remain. Compare the lower plan, tilted relief and 3D mini-map. [Platform tests](platforms.test.ts) also check picking and ground queries.

## Review a map interaction

Start with a player goal, such as finding a chest on an unknown tier. Test the whole trip from the map to the result and back. Try an empty result, an ambiguous query and a single match. Repeat with the keyboard and with touch, in English and Russian.

- At 320 px wide, check the longest visible label and the action beside it. Repeat above the phone keyboard. Make sure the action is fully visible and receives the tap.
- Match the result symbol to its map marker. Read the text without relying on color. Check where focus lands when a list updates or a dialog closes.
- Compare screenshots at the same size. Time input and clearing separately with the [search benchmark](../bench/README.md#map-search).

For more review examples, see [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md) and [Impeccable](https://github.com/pbakaus/impeccable).

## Compare screenshots

Use the same Chromium build, fonts, OS and Playwright version for both sites. Point `--web` at the reference checkout. Both headers need separate map and game versions. Keep the output outside the repository.

```sh
python tests/visual_matrix.py /tmp/atlas-before --web ../atlas-before/web
python tests/visual_matrix.py /tmp/atlas-after --compare /tmp/atlas-before
BROWSER=chromium python tests/ui_review.py > /tmp/atlas-ui.jsonl
```

Expect 48 PNGs and a `matrix.json` per checkout. The matrix opens four tiers in English and Russian in 2D, 2.5D and 3D at 390 × 844 with touch and 1280 × 800 with a mouse. It waits for the detailed floor in 2D and for the visible wall section to match the current cut height in 3D. It then checks for two identical frames. Recapture both builds if the Chromium version or raster settings in `matrix.json` change.

When a screenshot differs between versions, the test also captures the page with the previous version number in the header. It saves that exact frame in `previous-version/` for inspection. The command below uses ImageMagick 7 to write red difference masks and `changes.json` for the original frames. Check `previous-version/changes.json` for differences that remain after replacing the version number.

```sh
python tests/visual_matrix.py /tmp/atlas-after --compare /tmp/atlas-before --diff /tmp/atlas-delta
```

In the JSONL report, verify that the `reliefBtn` sample has root `explorer` and that `relief` and `settings3` have root `relief`. Otherwise the probe may have sampled the plan while the camera loaded. Review `issues`, clipped text in `clips` and Cyrillic strings in the English UI under `ru`. The language selector intentionally shows the native name.

For [README screenshots](../.github/images), use a fresh 1280 × 760 profile. Capture the first tier I objective in 2D, then chest `205877` in 2.5D and 3D. Wait for room loading and repeat in both languages.

Canvas drawings need visual inspection even when DOM bounds pass. On tier III a marker can project over a nearer wall. Verify the room in the game. Check safe areas, text scaling, landscape controls and frame rate on a physical phone. Chromium touch emulation with SwiftShader cannot establish mobile GPU performance.

## Regression tests

Run the current tests against a fresh build. These checks exercise the map, WebAssembly, floor cache and Live request cancellation.

```sh
mise run build
npm test -- tests/history.test.ts tests/wasm.test.ts tests/floor-cache.test.ts tests/live-timeout.test.ts
```

For each new fix, reproduce the failure before changing the implementation. Check that the failure identifies the defect, then repeat the same test on the fix. Keep the regression test in the suite.

The Live timeout test uses a real MessageChannel and substitutes the windows and HTTP listener. It checks cancellation, retry, concurrent requests and disconnection. Verify timing in Unity separately.
