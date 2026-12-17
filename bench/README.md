# Measuring Atlas performance

Start with the view that feels slow. Check the frame interval first. This includes time the browser spends waiting between draws. A short JavaScript callback can still leave you waiting for the GPU.

The desktop target is a frame interval of 16.7 ms or less at p95 on a 60 Hz display. Report misses by tier. For phones, check that gestures work and text remains readable while moving. The desktop target applies to hardware-accelerated rendering on a computer.

## Run a benchmark

Record your CPU, GPU, screen refresh rate, OS and browser. Keep the window in the foreground, close other heavy jobs and use the same power mode for both builds. Check the renderer in the 3D JSON. Compare SwiftShader runs separately from hardware runs.

```sh
mise install
mise run setup
mise run build
mise exec -- uv run --locked python -m playwright install chromium
```

Run these commands in a shell with [mise activated](https://mise.jdx.dev/getting-started.html). In a POSIX shell, run `source .venv/bin/activate` to use the locked Playwright installation for the Python commands below.

Choose a row for a quick check. The Node commands measure CPU work in isolation.

| View | Browser | CPU |
| --- | --- | --- |
| 2D | `python bench/run.py 2d --headed --output bench-results/2d` | [Marker placement](#compare-marker-placement) |
| 2.5D | `python bench/relief.py --docs web --output bench-results/relief` | `node bench/raster.ts` |
| 3D | `python bench/run.py 3d --headed --output bench-results/3d` | `node bench/scene.ts web` |

Use one copy of the probes for both builds. Pass a checkout containing `web/` to `run.py --root` or the site directory itself to `relief.py --docs`. Choose a fresh output directory for each run. The interaction probes block service workers to avoid stale code. The first-load probe starts with an empty browser context and allows registration. The smoke suite checks offline reloads separately. Reserve `run.py --trace` for a separate diagnostic run.

## Compare builds

Use one baseline for the whole run. [Renderer audit](../.github/workflows/audit.yml) resolves the last successful GitHub Pages deployment once, skipping the candidate itself. It stops if there is no distinct release. Record both commit IDs with the results. Use an authenticated [GitHub CLI](https://cli.github.com/) to repeat this locally.

```sh
release=$(bash tools/latest-pages.sh) || exit 1
git rev-parse HEAD
echo "$release"
BASE=$(mktemp -d)
git fetch origin "$release"
git worktree add --detach "$BASE" "$release"
(cd "$BASE" && npm ci --ignore-scripts && npm run build)
mkdir -p bench-results
```

Keep both sites unchanged until the comparison ends. Check the input data, camera paths and output digests before comparing timings. If the probe changes, repeat both runs. Remove the temporary checkout with `git worktree remove "$BASE"` afterwards.

### First map load

Serve both builds from the same host with the same protocol, compression, cache policy and response headers. Give each build its own path and include the trailing slash. For example, to compare two HTTPS paths on a local test server with a trusted certificate, run the following from the repository root.

```sh
BASE_URL=https://localhost:8443/base/ CANDIDATE_URL=https://localhost:8443/candidate/ \
  mise exec -- uv run --locked python bench/first_open.py --rounds 8 \
  --journal bench-results/first-open.jsonl > bench-results/first-open.json
```

Chromium opens a fresh 1440 × 900 context at device scale 1 for every navigation. The probe emulates 50 Mbit/s down, 10 Mbit/s up and 40 ms of latency. Each round opens both languages on both builds, reversing the order on alternate rounds. The probe checks the map canvas, the selected language and the data requests for all four tiers. A blank canvas fails the run.

In `summary`, compare median milliseconds from navigation to enabled controls (`unlocked`) and to the second animation callback after that (`painted`). The latter gives the browser an opportunity to paint. It cannot tell you when the display refreshed. `bytes` counts encoded bodies for requests that transferred data by that callback. Check `samples[].repeats` for duplicate paths. Background downloads that finish later are outside this measurement.

The optional journal saves each finished sample. Pick a new file for each run. On a timeout, inspect the last completed sample and the console and request details printed to stderr. Rerun the full comparison after investigating the failure.

On a local HTTPS server with HTTP/2 and gzip, Chromium 156 painted the first map sooner in all 16 pairs. The first canvas samples matched within each language. The page recorded one transfer per path up to the measured frame. The service worker also fetched resources to save the offline copy. These requests appear in server logs and fall outside the page’s transfer count. Times below are medians over eight fresh starts per cell.

| Interface | 0.30.1 | 0.30.2 | Change |
| --- | ---: | ---: | ---: |
| English | 1,457 ms | 1,199 ms | −17.7% |
| Russian | 1,535 ms | 1,124 ms | −26.8% |

### Download size on the first visit

In Chromium 156, opening the English map and saving the offline copy transferred **44% fewer bytes** when the installer reused files that matched their SHA-256 digests. Both runs served the same 126 required resources from the 0.30.2 release candidate. Only the service worker differed.

| Install policy | GETs | Repeated URLs | Gzip body bytes |
| --- | ---: | ---: | ---: |
| Reload every file | 225 | 97 | 6,113,887 |
| Reuse verified files | 128 | 0 | 3,422,568 |

To repeat the comparison, serve the built site over HTTP/1.1 on `127.0.0.1` with gzip level 6, `Cache-Control: public, max-age=600`, strong ETags and `Vary: Accept-Encoding`. For the control, use the previous installer's `cache: 'reload'` policy with the same file list. In a fresh browser profile for each run, open `?lang=en` and count successful GET requests and compressed response bodies in the server log through worker activation. Check all 126 cached entries against the build. Count repeated URLs with query strings intact. The initial query, directory URL and `index.html` are three addresses for the same HTML.

Both `/` and `/dargroth-atlas/` gave these counts. Opening `?lang=en&second=1` in the same profile transferred one HTML response of 14,094 bytes in each case. These figures include the service worker and exclude HTTP headers and optional 3D downloads. The first frame appears before installation finishes. A failed update can download files again when the installer retries without HTTP validators.

### Geometry and software relief

```sh
python bench/compare.py "$BASE" . --output bench-results/geometry.jsonl
node bench/relief-parity.ts "$BASE"
```

The geometry probe alternates build order over five rounds. Both rasterizers draw the same current schematic, including the bell and furniture supports. Scene and raster digests must match throughout. The p95 and p99 of five build samples both equal the maximum. The parity probe compares rendered colours and picking results.

For the software renderer, run `node bench/raster.ts "$BASE"` and `node bench/raster.ts .` in separate processes on the same machine. Repeat in reverse order. Check all four image and picking digests before comparing the results.

To isolate camera position, use `node bench/raster.ts "$BASE" .`, then `node bench/raster.ts . "$BASE"`. The probe alternates the builds at each pose. Each draws first twice in the four measured sweeps. A difference in the digests stops the run. The last line gives the median of the individual frame differences, second argument minus first. Reverse the sign when reversing the arguments.

| Software relief on Linux, four tiers at 640 × 360 | 0.30.1 | 0.30.2 |
| --- | ---: | ---: |
| Median CPU time per frame | 10.84 ms | 10.74 ms |
| p95 | 18.92 ms | 18.89 ms |
| p99 | 28.46 ms | 37.13 ms |
| CPU time for 256 frames | 2.93 s | 2.97 s |

Each row is the median of that statistic across 18 runs, with both builds in each process. All four image and picking digests matched in every run. The typical frame took about the same time. The p99 went up in 10 runs and down in eight. In the final six runs the median p99 rose from 79.77 to 85.90 ms. The cause of these spikes is still unknown.

Each tier has 16 warm-up frames and 64 measured frames. Timings include hashing the image and exclude picking, browser composition and GPU drawing. Use the browser probe above to check frame rate.

Check re-entry separately. In a stress test that recreated the renderer every frame, tier IV at 3 pixels per metre slowed after 210 fresh pairs. Starting on tier IV did not reproduce it. In Chromium, eight trips through the four tiers with WebGL disabled produced matching frames and picks. After returning to 2D and collecting garbage, none of the 32 frame buffers remained in use.

### Wall sections in 3D

Build both sites and run the two probes separately.

```sh
node bench/sections.ts "$BASE/web"
node bench/sections.ts "$BASE/web" --dense
```

The first probe uses tier III rooms around X 94, Z 139.7. The dense case includes every wall batch from tier IV cells whose origins lie within 32 m of X 192, Z 336. It includes offscreen walls, so expect more work than a typical camera view.

Each probe decodes the current rooms once and gives both renderers the same data at a cut height of 2.8 m. It checks the vertex and index hashes against the release in forward and reverse room order. Both orders must give the same mesh.

The probe alternates which renderer runs first. It skips six warmups and reports median and p95 over 30 calls per renderer. These timings cover the wall section calculation only. Worker messages, the spatial index, texture loading and GPU drawing contribute to the time a player waits.

### Browser interaction

The camera audit runs each checkout’s own `tests/frame_stats.py` and `tests/explorer.py` against its built site. A regression test for a newly fixed bug belongs to the candidate. To compare performance, both jobs run the candidate’s `bench/run.py` with the same camera paths and settings. Only `--root` changes.

```sh
python bench/journey.py "$BASE/web" web --tiers 1234 > bench-results/frames.jsonl
python bench/summarize.py bench-results/frames.jsonl
```

The browser job runs each tier separately. It uses Chromium at 390 × 844, software Canvas and SwiftShader, with all marker groups requested. Each pair starts with a new context. The two load times include page navigation and waiting for the route buttons. The second is a reload with the HTTP cache available. Service workers are blocked to keep each renderer on its own revision.

The harness prepares the instrumented modules before starting navigation. The test sends 26 wheel events per view, discards two warmups and checks that the camera changes. It measures intervals between synchronous draw callbacks and the delay from synthetic input to the end of the draw callback. The 3D counter excludes skipped draws. Neither timing measures display presentation. Entry includes the Playwright click and the wait for a visible canvas or the ready state. The report gives median percentiles across five runs and totals over 16.67 and 33.33 ms. Heap is the largest sampled JS heap across those runs. It excludes textures, GPU memory and native browser allocations.

The camera audit uses the same Playwright tests and timing scripts for both builds. Only the site under `web/` changes. Both runs wait for the map to acknowledge pointer lock before sending the turn.

### Full tier IV with 500 notes

Run the candidate’s probes against the release and candidate sites.

```sh
python bench/overview.py "$BASE/web" web --output bench-results/paired
python bench/overview.py "$BASE/web" web --output bench-results/repeat
python bench/overview_report.py bench-results/paired bench-results/repeat
python bench/relief_pan.py --docs "$BASE/web" --output bench-results/old-pan
python bench/relief_pan.py --docs web --output bench-results/new-pan --compare bench-results/old-pan
python bench/relief_targets.py --docs "$BASE/web" --output bench-results/old
python bench/relief_targets.py --docs web --output bench-results/new
node bench/relief-parity.ts "$BASE"
```

`relief_pan.py` checks for avoidable jumps in personal notes and repeated WebGL terrain draws. It also checks that each marker centre is visible and selectable. The WebGL pass requires at least 12 of 16 moves to reuse the terrain. The log lists each redraw with its move number, input-to-frame time and whether the terrain had a margin for panning. Delays of 180 ms or more can allow the view to settle mid-drag. These diagnostics leave the reuse threshold unchanged. The second run compares the order, membership and screen coordinates of game groups and route numbers across the drag, reversal and stop. It checks each frame’s list of visible notes separately, since personal notes can change groups near the edges.

The Map checks omit `--output` and run the same probes without writing files. Pass `--output DIR` to save PNG and JSON captures for a manual comparison. `relief_pan.py --compare DIR` also checks a previous capture without writing new files.

Both builds must pass `relief_targets.py`. Keep the JSON and screenshots for both builds. The files pair by language, viewport width and tier. Compare the full `points` lists, then check that every original note in `names` is still present. The script clicks or taps the largest group. It then calls the pointer handlers for every group and checks each title and the return to the first note.

The timing probe opens all static layers, places 500 notes at evenly spaced catalog entries and starts each gesture at **Full tier**. It records the opening render separately, warms up with eight frames per gesture and alternates build order across five pairs. Each pair must reproduce the same camera coordinates, scale and angles on each of 32 frames per gesture. Each series pools 160 samples per build and gesture. The report checks both series together and uses ranks 160 and 304 of 320 samples. It also reports the range of the ten individual p95 values (rank 31 of 32). Paint measures the render callback. The interval includes browser and graphics work between callbacks. For a desktop run, add `--headed`, check the reported renderer and record the display refresh rate.

For room traces, repeat with `WEB="$BASE/web"` and `WEB=web`. Set `OUT` to a fresh output directory each time. Run one browser at a time.

```sh
python bench/relief.py --docs "$WEB" --backend webgl2 --matrix --output "$OUT/matrix"
python bench/relief.py --docs "$WEB" --backend webgl2 --tiers 4 --frames 120 --output "$OUT/tier4"
```

### Check crowded 2.5D views

```sh
python bench/relief.py --backend wasm --badges --docs "$BASE/web"
python bench/relief.py --backend wasm --badges --docs web
node bench/relief-parity.ts "$BASE"
```

The probe enables all static layers and places 500 personal markers at catalog points per tier. For the route goal, full tier and top view it prints the target count and two SHA-256 digests. Compare both columns in the same browser. The first covers the ordered targets, including groups and connector anchors. The second covers the terrain canvas, which includes markers and ground with the WASM backend. With WebGL the ground is on a separate canvas.

### Measure personal marker heights

Run `node bench/relief-heights.ts`. The probe compares an independent full scan with the current height lookup. Each pass starts cold with the route, then adds 0, 100 or 500 personal markers at evenly spaced catalog entries. It includes building the index, alternates which method goes first and checks every height against the full scan.

### Compare 2.5D geometry and item searches

```sh
python bench/relief_stream.py "$BASE/web/src/relief-gpu.js"
python bench/item_search.py --items "$BASE/web/src/items.js"
python bench/item_search.py
```

### Return to item locations

```sh
mise exec -- uv run --locked python bench/item_search.py --return-from-map --docs "$BASE/web"
mise exec -- uv run --locked python bench/item_search.py --return-from-map --docs web
```

Repeat the pair in reverse order. The probe opens **Guide → Items → All items**, searches for `i` (346 cards), opens the coin locations and visits chest #181731. Each run discards two warmups and measures 14 returns from the chest. It checks focus on that same location, then closes the list and verifies the query and the coin button’s focus.

`layout` measures the time from activating the back arrow until the browser can report the list height. `next` includes the wait for the next animation callback. Compare the same query and chest on both builds and report any change in the number of destinations.

In Chromium 156, we ran two pairs of tests and reversed the order for the second pair. The 28 measured returns per build kept all 346 cards. The number of coin locations rose from 16 to 20.

| Return from chest #181731 | 0.30.1 median | 0.30.2 median | 0.30.1 p90 | 0.30.2 p90 |
| --- | ---: | ---: | ---: | ---: |
| List laid out | 125 ms | 69 ms | 181 ms | 118 ms |
| Next animation callback | 149 ms | 90 ms | 202 ms | 158 ms |

### Compare marker placement

```sh
mise run bench:markers -- "$BASE"
```

Check the position and membership of 2D groups, moving 2.5D markers and the order and projected pixels of 3D markers. The 3D probe excludes visibility rays, GPU work and drawing.

### What each probe measures

`bench/run.py` defaults to 1920 × 1080, four tiers, one discarded warm-up and five runs of 120 animation ticks. The reports include individual observations and nearest-rank p50, p95 and p99 in milliseconds. Add `--extra-layers` to include interactions and potential encounters.

- **2D** enables the original 16 groups, furnishings and automatic loot. The probe finds the busiest 60 × 48 m neighbourhood on each tier, zooms from 4 to 20 pixels per metre and pans. Check that the centres, inputs and group counts match across builds. The `paintFloor` timer covers the grid and the cached or newly drawn floor. Run the same probe on both checkouts. The layout estimate subtracts marker selection and painting from the marker stage. Paint measures synchronous work, including browser stalls.
- **2.5D** opens each tier at the route goal. The default sequence uses 16 turns, 16 pans and 16 wheel events. Compare the settled screenshots and target counts before interpreting paint times and frame intervals. Each gesture reports nearest-rank p50 and p95 for paint and interval. With 16 samples the p95 is the slowest frame. Use `--matrix` for five measured runs with 0, 100 and 500 notes per tier.
- **3D** opens the same tier twice, moves and turns at speed, then changes camera modes. Cold and warm refer to those two openings in a fresh context. The probe counts WebGL calls, submitted triangles, uploads and skipped ticks. It records GPU timings when the driver supports queries. Frame time covers the explorer callback and excludes deferred GPU work. Movement uses elapsed time, so paths can diverge when a browser stalls.

Use `python tests/lamp.py` to compare identical poses. The test reads WebGL pixels at X 109.365, Z 243.603, Y 9.328 after four abrupt turns. It compares a moving frame with a settled frame at the same pose and checks that disabling the lamp changes the image. It also checks rapid cut changes and times ten visibility rays. This bypasses input scheduling and cannot establish motion-to-photon latency. Run `python tests/motion.py` to check drawing resolution during movement.

### Live

The single [Live DLL](../companion/INSTALL.md) embeds the connection page and its dependencies. By default the map comes from GitHub Pages or a local site you choose. Exercise pairing with `python tests/live/web_session.py` and check how often 3D redraws during position updates with `python bench/live_view.py --check`. Both use simulated game data.

For `python bench/run.py 2d --live --tiers 1 --headed`, install the optional offline package with `Map/` and `World/` and load a hero on tier I. The command expects a map at `http://127.0.0.1:19747/`. With the DLL alone that address opens the connection page. The probe enables both loot filters, skips screenshots and disallows traces. Stage timings are unavailable because the probe cannot instrument the files served by the mod. Keep the results private. See [Unity timing](../companion/TESTING.md#measure-the-update-callback) for measuring the mod itself.

## Containers and room bounds

Run `python bench/models.py --runs 2 --verify` to load each tier’s model pack in Chromium. Repeat with `--docs "$BASE/web"`. Compare each tier’s digest across builds. The digest covers the selected models, texture references, UVs, positions, triangle indices, picking IDs and spatial trees. The last run per tier bypasses the worker to check the fallback.

```sh
python bench/scenery.py --docs "$BASE/web" > bench-results/rooms.jsonl
python bench/scenery.py --compare bench-results/rooms.jsonl
```

## Map search

Run `python bench/search.py --all-tiers --docs web` and repeat with `--docs "$BASE/web"`. This opens **Search → All tiers** in Chromium at 1440 × 900 with the Russian interface. It types `205877`, deletes one digit at a time, then restores and clears the full query. The script checks counts for all 15 states, including 5,265 initial results (5,247 without the 18 pouches) and the single matching chest. Omit `--all-tiers` to run the tier I typing test at 390 × 844.

In Chromium 156 the median for the six input events was 42.8 ms on 0.30.1 and 43.4 ms on 0.30.2, with 10 samples per build. The new search handled 18 more results at a similar cost.

## Calculator

Run `python bench/calculator.py "$BASE/web" web`. At 1366 × 768 the test picks the same armor in both English catalogs, enters and clears two weights over 12 edits, forces layout and compares all 15 displayed values and differences after each edit.
