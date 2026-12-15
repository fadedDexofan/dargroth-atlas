# Dargroth Atlas

Atlas is an unofficial map and run planner for Spark in the Dark 0.4. The public site must work without the game, a login or a backend.

## Where to start

| Task | Entry points | What to check |
| --- | --- | --- |
| Run the site | `mise install`, `mise run setup`, then `mise run dev` | The default URL, `?lang=en` and `?lang=ru` |
| Change the interface | [Player guide](docs/GUIDE.md), [UI checks](tests/README.md), [app.ts](src/app.ts) | English source strings, [Russian translations](web/data/v0.4/ru.json), touch and desktop layouts |
| Edit map data | [Export instructions](tools/README.md), [guide import](tools/README.md#check-items-and-creature-variants), [catalog.ts](src/catalog.ts) | Source build, tier, object IDs and coordinates in all views |
| Change calculations | [Formulas](docs/MECHANICS.md) and [calculator tests](tests/mechanics.test.ts) | Game version, evidence, assumptions and boundary cases |
| Verify map coverage | [Scene data and lights](docs/DATA.md), [container lists](docs/LOOT.md) | Check each reference against its tier and game build. Keep unresolved items distinct from empty containers. |
| Change TypeScript contracts | [Type checking](CONTRIBUTING.md#type-checking), [shared state](types/atlas.d.ts), [control types](types/controls.d.ts) | Regenerate control types when HTML IDs change. Run the strict checks and [relevant journeys](tests/README.md). |
| Change rendering | [Rust contracts](crates/README.md), [browser modules](CONTRIBUTING.md#type-checking), [benchmarks](bench/README.md) | Geometry, picking, visual fidelity and performance on the same workload before and after |
| Change the mod | [Installation](companion/INSTALL.md), [Live checks](companion/TESTING.md), [loot](docs/LOOT.md) | Pages, a trusted loopback site and the optional offline package with the same DLL |

## Contracts

- Edit TypeScript in [src](src/) and [worker](worker/). Run `mise run build` after the last change to code, styles, data or WebAssembly and before browser tests or local serving. The Live tasks build their own assets. Generated JavaScript stays out of Git. Keep runtime imports acyclic and use type-only imports for shared contracts.
- GitHub Actions publishes `web/` under `/dargroth-atlas/`. Use relative URLs. Keep styles, modules and game data separate. Register new static offline assets in [offline-assets.ts](tools/offline-assets.ts) and check the file types in [WebAssets.cs](companion/WebAssets.cs) and [package_live.py](tools/package_live.py).
- [profiles.ts](src/profiles.ts) separates shareable plans from private backups. Test round trips for the current formats. Shared plans must exclude notes, hero IDs, trails, private progress and counters. Support only current plan, backup and Live formats. Do not add migrations or compatibility aliases.
- Keep Live HTTP requests same-origin. Only the window launched from the mod’s connection page may exchange state and loot over its MessageChannel. Check both the window and its origin. Keep loot out of storage, share links and backups. Rebuild the mod and the private offline package after UI changes. Only the standalone mod and its SHA-256 belong in Releases. Keep [connection translations](web/data/v0.4/connect-ru.json) separate from the game dictionary. Follow [Package Live](tools/README.md#package-live).
- Keep raw Unity exports, game DLLs, saves and logs outside the repository. Navigation polygons approximate the walkable area. They cannot establish exact wall or stair positions. Preserve the difference between missing data and a confirmed negative result, including story and loot checks.
- Keep `crates/atlas-render` independent of the browser. Rebuild [layout.wasm](web/src/layout.wasm) from `crates/atlas-wasm` with `mise run wasm` and the pinned [toolchain](rust-toolchain.toml). Review the Rust contracts before changing the ABI or manifests.

## Checks

- Use the Go compiler shipped with TypeScript 7, Oxfmt, Oxlint and Vitest. Run `mise run check` before `mise run test:coverage` so tests exercise the fresh build. Keep local and CI commands in [mise](.mise.toml). Write tools, tests and benchmark probes in TypeScript. Keep browser code out of Python strings. Use the [probe loader](bench/browser_scripts.py) and run the [probe checks](tests/browser_sources.py). The [source check](tools/source-check.ts) compares files tracked by Git with the compiler’s project lists and requires `strict`, `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` in every project.
- For a bug fix, reproduce the failure on the original code and run the same test on the fix. Check that the test hits the intended branch. Keep existing assertions and coverage thresholds intact. Validate data at the boundary before trusting a type. Report what the available fixtures leave untested.

Run from the repository root with [mise](https://mise.jdx.dev/), rustup and cargo-nextest 0.9.152. Review and trust the mise configuration before installing tools.

```sh
mise install
mise run setup
mise run check
mise run all
mise exec -- uv run --locked python -m playwright install chromium
BROWSER=chromium mise run test:browser
```

The smoke test starts its own HTTP server and checks offline loading and profile transfer. CI also checks Firefox and WebKit. Use `mise run rust:mutants` with cargo-mutants 27.1.0 when changing Rust contracts. For platform-specific commands and targeted tests, see [Contributing](CONTRIBUTING.md#checks).

## Before publishing

- Compare the candidate with the latest successful Pages release using the same probes and inputs. Keep regression tests for observed defects. Do not maintain historical builds, shims or pinned comparison commits.
- Use Conventional Commits with a concise English subject and an optional scope. Split unrelated changes into separate commits. Update the affected guides. Use the [roadmap](docs/ROADMAP.md) for open priorities and completion criteria. Remove completed items. Keep release history in Git and measurements with the relevant benchmark.
- Follow the [release checklist](CONTRIBUTING.md#release-checklist). Check the successful Pages deployment against `web/index.html` on `main`. Check the release tag and assets before describing a Live binary as published.
- Report browser simulations separately from in-game results. Live still needs verification with a real character on Windows and macOS. Record any unverified story branch, missing Live translation or progression edge case with steps to reproduce it.
