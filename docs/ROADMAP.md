# Dargroth Atlas roadmap

## Now

- **Move browser code to TypeScript.** Use the [shared types](../CONTRIBUTING.md#type-checking) to migrate one complete module at a time. The same build must run on Pages, in the browser tests and in the optional local map. Keep the site usable without installing Node.js.

## Next

- **Smooth out the desktop map.** [Measure](../bench/README.md) sustained pans, turns and zooms on all four tiers with hardware acceleration. Target a p95 frame interval of 16.7 ms on a 60 Hz display. Track slow loads separately. On phones, check touch accuracy and readability in both orientations.
- **Verify chest contents.** Compare the 12 descriptive labels with the [game translations](../tools/README.md#floor-plan-and-item-names). [Rebuild the full lists](../tools/README.md#scene-items) to check the 88 names from the earlier export against 0.4.0.2. Compare chest `324458` before and after opening it with different characters.
- **Check the map against the game.** Compare lower floors, stairs, hidden doors and pickup heights with the [scene data](DATA.md). On tier IV, verify both ends of the new rope, the effect of the Beacon on nearby curses and the first and return crossings between tiers.

## Later

- **Verify Live in real games.** Follow the [session checklist](../companion/TESTING.md#what-to-verify-in-the-game) on Windows and macOS. Compare the public and local maps after changing heroes, loading a save, switching tiers and returning from a suspended tab. Keep personal session data private.

## Before distributing game content

Confirm which assets the rights holders allow on the website, in the repository and in downloadable packages. Keep Live packages private pending clarification. [MIT](../LICENSE) applies only to original code.
