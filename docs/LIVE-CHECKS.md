# Live session checks

Run these from the repository root with .NET 8, Node 22, Python, Playwright and Chromium. Use the [development setup](../CONTRIBUTING.md) to install the browser. No game files or saves are used by these checks.

```sh
dotnet run --project tests/live -c Release
node --test tests/live-session.test.mjs tests/map-layers.test.mjs
python tests/live/sessions.py
```

## What the checks exercise

- The .NET fixture runs the production loot sampler and serializer against managed stand-ins. It reuses object IDs across tiers, scenes, player objects, two heroes and a reload of the same hero. It checks the delay before restored items appear, revision changes, a temporary loss of inventory and a return from the menu. It moves an actor and renames a stored item after collection but before serialization to check that the snapshot stays intact.
- The Node tests exercise the browser polling code with delayed and failed requests. An old response must stay discarded after a tier switch, reload or disconnect. The tests check the eight combinations of ground items, containers and creatures, including negative heights and the spoiler switch.
- The Chromium test serves a simulated Live session through Playwright request interception. It visits all four tiers across two heroes, interrupts the state request, reconnects and returns to the menu. It decodes the share link, reads the private backup and checks browser storage. The private note belongs in the backup. The public plan must exclude it and the hero ID. The observed container contents must stay out of all three. Each hero keeps a separate trail.

For a second checkout, pass `--web /path/to/checkout/web` to the Chromium test. Set `CHROMIUM` to choose a local browser executable.

## What still requires the game

The browser fixture bypasses the HTTP listener. It cannot establish that MelonLoader starts the mod, that Unity restores a container at the simulated time or that Cartography supplies the right passages. Follow [the installation guide](../companion/INSTALL.md) and [in-game checks](ROADMAP.md) on Windows and macOS. Use [callback timing](../companion/TIMING.md) for performance measurements.
