# Measuring Atlas performance

Start with the view that feels slow. Check the frame interval first. This includes time the browser spends waiting between draws. A short JavaScript callback can still leave you waiting for the GPU.

The desktop target is a frame interval of 16.7 ms or less at p95 on a 60 Hz display. Report misses by tier. The [0.25.0 results](#0250-results) include slow frames on every tier under software rendering. A physical phone is still needed to measure Safari, touch latency and battery use.

## Run a benchmark

Use the repository root, Python 3.12, Playwright 1.62.0 and Node 22.24.0 to match the audit. Record your CPU, GPU, screen refresh rate, OS and browser. Keep the window in the foreground, close other heavy jobs and use the same power mode for both builds. Check the renderer in the 3D JSON. Compare SwiftShader runs separately from hardware runs.

```sh
python3 -m pip install playwright==1.62.0
python3 -m playwright install chromium
```

Choose a row for a quick check. The Node commands measure CPU work in isolation.

| View | Browser | CPU |
| --- | --- | --- |
| 2D | `python3 bench/run.py 2d --headed --output bench-results/2d` | `node bench/layout.mjs` |
| 2.5D | `python3 bench/relief.py --docs web --output bench-results/relief` | `node bench/raster.mjs` |
| 3D | `python3 bench/run.py 3d --headed --output bench-results/3d` | `node bench/scene.mjs web` |

Use one copy of the probes for both builds. Pass a checkout containing `web/` to `run.py --root` or the site directory itself to `relief.py --docs`. Choose a fresh output directory for each run. The browser probes block service workers to avoid stale code. The smoke suite checks offline reloads separately. Reserve `run.py --trace` for a separate diagnostic run.

### What each probe measures

`bench/run.py` defaults to 1920 × 1080, four tiers, one discarded warm-up and five runs of 120 animation ticks. The reports include individual observations and nearest-rank p50, p95 and p99 in milliseconds. Add `--extra-layers` to include interactions and potential encounters.

- **2D** enables the original 16 groups, furnishings and automatic loot. The probe finds the busiest 60 × 48 m neighbourhood on each tier, zooms from 4 to 20 pixels per metre and pans. Check that the centres, inputs and group counts match across builds. The layout estimate subtracts marker selection and painting from the marker stage. Paint measures synchronous work, including browser stalls.
- **2.5D** opens each tier at the route goal. The default sequence uses 16 turns, 16 pans and 16 wheel events. Compare the settled screenshots and target counts before interpreting paint times and frame intervals. See the [matrix workload](#relief-and-marker-placement-in-0192) for runs with notes.
- **3D** opens the same tier twice, moves and turns at speed, then changes camera modes. Cold and warm refer to those two openings in a fresh context. The probe counts WebGL calls, submitted triangles, uploads and skipped ticks. It records GPU timings when the driver supports queries. Frame time covers the explorer callback and excludes deferred GPU work. Movement uses elapsed time, so paths can diverge when a browser stalls.

Use `python3 tests/lamp.py` to compare identical poses. The test reads WebGL pixels at X 109.365, Z 243.603, Y 9.328 after four abrupt turns. It compares a moving frame with a settled frame at the same pose and checks that disabling the lamp changes the image. It also checks rapid cut changes and times ten visibility rays. This bypasses input scheduling and cannot establish motion-to-photon latency. Run `python3 tests/motion.py` to check drawing resolution during movement.

### Live

The single [Live DLL](../companion/INSTALL.md) embeds the connection page and its dependencies. By default the map comes from GitHub Pages or a local site you choose. Exercise pairing with `python3 tests/live/web_session.py` and check how often 3D redraws during position updates with `python3 bench/live_view.py --check`. Both use simulated game data.

For `python3 bench/run.py 2d --live --tiers 1 --headed`, install the optional offline package with `Map/` and `World/` and load a hero on tier I. The command expects a map at `http://127.0.0.1:19747/`. With the DLL alone that address opens the connection page. The probe enables both loot filters, skips screenshots and disallows traces. Stage timings are unavailable because the probe cannot instrument the files served by the mod. Keep the results private. See [Unity timing](../companion/TIMING.md) for measuring the mod itself.

## Compare builds

### Geometry and software relief

[Renderer audit](../.github/workflows/audit.yml) compares the renderers from 0.23.0, 0.24.0 and the current commit on one Linux runner. Each checkout uses the same catalog. The job alternates the order for five rounds. Each scene timing lists p50, p95 and p99 in milliseconds. The upper percentiles of a five-sample index build are both the maximum. Each raster row also includes total user CPU time. The test requires identical scene and raster hashes across all runs.

Use a checkout with the historical commits available. The commands below extract just the older renderer sources and point both at the current catalog. They leave the working tree untouched.

```sh
scratch=$(mktemp -d)
mkdir -p "$scratch/v23" "$scratch/v24"
git archive b4b4a8d docs/src | tar -x -C "$scratch/v23"
git archive 27802f6 web/src | tar -x -C "$scratch/v24"
ln -s docs "$scratch/v23/web"
ln -s "$PWD/web/data" "$scratch/v23/docs/data"
ln -s "$PWD/web/data" "$scratch/v24/web/data"
python3 bench/compare.py "$scratch/v23" "$scratch/v24" . --output "$scratch/geometry.jsonl"
```

### Browser interaction

Use a complete site for each build, including its own data. This example compares tier I against 0.24.0. The temporary copy contains all web assets and needs substantially more disk space than the geometry check.

```sh
scratch=$(mktemp -d)
git archive 27802f6 web | tar -x -C "$scratch"
python3 bench/journey.py "$scratch/web" web --tiers 1 > "$scratch/frames.jsonl"
python3 bench/summarize.py "$scratch/frames.jsonl"
```

The browser job repeats the last two commands for every tier. It uses Chromium at 390 × 844, software Canvas and SwiftShader, with all marker groups requested. Each pair starts with a new context. The two load times include page navigation and waiting for the route buttons. The second is a reload with the HTTP cache available. Service workers are blocked to keep each renderer on its own revision.

The test sends 26 wheel events per view, discards two warmups and checks that the camera changes. It measures intervals between synchronous draw callbacks and the delay from synthetic input to the end of the draw callback. The 3D counter excludes skipped draws. Neither timing measures display presentation. Entry includes the Playwright click and the wait for a visible canvas or the ready state. The report gives median percentiles across five runs and totals over 16.67 and 33.33 ms. Heap is the largest sampled JS heap across those runs. It excludes textures, GPU memory and native browser allocations.

## 0.26.1 checks

For a short comparison with 0.26.0, use the two complete sites from the browser procedure above. Replace the archive revision with `f97f2aa` and run the following command.

```sh
python3 bench/journey.py "$scratch/web" web --tiers 1234 --pairs 1 --frames 16
```

This samples 16 intervals per view on each tier. Both p95 and p99 equal the slowest sample. On a shared software renderer the result is sensitive to other browser jobs. Use the full five-pair run on the target device before drawing conclusions about a change in speed.

The 14 December check used Chromium with software rendering. Each cell gives the p95 interval for 0.26.0 → 0.26.1 in milliseconds. Other browser jobs shared the CPU and finished at different times. The comparison shows missed deadlines in every view. It cannot isolate the cost of a code change.

| Tier | 2D | 2.5D (WASM) | 3D (SwiftShader) |
| --- | ---: | ---: | ---: |
| I | 176 → 395 | 354 → 126 | 3434 → 2226 |
| II | 299 → 60 | 461 → 113 | 3760 → 1188 |
| III | 558 → 102 | 1175 → 79 | 4026 → 2555 |
| IV | 111 → 111 | 310 → 231 | 2726 → 2634 |

In both runs of `python3 bench/live_view.py --check`, the 12 overlay updates caused zero additional 3D draws while the camera was stationary. Changing the lamp still triggered a redraw. This check covers when the scene renders. It cannot establish the frame rate during motion.

## 0.25.0 results

[Renderer audit on e4f551f](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49224720229) ran all three geometry benchmarks on the same runner, with five rounds per version. The scene digest and the four hashes of software pixels and picks matched in every round. Times below use medians of run medians in milliseconds.

| Operation | 0.23.0 | 0.24.0 | 0.25.0 |
| --- | ---: | ---: | ---: |
| Index, tiers I–IV | 118.080 / 48.928 / 155.579 / 140.907 | 92.549 / 38.564 / 120.915 / 110.861 | 92.524 / 38.573 / 120.829 / 110.869 |
| 32 views, tiers I–IV | 0.627 / 0.170 / 0.626 / 0.560 | 0.599 / 0.166 / 0.590 / 0.537 | 0.604 / 0.166 / 0.593 / 0.533 |
| 256 rays, tiers I–IV | 5.600 / 5.033 / 6.261 / 9.478 | 5.798 / 5.115 / 6.433 / 9.638 | 5.657 / 4.944 / 6.100 / 9.377 |
| Software raster p50 / p95 / p99 | 7.443 / 12.840 / 15.044 | 7.618 / 12.881 / 15.070 | 7.185 / 11.878 / 14.158 |

The software renderer uses WASM nearest rounding for distance to the nearest stone joint. Both tie choices are exactly half a block away. The ray picker rejects by floor footprint before the clipped vertical span. The median ray batch improved on all four tiers against 0.24.0. The tier I median was still 0.057 ms slower than 0.23.0. Tier IV ray p99 increased from 10.675 to 13.347 ms compared with 0.24.0. With only 21 timed batches per run, p99 is the maximum.

### Browser results

The four journey jobs alternated 0.24.0 and 0.25.0 on the same runner within each tier. Each version has 120 samples per row. Times are p50 / p95 / p99 in milliseconds. The last column counts 0.25.0 samples above 16.67 and 33.33 ms.

| Tier | View | 0.24.0 interval | 0.25.0 interval | 0.25.0 input | Over budget |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | 2D | 16 / 21.7 / 75.7 | 16 / 21.4 / 78.4 | 15.9 / 21.4 / 78.3 | 55 / 5 |
| 1 | 2.5D | 27 / 42.2 / 54 | 28.2 / 44.1 / 48.3 | 28.1 / 43.9 / 48.3 | 115 / 33 |
| 1 | 3D | 21 / 866.2 / 1411.7 | 25.1 / 958.2 / 1140.1 | 25 / 958.1 / 1139.6 | 88 / 40 |
| 2 | 2D | 16.3 / 20.6 / 77.7 | 16.2 / 22.3 / 80.4 | 16.2 / 22.2 / 80.3 | 52 / 5 |
| 2 | 2.5D | 35.2 / 46.5 / 48.6 | 36.4 / 48.1 / 49 | 36.3 / 47.9 / 48.9 | 120 / 75 |
| 2 | 3D | 24.8 / 706.7 / 714.3 | 19.1 / 523.6 / 711.1 | 19 / 523.6 / 711 | 82 / 38 |
| 3 | 2D | 16 / 20.7 / 59.2 | 15.2 / 63.7 / 93.5 | 15.2 / 63.6 / 93.5 | 51 / 9 |
| 3 | 2.5D | 26 / 34.2 / 37.3 | 25.4 / 37.9 / 41.1 | 25.3 / 37.8 / 41 | 120 / 17 |
| 3 | 3D | 18.3 / 629.6 / 826.6 | 18.8 / 840.4 / 884.7 | 18.8 / 840.3 / 884.5 | 84 / 45 |
| 4 | 2D | 16.1 / 19.7 / 76.5 | 16.2 / 19.8 / 79 | 16.1 / 19.8 / 79 | 48 / 5 |
| 4 | 2.5D | 37.2 / 54.9 / 59.3 | 36.7 / 53.2 / 62.5 | 36.7 / 53.1 / 62.4 | 120 / 80 |
| 4 | 3D | 64.2 / 1626.9 / 2151.3 | 42.1 / 1536 / 1605.2 | 42.1 / 1535.9 / 1605.1 | 107 / 71 |

The 0.25.0 first load took 273–329 ms per tier and the reload 175–213 ms. Median 3D entry took 3.21–4.44 seconds. The highest sampled JS heap across tiers went from 46.09 to 43.08 MiB in 2D, 76.32 to 76.19 MiB in software relief, and 394.96 to 391.25 MiB in 3D. The 30% memory reduction and 2× CPU targets remain open. These samples cannot establish 60 FPS on a phone.

The camera jobs also measured pans and mode changes with five 24-frame runs per tier, all extra layers enabled. These jobs ran on separate runners, so compare the paired journey jobs for changes across versions. The 0.25.0 camera paths had median intervals of 16.6–16.7 ms in 2D and 47.6–76.3 ms in 3D under SwiftShader.

## Reading the historical runs

The sections below describe the tested releases, including features that later changed. Through 0.23.0, the website lived in `docs/`. It moved to `web/` in 0.24.0. Run historical commands from the **newer checkout in each comparison**, using that checkout’s probes against both sites. For earlier Live builds, the DLL also contained the map. Use the [current Live setup](#live) for new measurements.

## Measurements for 0.16.0

The baseline is 0.15.1 at `a477f65`. Run the following commands from 0.16.0 (`605e787`).

```sh
git worktree add --detach ../atlas-before a477f65
node bench/layout.mjs ../atlas-before
python3 bench/run.py 2d --headed --root ../atlas-before --output bench-results/before
python3 bench/run.py 2d --headed --output bench-results/after
python3 bench/run.py 3d --headed --root ../atlas-before --output bench-results/before
python3 bench/run.py 3d --headed --output bench-results/after
python3 tests/lamp.py --root ../atlas-before
python3 tests/lamp.py
```

The lab had no physical GPU. Chromium 158.0.8127.0 used SwiftShader. The short browser runs below overlapped with other jobs on a shared CPU. They show where to investigate and do not establish desktop FPS. Keep both sets of results if a probe changes.

**Placement.** On the same 16 views (four tiers × four scales), all group memberships and positions matched. The Node harness alternates the old linear search and the Rust/WASM implementation. It discards five pairs per view and measures 25, including data transfer. Across 400 pairs the median changed from 5.31 to 0.106 ms and p95 from 19.63 to 0.527 ms. An independent run measured 25.81 and 0.602 ms at p95. The separate phone tests cover cases where the old layout dropped a marker at the edge of a dense cluster.

**Browser.** Reproduce the short runs by adding `--software --frames 20` for 2D or `--software --frames 8 --size 640x400` for 3D and removing `--headed`. The 2D software flag disables accelerated canvas. An earlier run using emulated acceleration stalled for over a minute on one tick and was excluded. Both sides below use the same flags. Each entry is p95 in ms, before → after.

| Tier | 2D layout | 2D paint | 2D interval | 3D callback | 3D interval |
| --- | ---: | ---: | ---: | ---: | ---: |
| I | 15.0 → 0.4 | 23.7 → 7.8 | 412 → 275 | 37.3 → 14.7 | 1,028 → 1,181 |
| II | 12.1 → 0.5 | 22.9 → 8.0 | 430 → 331 | 50.4 → 43.2 | 858 → 2,043 |
| III | 16.1 → 0.7 | 25.6 → 21.4 | 291 → 1,057 | 365.8 → 16.8 | 1,532 → 1,184 |
| IV | 6.0 → 2.9 | 11.3 → 16.5 | 177 → 1,171 | 18.5 → 16.4 | 902 → 462 |

Group counts matched across all 400 ticks. Mean absolute colour differences in the four final screenshots were below 0.011 on a 0–255 scale. A separate canvas holds the stonework between nearby views. Markers and hit targets are recalculated for the current transform. After 160 ms at rest the floor repaints at the final scale. PNG export always renders both layers directly.

All 160 measured 3D ticks submitted geometry. A rejected experiment waiting on GPU fences submitted zero draws during continuous input. First-open times were worse in the shared test (7.2 → 9.4, 9.8 → 20.2, 9.5 → 10.4 and 4.1 → 9.7 seconds). The worst changes coincided with other browser suites. These numbers need a quiet hardware run. The 60 Hz goal remains unverified.

**Fixed viewpoints.** The lamp test submitted 239,245 → 167,654, 643,050 → 498,451, 506,665 → 410,348 and 546,723 → 437,017 triangles. It found zero moving-to-settled RGB drift on both versions. The old code already passed this check. A visibly late frame can still occur if the GPU or streaming falls behind. The median cost of ten visibility rays varied from 69.3 to 123.7 ms before and 0.8 to 1.3 ms after in these runs.

**Live.** The .NET fixture uses simulated registry entries. In five simulated 600-update windows the p95 across all callbacks stayed below 0.06 ms. Active-only p95 ranged from 0.35 to 1.64 ms and exceeded 1 ms once. Unity, actual inventories and game saves still require an in-game check.

## Desktop zoom and camera motion in 0.16.1

Run `python3 bench/run.py 2d --software --frames 20` from `ae44f8c`, using commit
`262bc97` for the first checkout. Each tier has 100 measured animation ticks
in Chromium 158 at 1920 × 1080. Intervals include the browser's compositing
work. A lower number is better.

| Tier | Median interval (ms), before → after | p95 interval (ms), before → after | Max visible groups, before → after |
| --- | --- | --- | --- |
| 1 | 82.7 → 30.4 | 222.6 → 73.6 | 258 → 261 |
| 2 | 114.1 → 24.5 | 243.6 → 45.1 | 267 → 268 |
| 3 | 37.6 → 23.6 | 238.4 → 43.5 | 301 → 301 |
| 4 | 90.8 → 18.9 | 250.3 → 41.0 | 122 → 122 |

The browser window and camera path stayed fixed. The shorter toolbar exposes
a little more map, which changes the group counts. All four tiers missed the
16.7 ms target in software. Desktop GPU performance remains unmeasured.

The worker paints a reusable overview, then a padded detail image once the view
has held still for 110 ms. During a large zoom the floor may briefly look softer.
Marker placement, labels and hit testing follow the current transform every frame.
PNG export renders directly. The browser also renders directly if worker setup fails.
The main-thread paint timer excludes worker time. Compare frame intervals across versions.

The desktop motion test uses a 1440 × 960 viewport. It checks the actual drawing
buffers at the same pose with and without motion, including a wheel event on the
isometric map. The smaller lamp probe alone missed the resolution switch.

## Atlas 0.17.0

Compare the [recovered build](https://github.com/fadedDexofan/dargroth-atlas/commit/45646cf) with the [indexed build](https://github.com/fadedDexofan/dargroth-atlas/commit/32655c6) and [floor worker fix](https://github.com/fadedDexofan/dargroth-atlas/commit/a829fa1). For the browser probes above, use 45646cf as the baseline, separate output directories, and repeat with `--extra-layers` to include interactions and potential encounters.

Run `node bench/candidates.mjs` to check ordered results against the old selector at 600 positions per tier before timing both paths. After two warm-ups, median CPU times for seven alternating batches of 600 queries were as follows on the development machine.

| Tier | Linear (ms) | Indexed (ms) |
| --- | ---: | ---: |
| I | 99.66 | 16.44 |
| II | 75.21 | 12.27 |
| III | 75.33 | 12.65 |
| IV | 89.64 | 21.59 |

This measures the selection stage alone. Projection, lighting and drawing are outside this loop. At 1920 × 1080 in [headless Chromium](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49097207641), the final 2D frame interval with default browser flags had a median of 16.7 ms on every tier. The p95 range was 16.8–17.0 ms with standard layers and 17.3–20.2 ms with extra layers. Tier III with extra layers reached 33.4 ms at p99. The strict frame budget remains unmet.

The [baseline](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49095698372) and [indexed](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49096607807) software WebGL runs used SwiftShader on separate hosted runners. Some tail intervals increased. For example, tier I with standard layers rose from 530 to 798 ms at p95. Tier IV dropped from 2,157 to 1,721 ms. Movement depends on elapsed time and the runners vary. These runs cannot establish a change in hardware frame rate. Repeat on the same physical GPU before drawing that conclusion.

## Atlas 0.19.0 · Private Live environment pack

Run `node tests/verify-world.mjs "$release"` on the staging tree described in [tools](../tools/README.md). This checks all referenced SHA-256 digests, decodes every tile with the browser parser and compares the full triangle totals and material sets to the converter's per-tier records. In the four 0.4 exports, 714 tiles hold 66,604,016 full triangles. A view selects one index range per batch and streams only its neighbourhood.

For the local comparison, a .NET harness loaded each companion's embedded site and loopback server with no character active. Chromium 156 on Linux used SwiftShader at 740 × 480. In a fresh browser, search for 205877 and measure from selecting 3D until the explorer reports ready. This measures geometry availability. Texture requests can continue afterwards. After settling, call the dungeon draw function at eye `[171.45, 1.55, 204.5]`, pitch −0.38, cut 2.95, torch on, active, no orbit or wide mode. Use yaw −0.48, 0, 0.48 twice and then −0.48. End each timed sample with one synchronous WebGL pixel readback.

| Build | Open (s) | Seven turns including readback (ms) | Median (ms) |
| --- | ---: | --- | ---: |
| 0.18.2 with containers | 7.27 | 826, 860, 1001, 729, 868, 953, 754 | 860 |
| 0.19.0 with environment | 12.88 | 869, 606, 698, 589, 595, 863, 612 | 612 |

The first open regressed in this single run. The new scene submitted more triangles and used the exported base maps for many surfaces. The turn sample covers one location and includes rendering stalls. It cannot predict interactive frame rates on a hardware GPU or the cost of the Unity sampler.

### Browser relief on four tiers

Run `python3 bench/relief.py --docs path/to/docs --output bench-results/relief` for each revision. Chromium at 1280 × 800 opens each tier's current route goal. The probe sends 16 turns, 16 pan events and 16 wheel events per tier, waiting for a rendered frame between inputs. Each sample records CPU paint time, selectable target count and elapsed time between frames. Compare the pixel data of the four settled PNGs as well as the target counts.

During a drag or a sustained series of inputs, the terrain raster uses up to 360,000 pixels. The overlay, selection and labels keep their normal resolution. Fine stone joints return when input stops for 180 ms. Single wheel steps use the final density immediately. The depth buffer used for picking follows the displayed terrain. Run `python3 tests/motion.py --software` for the isolated zoom check.

In the 0.19.0 web test, the median frame interval over 192 inputs went from 143.2 ms to 35.7 ms compared with 8fbca47. Median CPU paint went from 130.7 ms to 17.2 ms. Target counts matched for every input and all four settled captures matched pixel for pixel. Linux Chromium 156 used a shared CPU. Slow frames remained, including the transition into a gesture. These results do not establish refresh rates on a hardware GPU.

## Relief and marker placement in 0.19.2

Run the same probes from `eeead8d` against both sites. The parity probe uses one
set of scene data for both rasterizers. It compares every RGBA byte and the results of
100 picks in each of 400 views. The views vary position, zoom, pitch, yaw, vertical
scale, cut height, furniture, walls and motion detail. All comparisons passed against
0.19.1. This checks the terrain layer before text, icons and controls are drawn.

```sh
git worktree add --detach ../atlas-0191 12386da
node bench/relief-parity.mjs ../atlas-0191
python3 bench/relief.py --matrix --docs ../atlas-0191/docs --output bench-results/old
python3 bench/relief.py --matrix --docs docs --output bench-results/new
```

The matrix enables the static layers and distributes notes among catalog points.
Each tier and note count gets one warm-up and five measured runs. Each run resets
the camera at the route goal, then sends eight turns, eight pans and eight wheel
events. The JSON files store paint duration, selectable target count and interval
in that order. The filenames use zero-based tier indices. Check the 12 settled
images and every target count before comparing speed.

Linux Chromium 156 at 1280 × 800 on a shared CPU produced the following results.
Each row pools 480 inputs across four tiers. Times are median / nearest-rank p95 in
milliseconds. The interval includes scheduling and presentation work outside the
paint callback. These are browser timings, independent of the Unity sampler.

| Notes | Paint 0.19.1 | Paint 0.19.2 | Interval 0.19.1 | Interval 0.19.2 |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 16.9 / 26.3 | 12.0 / 19.0 | 32.8 / 48.3 | 27.6 / 41.3 |
| 100 | 23.1 / 40.9 | 12.8 / 34.2 | 40.0 / 71.2 | 29.1 / 77.9 |
| 500 | 47.3 / 95.9 | 12.2 / 20.7 | 66.8 / 131.8 | 28.1 / 43.5 |

All 1,440 target counts and all settled PNG files matched. The 100-note interval
regressed at p95 in this run. The 8 ms paint and 16.7 ms interval targets at
p95 remain open. The ordinary 192-input workload above went from 17.6 / 32.1 to
12.0 / 17.3 ms for paint and from 34.2 / 71.9 to 28.3 / 46.8 ms for intervals.

A second full run without concurrent 3D tests again matched all target counts
and settled images. It confirmed faster median paint in all three cases, but
showed slower p95 paint and intervals with zero and 100 notes. The improvement
on large note collections is the most consistent result. The cause of the
remaining stalls is unresolved.

| Notes | Paint 0.19.1 | Paint 0.19.2 | Interval 0.19.1 | Interval 0.19.2 |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 16.6 / 25.1 | 14.8 / 31.3 | 32.2 / 45.5 | 33.7 / 82.7 |
| 100 | 22.5 / 33.0 | 14.0 / 36.9 | 39.3 / 57.9 | 32.0 / 86.1 |
| 500 | 48.2 / 76.7 | 15.0 / 37.0 | 67.0 / 106.0 | 33.9 / 78.5 |

For Live, the loopback servers in the two Release DLLs received simulated hero
updates. The 192-input workload matched on all target counts and all four settled
captures. Paint changed from 15.8 / 26.9 to 11.4 / 19.5 ms and interval from
31.6 / 59.8 to 28.3 / 41.3 ms. A stationary hero produced no extra relief
paints during a 2.2 s observation. Moving the hero and disconnecting each triggered
one refresh. The hidden 2D map stayed idle until the relief dialog closed.
This excludes Unity and MelonLoader.

A separate Chromium pass at 640 × 480 sampled 100 camera inputs per mode and tier.
In 3D, the probe recorded the canvas text positions of 2,480 pins across 400
frames in each version. It flagged a centre within 12 CSS pixels of the viewport
edge as clipped and tested the remaining centres with `elementFromPoint`.
Clipping fell from 78 to 0 and controls covering the centre from 142 to 0.
These are counts of appearances. They cannot establish reachability in every
possible camera position. The pair test in `tests/compare.test.mjs` checks all
918 catalog links across four canvas sizes and four projections. The browser test
in `tests/compare_view.py` checks the actual toolbar and marker selections.

## Shared layers in 0.19.3

The full-tier 3D overview tested here was removed in 0.19.5.
Run `python3 tests/layers_view.py` from `2742e21` in Chromium with the same setup as the
other browser checks. The test compares group and object IDs in the full
relief view with the catalog on each tier. It also clicks a cluster in 3D,
advances its card and checks that switching cameras preserves layer choices.

At 1120 × 750 with the static layers enabled, the four 3D overviews in 0.19.3
include 982, 1,300, 1,240 and 1,725 catalog objects. The previous overview
only showed route markers and the Live hero. At the four local starting
positions, 230 objects were selectable across the four views, up from 43.
Counts exclude notes, route steps and Live observations. One projected
spider on tier III fell below the frame at −29.5 m in the first pass.
Including projected marker heights in the relief fit restored all 5,247
catalog objects across the four tiers at this viewport size.

Chromium 156 on a shared Linux CPU ran the 192-input relief workload at
1280 × 800 against `eeead8d` and `2742e21`. The 0.19.3 defaults follow
the plan's layer choices, so those views differ in density. The second
comparison enabled all static layers and used the matrix gestures with
zero notes, one warm-up and two measured runs per tier. Both comparisons
report median / nearest-rank p95 in ms.

| Layers | Paint 0.19.2 | Paint 0.19.3 | Interval 0.19.2 | Interval 0.19.3 |
| --- | ---: | ---: | ---: | ---: |
| Defaults | 10.3 / 17.9 | 11.1 / 28.3 | 24.7 / 46.2 | 25.6 / 70.8 |
| All static | 10.9 / 16.1 | 10.7 / 14.4 | 24.6 / 33.4 | 23.8 / 30.5 |

With all static layers, 156 inputs retained the same target count. The
remaining 36 gained two or four targets. Default p95 stalls still need
investigation. A separate tier I SwiftShader check with five runs of five
frames at 480 × 320 showed a 3D callback p95 of 19.9 then 45.8 ms. The
short sample, different amounts of submitted geometry and software
renderer limit conclusions about GPU performance.

## Atlas 0.20.0 release checks

The baseline is `904b1a7` (0.19.5). Run the probes from the newer checkout, with the old
checkout at `../baseline`. Use the same Chromium executable and device emulation for both.
The desktop here is a shared Linux worker. Results describe these workloads only.

```sh
python3 bench/search.py --docs ../baseline/docs
python3 bench/search.py --docs docs
node bench/raster.mjs ../baseline
node bench/raster.mjs .
python3 bench/relief.py --docs ../baseline/docs --output bench-results/before
python3 bench/relief.py --docs docs --output bench-results/after
```

- Search enters `205877` one character at a time on tier I at 390 × 844 in Russian.
  The list must have 982, 712, 279, 24, 13, 10 and 1 results. The benchmark sums the six
  input handlers and forced layouts after warming the catalog. It excludes initial opening
  and asynchronous paint. Three alternating pairs had median run times of 32.0 and 26.8 ms
  respectively. Absolute timings varied substantially, including a separate 82.7 and 32.3 ms pair.
- The raster probe uses 16 views per tier at 640 × 360, then repeats each sweep four times.
  The SHA-256 digests covering rendered pixels and sampled terrain and container picks matched
  on all four tiers. Total measured user CPU time including pixel hashing fell from 5.02 to
  4.24 seconds across 256 timed frames. This probe excludes browser layout and compositing.
- In Chromium, three relief runs per build covered 576 frames each across all four tiers.
  Median synchronous paint fell from 12.6 to 11.3 ms. The 95th percentile rose from 22.4
  to 28.8 ms. Median frame interval fell from 29.2 to 28.2 ms, while p95 rose from 53.7
  to 72.8 ms. The 60 Hz goal remains open. The long frames occurred on different tiers
  between runs. The CPU benchmark alone cannot explain the browser stalls.

For functional coverage, run `python3 tests/release_view.py` and `python3 tests/scene_contents.py`.
They check both interface languages, the 76 authored lists, navigation from the walkthrough
and a reordered route, spoiler controls, and camera actions on small screens. Run
`BROWSER=chromium python3 tests/ui_review.py` for the seven-size layout sweep. Real game
sessions and physical touch devices still require separate validation.

## Atlas 0.21.0 release checks

Use the 0.20.0 commands above with `c98eb4c` as the baseline. Alternate the baseline
and candidate five times, using a separate output directory for each relief run.
Each build has 960 samples in headless Chromium on a shared Linux worker, at 1280 × 800
with the Russian interface. The table pools 16 turns, 16 pans and 16 zoom inputs per
tier per run. Percentiles use Python's `statistics.quantiles(data, n=100)[94]`.

| Measurement (ms) | 0.20.0 | 0.21.0 |
| --- | ---: | ---: |
| Synchronous paint, median | 10.4 | 10.9 |
| Synchronous paint, p95 | 18.1 | 18.7 |
| Frame interval, median | 26.4 | 27.6 |
| Frame interval, p95 | 39.4 | 40.9 |
| Frame interval p95 by tier, I through IV | 42.8 / 35.7 / 44.5 / 30.1 | 41.3 / 42.9 / 42.0 / 34.0 |
| Search, median of five runs | 24.4 | 24.5 |

An earlier stylesheet made highlighted terms occupy full lines in the selection panel.
That shortened the viewport by 66 pixels and changed the visible markers. We discarded
those timings and repeated both builds after the fix. For each tier the 10 settled
terrain PNGs matched byte for byte. The marker counts matched at every input.
The search probe returned the same seven counts on every run.

The 16.7 ms paint target and a 50% reduction in the p95 frame interval remain open.
Tier III had the highest p95 paint time at 21.1 ms. A separate experiment to speed up
shading on sloped surfaces gave no consistent benefit. The release retains the 0.20.0
WebAssembly binary. These measurements do not establish a speedup on mobile hardware.

## Atlas 0.21.1 release checks

Use Chromium and the same machine for both builds. Use `9bb8954` (0.21.0) at
`../baseline` and run the following pair five times, replacing `1` with the run number.
The search in the second probe selects tier I chest 205877. Each opening must keep
the five bolts in the selected chest visible. The first opening includes loading the
floor data. The repeat measurement takes the median of eight returns to the same chest.

```sh
python3 bench/relief.py --docs ../baseline/docs --output bench-results/before1
python3 bench/reopen.py --docs ../baseline/docs
python3 bench/relief.py --docs docs --output bench-results/after1
python3 bench/reopen.py --docs docs
```

The setup timer stops when the open handler finishes. The second timer includes two
animation ticks to allow for drawing. Neither timer measures when a physical screen
lights up. The table uses the median of the five runs on a shared Linux worker at
390 × 844. The motion probe uses 1280 × 800 and the same four-tier inputs and
percentile calculation as 0.21.0.

| Time in ms | 0.21.0 | 0.21.1 |
| --- | ---: | ---: |
| First opening, setup | 72 | 60 |
| First opening, including two ticks | 194 | 163 |
| Repeat opening, setup | 22.1 | 4.2 |
| Repeat opening, including two ticks | 104.1 | 74.9 |
| Motion paint, median / p95 | 11.1 / 19.8 | 11.2 / 18.8 |
| Frame interval, median / p95 | 27.8 / 43.2 | 28.4 / 41.4 |
| Frame interval p95 by tier, I through IV | 40.2 / 33.5 / 51.3 / 37.7 | 42.6 / 39.5 / 42.9 / 35.4 |

Returning to the chest took less time in all five pairs. The map keeps one tier's
static geometry in memory. With containers enabled the typed arrays occupy 2.4 to
3.7 MiB, excluding JavaScript objects. A change of tier, spoiler settings or backing
data replaces that entry. Each opening still gets separate depth and color buffers.

In motion the median frame interval increased slightly and the p95 results varied by
tier. Neither the 16.7 ms paint goal nor the 50% interval reduction was reached.
All 960 per-build marker counts matched. Each tier's ten settled PNGs were identical.
The four hashes from `node bench/raster.mjs` matched across 64 camera poses, including
sampled depth and container picks.
For the additional terrain check, `node bench/relief-parity.mjs ../baseline`
compared 400 images and 40,000 depth picks. All matched.

## Atlas 0.22.0 · WebGL 2 relief

Run the same route goals and input events from the 0.22.0 checkout. Use
`04e8b9f` (0.21.1) at `../baseline`. Alternate these runs five times with
separate output directories. For the normal browser selection omit `--backend`.
Check the reported backend before interpreting the results.

```sh
python3 bench/relief.py --backend webgl2 --output bench-results/gl1
python3 bench/relief.py --docs ../baseline/docs --output bench-results/old1
python3 bench/relief.py --backend wasm --output bench-results/fallback
python3 tests/relief_gpu.py
```

The WebGL test deliberately permits software GL. The release uses the Rust
rasterizer if WebGL 2 is unavailable, the browser reports a major performance
caveat, the renderer is recognized as software, or the context fails. The
benchmarks below used headless Chromium on Linux with SwiftShader and no
physical GPU. Each five-run series covers 960 motion frames across four tiers
at 1280 × 800. Percentiles use the same method as 0.21.0.

| Time in ms | 0.21.1 software | 0.22.0 forced WebGL 2 on SwiftShader |
| --- | ---: | ---: |
| Synchronous render callback, median / p95 | 10.2 / 16.1 | 1.0 / 2.6 |
| Frame interval, median / p95 | 25.8 / 37.5 | 42.1 / 62.9 |
| Interval p95 by tier, I through IV | 39.6 / 34.2 / 37.5 / 39.6 | 73.6 / 54.0 / 65.4 / 47.5 |

The callback includes submission and overlay drawing. GPU work can continue after
the callback returns. SwiftShader ran the GPU work on the CPU and delivered frames
more slowly. These numbers cannot establish 60 FPS on a hardware driver. The 0.22.0
software fallback had a median interval of 25.4 ms and p95 of 33.8 ms in one
additional 192-frame run. Its four settled screenshots matched 0.21.1 byte for byte.

Target counts matched at every input across the five pairs. In a separate 16-view
comparison, the two paths disagreed on coverage for at most 0.16% of terrain pixels
per view. Mean absolute RGB error was below 0.5 per channel on a 0–255 scale in each
view. All 308 sampled interior picks agreed within 2 mm per axis. Shared edges can
differ because GPU triangle coverage uses a half-open edge rule. The test also
checks taps outside a container icon, a position update with no geometry draw, and
a forced context loss with the same chest still selected.

## Atlas 0.22.1 · Frame counter and visible geometry

These instructions apply to 0.22.1. Version 0.23.0 changed how the counter handles idle time.

Enable **Show FPS and renderer** in any view. Pan or turn continuously for several seconds. The counter divides the number of frame intervals by elapsed time using animation timestamps over at least 500 ms. A view or backend change, a hidden tab or 1.2 seconds of inactivity resets the sample. The display measures browser draw cadence. It cannot tell when the compositor presented a frame, identify a physical GPU or measure the game. A 3D marker refresh that reuses the previous scene does not count as a new 3D frame.

Use the same scripts from this revision with both site directories. The baseline is `1fd3da2`.

```sh
python3 bench/relief.py --backend webgl2 --phone --docs ../atlas-before/docs --output bench-results/phone-before
python3 bench/relief.py --backend webgl2 --phone --docs docs --output bench-results/phone-after
python3 bench/live_view.py --docs ../atlas-before/docs
python3 bench/live_view.py --check
python3 tests/frame_stats.py
python3 tests/relief_gpu.py
```

Rust computes bounds for consecutive batches of eight triangles. A projected box can be excluded when it falls entirely outside the view or above the cut. The index list preserves depth ties and container IDs. Wide views keep a contiguous draw when the visible batches cover at least two thirds of a range. For the 16 relief test views, the original full ranges totalled 844,527 triangles. WebGL submitted 134,332 after culling. All 308 interior picks still matched the software path within 2 mm per axis.

The 3D test simulates 12 position events at chest 205877 on the web build. It verifies each distance and counts WebGL calls on the scene canvas. Both builds updated the overlay 12 times. Scene draw calls fell from 1,116 to zero. Toggling the lamp with the next event issued 93 calls in each build. Live with a full World pack already reused this frame.

The original lamp probe still passed the retired wide-view argument. This selected the walking light in the aerial test and failed the lamp threshold on 0.22.0. The corrected lamp and motion probes request aerial lighting at 9.33 m and force fresh renders for identical poses. Both revisions passed with the original thresholds.

The first 192-input comparison used Chromium on Linux, a 390 × 844 viewport, device scale 3 and forced SwiftShader with the counter off. It covered 16 turns, 16 pans and 16 zooms per tier. All marker target counts and four settled screenshots matched. The median interval changed from 32.1 to 30.6 ms, but p95 rose from 61.9 to 73.3 ms. Synchronous callback time rose from 0.9 to 1.2 ms at the median. The reduced triangle count comes with CPU and index upload costs. This run preceded the final marker spacing adjustment around the optional counter. It does not demonstrate 60 FPS or predict Safari performance.

Two further comparisons used the final build, once before and once after the baseline to vary run order. Across 384 inputs per version, median / p95 frame intervals were 33.1 / 57.0 ms before and 27.9 / 40.8 ms after. The synchronous callback took 1.1 / 4.4 ms before and 1.2 / 3.6 ms after. All target counts and eight paired captures matched. The spread across runs is why a phone measurement is still needed.

## Atlas 0.23.0 · 3D geometry and frame sampling

Run these commands from `b4b4a8d` with the same World files in both directories. The baseline is `be93b7f`. The benchmark reads the production room decoder, index builder and ray queries. For the baseline it also runs a copy of the visibility loop from `dungeon.js` without material changes. The new version calls the production selector directly.

```sh
node bench/scene.mjs ../atlas-before/docs
node bench/scene.mjs docs
node --test tests/scene-index.test.mjs
python3 tests/lamp.py --software
python3 tests/frame_stats.py
python3 tests/relief_gpu.py
python3 bench/live_view.py --check
```

The sample covers one area per tier, 32 tiles and 1,418 meshes. Index construction runs once for every loaded mesh in each area. Each visibility batch tests 32 views with alternating ground and aerial cameras. Each ray batch tests 256 rays at different distances and cut heights. These CPU timings exclude downloads, decoding, shader work and GPU draws. They do not predict FPS on a phone.

Node 22.24.0 on Linux, three runs of each version in the order AB, BA, AB. Each run had three warmups and five measured index builds or 21 measured batches. Values are the medians of the three run medians in milliseconds, before → after.

| Tier | Build spatial index | Select visible meshes and detail | Find nearest hits |
| --- | ---: | ---: | ---: |
| 1 | 406.112 → 223.679 | 2.210 → 1.061 | 14.442 → 10.627 |
| 2 | 174.887 → 95.600 | 0.591 → 0.318 | 15.601 → 8.856 |
| 3 | 574.448 → 278.736 | 2.318 → 1.191 | 16.783 → 10.808 |
| 4 | 587.390 → 242.670 | 2.058 → 1.224 | 23.487 → 17.919 |

All six runs returned 811 hits and the same SHA-256 digest, `a06ad4519b2743934ac70d80c7f972c6d47f875bd9e123bf042b0e50a37a84be`. It covers the tree buffers, candidate order, visibility flags, draw ranges, distances rounded to a micrometre for detail selection and the hit object, face, distance and coordinates or a miss. A separate Chromium SwiftShader comparison at chest 205877 matched all six RGBA readbacks at three angles with the lantern on and off. This checks one room.

Rust builds the spatial index in the room worker. During rendering it selects meshes, chooses detail levels, checks the camera and light frusta and intersects rays with batches of triangles. JavaScript still walks the intersected tree branches and packs triangle coordinates. Three.js handles mutable geometry. WebGL 2 renders the scene.

With the counter enabled, each view starts with a short series of real draws. The first stationary 3D sample waits for room geometry and textures. The counter measures at least 500 ms of frames at one pose or in motion, then stops requesting frames. Further movement updates it automatically. After 1.2 seconds without movement the pause icon marks the last reading. Stationary updates from streaming, Live markers and lantern changes cannot dilute it. Turning the counter off and on starts a fresh measurement. A fixed camera may reuse the lamp shadow map, while a turn can require a new one. The two readings describe different workloads.

## Workspace split in 0.24.0

Compared with `b4b4a8d` using the same Linux host, Node 22.24.0 and three alternating pairs of runs. Run `node bench/scene.mjs web` against the new site and pass the old checkout's `docs` directory for the baseline. Times are medians of run medians in milliseconds.

| Tier | Build spatial index | Select 32 views | Cast 256 rays |
| --- | ---: | ---: | ---: |
| 1 | 219.484 → 152.451 | 1.139 → 1.105 | 8.354 → 9.673 |
| 2 | 85.023 → 70.868 | 0.446 → 0.457 | 8.160 → 9.552 |
| 3 | 249.572 → 221.889 | 1.150 → 1.200 | 13.737 → 11.210 |
| 4 | 224.173 → 173.196 | 0.856 → 0.812 | 15.532 → 16.037 |

All six runs matched the scene digest above. Six Chromium SwiftShader captures matched pixel for pixel. Building the index took less time on all four tiers. Ray queries took longer on three tiers. The WASM module grew from 45,001 to 45,712 bytes.

The four software relief hashes from `node bench/raster.mjs` matched. For the older checkout, point `web` to `docs` in a temporary copy as in the [geometry comparison](#geometry-and-software-relief). Median user CPU time rose from 11.872 to 12.989 ms, p95 fell from 22.844 to 22.384 ms and total user CPU time changed from 3.496 to 3.503 s. These results cover the CPU fallback. Safari frame rates still need a physical phone.
