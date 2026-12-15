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

### Reading the latest audit

The [0.27.0 audit](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49442987223) tested 1,048 changes. The tests caught 911, 126 failed to compile and 11 survived. A new [depth test](atlas-render/src/surface/contracts.rs) distinguishes positive and negative zero at a triangle span of 24 pixels. It caught the change to the span comparison on replay.

The other ten cases depend on the input bounds below. Revisit these arguments if the [scene](../src/scene-index.ts), [marker](../src/interiors.ts) or [software relief](../src/surface.ts) caller changes.

| Location | Count | Why the current caller cannot distinguish the results |
| --- | ---: | --- |
| `Grid::first` | 1 | Replacing `index < best` with `index <= best` can only reassign the same ID. Each ID denotes one point in the current grid. |
| `Scene::intersect` | 1 | At `position == end`, the extra right rotation acts on a one-element suffix. The sequence of candidate IDs stays identical. |
| `in_view` | 3 | Changing `> 0` to `>= 0` on any of the three axes selects the opposite bound only for a zero plane coefficient. With finite bounds either product is numerically zero. Its sign cannot affect the visibility comparison against −0.001. |
| `shade` | 3 | In the preview and joint passes, slope and joint factors are in [0, 1]. At most three shadow taps subtract 0.075 and 0.09 each before an optional factor of 0.8. Each scaled channel fits in eight bits. No bits overlap between channels or the alpha mask, so XOR and OR pack the same word. |
| `layout`, `scene_ray` | 2 | Changing the sign of the fallback for a failed length conversion is unobservable on wasm32. Rust vectors hold at most 2,147,483,647 bytes. A 48-byte placement limits the length to 44,739,242. A successful scene query checks the output slice of four-byte IDs, limiting the count to 536,870,911. Both fit in an i32. This bound does not hold for 64-bit hosts. |

The adapter tests call the exported functions directly. They compare returned buffer addresses with the owners and inspect data through safe references. The browser tests independently read WASM memory. The frame size test checks the last legal pixel count and the next one without allocating a two-gigabyte buffer.
