# Dargroth Atlas

Atlas is an unofficial map and run planner for Spark in the Dark 0.4. The public site must work without the game, a login or a backend.

## Where to start

| Task | Entry points | What to check |
| --- | --- | --- |
| Run the site | `python3 start.py` from the repository root | The default URL, `?lang=en` and `?lang=ru` |
| Change the interface | [Player guide](docs/GUIDE.md), [UI checks](tests/README.md), [main.js](web/src/main.js) | English source strings, [Russian translations](web/data/v0.4/ru.json), touch and desktop layouts |
| Edit map data | [Export instructions](tools/README.md), [catalog.js](web/src/catalog.js) | Source build, tier, object IDs and coordinates in all views |
| Change calculations | [Formulas](docs/MECHANICS.md) and [calculator tests](tests/mechanics.test.mjs) | Game version, evidence, assumptions and boundary cases |
| Verify map coverage | [Scene data and lights](docs/DATA.md), [container lists](docs/LOOT.md) | Check each reference against its tier and game build. Keep unresolved items distinct from empty containers. |
| Change TypeScript contracts | [Type checking](CONTRIBUTING.md#type-checking), [shared state](types/atlas.ts), [control types](types/controls.ts) | Regenerate control types when HTML IDs change. Run the strict checks and [relevant journeys](tests/README.md). |
| Change rendering | [Rust contracts](crates/README.md), [browser modules](CONTRIBUTING.md#type-checking), [benchmarks](bench/README.md) | Geometry, picking, visual fidelity and performance on the same workload before and after |
| Change the mod | [Installation](companion/INSTALL.md), [Live checks](companion/TESTING.md), [loot](docs/LOOT.md) | Pages, a trusted loopback site and the optional offline package with the same DLL |

## Contracts

- GitHub Actions publishes `web/` under `/dargroth-atlas/`. Use relative URLs. Keep styles, modules and game data separate. Register new offline assets in [sw.js](web/sw.js) and check the file types in [WebAssets.cs](companion/WebAssets.cs) and [package_live.py](tools/package_live.py).
- [profiles.js](web/src/profiles.js) separates shareable plans from private backups. Test round trips for the current formats. Shared plans must exclude notes, hero IDs, trails, private progress and counters. Support only current plan, backup and Live formats. Do not add migrations or compatibility aliases.
- Keep Live HTTP requests same-origin. Only the window launched from the mod’s connection page may exchange state and loot over its MessageChannel. Check both the window and its origin. Keep loot out of storage, share links and backups. Rebuild the mod and the offline package after UI changes.
- Keep raw Unity exports, game DLLs, saves and logs outside the repository. Navigation polygons approximate the walkable area. They cannot establish exact wall or stair positions. Preserve the difference between missing data and a confirmed negative result, including story and loot checks.
- Keep `crates/atlas-render` independent of the browser. Rebuild [layout.wasm](web/src/layout.wasm) from `crates/atlas-wasm` with `npm run wasm` and the pinned [toolchain](rust-toolchain.toml). Review the Rust contracts before changing the ABI or manifests.

## Checks

Run from the repository root with Task 3, Node 22, rustup and cargo-nextest 0.9.152. The website runs without npm dependencies. The checks need them.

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
