# Working on Dargroth Atlas

## Website

Use Python 3.9+ and Node.js 22. No frontend build or npm install is required.

```sh
git clone https://github.com/fadedDexofan/dargroth-atlas.git
cd dargroth-atlas
python3 start.py
```

Check [Russian](http://127.0.0.1:8080/?lang=ru) and [English](http://127.0.0.1:8080/). GitHub Pages serves `main/docs` under `/dargroth-atlas/`. Keep URLs relative.

- Start at `docs/src/main.js`. Map rendering uses `map.js`, `markers.js`, `interiors.js`, `relief.js`, `relief-gpu.js` and `surface.js`.
- The relief mesh comes from `crates/atlas-layout/src/mesh.rs`. Rebuild with `npm run wasm`. Run `python tests/relief_gpu.py` to compare both renderers and exercise context loss under SwiftShader.
- `catalog.js` loads `docs/data/v0.4/`. Write UI and catalog content in English and update `ru.json` for Russian. [Rebuild scene layers](tools/README.md) only when the underlying data changes.
- `profiles.js` separates shareable plans from private backups. Test the current plan and backup formats. Only the latest release is supported. Do not add compatibility shims or migrations.
- List new web assets in `docs/sw.js`. Check their content types in `companion/WebAssets.cs` and rebuild Live after UI changes.

## Language and data

Write source code, comments, test fixtures and documentation in English. Keep Russian text in localization data and `README.ru.md` only. The English page works without a translation file. A missing message or an unsupported locale falls back to English. Keep labels out of the Live protocol. For example, `journal.supplies.coins` always carries a number. The tracker chooses the label. Preserve the slot order in `supplies.js` so missing readings cannot shift pinned counters.

For an additional UI language, register its code in `locales.js`, add its dictionary next to `ru.json`, register it in the offline cache and extend the browser tests. Use the English message as a dictionary key. Object IDs, saved profiles and links must work across locales. The item search index is independent of interface translations.

## Checks

From the repository root, with [uv](https://docs.astral.sh/uv/) installed, run

```sh
npm ci --ignore-scripts
npm run check
npm test
uv run --with-requirements requirements-dev.txt ruff check .
uv run --with-requirements requirements-dev.txt ruff format --check .
uv run --with-requirements requirements-dev.txt clang-format --dry-run --Werror companion/*.cs
python3 tests/export_message.py
uv run --with playwright==1.62.0 python -m playwright install chromium firefox webkit
for browser in chromium firefox webkit
do
    BROWSER="$browser" uv run --with playwright==1.62.0 python tests/smoke.py || exit 1
done
```

Use `npm run format` for web sources, `ruff format .` for Python and `clang-format -i companion/*.cs` for the mod. Generated map data and the bundled Three.js distribution use their own build tools.

Run `python tests/shared_points.py` with each browser for the search, layer and spoiler checks. Run `python tests/interaction_view.py` in Chromium to click a secret wall outside its marker and follow the paired door back to the plan. Run `python tests/layers_view.py` in Chromium to check shared filters, compare every tier I object ID with the 3D overview and cycle a group by clicking its counter. For a CPU-only differential check of marker order, run `node bench/candidates.mjs`.

The browser suite starts a local server under a subpath and covers offline reload, plan transfer, backups and simulated Live data. Set `CHROMIUM` to use a local Chromium executable.

For a layout review, run `BROWSER=webkit uv run --with playwright==1.62.0 python tests/ui_review.py > review.jsonl`. Repeat with Chromium and Firefox. Inspect `issues`, `clips` and any Russian text in English views across seven widths. The language picker keeps its native label.

Run `uv run --with playwright==1.62.0 python tests/explorer.py` for the Chromium WebGL journeys. These cover movement on four tiers, a container round trip, offline reopening and touch input. The automated tests use SwiftShader.

The local Three.js subset includes its MIT notice. To regenerate it, run `sh tools/build_three.sh` from the repository root with npm installed. Keep the generated module in Git so the site needs no CDN. When changing room packs, bump the cache version in `docs/sw.js`.

## Renderer and companion tests

The checked-in WebAssembly module keeps the site usable from a static server. Rebuild it after changing the Rust placement engine. See [performance measurements](PERFORMANCE.md) for the browser scenarios.

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt,clippy --target wasm32-unknown-unknown
cargo +1.100.1 fmt --all --check
cargo +1.100.1 clippy --locked --all-targets -- -D warnings
cargo +1.100.1 test --locked
RUSTUP_TOOLCHAIN=1.100.1 npm run wasm
git diff --exit-code -- docs/src/layout.wasm
dotnet run --project tests/live -c Release
```

The .NET 8 test project uses simulated Unity objects. The game mod still targets .NET Framework 4.7.2.

## Build Live

Use the .NET SDK and the Managed directory from your own Unity Mono installation of Spark in the Dark 0.4.

```sh
python3 tools/package_live.py --managed "/path/to/sid.app/Contents/Resources/Data/Managed" --world docs/data/v0.4/world
```

Build from the checkout you intend to release. The optional `--dll` flag packages a prebuilt binary under the checkout’s version without verifying its contents. Use it only for a verified build of that same revision. Omit `--world docs/data/v0.4/world` for the basic reconstruction. The ZIP in `dist/` includes the DLL, instructions and checksums. Follow the [installation guide](companion/INSTALL.md) to test in game. Keep game binaries, scene exports, logs and saves out of Git.
