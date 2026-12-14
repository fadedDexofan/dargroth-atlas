# Browser modules

[web/](../web/) contains the map and the Live connection prompt. The map starts at [main.js](../web/src/main.js). The prompt starts at [connect.js](../web/src/connect.js). The [service worker](../web/sw.js) runs separately. Browser tests serve the map under a project path.

One Live DLL supports the public map and local play. It always embeds the connection prompt. The full local site is optional and lives in `UserData/DargrothAtlas/Map`. The separate `World` directory carries the large scene files. Follow [the Live setup instructions](../companion/INSTALL.md) to choose a connection and test the packaged site.

## Reproduce the inventory

Run from the repository root with Node 22 after `npm ci --ignore-scripts`.

```bash
node tools/web-inventory.mjs
npm run typecheck
node --test tests/{compare,containers,floor-cache,floor-worker,interactions,local-models,locales,map-layers,mechanics,offline,world,world-stream}.test.mjs
```

[The inventory](../tools/web-inventory.mjs) lists dependencies and named exports per module. Both the map (`main.js`) and the Live connection prompt (`connect.js`) are entry points. It follows static local imports, re-exports, literal dynamic imports and literal JS worker URLs. Computed paths, DOM events and the service worker cache are outside this graph. The bundled Three.js file counts as a dependency only.

The 0.24.0 baseline (`27802f6`) has 58 application modules in `web/src`, 255 named exports and 223 distinct directed dependencies. The 0.26.0 baseline (`f97f2aa`) has 60 modules, 267 named exports and 229 dependencies across both entry points. Version 0.26.1 has 270 exports and the same 229 dependencies. All modules are reachable. Eight modules depend on each other through one or more paths. They are `live`, `map`, `markers`, `planner`, `profiles`, `route`, `runs` and `storage`. Before changing ownership in this group, check hero changes, selected markers and profile persistence with `python tests/smoke.py` and `python tests/shared_points.py`.

The inventory found 17 names with no static import from another application module. `explore.js` loads `dungeon` dynamically. The other 16 have callers in their own module. For example, `nearestEven` rounds game calculations, `validPlan` checks incoming plans and `shelfKey` identifies persisted builds. Tests and benchmarks also import helpers such as `frameMeter` and `clipPlanes`. No implementation could be removed on this evidence. The token comparison found no identical function bodies of 20 or more tokens in the baseline. It cannot identify equivalent algorithms written differently.

## Type coverage

[tsconfig.json](../tsconfig.json) now lists 37 of 60 application modules, up from 19 at `f97f2aa`. The inventory reports this count as `types.listed` and lists the remaining files in `types.outsideProject`. Run `npm run typecheck` to confirm that the listed files and their dependencies pass. It also checks the service worker under [its own WebWorker project](../tsconfig.worker.json). Both projects check JavaScript and JSDoc with strict TypeScript and emit no files. The vendor bundle is outside the count.

The typed modules cover room decoding, materials, camera math, marker comparisons, container geometry, Live snapshots, item search, counters, calculations and story predicates. The new checks cover the floor and room workers, both relief renderers, the WASM interface, the scene index, the catalog, local models and Live pairing. [The Three.js declarations](../web/src/three.d.ts) expose the bundled exports using the matching r180 types. The browser and Live still use the bundled JavaScript. Validate data from the game and downloaded packs at runtime too.

To inspect the remaining diagnostics without changing the project, run the following from the repository root. A nonzero compiler exit is expected until the entire tree is typed. Separate diagnostics from the imported Three.js bundle when counting application issues.

```sh
audit=$(mktemp -d)
printf '{"extends":"%s/tsconfig.json","include":["%s/web/src/*.js"],"exclude":["%s/web/src/three.js"]}\n' \
  "$PWD" "$PWD" "$PWD" > "$audit/all.json"
ln -s "$PWD/node_modules" "$audit/node_modules"
./node_modules/.bin/tsc -p "$audit/all.json" --pretty false > "$audit/errors"
grep 'error TS' "$audit/errors" | grep -v 'web/src/three.js(' | cut -d '(' -f1 | sort | uniq -c
```

Using the 0.26.1 compiler settings and dependencies for both versions, the full-tree audit reported 2,829 application diagnostics at `f97f2aa` and 2,123 at `5df3ac0`. This excludes 3,597 diagnostics from the old bundled Three.js file. A diagnostic can be a consequence of another one. These counts measure progress toward strict checking. They cannot tell us how many runtime bugs remain.

The remaining 23 modules include the shared UI state, controller code and the eight-module dependency cycle. Even a module without local diagnostics can import code that fails strict checks. Keep the browser module URLs stable while adding types. Moving to `.ts` files requires a build step shared by Pages, browser tests and Live.
