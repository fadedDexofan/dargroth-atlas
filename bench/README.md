# Measuring Atlas performance

Start with the view that feels slow. Check the frame interval first. This includes time the browser spends waiting between draws. A short JavaScript callback can still leave you waiting for the GPU.

The desktop target is a frame interval of 16.7 ms or less at p95 on a 60 Hz display. Report misses by tier. For phones, check that gestures work and text remains readable while moving. The desktop target applies to hardware-accelerated rendering on a computer.

## Run a benchmark

Use the repository root, Python 3.12, Playwright 1.62.0 and Node 22.24.0 to match the audit. Record your CPU, GPU, screen refresh rate, OS and browser. Keep the window in the foreground, close other heavy jobs and use the same power mode for both builds. Check the renderer in the 3D JSON. Compare SwiftShader runs separately from hardware runs.

```sh
npm ci --ignore-scripts
npm run build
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

### Full tier IV with 500 notes

Build Atlas 0.26.13 (`aa31ed2`) and the candidate in separate worktrees. Use the candidate's probes for both. Set `BASE` to the old checkout. The Python probes take the path to each site's web directory. The parity check takes the checkout root.

```sh
python bench/overview.py "$BASE/web" web --output bench-results/paired
python bench/overview.py "$BASE/web" web --output bench-results/repeat
python bench/overview_report.py bench-results/paired bench-results/repeat
python bench/relief_pan.py --docs "$BASE/web" --output bench-results/old-pan
python bench/relief_pan.py --docs web --output bench-results/new-pan --compare bench-results/old-pan
python bench/relief_targets.py --docs "$BASE/web" --output bench-results/old
python bench/relief_targets.py --docs web --output bench-results/new
node bench/relief-parity.mjs "$BASE"
```

On 0.26.13, `relief_pan.py` should fail after writing all its results. It checks for avoidable jumps in personal notes and repeated WebGL terrain draws. It also checks that each marker centre is visible and selectable. The second run compares the order, membership and screen coordinates of game groups and route numbers across the drag, reversal and stop. It checks each frame’s list of visible notes separately, since personal notes can change groups near the edges.

Both builds should pass `relief_targets.py`. Keep the JSON and screenshots for both builds. The files pair by language, viewport width and tier. Compare the full `points` lists, then check that every original note in `names` is still present. The script clicks or taps the largest group. It then calls the pointer handlers for every group and checks each title and the return to the first note.

The timing probe opens all static layers, places 500 notes at evenly spaced catalog entries and starts each gesture at **Full tier**. It records the opening render separately, warms up with eight frames per gesture and alternates build order across five pairs. Each pair must reproduce the same camera coordinates, scale and angles on each of 32 frames per gesture. Each series pools 160 samples per build and gesture. The report checks both series together and uses ranks 160 and 304 of 320 samples. It also reports the range of the ten individual p95 values (rank 31 of 32). Paint measures the render callback. The interval includes browser and graphics work between callbacks. For a desktop run, add `--headed`, check the reported renderer and record the display refresh rate.

The previous 120-input trace could pan off the map or keep scrolling at a zoom limit and then fail because an unchanged camera produced no new frame. The revised trace reverses direction every 16 inputs for long room traces and every eight for the full tier. The overview test also drives both limits, checks that pushing past them schedules no extra draw, then requires an immediate response in reverse. Short route traces are unchanged. Compare long traces only with the same probe.

#### Pan and marker stability in 0.26.14

Run the room traces separately on each build. Use an empty output directory per build. Run one browser at a time.

```sh
python bench/relief.py --docs "$WEB" --backend webgl2 --matrix --output "$OUT/matrix"
python bench/relief.py --docs "$WEB" --backend webgl2 --tiers 4 --frames 120 --output "$OUT/tier4"
```

The comparison below uses 0.26.13 (`aa31ed2`) and 0.26.14, ten warmed pairs, headless Chromium 156.0.8078.79 on Linux and WebGL 2 on SwiftShader. The VM had four virtual CPUs (Xeon Platinum 8573C). All runs used a 1280 × 800 viewport. Each cell shows old → new in milliseconds. Ranges show how much the p95 varied between runs.

| Gesture | Paint p50 | Paint p95 | Paint p95 range | Interval p50 | Interval p95 | Interval p95 range |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Pan | 3.5 → 3.2 | 7.9 → 7.8 | 4.0–15.9 → 4.8–13.3 | 38.8 → 16.7 | 57.2 → 31.0 | 43.6–179.0 → 24.0–54.0 |
| Rotate | 4.6 → 4.7 | 9.9 → 11.0 | 6.3–71.3 → 8.0–17.2 | 39.7 → 41.0 | 54.0 → 69.0 | 45.7–121.3 → 53.6–128.0 |
| Zoom | 5.8 → 6.0 | 24.2 → 24.9 | 22.1–38.1 → 23.0–36.2 | 47.5 → 48.5 | 94.5 → 83.3 | 67.5–136.5 → 65.7–251.3 |

Median opening paint was 128.1 ms (109.6–209.4) → 128.7 ms (111.0–189.1). The p95 pan interval fell 46%. Paint missed its 3.95 ms target. The median interval reached 16.7 ms, but the p95 was still 31 ms. This machine has no hardware GPU or physical display.

During a straight drag the map shifts the WebGL canvas and its depth buffer together. A 96 px margin allows short movements without another terrain pass. Crossing the margin, changing the projection or settling requires a fresh pass. Marker placement and picking still run at the displayed camera position. The software renderer continues to redraw terrain.

Two earlier implementations were measured separately. Adding a margin halfway through a rotation forced a buffer resize. In the first room matrix, pan and zoom p95 paint rose from 2.5 and 4.7 ms to 6.4 and 11.2 ms. A second version avoided the resize, but its full-tier p95 pan paint was 11.9 ms against 8.8 ms. The release also reuses the height-filtered list until the visible rows or height limit change and reads control bounds before moving the terrain.

Rotation exceeded the 5% guard in the ten pairs. A further five alternating pairs with the same probe gave rotation paint p95 of 11.6 → 9.2 ms and interval p95 of 58.8 → 50.5 ms. The slowdown did not repeat. Pan paint was 7.6 → 7.3 ms and interval 52.5 → 28.7 ms. Zoom paint was 27.1 → 23.0 ms and interval 74.6 → 76.6 ms. These 160 frames per gesture are separate from the table.

A separate instrumented run split 256 pan callbacks per build into stages. The longest callback spent 43.6 of 48.8 ms on terrain setup and drawing in the baseline and 30.3 of 34.5 ms there in the candidate. Across the trace, p95 time in that stage fell from 1.1 to 0.3 ms. Game marker layout and note placement still took 2.4 and 2.5 ms at p95 in the candidate. Stage percentiles cannot be added. Browser scheduling and software GPU work also affect the frame interval.

The room matrix covers all four tiers with 0, 100 and 500 notes. Camera poses and target counts matched on all 1,440 frames. For pan, rotation and zoom respectively, p95 paint was 2.5 → 2.4, 23.7 → 16.5 and 4.7 → 2.8 ms. Interval p95 was 59.0 → 50.3, 63.2 → 52.1 and 65.3 → 49.7 ms. Repeating the baseline gave interval p95 of 59.1, 71.8 and 68.1 ms.

The 120-frame tier IV room run matched all 360 poses and counts. Its pan and zoom p95 paint rose from 0.9 to 1.3 and 1.8 to 2.7 ms. Three further alternating pairs gave pan, rotation and zoom p95 paint of 1.1 → 1.1, 1.5 → 2.0 and 2.0 → 2.0 ms. Interval p95 was 29.4 → 28.9, 34.2 → 33.4 and 31.8 → 32.4 ms. Rotation paint varied from 1.5 to 4.2 ms on the new build. The original long trace gave 2.1 ms for both builds. That variation limits conclusions about sub-millisecond changes.

For the WASM fallback, run `overview.py` with `--backend wasm`. A single pair showed slower rotation and zoom, so we repeated with five warmed pairs (160 frames per gesture). The opening median was 157.5 → 122.0 ms. Pan p95 paint was 14.2 → 13.7 ms and interval 33.0 → 32.0 ms. Rotation gave 15.1 → 15.3 and 32.7 → 34.2 ms. Zoom gave 44.8 → 43.7 and 89.2 → 71.8 ms. These samples are separate from SwiftShader.

The moving-marker check covers 24 traces of 18 frames. It uses English desktop WebGL and Russian mobile WASM, all four tiers and 0, 100 or 500 notes. The two builds matched on all 39,606 appearances of game groups and route numbers and 86,201 visible note entries. A note can move between groups without disappearing. On the mobile viewport the number of jumps over 5 px to a new position when the old offset was still clear fell from 16 to zero. The WebGL runs reused terrain on 15 of 16 drag frames. Centre hits and a tap immediately after each drag selected the expected targets.

All 16 settled full-tier screenshots from `relief_targets.py` matched exactly, with 500 notes per view. The software geometry check matched 400 images and 40,000 picks. A separate review of 32 screenshots during and after a reversal found no route numbers under controls. The full-tier view with every layer and 500 notes remains crowded on a 390 px viewport, especially on tiers II and IV. These are emulated viewports.

#### Marker grouping in 0.26.13

Measured with headless Chromium 156.0.8078.79 and SwiftShader on Linux, four virtual CPU cores (Xeon Platinum 8573C), 1280 × 800. The desktop GPU target remains unverified. The first five pairs of 0.26.12 and 0.26.13 produced the following results in milliseconds.

| Gesture | Paint p50 | Paint p95 | Interval p50 | Interval p95 |
| --- | ---: | ---: | ---: | ---: |
| Pan | 6.3 → 3.3 | 11.9 → 12.8 | 58.3 → 37.6 | 92.9 → 120.5 |
| Rotate | 9.9 → 4.5 | 21.3 → 11.0 | 61.8 → 37.7 | 87.3 → 54.6 |
| Zoom | 20.9 → 6.2 | 61.8 → 26.9 | 79.1 → 48.7 | 119.2 → 104.4 |

Median opening paint fell from 220.9 to 121.5 ms. The pan regression in the tail came from a single slow run. The candidate's five pan p95 values were 6.8, 4.2, 4.8, 6.2 and 27.2 ms. All five are included.

A second series of five pairs gave pan, rotation and zoom paint p95 values of 12.9 → 7.7, 22.5 → 7.5 and 58.1 → 24.5 ms. The slowest pan did not recur. Across **all ten pairs**, the median opening paint fell from 220.0 to 133.4 ms. The table below uses ranks 160 and 304 of 320 samples per gesture and build. To reproduce it, concatenate each gesture’s `samples` arrays from both runs of `overview.py` for the same build. Sort column 0 for paint and column 2 for intervals. Camera traces and the renderer matched across the two series.

| Gesture | Paint p50 | Paint p95 | Interval p50 | Interval p95 |
| --- | ---: | ---: | ---: | ---: |
| Pan | 6.4 → 3.2 | 12.5 → 11.4 | 59.4 → 37.4 | 105.6 → 98.6 |
| Rotate | 9.7 → 4.4 | 21.5 → 9.4 | 63.0 → 37.7 | 96.1 → 54.5 |
| Zoom | 20.6 → 6.0 | 58.3 → 25.0 | 78.8 → 47.4 | 120.6 → 93.0 |

Rotation and zoom met the goal of halving p95 paint time. Pan missed it in both series. None of the three gestures reached a 16.7 ms p95 interval on SwiftShader. The separate WebGL 2 matrix (0, 100 and 500 notes) and long tier IV trace matched 1,440 and 360 camera samples respectively. They ran alongside other checks, so their timings are excluded.

Each marker sheet holds 144 symbols. Preparing a batch before copying it to the map avoids alternating writes and reads on the same canvas. After this change all 16 interface captures matched the build with only the new marker layout. The terrain comparison matched 400 images and 40,000 picks.

The full-tier overlay check covered 16 views across four tiers, English and Russian, 1280 × 800 desktop and 390 × 844 touch. The ordered game and route targets matched across all 1,474 appearances. In the old build 18 marker centres picked another target. Phones also lost 440 note appearances at the edges. The new build retained all 500 notes in each view and had no wrong centre hits. Personal notes now share a counter where their symbols would collide. All leaders are painted before the symbols. These counts include the same locations in multiple views.

### Check crowded 2.5D views

Run the same probe against each build. Set `BASE` to the checkout where you built `502a298` (0.26.7).

```sh
python bench/relief.py --backend wasm --badges --docs "$BASE/web"
python bench/relief.py --backend wasm --badges --docs web
node bench/relief-parity.mjs "$BASE"
```

The probe enables all static layers and places 500 personal markers at catalog points per tier. For the route goal, full tier and top view it prints the target count and two SHA-256 digests. Compare both columns in the same browser. The first covers the ordered targets, including groups and connector anchors. The second covers the terrain canvas, which includes markers and ground with the WASM backend. With WebGL the ground is on a separate canvas.

To measure the marker change alone, keep the 0.26.7 `web/src/layout.wasm` in both builds. The new search examines nearby cells of 32 CSS pixels. It keeps the original distances for labels and connectors. All 5,349 targets and 12 canvas images matched in Chromium 156 at 1280 × 800.

| Tier | Median paint, ms before → after | p95 paint, ms before → after |
| --- | ---: | ---: |
| I | 74.5 → 27.7 | 166.3 → 53.8 |
| II | 89.5 → 56.6 | 128.0 → 80.7 |
| III | 104.5 → 26.9 | 283.1 → 71.2 |
| IV | 105.6 → 56.0 | 210.2 → 154.7 |

These short samples cover eight turns, eight pan inputs and eight zoom inputs per tier, starting from the full tier. Paint time measures the render callback. The separate interval column includes browser scheduling. Use `--matrix` in place of `--badges` for repeated gestures at a route goal with 0, 100 and 500 notes. Few notes may be visible there even with 500 on the tier.

The Rust change handles shadow samples at the border separately from pixels with all six neighbours. The WASM file grew from 45,698 to 46,421 bytes. The terrain comparison matched 400 images and 40,000 picks across all tiers. Separate CPU runs varied enough that the table above makes no claim about shadow speed or hardware FPS.

### Measure personal marker heights

Run `npm run build` and `node bench/relief-heights.mjs`. The probe compares the 0.26.8 full scan with the height lookup in 0.26.9. Each pass starts cold with the route, then adds 0, 100 or 500 personal markers at evenly spaced catalog entries. It includes building the index, alternates which method goes first and checks every height against the full scan.

| Tier | 100 markers, ms before → after | 500 markers, ms before → after |
| --- | ---: | ---: |
| I | 9.6 → 2.6 | 35.0 → 3.7 |
| II | 12.9 → 5.5 | 57.0 → 7.7 |
| III | 5.9 → 2.9 | 29.3 → 3.4 |
| IV | 6.9 → 3.0 | 30.4 → 4.3 |

These are median user CPU times over ten runs per case after two warmups. A route alone skips the index. No speedup is assumed for that case. Markers far from a floor can still need a full scan.

Use the same `--badges` script on both builds to include drawing. It reports the first pass over personal markers on each tier and the median during 24 movement frames. In Chromium the first pass on tier I varied enough to reverse the result between runs. The table measures height lookup only. For desktop frame rates, run the gesture tests with hardware acceleration.

Across the four tiers, the 0.26.8 and 0.26.9 runs matched all 5,349 ordered targets in 12 views. The first nine canvas hashes matched. Tier IV matched when tested alone, but its three images differed after visiting tiers I–III. The reference build itself gave different images in the two sequences. Keep the tier order fixed and report canvas differences separately from target counts.

### Compare 2.5D geometry and item searches

To compare 0.26.7 with 0.26.6, run the following commands after building the current site.

```sh
base=$(mktemp -d)
git archive c4dee49 src types tsconfig.json tsconfig.build.json | tar -x -C "$base"
node_modules/.bin/tsc -p "$base/tsconfig.build.json" --typeRoots "$PWD/node_modules/@types"
python bench/relief_stream.py "$base/web/src/relief-gpu.js"
python bench/item_search.py --items "$base/web/src/items.js"
python bench/item_search.py
```

The 2.5D renderer used to group every eight successive triangles. A group could span several rooms, so even distant objects reached the GPU. The new groups grow until adding a triangle would take the floor area beyond eight metres on either axis. Large triangles stay intact. Keeping the export order preserves which surface wins at equal depth.

On Chromium 156 with SwiftShader, the probe compared 12 frames per tier and scenario at 384 × 240. All 240 framebuffer hashes, height picks and container picks matched. The counts below measure submitted geometry and index traffic.

| Scenario | Triangles before → after | Index bytes before → after |
| --- | ---: | ---: |
| Pan | 447,696 → 107,366 | 2,226,336 → 531,012 |
| Rotate | 423,352 → 98,394 | 5,080,224 → 1,180,728 |
| Toggle layers and change the height limit | 354,304 → 57,131 | 2,112,192 → 335,328 |
| Repeat a fixed view | 428,256 → 97,716 | 428,256 → 97,716 |
| Zoom | 636,203 → 335,753 | 6,393,924 → 2,788,524 |
| Total | 2,289,811 → 696,360 | 16,240,932 → 4,933,308 |

For frame intervals, run `python bench/relief.py --backend webgl2 --frames 12 --docs web --output <new-directory>` on each build. The desktop test used a 1280 × 800 viewport. We isolated the renderer by swapping only `relief-gpu.js`. The first pair ran in release order, the second in reverse. Each tier has 72 intervals per build, combining turns, pans and zooms. The table uses the nearest rank for p95. An earlier trial overlapped other browser tests and is excluded from these timings.

| Tier | Median interval, ms | p95 interval, ms |
| --- | ---: | ---: |
| I | 51.8 → 44.8 | 129.6 → 96.6 |
| II | 34.3 → 28.6 | 60.8 → 44.2 |
| III | 48.5 → 43.8 | 97.6 → 58.2 |
| IV | 27.2 → 30.4 | 41.1 → 43.3 |

Tier IV was slower in this short sample. We repeated that tier with `--tiers 4 --frames 48`, running the candidate first, the reference twice, then the candidate again. With 288 intervals per build, the median fell from 26.8 to 24.9 ms and p95 from 62.8 to 46.8 ms. Longer gestures cover more ground and different zoom levels. The two samples point in different directions. SwiftShader shares CPU time with the page, so these runs cannot establish a hardware GPU frame rate.

The item search probe opens **Guide → Items** at 1440 × 900, types and clears two queries in 12 input events and forces layout after each one. It checks the resulting IDs and order each time. In seven measured runs after warm-up, median time for the sequence fell from 414.5 to 119.6 ms. Each sequence created 1,049 new cards before and zero after. This measures filtering within the already open armor category. Changing categories or refreshing inventory still rebuilds the cards.

### Compare marker placement

Build the candidate as above. To reproduce the comparison with the last JavaScript sources, extract the old modules into an empty directory. Each probe reads the same game data from the current checkout.

```sh
base=$(mktemp -d)
git archive 04adfd8 package.json web/src | tar -x -C "$base"
node bench/layout.mjs "$base"
node bench/marker-motion.mjs "$base"
node bench/projected-markers.mjs "$base/web"
```

- **2D** compares every group, point and connector on four tiers at four zoom levels. Without a path it uses the original linear layout as a reference. The older layout has no connector flag.
- **2.5D** checks 288 layouts and measures 2,592 frames per size. Across three paired runs with Node 22.24.0 on a shared Linux runner, the median relative drop in p95 layout time was 10.9% at 1280 × 650 and 26.6% at 390 × 650. Results varied with CPU load.
- **3D** checks projected pixels and draw order for 96 camera poses per tier. All 60,935 projected markers matched. The sum of the four per-tier median CPU times fell by 44.3% in the middle of three paired runs. This measures selection, projection and sorting. Visibility rays, GPU work and drawing are outside the timed section.

### What each probe measures

`bench/run.py` defaults to 1920 × 1080, four tiers, one discarded warm-up and five runs of 120 animation ticks. The reports include individual observations and nearest-rank p50, p95 and p99 in milliseconds. Add `--extra-layers` to include interactions and potential encounters.

- **2D** enables the original 16 groups, furnishings and automatic loot. The probe finds the busiest 60 × 48 m neighbourhood on each tier, zooms from 4 to 20 pixels per metre and pans. Check that the centres, inputs and group counts match across builds. The `paintFloor` timer covers the grid and the cached or newly drawn floor. Run the same probe on both checkouts. Earlier `floorplan` samples only timed a redraw and cannot be compared with this timer. The layout estimate subtracts marker selection and painting from the marker stage. Paint measures synchronous work, including browser stalls.
- **2.5D** opens each tier at the route goal. The default sequence uses 16 turns, 16 pans and 16 wheel events. Compare the settled screenshots and target counts before interpreting paint times and frame intervals. See the [matrix workload](https://github.com/fadedDexofan/dargroth-atlas/blob/7a982506f2e6d598b08c2be195400d0f67d357c8/docs/PERFORMANCE.md#relief-and-marker-placement-in-0192) for runs with notes.
- **3D** opens the same tier twice, moves and turns at speed, then changes camera modes. Cold and warm refer to those two openings in a fresh context. The probe counts WebGL calls, submitted triangles, uploads and skipped ticks. It records GPU timings when the driver supports queries. Frame time covers the explorer callback and excludes deferred GPU work. Movement uses elapsed time, so paths can diverge when a browser stalls.

Use `python3 tests/lamp.py` to compare identical poses. The test reads WebGL pixels at X 109.365, Z 243.603, Y 9.328 after four abrupt turns. It compares a moving frame with a settled frame at the same pose and checks that disabling the lamp changes the image. It also checks rapid cut changes and times ten visibility rays. This bypasses input scheduling and cannot establish motion-to-photon latency. Run `python3 tests/motion.py` to check drawing resolution during movement.

### Live

The single [Live DLL](../companion/INSTALL.md) embeds the connection page and its dependencies. By default the map comes from GitHub Pages or a local site you choose. Exercise pairing with `python3 tests/live/web_session.py` and check how often 3D redraws during position updates with `python3 bench/live_view.py --check`. Both use simulated game data.

For `python3 bench/run.py 2d --live --tiers 1 --headed`, install the optional offline package with `Map/` and `World/` and load a hero on tier I. The command expects a map at `http://127.0.0.1:19747/`. With the DLL alone that address opens the connection page. The probe enables both loot filters, skips screenshots and disallows traces. Stage timings are unavailable because the probe cannot instrument the files served by the mod. Keep the results private. See [Unity timing](../companion/TESTING.md#measure-the-update-callback) for measuring the mod itself.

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

The camera audit uses the same Playwright tests and timing scripts for both builds. Only the site under `web/` changes. Both runs wait for the map to acknowledge pointer lock before sending the turn.

## Marker rendering in 0.26.2

Compare the same code with and without the marker sheet change, starting from `4015cec`. Build both checkouts and run this command from the candidate with the appropriate directory for each build.

```sh
python3 bench/run.py 2d --root PATH --software --size 1920x1080 --frames 60 --runs 2 --extra-layers --output OUTPUT
```

Chromium 156 on a shared Linux runner produced the same number of marker groups on all 480 measured frames. Each number below is p95 in milliseconds. The marker column times `paintPoints`, including any browser stalls during the call.

| Tier | Marker drawing before → after | Full frame interval before → after |
| --- | --- | --- |
| I | 16.8 → 3.4 | 75.9 → 88.5 |
| II | 18.5 → 3.2 | 119.0 → 143.7 |
| III | 27.2 → 3.1 | 103.1 → 61.5 |
| IV | 11.6 → 2.3 | 201.1 → 80.5 |

The old sheet discarded all 64 cells at capacity. The new one holds 144 and replaces one cell at a time. The [cache test](../tests/marker-sheet.test.ts) draws 90 cluster sizes twice in opposite order and checks that the second pass can reuse every glyph. The larger sheet trades memory for fewer redraws. Frame intervals varied across tiers. Repeat the full workload on a hardware-accelerated desktop to assess the 60 Hz target.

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

## Earlier measurements

The [benchmark archive](https://github.com/fadedDexofan/dargroth-atlas/blob/7a982506f2e6d598b08c2be195400d0f67d357c8/docs/PERFORMANCE.md) records the matched renderer runs and device assumptions from 0.16 through 0.26.1. Use the corresponding revision when reproducing a result.

## Container preparation in 0.26.3

Run `python bench/models.py --runs 2 --verify` to load each tier’s model pack in Chromium. Repeat with `--docs /path/to/old/web` on a built checkout of 0.26.2. Compare each tier’s digest across builds. The digest covers the selected models, texture references, UVs, positions, triangle indices, picking IDs and spatial trees. The last run per tier bypasses the worker to check the fallback.

We ran the probe four times on one shared Linux runner with Chromium 156. The build order was 0.26.2, 0.26.3, 0.26.3, 0.26.2. Each build had 16 measured loads, four per tier. The final 0.26.3 build sends compressed bytes to the room worker. The worker decompresses the pack, prepares the meshes and builds the Rust spatial index. All 672 model IDs and all four digests matched across builds and fallback runs.

| Main-thread work during model preparation | 0.26.2 | 0.26.3 |
| --- | ---: | ---: |
| Loads with a task lasting at least 50 ms | 16 of 16 | 1 of 16 |
| Longest task observed | 1,153 ms | 66 ms |
| Median elapsed time for a pack, including worker time | 934 ms | 771 ms |

A zero in `longest` means no task crossed the 50 ms reporting threshold. Elapsed time varied by tier and host load. The benchmark excludes WebGL upload, texture decoding and drawing. Use the 3D browser probe for full startup and frame times.

## 3D room bounds in 0.26.4

Run both builds with the same browser, GPU and data directory. Use a built 0.26.3 checkout for the first command. The scene data also changed in 0.26.4, so point both copies of `web/data` at the same version before comparing the renderer.

```sh
python bench/scenery.py --docs /path/to/old/web > /tmp/atlas-before.jsonl
python bench/scenery.py --compare /tmp/atlas-before.jsonl
```

The probe opens the scene at the first listed container on each tier, turns the camera in both directions and returns to its starting angle. It skips rasterizing intermediate loading frames, then draws the scene and shadows at 320 × 200. Each of the 16 frames yields a pixel digest and a digest of 63 ray queries, including misses. A difference fails the comparison. Browser versions, graphics drivers and texture changes can affect the pixel digest.

With Chromium 156 and the 0.26.3 scene files, the two builds gave identical results for all 16 frames and 1,008 queries. These totals count calls in the page, excluding worker threads.

| Work across four tiers | 0.26.3 | 0.26.4 |
| --- | ---: | ---: |
| Vertices passed to Three.js bounding sphere calculations, including loading | 10,193,417 | 16 |
| World matrix updates on static meshes in the measured frames | 26,936 | 0 |

The 16 remaining vertices belong to the four full-screen quads. The room worker still calculates bounding spheres. If it is unavailable the page does that work. Use the separate frame-time benchmark to evaluate smoothness on a desktop GPU.

## Map search

Build each revision separately. Run `python bench/search.py --all-tiers --docs web` against each build. This opens **Search → All tiers** in Chromium at 1440 × 900 with the Russian interface. It types `205877`, deletes one digit at a time, then restores and clears the full query. The script checks counts for all 15 states, including the 5,247 initial results and the single matching chest. Omit `--all-tiers` to run the tier I typing test at 390 × 844.

| Median after one warm-up, five runs | 0.26.10 | 0.26.11 |
| --- | ---: | ---: |
| Type six digits across four tiers | 85.0 ms | 46.9 ms |
| Remove six digits with Backspace | 285.6 ms | 94.8 ms |
| Clear the whole query | 123.9 ms | 28.6 ms |
| Type six digits on tier I | 25.8 ms | 17.4 ms |

These cloud measurements include synchronous layout. They exclude opening the dialog, time between inputs, painting and network traffic. Timings vary with host load. In an earlier baseline run the same clear took 81.1 ms. The dialog retains static rows it has already built until it closes, up to the full catalog. Live rows are rebuilt on updates. See [the browser journey](../tests/search_journey.py) for exact IDs, tier changes, focus and a simulated Live refresh.

## Calculator

Build 0.26.11 and the current revision in separate directories. Run `python bench/calculator.py path/to/old/web web`. At 1366 × 768 the test picks the same armor in both English catalogs, enters and clears two weights over 12 edits, forces layout and compares all 15 displayed values and differences after each edit.

In Chromium on the cloud CPU, the median for the 12 edits fell from 33.8 to 16.2 ms over seven runs after warm-up. A DOM observer counted 700 element insertions in the original panel and zero in the updated one. The comparison excludes initial loading, painting and the gaps between input events.
