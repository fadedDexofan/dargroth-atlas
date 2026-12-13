# Reproducing a slow map

Run from the repository root with Python 3.12, Playwright 1.62.0 and Node 22 or newer. Keep the window in the foreground. On a laptop use the same power mode for both builds. Record the CPU, GPU, display refresh rate, OS and browser. Verify the renderer in the 3D JSON. SwiftShader and a hardware driver are different test environments.

```sh
python3 -m pip install playwright==1.62.0
python3 -m playwright install chromium
git worktree add --detach ../atlas-before a477f65
node bench/layout.mjs ../atlas-before
python3 bench/run.py 2d --headed --root ../atlas-before --output bench-results/before
python3 bench/run.py 2d --headed --output bench-results/after
python3 bench/run.py 3d --headed --root ../atlas-before --output bench-results/before
python3 bench/run.py 3d --headed --output bench-results/after
python3 tests/lamp.py --root ../atlas-before
python3 tests/lamp.py
python3 tests/motion.py
```

Use the same copy of the probes in both runs. The browser workload defaults to 1920 × 1080, four tiers, one discarded warm-up and five runs of 120 animation ticks. The reports include individual observations and nearest-rank p50, p95 and p99 in milliseconds. Run with no other heavy jobs. The target is a 16.7 ms interval or less at p95 on a 60 Hz desktop. Record failed targets by tier.

- **2D** enables the original 16 groups, furnishings and automatic loot. It finds the busiest 60 × 48 m neighbourhood on each tier, zooms from 4 to 20 pixels per metre and pans. The same centres and inputs apply to both versions. Check group counts before comparing timings. The layout estimate subtracts marker selection and painting from the marker stage. Paint measures synchronous work, including browser stalls. The interval includes waiting for the next animation tick.
- **3D** opens the same tier twice, moves and turns at speed, then changes camera modes. Cold and warm refer to those two openings in a fresh context. The probe counts WebGL calls, submitted triangles, uploads, skipped ticks and GPU timings where the driver supports queries. Frame is the duration of the explorer callback. It excludes deferred GPU work. Movement uses elapsed time, so paths can diverge when a browser stalls. Compare identical poses with the lamp probe.
- **Lamp** reads WebGL pixels at X 109.365, Z 243.603, Y 9.328 after four abrupt turns. It compares a moving frame with a settled frame at the same pose and checks that disabling the lamp changes the image. It also checks rapid cut changes and times ten visibility rays. This bypasses input scheduling. It cannot establish motion-to-photon latency.
- **Extra layers** can be tested with `--extra-layers` on the new build. Use `python3 bench/run.py 2d --live --tiers 1 --headed` for a hero on tier I. Live uses the DLL's own site on loopback, turns both loot filters on, and disables screenshots and traces. It cannot wrap the embedded functions for stage timings. Keep results private. See [Unity timing](companion/TIMING.md) for measuring the mod itself.
- Use `--trace` for a separate diagnostic run. To check a local edition, pass the extracted directory containing docs to `--root`. Browser probes block service workers to avoid stale code. The smoke suite checks actual offline reloads separately.

## Desktop zoom and camera motion in 0.16.1

Run `python3 bench/run.py 2d --software --frames 20` as above, using commit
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

## Measurements for 0.16.0

The baseline is 0.15.1 at a477f65. The lab had no physical GPU. Chromium 158.0.8127.0 used SwiftShader. The short browser runs below overlapped with other jobs on a shared CPU. They show where to investigate and do not establish desktop FPS. Keep both sets of results if a probe changes.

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

### Private Live environment pack, 0.19.0

Run `node tests/verify-world.mjs "$release"` on the staging tree described in [tools](tools/README.md). This checks all referenced SHA-256 digests, decodes every tile with the browser parser and compares the full triangle totals and material sets to the converter's per-tier records. In the four 0.4 exports, 714 tiles hold 66,604,016 full triangles. A view selects one index range per batch and streams only its neighbourhood.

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
