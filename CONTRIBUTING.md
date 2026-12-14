# Working on Dargroth Atlas

[Run the site](#website) · [Run tests](#checks) · [Build Live](#build-live) · [Release checklist](#release-checklist)

## Code and game content

Submit only code you can contribute under the [MIT license](LICENSE). Keep new game exports, DLLs, textures, models, saves and logs out of commits and issue attachments. For a data correction, include the game version, tier, marker ID and a description of what you observed. See the [scope and third-party notices](web/NOTICE.txt).

## Where to work

| Path | Responsibility |
| --- | --- |
| [src](src/) and [worker](worker/) | TypeScript for the browser and offline cache |
| [web](web/) | Static site, styles, vendor library, WebAssembly and versioned map data |
| [crates/atlas-render](crates/atlas-render/) | Marker placement, relief geometry, rasterization, scene queries |
| [crates/atlas-wasm](crates/atlas-wasm/) | Browser entry points and buffer ownership |
| [companion](companion/) | Live game integration and loopback server |
| [docs](docs/) | Player and engineering guides |
| [tests](tests/) and [bench](bench/) | Integration checks and performance comparisons |
| [tools](tools/) | Importers, data builders and packaging |

## Release checklist

- Keep changes focused. Use [Conventional Commits](https://www.conventionalcommits.org/), for example `fix(ui): fit both versions on small screens`.
- Update the affected guides. Keep [the roadmap](docs/ROADMAP.md) focused on open work. Remove completed tasks and record measurements with the relevant checks. Distinguish browser checks and simulated Live sessions from tests in the game.
- Match the Atlas version in the package, page title, header and Live project. Set the game version to the build used to check the data. Refresh the README badge files with `npm run badges` and update the image descriptions in both languages. Run `npm run badges -- --check`.
- Add the release at the top of **Map updates** in [index.html](web/index.html) with its date, version and changes players can see. Translate new strings in [ru.json](web/data/v0.4/ru.json). Increment the cache key in [sw.ts](worker/sw.ts) and run `python tests/changelog.py` to verify the upgrade.
- When the views change, check the six README screenshots in both languages. Start on tier I at the camp and search for chest `205877` in 2.5D and 3D. Check the contents and the version labels before replacing the captures.

## Website

Build the site from source with Node.js 22 and serve it with Python 3.9 or later. Visitors to GitHub Pages need only a browser.

```sh
git clone https://github.com/fadedDexofan/dargroth-atlas.git
cd dargroth-atlas
npm ci --ignore-scripts
npm run build
python3 start.py
```

Check [Russian](http://127.0.0.1:8080/?lang=ru) and [English](http://127.0.0.1:8080/). After the checks pass on `main`, GitHub Actions publishes only `web/` under `/dargroth-atlas/`. Keep URLs relative.

- Start at `src/main.ts`. Map rendering uses `map.ts`, `markers.ts`, `interiors.ts`, `relief.ts`, `relief-gpu.ts` and `surface.ts`.
- The relief mesh comes from `crates/atlas-render/src/mesh.rs`. Rebuild with `npm run wasm`. Run `python tests/relief_gpu.py` to compare both renderers and exercise context loss under SwiftShader.
- `catalog.ts` loads `web/data/v0.4/`. Write UI and catalog content in English and update `ru.json` for Russian. [Rebuild scene layers](tools/README.md) only when the underlying data changes.
- `profiles.ts` separates shareable plans from private backups. Test the current plan and backup formats. Only the latest release is supported. Do not add compatibility shims or migrations.
- Register new offline assets in `worker/sw.ts`. Check their content types in `companion/WebAssets.cs` and the packaging rules in `tools/package_live.py`. Rebuild Live after UI changes.

### Type checking

Run `npm run typecheck` after `npm ci --ignore-scripts`. The Go-based compiler in TypeScript 7 checks the browser sources and [shared state](types/atlas.d.ts) with [tsconfig.json](tsconfig.json). A [separate project](worker/tsconfig.json) checks the service worker against the worker API. The type check writes no files. Run `npm run build` after editing TypeScript. The [browser build](tsconfig.build.json) and the worker must compile before the build replaces the generated files in `web/src/` and `web/sw.js`. Git ignores these outputs. The tests, Pages and the optional local map all use this build. Keep imports relative and ending in `.js`.

Use `npm run format` to apply Oxfmt. The `check` script runs type checking, the build, Oxlint and the format check. Oxlint checks the app and all Vitest suites with type information. It also checks the JavaScript tools, benchmarks and reference implementations. Vitest runs against the compiled modules. Use `npm run test:coverage` for the same V8 thresholds as CI. If you use mise, [the project configuration](.mise.toml) pins Node and exposes these tasks.

After changing IDs or element types in [index.html](web/index.html), run `node tools/control-types.mjs --write`. Review the [generated control types](types/controls.d.ts). The type check fails if they fall out of sync.

Run `node tools/web-inventory.mjs` to list the modules, exports, cycles and strict coverage. The map starts at `main.ts`, the Live prompt at `connect.ts`. The inventory follows static imports, literal dynamic imports and worker URLs. It cannot see every event handler or computed path. Inspect callers before removing an export. Keep runtime imports acyclic. Wire map overlays and the run picker in `src/main.ts`. The [module test](tests/module-graph.test.ts) checks the built graph. Test marker selection, hero changes and backups together when moving code between them.

## Language and data

Write source code, comments, test fixtures and documentation in English. Keep Russian text in localization data and `README.ru.md`, apart from the language link at the top of `README.md`. The English page works without a translation file. A missing message or an unsupported locale falls back to English. Keep labels out of the Live protocol. For example, `journal.supplies.coins` always carries a number. The tracker chooses the label. Preserve the slot order in `supplies.ts` so missing readings cannot shift pinned counters.

For an additional UI language, register its code in `locales.ts`, add its dictionary next to `ru.json`, register it in the offline cache and extend the browser tests. Use the English message as a dictionary key. Object IDs, saved profiles and links must work across locales. The item search index is independent of interface translations.

## Checks

See [the test guide](tests/README.md) for user journeys and regression checks, [scene data](docs/DATA.md) for the expected counts and [the Live checklist](companion/TESTING.md) for game sessions.

Install [uv](https://docs.astral.sh/uv/) and Node.js 22.15 or newer in the 22.x series, then run these checks from the repository root.

```sh
npm ci --ignore-scripts
npm run check
npm test
uv run --with-requirements requirements-dev.txt ruff check .
uv run --with-requirements requirements-dev.txt ruff format --check .
uv run --with-requirements requirements-dev.txt clang-format --dry-run --Werror companion/*.cs
python3 tests/export_message.py
python3 tests/data_coverage.py
python3 tests/package_notices.py
npm run badges -- --check
uv run --with playwright==1.62.0 python -m playwright install chromium firefox webkit
for browser in chromium firefox webkit
do
    BROWSER="$browser" uv run --with playwright==1.62.0 python tests/smoke.py || exit 1
done
```

Use `npm run format` for web sources, `ruff format .` for Python and `clang-format -i companion/*.cs` for the mod. Generated map data and the bundled Three.js distribution use their own build tools.

### Targeted browser tests

The browser suite starts its own server and checks offline reloads, plan transfer, backups and simulated Live data. Set `CHROMIUM` to choose a local Chromium executable. For example, run `uv run --with playwright==1.62.0 python tests/explorer.py` to check 3D. Use the same command with another script from the table.

| What changed | Script | Browser |
| --- | --- | --- |
| Search, layers or spoilers | `tests/shared_points.py` | Run once per browser with `BROWSER` set as above |
| Hidden doors | `tests/interaction_view.py` | Chromium |
| Marker filters, grouping or IDs across views | `tests/layers_view.py` | Chromium |
| Movement, container selection, offline loading or touch controls | `tests/explorer.py` | Chromium with SwiftShader |
| Live connection and tab isolation | `tests/live/web_session.py` | Chromium |

For a layout review, run `BROWSER=webkit uv run --with playwright==1.62.0 python tests/ui_review.py > review.jsonl`. Repeat with Chromium and Firefox. Inspect `issues`, `clips` and any Russian text in English views across seven widths. The language picker retains the native language name. To compare marker order without a GPU, run `node bench/candidates.mjs`.

The local Three.js subset includes its MIT notice. To regenerate it, run `sh tools/build_three.sh` from the repository root with npm installed. Keep the generated module in Git so the site needs no CDN. When changing room packs, bump the cache version in `worker/sw.ts`.

## Renderer and companion tests

Install the .NET 8 SDK for the companion tests. For the renderer, install [Task](https://taskfile.dev/) 3.55.0, rustup and [cargo-nextest](https://nexte.st/docs/installation/) 0.9.152. The repository pins the compiler, components and WebAssembly target. Review the [Rust contracts](crates/README.md) and [benchmarks](bench/README.md) before changing the renderer.

```sh
npm ci --ignore-scripts
task check
task all
dotnet run --project tests/live -c Release
```

`task all` rebuilds the WebAssembly module and compares it to the Git index. For an intentional renderer change run `npm run wasm`, review and stage `web/src/layout.wasm` with its sources, then run `task all` again. CI also runs the browser suite and `task rust:mutants` with cargo-mutants 27.1.0. Use `task rust:dependencies` after changing Rust dependencies with cargo-shear 1.14.1 and cargo-deny 0.22.3 installed.

The .NET 8 test project uses simulated Unity objects. The game mod still targets .NET Framework 4.7.2.

## Build Live

Build from the checkout you intend to release. Install the .NET SDK and use the Managed directory from your own Unity Mono installation of Spark in the Dark 0.4.

```sh
python3 tools/package_live.py --managed "/path/to/sid.app/Contents/Resources/Data/Managed"
```

The ZIP in `dist/` contains the DLL, instructions and checksums. Use `--dll` in place of `--managed` only for a prebuilt DLL from the same checkout. The mod checks the map manifest against a digest embedded during the build. Append `--world web/data/v0.4/world` to bundle the offline map and scenery with the same DLL. Keep game binaries, scene exports, logs and saves out of Git.

Run `python tests/live/web_session.py` for the simulated browser flow. Check that both Pages and a trusted local site can connect, that only the confirmed tab receives updates and that the HTTP endpoints enforce same-origin access. Test the offline package separately with the game running. See the [installation guide](companion/INSTALL.md).
