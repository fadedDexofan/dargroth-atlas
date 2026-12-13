# Dargroth Atlas

This repository contains an unofficial map and run planner for Spark in the Dark 0.4. Verify the current website version against the successful Pages deployment and docs/index.html on main. Check the release tag before describing a published Live build. See README.md for setup, GUIDE.md for player features, MECHANICS.md for formulas and assumptions, and ROADMAP.md for remaining work.

## Project layout

- GitHub Pages serves docs from main under /dargroth-atlas/. Run python3 start.py to serve docs on loopback. Use relative paths so the site works under a project subdirectory. Keep CSS, ES modules and game data separate. Add any new offline resource to docs/sw.js and check that companion/WebAssets.cs can serve its type.
- docs/src/main.js starts the app. docs/src/catalog.js loads versioned JSON. Write English source copy. Keep docs/data/v0.4/ru.json in sync. Check the default URL, ?lang=en and ?lang=ru.
- docs/src/profiles.js separates public plans from private backups. Support only the current plan, backup and Live formats. Do not add migrations or compatibility aliases. Shared plans must never include notes, hero IDs, trails, private progress or counters.
- The standalone planner must work without the game and without a backend. Live mode is served separately on loopback by the optional MelonLoader companion. Keep the same-origin checks. The DLL embeds the site and must be rebuilt after UI changes.
- Keep raw Unity exports, game DLLs, saves and user logs outside the public repository. Versioned navigation data is approximate. Rebuilding the geometry uses the exports described in tools/README.md. Avoid inferring exact wall or stair positions from navigation polygons alone.

The static map includes docs/src/layout.wasm. Rebuild from crates/atlas-layout using the pinned Rust version in CONTRIBUTING.md. Check PERFORMANCE.md for renderer measurements. Keep Live loot out of local storage, share links and backups.

## Checks

Run from the repository root. No npm dependencies are needed for the site.

```sh
npm ci --ignore-scripts
npm run check
npm test
python -m pip install playwright==1.62.0
python -m playwright install chromium
BROWSER=chromium python tests/smoke.py
```

The smoke test starts its own HTTP server and verifies offline loading and profile transfer. GitHub Actions also checks Firefox and WebKit. For manual review use `python -m http.server 8080 --bind 127.0.0.1 --directory docs`. Report real game verification separately from simulated state or browser tests. Live on macOS and Windows still needs in-game validation.

## Maintenance

Review unverified story branches, translation gaps in Live and progression edge cases. Keep missing data distinct from confirmed negative conditions. Add tests for current profile round trips when changing persistence. When extending a formula, document the game version, evidence, limits and boundary cases in MECHANICS.md.

For each change, check correctness, visual fidelity and performance together. Use the same workloads before and after and report limits of the measurements.
