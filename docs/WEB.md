# Browser modules

The public site and Live share [web/](../web/). The browser starts at [main.js](../web/src/main.js). The service worker has a separate entry point in [sw.js](../web/sw.js). Browser tests serve this tree under a project path. Live embeds the same frontend and reads large packs separately.

## Reproduce the inventory

Run from the repository root with Node 22 after `npm ci --ignore-scripts`.

```bash
node tools/web-inventory.mjs
npm run typecheck
node --test tests/{compare,containers,locales,map-layers,mechanics,world,world-stream}.test.mjs
```

[The inventory](../tools/web-inventory.mjs) lists dependencies and named exports per module. Both the map (`main.js`) and the Live connection prompt (`connect.js`) are entry points. It follows static local imports, re-exports, literal dynamic imports and literal JS worker URLs. Computed paths, DOM events and the service worker cache are outside this graph. The bundled Three.js file counts as a dependency only.

The 0.24.0 baseline (`27802f6`) has 58 application modules in `web/src`, 255 named exports and 223 distinct directed dependencies. Splitting route label placement and drawing raised the export count to 256. All modules are reachable. Eight modules depend on each other through one or more paths. They are `live`, `map`, `markers`, `planner`, `profiles`, `route`, `runs` and `storage`. Before changing ownership in this group, check hero changes, selected markers and profile persistence with `python tests/smoke.py` and `python tests/shared_points.py`.

The inventory found 17 names with no static import from another application module. `explore.js` loads `dungeon` dynamically. The other 16 have callers in their own module. For example, `nearestEven` rounds game calculations, `validPlan` checks incoming plans and `shelfKey` identifies persisted builds. Tests and benchmarks also import helpers such as `frameMeter` and `clipPlanes`. No implementation could be removed on this evidence. The token comparison found no identical function bodies of 20 or more tokens in the baseline. It cannot identify equivalent algorithms written differently.

## Type coverage

[tsconfig.json](../tsconfig.json) checks 19 of those 58 modules, up from two. It runs strict TypeScript over JS and JSDoc without emitting files. The work covers room decoding, materials, camera math, marker comparisons, container geometry, Live snapshots, item search, counters, game calculations and story predicates. Validation of game data at runtime remains necessary. The service worker and bundled vendor code are outside this count.

To inspect the remaining diagnostics without changing the project, run the following from the repository root. A nonzero compiler exit is expected until the entire tree is typed. Separate diagnostics from the imported Three.js bundle when counting application issues.

```sh
audit=$(mktemp -d)
printf '{"extends":"%s/tsconfig.json","include":["%s/web/**/*.js"],"exclude":["%s/web/src/three.js"]}\n' \
  "$PWD" "$PWD" "$PWD" > "$audit/all.json"
./node_modules/.bin/tsc -p "$audit/all.json" --pretty false > "$audit/errors"
grep 'error TS' "$audit/errors" | grep -v 'web/src/three.js(' | cut -d '(' -f1 | sort | uniq -c
```

The next useful boundaries are the scene table passed to WASM, the worker messages and the catalog rows shared by all views. Keep the browser module URLs stable while adding types. Moving to `.ts` files requires a build step shared by Pages, browser tests and Live.
