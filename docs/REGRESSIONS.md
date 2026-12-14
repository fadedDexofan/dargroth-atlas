# Replaying fixed defects

The starting point was `27802f6` (0.24.0). `git log --reverse --oneline 27802f6` lists all 60 reachable commits. The table records 20 checks that failed on the parent of a fix, passed on that fix and passed on the current implementation. Nine commits have direct before-and-after evidence. A single release commit can include several fixes.

## Results

| Fix | Checks | Observed on the parent | Required result |
| --- | ---: | --- | --- |
| `fdcedf9` | 1 | The canvas left the default touch action enabled after a tap. | Cancel the follow-up action so it cannot activate the route sheet. |
| `a477f65` | 1 | Chest 181008 had zero clearance between the metal and wood at the crown. | Metal stands over 2 mm above the wood on all 189 upright chest proxies across four tiers. |
| `32655c6` | 1 | Selecting a door opened the quest action that shared its transform. | Both selections resolve to the requested group and ID. |
| `a829fa1` | 1 | A failed floor import queued a second job. | Fall back to direct drawing after one job. |
| `c8ba86b` | 1 | A tap chose the first badge 13 pixels away over a second one 9 pixels away. | Hit the nearer badge in either insertion order. |
| `eeead8d` | 2 | Reversed pair labels overlapped at a one-pixel gap. A corner target extended outside the canvas. | Separate the hit circles at each gap from 1 to 47 pixels. Keep visible targets inside the viewport and clear of controls in the five tested positions. |
| `7ffbe6b` | 1 | Enabling interactions dropped a previously selected secret. | Switching one category preserves other individual selections. The test checks all 170 combinations of category, initial group and switch state. |
| `b4b4a8d` | 3 | A slow probe returned a dash. Simulated streaming turned a stationary 63 FPS sample into 7 FPS. Idle expiry cleared it. | Continuous probes report a rate even at long intervals. Streaming and idle expiry preserve the last stationary measurement. |
| `afda1b5` | 5 | Truncated marker and invalid mesh input trapped. An incomplete tree record, a zero-size frame and fractional scene flags were accepted. | Reject malformed input using the [WASM return values](RUST.md#buffer-contract). |
| `afda1b5` | 4 | Material 256 and zero scale were accepted. A span beyond the viewport and a ray batch one over capacity trapped. | Reject each field independently. Report oversized batches as errors and empty batches as misses. |

The [history tests](../tests/history.test.mjs) add 14 checks. The worker case comes from [floor-cache.test.mjs](../tests/floor-cache.test.mjs) and the first five WASM cases from [wasm.test.mjs](../tests/wasm.test.mjs). In a test with several assertions the parent result records the first failure only.

## Reproduce

Use Node 22.15 or newer on the Node 22 line for synchronous module hooks. The recorded run used 22.24.0. From the project root run

```sh
node --test tests/history.test.mjs tests/wasm.test.mjs tests/floor-cache.test.mjs
```

This also runs two other worker tests. For historical comparisons use a checkout with full Git history. The following commands write a separate directory per revision under a temporary directory. They execute the same tests on the actual JS or WASM files from Git. The four chest catalogs are byte-identical between `a477f65^`, `a477f65` and `27802f6`. Run from the repository root to use those inputs.

```sh
set -eu
out=$(mktemp -d)
echo "Replay logs in $out"
replay() {
  fix=$1 suite=$2 count=$3
  shift 3
  pattern="^$fix "
  case "$suite" in
    floor-cache) pattern='interrupted worker import' ;;
    wasm) pattern='.' ;;
  esac
  for rev in "$fix^" "$fix"; do
    dest="$out/$rev-$suite"
    mkdir -p "$dest/tests" "$dest/web/src"
    cp package.json "$dest/"
    cp "tests/$suite.test.mjs" "$dest/tests/"
    dir=docs
    if [ "$rev" = afda1b5 ]; then dir=web; fi
    for file in "$@"; do
      git show "$rev:$dir/src/$file" > "$dest/web/src/$file"
    done
    status=0
    node --test --test-reporter=tap --test-name-pattern="$pattern" \
      "$dest/tests/$suite.test.mjs" >"$dest/result" || status=$?
    echo "$rev $suite"
    grep -E '^not ok|^  error:|^# (pass|fail)' "$dest/result"
    if [ "$rev" = "$fix" ]; then
      test "$status" = 0
      grep -qx "# pass $count" "$dest/result"
    else
      test "$status" = 1
      grep -qx "# fail $count" "$dest/result"
      test "$(grep -Ec "^  (code: 'ERR_ASSERTION'|name: 'RuntimeError')" "$dest/result")" = "$count"
    fi
  done
}
replay fdcedf9 history 1 gestures.js
replay a477f65 history 1 containers.js
replay 32655c6 history 1 markers.js
replay a829fa1 floor-cache 1 floor-cache.js viewport.js
replay c8ba86b history 1 markers.js comparison.js
replay eeead8d history 2 comparison.js
replay 7ffbe6b history 1 interactions.js comparison.js
replay b4b4a8d history 3 frame-stats.js
replay afda1b5 history 4 core.js layout.wasm
replay afda1b5 wasm 5 core.js layout.wasm
```

Inspect the reported test names, error details and WASM stacks in each `result` file against the table. A broken import, test runner failure or unrelated assertion does not establish a regression.

The gesture test uses a cancelable event. The marker tests run the application's selection code and stop before rendering the card. The pair tests inspect the targets written by the draw function with a stub canvas. The FPS tests supply timestamps, a timer and DOM substitutes. These checks establish specific decisions in the code. They cannot measure real frame rates, visual overlap in arbitrary scenes or the behavior of Safari on a physical phone.

## Coverage limits

The remaining 51 revisions are grouped by their main subject. This is an inventory of reviewed history. It cannot establish the number of defects hidden in release commits or bugs fixed outside Git.

| Revisions | Coverage still needed |
| --- | --- |
| `5c0b559` through `55e99a8` (14 commits) | Initial imports, setup, run tracking and Live state. The first import has no earlier app to replay. Reproducing older save and game states would need version-matched fixtures. |
| `89ce1cb`, `0cc2d6b`, `81f4e1d`, `be30a8a`, `1cd1a40` | Historical control sizes, item display and wording of route clues. Check current behavior with the browser and translation suites. |
| `9835384` through `3ba53e2` (7 commits) | Room restoration, floor seams, stacked picks, wall tops, contours and localization. The camera and asset formats changed. Replaying their full scenes requires the matching historical renderer and data. |
| `605e787`, `262bc97`, `ae44f8c`, `45646cf` | Lighting and layout changes require matched renders. The WASM permission fix changed the build recipe. The Git file already had mode 100644 on the parent. |
| `aaf56f7` through `84c9372` (8 commits), `12386da` | Scene exports, loot, floors beneath chests, asset packs and streaming. Chest clearance above tests the lid only. |
| `2742e21` through `be93b7f` (11 commits) | Deep marker projection, changing camera controls, mobile layout, guide links, GPU fallback and performance. Current browser checks cover some of these journeys. No historical comparisons for these revisions are counted here. |
| `27802f6` | Rust test configuration and mutation coverage. See [Rust checks](RUST.md#testing-boundaries). |

No legacy runtime or data migration is needed for the replay. A fresh shallow CI checkout runs the current tests alone.
