# Dargroth Atlas

This repository contains an unofficial map and run planner for Spark in the Dark 0.4. Verify the current website version against the successful Pages deployment and web/index.html on main. Check the release tag before describing a published Live build. See README.md for setup, docs/GUIDE.md for player features, docs/MECHANICS.md for formulas and assumptions, and docs/ROADMAP.md for remaining work.

## Project layout

- GitHub Actions publishes web/ from main under /dargroth-atlas/. Run python3 start.py to serve web/ on loopback. Use relative paths so the site works under a project subdirectory. Keep CSS, ES modules and game data separate. Add any new offline resource to web/sw.js and check that companion/WebAssets.cs can serve its type.
- web/src/main.js starts the app. web/src/catalog.js loads versioned JSON. Write English source copy. Keep web/data/v0.4/ru.json in sync. Check the default URL, ?lang=en and ?lang=ru.
- web/src/profiles.js separates public plans from private backups. Support only the current plan, backup and Live formats. Do not add migrations or compatibility aliases. Shared plans must never include notes, hero IDs, trails, private progress or counters.
- The standalone planner must work without the game and without a backend. Live reads the optional companion on loopback. Keep the HTTP same-origin checks. Only the window launched from the local connection prompt may exchange state and loot with it over a MessageChannel. Rebuild both the web connector and the full embedded site after UI changes.
- Keep raw Unity exports, game DLLs, saves and user logs outside the public repository. Versioned navigation data is approximate. Rebuilding the geometry uses the exports described in tools/README.md. Avoid inferring exact wall or stair positions from navigation polygons alone.

The static map includes web/src/layout.wasm. Read docs/RUST.md for changes to Rust, the ABI or manifests. Rebuild from crates/atlas-wasm with npm run wasm using rust-toolchain.toml. Keep the pure renderer in crates/atlas-render independent of the browser. Check docs/PERFORMANCE.md for renderer measurements. Keep Live loot out of local storage, share links and backups.

## Checks

Run from the repository root with Task 3, Node 22, rustup and cargo-nextest 0.9.152. Run task rust:mutants with cargo-mutants 27.1.0 when changing Rust contracts. No npm dependencies are needed for the site.

```sh
npm ci --ignore-scripts
task check
task all
python -m pip install playwright==1.62.0
python -m playwright install chromium
BROWSER=chromium python tests/smoke.py
```

The smoke test starts its own HTTP server and verifies offline loading and profile transfer. GitHub Actions also checks Firefox and WebKit. For manual review use `python -m http.server 8080 --bind 127.0.0.1 --directory web`. Report real game verification separately from simulated state or browser tests. Live on macOS and Windows still needs in-game validation.

## Maintenance

Use Conventional Commits with a concise English subject and optional scope. Split unrelated changes into separate commits. Update the relevant guides and docs/ROADMAP.md as behavior, verification results or open tasks change. Keep past benchmark results tied to the measured revision. Follow the release checklist in CONTRIBUTING.md when changing version numbers or screenshots.

Review unverified story branches, translation gaps in Live and progression edge cases. Keep missing data distinct from confirmed negative conditions. Add tests for current profile round trips when changing persistence. When extending a formula, document the game version, evidence, limits and boundary cases in docs/MECHANICS.md.

For each change, check correctness, visual fidelity and performance together. Use the same workloads before and after and report limits of the measurements.
