# Dargroth Atlas

This repository contains an unofficial map and run planner for Spark in the Dark 0.4. The current Atlas release is 0.9.0. See README.md for setup, GUIDE.md for player features, MECHANICS.md for formulas and assumptions, and ROADMAP.md for remaining work.

## Project layout

- The repository is currently private and Pages is disabled. Only re-enable publication on explicit request. Run python3 start.py to serve docs on loopback. Use relative paths so the site works under a project subdirectory. Keep CSS, ES modules and game data separate. Add any new offline resource to docs/sw.js and check that companion/WebAssets.cs can serve its type.
- docs/src/main.js starts the app. docs/src/catalog.js loads versioned JSON. Keep the RU and EN views in sync, including docs/data/v0.4/en.json. Test both the default URL and ?lang=en.
- docs/src/profiles.js separates public plans from private backups. Preserve the v1 route order and profile keys. Shared plans must never include notes, hero IDs, trails, private progress or counters.
- The standalone planner must work without the game and without a backend. Live mode is served separately on loopback by the optional MelonLoader companion. Keep the same-origin checks. The DLL embeds the site and must be rebuilt after UI changes.
- Keep raw Unity exports, game DLLs, saves and user logs outside the public repository. Versioned navigation data is approximate. Rebuilding the geometry uses the exports described in tools/README.md. Avoid inferring exact wall or stair positions from navigation polygons alone.

## Checks

Run from the repository root. No npm dependencies are needed for the site.

```sh
node --test tests/*.test.mjs
python -m pip install playwright==1.62.0
python -m playwright install chromium
BROWSER=chromium python tests/smoke.py
```

The smoke test starts its own HTTP server and verifies offline loading and profile transfer. GitHub Actions also checks Firefox and WebKit. For manual review use `python -m http.server 8080 --bind 127.0.0.1 --directory docs`. Report real game verification separately from simulated state or browser tests. Live on macOS and Windows still needs in-game validation.

## Suggested next work before new geometry

Review unverified story branches, translation gaps in Live and progression edge cases. Keep missing data distinct from confirmed negative conditions. Add tests for profile compatibility when changing persistence. When extending a formula, document the game version, evidence, limits and boundary cases in MECHANICS.md.
