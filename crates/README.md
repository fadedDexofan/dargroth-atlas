# Rust and the browser

The browser calls Rust to lay out markers, build the relief mesh, draw the software fallback and query 3D geometry. Start with the affected module, its JavaScript callers and the tests for that interface.

The [Cargo workspace](../Cargo.toml) sets versions and lint rules. The [toolchain pin](../rust-toolchain.toml) doubles as the minimum supported Rust version. [The mise configuration](../.mise.toml) defines the commands below. See [development setup](../CONTRIBUTING.md) for dependencies.

## Ownership

- [`atlas-render`](../crates/atlas-render/src/lib.rs) defines coordinate systems, ordering rules and geometry calculations. `lib.rs` exposes the public types and keeps the implementation modules private. The crate forbids unsafe code and has no browser, network or game dependencies. It uses `num-traits` for checked numeric conversions.
- [`atlas-wasm`](../crates/atlas-wasm/src/lib.rs) exports the browser entry points, manages each instance’s buffers and translates Rust errors into the return values listed below. Keeping the adapter separate lets native tests call the renderer with slices and values. Only the WASM target exports unmangled symbols. Each name must identify exactly one function in the linked module. Rust 2024 requires an unsafe attribute for those exports. There are no unsafe blocks.
- JavaScript schedules frames, sends data to workers, prepares projection inputs and draws with WebGL. [`core.ts`](../src/core.ts) compiles the module once per JavaScript environment. Each subsystem creates its own instance.

Live uses one DLL. It embeds the connection page and its dependencies. The chosen website supplies `src/layout.wasm`. The optional offline package supplies the same file under `Map/src/` and stores streamed scenery in `World/`. See the [installation guide](../companion/INSTALL.md).

## Buffer contract

Rust owns the buffers. JavaScript requests space and fills the returned view synchronously. Lengths count elements. Offsets count bytes. Stop if allocation returns a null pointer. Reacquire typed array views after any call that can grow memory. Copy results before transferring them to a worker.

| Operation | Invariant | Error observed in JS |
| --- | --- | --- |
| Marker layout | Header, 32 directions, complete rows, reserved points and rectangles. The earliest eligible group wins. | Negative count |
| Relief mesh | Indexed triplets and material tags must fit the picking format. Section order determines the slot. | Null pointer |
| Software relief | Triangles stay inside the initialized frame. Equal depth keeps the later fragment. | Null frame or a zero triangle result |
| Static tree | Triangles retain original face IDs even when the lookup order changes. | Zero nodes |
| Scene queries | Call `scene_input` before replacing a table, even with the same row count. Input columns stay fixed until the next replacement. | Zero selection status or a negative candidate count |
| Picking | Closest hit wins. Equal distances use original scene order then face order. Only obstruction tests may stop early. | −1 means a miss. −2 means invalid input. |

### Clipping and picking in 2.5D

[`triangle` and `hit_triangle`](atlas-wasm/src/lib.rs) share the projected vertices, elevations, depths and the current cut height. Pass the original coordinates to both. Rounding an edge before the hit test can make a visible part of a container unselectable. Equal height at the cut is visible.

[`core.ts`](../src/core.ts) checks the argument counts (18 for drawing and 14 for picking). The counts cannot verify argument order. Use the [scanline](atlas-render/src/surface/contracts/scanlines.rs), [wall](atlas-render/src/surface/contracts/walls.rs) and [lighting](atlas-render/src/surface/contracts/lighting.rs) tests, then compare the [software renderers](../bench/README.md) in the browser.

## Making changes

1. Identify the requirement and the callers that rely on it. Reproduce the defect before editing. A compiler error alone cannot establish runtime behavior.
2. Validate external sizes, ranges and conversions at the boundary. Prefer checked slices, fallible constructors and typed outcomes. Keep missing evidence distinct from an empty result. Preserve stable order and deterministic tie breaks.
3. Keep operations synchronous and bounded. Add a dependency or cache only for a measured need. Separate logical stages and implementations with blank lines. Document public error contracts and safety requirements. Keep implementation history in commits.
4. Test private invariants in child modules and observable ABI behavior through the built binary. Do not widen visibility for tests. For a changed guard, demonstrate a failing test with the guard broken and a passing one with it restored.
5. Run `mise run check` and `mise run all`. Formatting, native and WASM Clippy, tests, doctests and warning-free rustdoc must all pass. Fix diagnostics at the source. Any lint suppression or new unsafe operation requires explicit review. Keep the lockfile current and review dependencies with `mise run rust:dependencies`. The third-party license check applies to published dependencies. Both local crates are private and unpublished.
6. Compare the same workloads in [the benchmark guide](../bench/README.md). Report changes to output, CPU cost and binary size separately. Check the Live connection with the matching site and offline package. Report simulations separately from real devices and game sessions.

## Testing boundaries

Run `mise run rust:architecture` to verify the direct production and build dependencies of each crate against Cargo metadata. It also checks the compiler version and the publication settings. This catches a new crate dependency, but cannot detect a misplaced responsibility inside a module.

`mise run rust:test` runs nextest 0.9.152 with no retries. An empty suite, a flaky success or a process leak fails the run. Cargo repeats the native tests and checks documentation examples in atlas-render separately. Cargo cannot run doctests on the cdylib adapter. Use `mise run all` for the compiled browser interface, including invalid buffers and repeated calls with a replacement scene.

Install cargo-mutants 27.1.0 and run `mise run rust:mutants` to exercise four native contracts in CI and locally.

- `near` groups markers strictly inside the radius.
- `Scene::decode_flags` accepts only valid flag combinations from the scene table.
- `Ray::cast` preserves the closest hit, breaks ties by face ID and respects the obstruction threshold.
- `records` rejects incomplete rows.

The task copies only the Rust workspace, pinned toolchain and test configuration to a temporary directory. This keeps the large map assets out of the build. It stops if any of the four functions drops out of the list or the temporary inventory differs from the original. Inspect `mutants.out/missed.txt` for survivors and `mutants.out/unviable.txt` for changes that could not compile. Only a failing test on a compiled mutant counts as a detection. The native runner does not exercise the JavaScript caller or the compiled WASM interface.

## Full audit

[Renderer audit](../.github/workflows/audit.yml) divides the full mutation list among six independent jobs on changes to the Rust workspace. Each job saves its list, outcomes and survivors. You can rerun it from the Actions tab or audit the workspace locally.

```sh
cargo mutants --workspace --all-features --list
cargo mutants --workspace --all-features --jobs 2
```

Review survivors separately from compile failures and timeouts. Add a test for each change that alters observable behavior. Record why each remaining case is equivalent within the tested bounds or why it remains unresolved. The four focused checks still run before publication.

### Reading a mutation report

The [0.30.1 audit](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49507464711) tested 1,239 changes. The tests caught 1,040, 156 failed to compile and 43 survived. A local rerun of those 43 changes with the 0.30.2 tests caught 28 more. The table below explains the remaining 15 under the stated caller bounds.

The local 0.30.2 inventory contains 1,278 changes, 213 per shard. cargo-mutants 27.1.0 skipped the method named `new`. Renaming it to [`Gradient::from_vertices`](atlas-render/src/surface.rs) exposed 39 additional changes. Local tests caught all 37 that compiled, including all seven in the determinant check. Two failed to compile. This targeted run covers only the 39 additions.

For a picking failure, start with a 2,048 × 1,024 frame. Multiplying the depth buffer length by the width instead of dividing by it wraps the row limit to zero on wasm32. Even a visible pixel fails the hit test. The [native regression](atlas-render/src/surface/contracts/picking.rs) also checks the opposite failure, where an invalid row could wrap onto a valid pixel.

An older short-span optimisation treated some sloping terrain as a solid colour. Place the cut above all three vertices and check the visible colours against the height ramp. A test of depth alone misses that error. The [scanline tests](atlas-render/src/surface/contracts/scanlines.rs) cover cut height, the 24-pixel boundary and the sign of zero.

The following arguments apply only under the stated bounds. Recheck them when changing the [scene](../src/scene-index.ts), [marker](../src/interiors.ts) or [software relief](../src/surface.ts) caller.

| Location | Count | Why the current caller cannot distinguish the results |
| --- | ---: | --- |
| `Grid::first` | 1 | Replacing `index < best` with `index <= best` can only reassign the same ID. Each ID denotes one point in the current grid. |
| `Scene::intersect` | 1 | At `position == end`, the extra right rotation acts on a one-element suffix. The sequence of candidate IDs stays identical. |
| `in_view` | 3 | Changing `> 0` to `>= 0` on any of the three axes selects the opposite bound only for a zero plane coefficient. With finite bounds either product is numerically zero. Its sign cannot affect the visibility comparison against −0.001. |
| `shade` | 3 | Rust clamps slope shading to [0.72, 1]. Stone and joint tones are in [0.85, 1]. At most three shadow taps subtract 0.075 and 0.09 each before an optional factor of 0.8. Each scaled channel fits in eight bits. No bits overlap between channels or the alpha mask, so XOR and OR pack the same word. |
| `layout`, `scene_ray` | 2 | Changing the sign of the fallback for a failed length conversion is unobservable on wasm32. Rust vectors hold at most 2,147,483,647 bytes. A 48-byte placement limits the length to 44,739,242. A successful scene query checks the output slice of four-byte IDs, limiting the count to 536,870,911. Both fit in an i32. This bound does not hold for 64-bit hosts. |
| `Frame::triangle` palette thresholds | 3 | With finite coordinates and valid tone indices, looking up one of the nine precomputed shades gives the same result as shading a level face at each pixel. Even adding the top and bottom rows fits in a wasm32 index because the maximum frame area is i32::MAX / 4. |
| `Frame::triangle` row shortcut | 1 | Skipping the shortcut preserves the depth comparisons and the order of the samples. The palette argument applies to level stone. Without joints, faces that bypass height sampling are already below the cut and use a constant colour. |
| `Frame::triangle` height sampling | 1 | The extra check preserves the constant height of a flat face. On a sloping solid face it runs only when the cut clears the highest vertex by more than the full height range. The projection bounds below keep the recomputed height within this margin. |

The adapter tests call the exported functions directly. They compare returned buffer addresses with the owners and inspect data through safe references. The browser tests independently read WASM memory. The frame size test checks the last legal pixel count and the next one without allocating a two-gigabyte buffer.

### Limits of the height shortcut

[The scanline regression](atlas-render/src/surface/contracts/scanlines.rs) places the first corner 131,072 pixels off screen. The origin lies beyond the opposite edge with exact weights (0, 3, −2). Rounding used to put the sample at the third corner and paint a pixel that picking rejected. This synthetic face is much longer than the game geometry.

Drawing and picking now share a determinant check. For the two cross products `p` and `q`, require `abs(p − q) >= max(1e−6, 4 × f64::EPSILON × (abs(p) + abs(q)))`. Each product uses two coordinate differences and a multiplication. The relative term allows for rounding in those operations and the final subtraction. A large absolute determinant alone can still be the difference of almost equal numbers. The test also checks both windings at the inclusive limit.

The following bounds apply to nonlevel solid faces that can skip height sampling. Use the Float32 vertices passed by [the rasterizer](../src/surface.ts), an effective scale up to 440 pixels per metre, stretch up to 5 and cut at most 10 m. Let R be the vertex height range. In all four tiers the largest absolute height is below 130,000 R. Stretched edges outside walls are shorter than 14.5 m. The eight side faces of the two lower shelf openings have uneven tops. Apply the short solid bound to them as well. Their stretched edges are under 5.51 m. The other wall sides have level top and bottom edges. Walls span at most 48.001 m horizontally and 1.101 m vertically.

For a projected bounding box of width W and height H before clipping, put `E = 2⁻⁵³ × W × H / abs(p − q)`. The following estimates allow up to eight extra pixels per axis for projection rounding.

* Other solids have W and H below 6,500 pixels, giving E below 0.005. The two directly evaluated weights each differ from the stepped ones by at most `25 E + 0.01`. Even if both errors increase height, the excess stays below 0.28 R.
* Walls have W and H below 25,000 pixels and W × H below 280 million, giving E below 0.032. One pair of vertices shares the same screen x. Only one weight can raise the interpolated height above the top, by less than 0.82 R.
* The edge calculation uses the longer coordinate of an edge. On a wall the sloped edge spans the full width and the vertical edge uses the low corner’s weight. On other solids the collinearity test contributes less than 0.03 to the edge parameter. These paths stay within the same margins.

These estimates assume samples stay inside the bounding box and use the current outward rounding in `Gradient::span`. Recheck them for a larger scene, a higher pixel scale or a different clipping rule. The determinant check alone does not establish equivalence for arbitrary Rust inputs.
