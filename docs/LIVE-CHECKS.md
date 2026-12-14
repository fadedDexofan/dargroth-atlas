# Check a Live session

These tests simulate a game session. They need no game installation or saves. Run them from the repository root with .NET SDK 8, Node 22, Python and [Playwright with Chromium](../CONTRIBUTING.md#checks).

```sh
dotnet run --project tests/live -c Release
node --test tests/live-session.test.mjs tests/map-layers.test.mjs
python tests/live/sessions.py
python tests/live/web_session.py
```

Set `CHROMIUM` to use a specific browser executable. To test the offline map from another checkout, run `python tests/live/sessions.py --web /path/to/checkout/web`.

## What each test checks

**.NET** runs the mod’s loot sampler and serializer against simulated Unity objects. It reuses object IDs across tiers, scenes, two heroes, a replacement player object and a reload of the same hero. It checks the delay while a save loads, revision changes, missing inventory and a return from the menu. Moving a creature or renaming an item after a scan must leave the recorded snapshot intact.

The same command checks that the DLL can serve the connection page on its own. Temporary map files exercise manifest and file checks. On non-Windows systems the test also checks that symbolic links to files and directories are rejected.

**Node** delays and drops responses to check that a late reply cannot restore loot from a previous tier or session. It covers the eight combinations of ground items, containers and creatures, along with negative heights and the spoiler switch.

**Chromium** intercepts requests in two separate tests.

- `sessions.py` follows two heroes across four tiers, interrupts the connection, reconnects and returns to the menu. Each hero keeps a separate trail. Private notes belong in backups. Shared plans exclude notes and hero IDs. Live container contents must stay out of plans, backups and browser storage.
- `web_session.py` connects the same simulated mod to GitHub Pages and two local maps, including one in a subdirectory. It checks the address before launch, requires a click to connect and verifies that only the selected tab and origin can receive updates. It checks loot, tier changes, disconnecting and closing the tab. Connected maps keep trails in session storage.

## What to verify in the game

Playwright supplies the HTTP responses. Check the actual listener and the map files with the [installed mod](../companion/INSTALL.md#connect-a-map). On Windows and macOS, confirm that MelonLoader starts Live, compare restored contents against the game and check passage links with and without Cartography. See the [in-game checklist](ROADMAP.md) and [update timing procedure](../companion/TIMING.md).
