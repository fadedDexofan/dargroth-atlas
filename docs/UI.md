# UI review

## Reproduce the screenshots

Use the same Chromium executable, fonts, OS and Playwright version for both checkouts. Run from the candidate checkout. Point the first command at the reference site's directory. Keep captures outside the repository.

```sh
python tests/visual_matrix.py /tmp/atlas-before --web ../atlas-before/web
python tests/visual_matrix.py /tmp/atlas-after --compare /tmp/atlas-before
BROWSER=chromium python tests/ui_review.py > /tmp/atlas-ui.jsonl
```

The visual matrix covers four tiers in English and Russian. Each tier opens in 2D, switches to the full 2.5D relief, enters 3D near the current objective and returns to the plan. The two viewports are 390 × 844 with touch enabled and 1280 × 800 with a mouse. Each run produces 48 full-window PNGs and a `matrix.json` report.

The test waits for the floor worker's detailed frame, the software relief or the loaded room, then requires two consecutive screenshots to match. It checks the current view label, toolbar positions, overlapping controls, hit targets at their centres, canvas bounds and text overflow. A raw PNG difference triggers a second comparison with the reference version label restored. Both original images and hashes remain available. Any additional difference needs investigation.

For an independent count of changed pixels in an existing pair of capture directories, use ImageMagick 7. The output contains `changes.json` and red difference masks. This pass compares raw PNGs, including any version text.

```sh
python tests/visual_matrix.py /tmp/atlas-after --compare /tmp/atlas-before --diff /tmp/atlas-delta
```

## Findings in 0.24.0

The reference commit `27802f6` shows 0.23 in the desktop logo while its page title reads 0.24.0. The reference capture command writes the full set before reporting this mismatch. The tier I overview at 390 × 844 also shows connector lines crossing the numbers for steps 1 and 3. Inspect `ru-390-1-2D.png` at the centre and lower left of the map. DOM bounds checks cannot catch marks drawn inside a canvas. Run `python tests/route_order.py` to check the pixels beneath each route number after the map finishes drawing.

At 390 × 844 all four initial Russian camera views leave the controls and mini-map above the scene. Long objective names end in an ellipsis. The full text is in the objective button’s accessible name. The first objective on tier III appears over a foreground wall. Its marker does not establish line of sight to the objective. Check how easy it is to identify the right room on a phone.

The separate Chromium review of this commit sampled 22 interface states in two languages at seven sizes, from 320 × 568 to 1920 × 1080. None of the 308 records reported page overflow or clipped controls. The only Cyrillic string the probe found in English was the language switcher's native label.

## Other journeys

| Journey | Check |
| --- | --- |
| Layers, route, runs, sharing, guide, character, collections, search, camera and relief settings | `tests/ui_review.py` |
| Switch modes from the plan, an inspected point or a comparison | `tests/view_switch.py`, `tests/compare_view.py` |
| Pick a marker from a cluster, follow a hidden door and return | `tests/layers_view.py`, `tests/interaction_view.py` |
| Find a container by contents, check quantities, hide spoilers | `tests/scene_contents.py`, `tests/release_view.py` |
| Open a route hint, inspect diary requirements | `tests/guide_terms.py` |
| Walk, fly, orbit, move by mini-map, revisit offline | `tests/explorer.py` |
| Read FPS during motion and at rest, exercise graphics fallback | `tests/frame_stats.py`, `tests/relief_gpu.py` |

The journey list identifies separate checks. A successful screenshot comparison covers only the default poses. It cannot establish that a landmark matches the game, that an input gesture feels natural or that a phone can sustain a given frame rate. In particular, the touch viewport uses Chromium with SwiftShader. Check safe areas, browser chrome, text scaling and landscape controls on a physical device.

## Fixes in 0.25.0

The desktop logo now matches the version in the page title. The map draws connectors and nearby captions before painting route numbers. On the Russian tier I plan at 390 × 844, seven of the fourteen label centres changed after the original paint. The same pixel check now finds zero changes.

`python tests/navigation_empty.py` supplies an empty navigation mesh to the real 3D viewer. Selecting Walk used to pass a missing floor position into the heading calculation. The viewer now disables walking when no triangles are available and can still return to the plan. This is a fault injection test. All four exported tiers contain navigation geometry.

## Rapid taps in 0.25.1

In 2.5D, closing the inventory for chest 205877 can expand the map by 65 CSS pixels. Before the next paint, the browser stretches the previous frame to fill that space. A second tap at the centre could hit the floor and show “Y 0.00 m”. The picker now converts the tap to the displayed frame’s coordinates for both markers and terrain.

Run `python tests/scene_contents.py` to replay the two taps within one frame. The test checks the height change and the five bolts in the chest, then uses real mouse clicks on both the lid and the marker.

## Map and game versions in 0.25.2

At 320 CSS pixels, DejaVu Sans pushed the language button almost two pixels past the right edge in Chromium. Firefox and WebKit also failed the bounds check. The compass now disappears at widths up to 420 pixels. The two labels remain visible. In short landscape windows 460–559 pixels wide, the navigation buttons need the full row, so both versions are in Guide.

Run `python tests/guide_terms.py` with Chromium for both languages and a wider font, then `python tests/smoke.py` with each browser. The first checks the version numbers and header width. The second checks the actual button bounds, height and alignment.

## Filtering the relief in 0.26.0

At a shallow angle on tier I, the strip beneath the stairs near step 14 used to look connected to the descent. The strip at X 168, Z 245.6, Y −11.95 m belongs to a creature helper. The lower room near X 88, Z 218 and the tower floor near X 247, Z 198 have real floors. Use these three landmarks to compare the lower plan, tilted relief and 3D minimap. The [platform tests](../tests/platforms.test.mjs) also check depth picking and ground queries.

The web map offers **Connect to Live** in **Layers**. Only the local page can open a connected map. The version labels refer to the map and the audited game build. A direct link to the connected view without that page cannot read game state.
