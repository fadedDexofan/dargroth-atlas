# Dargroth Atlas roadmap

## Now

- **Identify the remaining container items.** [Check the missing slots](../tools/README.md#inspect-unidentified-slots) against the installed game. Verify each name, quantity and container ID in both languages. Keep unresolved items visible and distinguish them from empty boxes.
- **Move browser code to TypeScript.** Start with the shared map state and controls. Migrate a complete module at a time. The same build must run on Pages, in the browser tests and in the optional local map. Keep the site usable without installing Node.js.

## Next

- **Smooth out the desktop map.** [Measure](../bench/README.md) sustained pans, turns and zooms on all four tiers with hardware acceleration. Target a p95 frame interval of 16.7 ms on a 60 Hz display. Track slow loads separately. On phones, check touch accuracy and readability in both orientations.
- **Check the map against the game.** Compare lower floors, stairs, hidden doors and pickup heights with the [scene data](DATA.md). On tier IV, verify both ends of the new rope, the effect of the Beacon on nearby curses and the first and return crossings between tiers.

## Later

- **Verify Live in real games.** Follow the [session checklist](../companion/TESTING.md#what-to-verify-in-the-game) on Windows and macOS. Compare the public and local maps after changing heroes, loading a save, switching tiers and returning from a suspended tab. Keep personal session data private.

## Before distributing game content

Confirm which assets the rights holders allow on the website, in the repository and in downloadable packages. Keep Live packages private pending clarification. [MIT](../LICENSE) applies only to original code.
