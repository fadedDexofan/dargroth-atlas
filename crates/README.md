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

### Check the 0.26.8 shadow paths

The [first audit of 0.26.8](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49309476761) tested 1,048 changes. The suite caught 906, 126 failed to compile and 16 survived. Eleven of the survivors appear in the historical table below. The other five affect the separate border and interior paths.

The border test now checks a step just below, exactly at and just above the height threshold in both directions. The interior test checks all 256 alpha values on a flat surface. These checks caught all five changes on replay. Use this filter for the line numbers in 0.26.8.

```sh
cargo mutants --workspace --all-features --re 'surface.rs:(339|346|416):.*(replace > with >=|replace \* with /|replace < with <=)'
```

### Reading the 0.25.0 audit

| Native suite | Total | Caught | Survived | Did not compile | Timed out |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline `27802f6` | 1,009 | 147 | 742 | 120 | 0 |
| [First six jobs on `e4f551f`](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49224720229) | 1,009 | 802 | 87 | 120 | 0 |
| [Full rerun](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49225916707) | 1,011 | 877 | 12 | 122 | 0 |

The follow-up tests replayed all 87 survivors. Extracting the frame size calculation added two mutation candidates and left the release WASM byte-identical. The rerun caught 877 of the 889 mutations that compiled (98.65%). Count candidates at any revision with `cargo mutants --workspace --all-features --list | wc -l`.

### Scope of the 12 survivors

The Rust implementation in the [audit revision](https://github.com/fadedDexofan/dargroth-atlas/tree/dc2ba63/crates) still matches 0.26.4. The test suite has changed. Check this separately from the counts with `git diff dc2ba63 -- 'crates/**/*.rs' ':!crates/**/contracts.rs'`. The historical run counts these cases as survivors even where the outputs are equivalent. Revisit the bounds if the [scene](../src/scene-index.ts), [marker](../src/interiors.ts) or [software relief](../src/surface.ts) caller changes.

| Location | Count | Why the current caller cannot distinguish the results |
| --- | ---: | --- |
| `Grid::first` | 1 | Replacing `index < best` with `index <= best` can only reassign the same ID. Each ID denotes one point in the current grid. |
| `Scene::intersect` | 1 | At `position == end`, the extra right rotation acts on a one-element suffix. The sequence of candidate IDs stays identical. |
| `in_view` | 3 | Changing `> 0` to `>= 0` on any of the three axes selects the opposite bound only for a zero plane coefficient. With finite bounds either product is numerically zero. Its sign cannot affect the visibility comparison against −0.001. |
| `shade` | 3 | In the preview and joint passes, slope and joint factors are in [0, 1]. At most three shadow taps subtract 0.075 and 0.09 each before an optional factor of 0.8. Each scaled channel fits in eight bits. No bits overlap between channels or the alpha mask, so XOR and OR pack the same word. |
| `Frame::triangle` | 1 | A span of 24 has a first offset of zero in `Triangle::span`. Multiplication by that offset and addition to the finite gradients leave numeric coverage and picking unchanged. This claim does not cover the sign bit of a zero depth for arbitrary external inputs. |
| `Frame::finish` | 1 | With factor exactly one, shading an opaque pixel again preserves all bytes. The material and elevation palettes use alpha 255. Unpainted pixels have nonfinite depth and skip this branch. The public Rust API also accepts translucent palettes. The 0.26.4 test covers all 256 alpha values on an unshaded pixel and catches this mutation. |
| `layout`, `scene_ray` | 2 | Changing the sign of the fallback for a failed length conversion is unobservable on wasm32. Rust vectors hold at most 2,147,483,647 bytes. A 48-byte placement limits the length to 44,739,242. A successful scene query checks the output slice of four-byte IDs, limiting the count to 536,870,911. Both fit in an i32. This bound does not hold for 64-bit hosts. |

The adapter tests call the exported functions directly. They compare returned buffer addresses with the owners and inspect data through safe references. The browser tests independently read WASM memory. The frame size test checks the last legal pixel count and the next one without allocating a two-gigabyte buffer.
