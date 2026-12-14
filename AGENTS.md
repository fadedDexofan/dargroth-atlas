# Dargroth Atlas

Atlas is an unofficial map and run planner for Spark in the Dark 0.4. The public site must work without the game, a login or a backend.

## Where to start

| Task | Entry points | What to check |
| --- | --- | --- |
| Run the site | `npm ci --ignore-scripts`, `npm run build`, then `python3 start.py` | The default URL, `?lang=en` and `?lang=ru` |
| Change the interface | [Player guide](docs/GUIDE.md), [UI checks](tests/README.md), [main.ts](src/main.ts) | English source strings, [Russian translations](web/data/v0.4/ru.json), touch and desktop layouts |
| Edit map data | [Export instructions](tools/README.md), [catalog.ts](src/catalog.ts) | Source build, tier, object IDs and coordinates in all views |
| Change calculations | [Formulas](docs/MECHANICS.md) and [calculator tests](tests/mechanics.test.mjs) | Game version, evidence, assumptions and boundary cases |
| Verify map coverage | [Scene data and lights](docs/DATA.md), [container lists](docs/LOOT.md) | Check each reference against its tier and game build. Keep unresolved items distinct from empty containers. |
| Change TypeScript contracts | [Type checking](CONTRIBUTING.md#type-checking), [shared state](types/atlas.d.ts), [control types](types/controls.d.ts) | Regenerate control types when HTML IDs change. Run the strict checks and [relevant journeys](tests/README.md). |
| Change rendering | [Rust contracts](crates/README.md), [browser modules](CONTRIBUTING.md#type-checking), [benchmarks](bench/README.md) | Geometry, picking, visual fidelity and performance on the same workload before and after |
| Change the mod | [Installation](companion/INSTALL.md), [Live checks](companion/TESTING.md), [loot](docs/LOOT.md) | Pages, a trusted loopback site and the optional offline package with the same DLL |

## Contracts

- Edit TypeScript in [src](src/) and [worker](worker/). Run `npm run build` before browser tests, local serving or packaging Live. Generated JavaScript stays out of Git. Keep runtime imports acyclic and use type-only imports for shared contracts.
- GitHub Actions publishes `web/` under `/dargroth-atlas/`. Use relative URLs. Keep styles, modules and game data separate. Register new offline assets in [sw.ts](worker/sw.ts) and check the file types in [WebAssets.cs](companion/WebAssets.cs) and [package_live.py](tools/package_live.py).
- [profiles.ts](src/profiles.ts) separates shareable plans from private backups. Test round trips for the current formats. Shared plans must exclude notes, hero IDs, trails, private progress and counters. Support only current plan, backup and Live formats. Do not add migrations or compatibility aliases.
- Keep Live HTTP requests same-origin. Only the window launched from the mod’s connection page may exchange state and loot over its MessageChannel. Check both the window and its origin. Keep loot out of storage, share links and backups. Rebuild the mod and the offline package after UI changes.
- Keep raw Unity exports, game DLLs, saves and logs outside the repository. Navigation polygons approximate the walkable area. They cannot establish exact wall or stair positions. Preserve the difference between missing data and a confirmed negative result, including story and loot checks.
- Keep `crates/atlas-render` independent of the browser. Rebuild [layout.wasm](web/src/layout.wasm) from `crates/atlas-wasm` with `npm run wasm` and the pinned [toolchain](rust-toolchain.toml). Review the Rust contracts before changing the ABI or manifests.

## Checks

- Use the Go compiler shipped with TypeScript 7, Oxfmt, Oxlint and Vitest. Run `npm run check` before `npm run test:coverage` so tests exercise the fresh build. The optional [mise tasks](.mise.toml) use the same npm scripts.
- For a bug fix, reproduce the failure on the original code and run the same test on the fix. Check that the test hits the intended branch. Keep existing assertions and coverage thresholds intact. Validate data at the boundary before trusting a type. Report what the available fixtures leave untested.

Run from the repository root with Task 3, Node 22.15+ (22.x), rustup and cargo-nextest 0.9.152. The build and tests require npm dependencies. The published site runs without them.

```sh
npm ci --ignore-scripts
task check
task all
python -m pip install playwright==1.62.0
python -m playwright install chromium
BROWSER=chromium python tests/smoke.py
```

The smoke test starts its own HTTP server and checks offline loading and profile transfer. CI also checks Firefox and WebKit. Use `task rust:mutants` with cargo-mutants 27.1.0 when changing Rust contracts. For platform-specific commands and targeted tests, see [Contributing](CONTRIBUTING.md#checks).

## Before publishing

- Use Conventional Commits with a concise English subject and an optional scope. Split unrelated changes into separate commits. Update the affected guides. Use the [roadmap](docs/ROADMAP.md) for open priorities and completion criteria. Remove completed items. Keep release history in Git and measurements with the relevant benchmark.
- Follow the [release checklist](CONTRIBUTING.md#release-checklist). Check the successful Pages deployment against `web/index.html` on `main`. Check the release tag and assets before describing a Live binary as published.
- Report browser simulations separately from in-game results. Live still needs verification with a real character on Windows and macOS. Record any unverified story branch, missing Live translation or progression edge case with steps to reproduce it.
