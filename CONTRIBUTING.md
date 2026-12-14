# Working on Dargroth Atlas

## Code and game content

Submit only code you can contribute under the [MIT license](LICENSE). Keep new game exports, DLLs, textures, models, saves and logs out of commits and issue attachments. For a data correction, include the game version, tier, marker ID and a description of what you observed. See the [scope and third-party notices](web/NOTICE.txt).

## Where to work

| Path | Responsibility |
| --- | --- |
| [web](web/) | Static site, JS modules, styles, service worker and versioned map data |
| [crates/atlas-render](crates/atlas-render/) | Marker placement, relief geometry, rasterization, scene queries |
| [crates/atlas-wasm](crates/atlas-wasm/) | Browser entry points and buffer ownership |
| [companion](companion/) | Live game integration and loopback server |
| [docs](docs/) | Player and engineering guides |
| [tests](tests/) and [bench](bench/) | Integration checks and performance comparisons |
| [tools](tools/) | Importers, data builders and packaging |

## Release checklist

- Keep changes focused. Use [Conventional Commits](https://www.conventionalcommits.org/), for example `fix(ui): fit both versions on small screens`.
- Update the affected guides and [roadmap](docs/ROADMAP.md) with the change. Distinguish browser checks and simulated Live sessions from tests in the game.
- Match the Atlas version in the package, page title, header and Live project. Set the game version to the build used to check the data. Refresh the README badge files with `npm run badges` and update the image descriptions in both languages. Run `npm run badges -- --check`.
- When the views change, check the six README screenshots in both languages. Start on tier I at the camp and search for chest `205877` in 2.5D and 3D. Check the contents and the version labels before replacing the captures.

## Website

Use Python 3.9+ and Node.js 22. No frontend build or npm install is required.

```sh
git clone https://github.com/fadedDexofan/dargroth-atlas.git
cd dargroth-atlas
python3 start.py
```

Check [Russian](http://127.0.0.1:8080/?lang=ru) and [English](http://127.0.0.1:8080/). After the checks pass on `main`, GitHub Actions publishes only `web/` under `/dargroth-atlas/`. Keep URLs relative.

- Start at `web/src/main.js`. Map rendering uses `map.js`, `markers.js`, `interiors.js`, `relief.js`, `relief-gpu.js` and `surface.js`.
- The relief mesh comes from `crates/atlas-render/src/mesh.rs`. Rebuild with `npm run wasm`. Run `python tests/relief_gpu.py` to compare both renderers and exercise context loss under SwiftShader.
- `catalog.js` loads `web/data/v0.4/`. Write UI and catalog content in English and update `ru.json` for Russian. [Rebuild scene layers](tools/README.md) only when the underlying data changes.
- `profiles.js` separates shareable plans from private backups. Test the current plan and backup formats. Only the latest release is supported. Do not add compatibility shims or migrations.
- List new web assets in `web/sw.js`. Check their content types in `companion/WebAssets.cs` and rebuild Live after UI changes.

### Type checking

Use `npm run typecheck` after `npm ci --ignore-scripts`. The strict TypeScript project checks 19 modules with JSDoc and emits no files. See the [browser inventory](docs/WEB.md) for the scope and remaining work. Add a module to [tsconfig.json](tsconfig.json) when its inputs and return types are covered. Keep browser imports relative and ending in `.js`. A future move to `.ts` needs one compiled site for the browser tests, Pages and the embedded Live resources.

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

The local Three.js subset includes its MIT notice. To regenerate it, run `sh tools/build_three.sh` from the repository root with npm installed. Keep the generated module in Git so the site needs no CDN. When changing room packs, bump the cache version in `web/sw.js`.

## Renderer and companion tests

Install [Task](https://taskfile.dev/) 3.55.0, rustup and [cargo-nextest](https://nexte.st/docs/installation/) 0.9.152. The repository pins the compiler, components and WebAssembly target. Review the [Rust contracts](docs/RUST.md) and [benchmarks](docs/PERFORMANCE.md) before changing the renderer.

```sh
npm ci --ignore-scripts
task check
task all
dotnet run --project tests/live -c Release
```

`task all` rebuilds the WebAssembly module and compares it to the Git index. For an intentional renderer change run `npm run wasm`, review and stage `web/src/layout.wasm` with its sources, then run `task all` again. CI also runs the browser suite and `task rust:mutants` with cargo-mutants 27.1.0. Use `task rust:dependencies` after changing Rust dependencies with cargo-shear 1.14.1 and cargo-deny 0.22.3 installed.

The .NET 8 test project uses simulated Unity objects. The game mod still targets .NET Framework 4.7.2.

## Build Live

For the web connector, run `python3 tools/package_live.py --managed "/path/to/sid.app/Contents/Resources/Data/Managed" --web-only`. Check that the DLL serves the prompt, that the public map loads its own scenery and that only the authorized tab receives updates. Run `python tests/live/web_session.py` for the simulated browser flow. Keep the HTTP endpoint checks intact.

For the self-contained build, use the .NET SDK and the Managed directory from your own Unity Mono installation of Spark in the Dark 0.4.

```sh
python3 tools/package_live.py --managed "/path/to/sid.app/Contents/Resources/Data/Managed" --world web/data/v0.4/world
```

Build from the checkout you intend to release. The optional `--dll` flag packages a prebuilt binary under the checkout’s version without verifying its contents. Use it only for a verified build of that same revision. Omit `--world web/data/v0.4/world` for the basic reconstruction. The ZIP in `dist/` includes the DLL, instructions and checksums. Follow the [installation guide](companion/INSTALL.md) to test in game. Keep game binaries, scene exports, logs and saves out of Git.
