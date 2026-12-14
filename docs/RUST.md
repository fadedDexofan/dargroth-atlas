# Rust and the browser

Read the affected module, its JS callers and the tests for that boundary first. The Cargo workspace owns versions and lints. [Taskfile.yml](../Taskfile.yml) defines the checks. The compiler pinned by [rust-toolchain.toml](../rust-toolchain.toml) is also the minimum supported version. [The metadata check](../tools/check-workspace.mjs) verifies that match and the production dependency graph.

## Ownership

- `atlas-render` owns the coordinate systems, ordering rules and geometry decisions. Its private modules expose a small facade in `lib.rs`. The crate forbids unsafe code and has no browser, network or game dependencies. It uses `num-traits` for checked numeric conversions.
- `atlas-wasm` owns the existing export names, per-instance buffers and conversion of typed errors to ABI results. Keeping the adapter separate lets native tests call the renderer with slices and values. Only the WASM target exports unmangled symbols. Each name must identify exactly one function in the linked module. Rust 2024 requires an unsafe attribute for those exports. There are no unsafe blocks.
- JS owns scheduling, worker transfers, projection inputs, WebGL calls and presentation. Each subsystem creates a separate instance of the compiled module. The Live DLL embeds the same module.

## Buffer contract

JS asks for storage and fills the returned view synchronously. The lengths are element counts. Offsets returned by the adapter are byte offsets. Rust owns all allocations. JS must reacquire views after a call that can grow memory and copy results before transferring them to a worker. A null allocation result ends the operation.

| Operation | Invariant | Error observed in JS |
| --- | --- | --- |
| Marker layout | Header, 32 directions, complete rows, reserved points and rectangles. The earliest eligible group wins. | Negative count |
| Relief mesh | Indexed triplets and material tags must fit the picking format. Section order determines the slot. | Null pointer |
| Software relief | Triangles stay inside the initialized frame. Equal depth keeps the later fragment. | Null frame or a zero triangle result |
| Static tree | Triangles retain original face IDs even when the lookup order changes. | Zero nodes |
| Scene queries | Call `scene_input` before replacing a table, even with the same row count. Input columns stay fixed until the next replacement. | Zero selection status or a negative candidate count |
| Picking | Closest hit wins. Equal distances use original scene order then face order. Only obstruction tests may stop early. | −1 means a miss. −2 means invalid input. |

## Making changes

1. Identify the owner of the invariant and all consumers. Reproduce a defect before editing. A compile error only proves a compile-time contract.
2. Validate external sizes, ranges and conversions at the boundary. Prefer checked slices, fallible constructors and typed outcomes. Keep missing evidence distinct from an empty result. Preserve stable order and deterministic tie breaks.
3. Keep operations synchronous and bounded. Add a dependency or cache only for a measured need. Separate logical stages and implementations with blank lines. Document public error contracts and safety requirements. Keep implementation history in commits.
4. Test private invariants in child modules and observable ABI behavior through the built binary. Do not widen visibility for tests. For a changed guard, demonstrate a failing test with the guard broken and a passing one with it restored.
5. Run `task check` and `task all`. Keep formatting, native and WASM Clippy, tests, doctests and warning-free rustdoc blocking. Fix diagnostics at the source. Any lint suppression or new unsafe operation requires explicit review. Keep the lockfile current and review dependencies with `task rust:dependencies`. The third-party license check applies to published dependencies. Both local crates are private and unpublished.
6. Compare the same workloads in [PERFORMANCE.md](PERFORMANCE.md). Report changes to output, CPU cost and binary size separately. Test Live with the matching embedded site. Identify simulated checks and device tests separately.

## Testing boundaries

Run `task rust:architecture` to verify the direct production and build dependencies of each crate against Cargo metadata. It also checks the compiler version and the publication settings. This catches a new crate dependency, but cannot detect a misplaced responsibility inside a module.

`task rust:test` runs nextest 0.9.152 with no retries. An empty suite, a flaky success or a process leak fails the run. Cargo repeats the native tests and checks documentation examples in atlas-render separately. Cargo cannot run doctests on the cdylib adapter. Use `task all` for the compiled browser interface, including invalid buffers and repeated calls with a replacement scene.

Install cargo-mutants 27.1.0 and run `task rust:mutants` to exercise four native contracts in CI and locally.

- `near` groups markers strictly inside the radius.
- `Scene::decode_flags` accepts only valid flag combinations from the scene table.
- `Ray::cast` preserves the closest hit, breaks ties by face ID and respects the obstruction threshold.
- `records` rejects incomplete rows.

The task checks that each function has matching mutations. Inspect `mutants.out/missed.txt` for survivors and `mutants.out/unviable.txt` for changes that could not compile. Only a failing test on a compiled mutant counts as a detection. List the entire workspace with `cargo mutants --workspace --all-features --list` and run it without `--list` for a full sweep. The native runner does not exercise the JavaScript caller or the compiled WASM interface.

## Full audit

[Renderer audit](../.github/workflows/audit.yml) runs the entire locked workspace inventory across six disjoint shards on changes to the Rust workspace. Each shard preserves its candidate list, outcomes and survivors. Rerun from the Actions tab or locally with `cargo mutants --workspace --all-features --jobs 2`. The reports distinguish survivors from compile errors and timeouts. A complete inventory does not establish correctness. Review each survivor against the contract, add a test when it changes observable behavior, and record equivalent or unresolved cases. The focused mutation suite remains a required check before publication.

### Reading the 0.25.0 audit

The native suite on `27802f6` caught 147 of 1,009 mutations. Another 742 survived and 120 could not compile. [The first six-shard run](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49224720229) on `e4f551f` caught 802 with 87 survivors and 120 compile failures. Neither run timed out. The next tests replayed those 87 cases. Extracting the frame size calculation added two more cases to the inventory while leaving the release WASM byte-identical. Reproduce the count with `cargo mutants --workspace --all-features --list | wc -l`.

[The full rerun](https://github.com/fadedDexofan/dargroth-atlas/actions/runs/49225916707) tested 1,011 mutations. Tests caught 877 of the 889 that compiled (98.65%). Twelve survived, 122 failed to compile and none timed out.

For a surviving mutation, check the assumptions below before treating it as equivalent. These arguments are limited to the production caller and the named operation.

| Location | Changed behavior and bounds |
| --- | --- |
| `Grid::first` | Reassigning an equal candidate index cannot change the earliest eligible group. The index identifies a single point in a valid grid. |
| `Scene::intersect` | If the insertion position equals the current end, the extra right rotation acts on one element. It preserves the entire candidate order. |
| `in_view` | A zero plane coefficient may select either bound of the box on that axis. With finite bounds both products are numerically zero. The visibility comparison against −0.001 is unchanged, including for negative zero. |
| `shade` | For the caller's finite multipliers in [0, 1], every channel fits in eight bits. The alpha mask and three shifted channels have no overlapping set bits, so XOR and OR return the same word. |
| `Frame::triangle` | For a span of exactly 24, `Triangle::span` gives a first offset of zero. Adding zero times a finite gradient preserves numeric coverage. This says nothing about bitwise identity of signed zero for arbitrary floating-point inputs. |
| `Frame::finish` | With an opaque palette and factor exactly one, applying the shader again returns the same bytes. Pixels without a finite depth skip the shader. This argument excludes non-opaque external palettes. |
| `layout` and `scene_ray` | The two fallback signs on failed length conversion cannot be observed in wasm32. A vector fits in at most 2,147,483,647 bytes. A 48-byte placement limits the length to 44,739,242 and the candidate vector of four-byte IDs limits its count to 536,870,911. Both fit in an i32. The bound does not apply to a 64-bit host. |

The adapter tests call the exported functions directly. They compare returned buffer addresses with the owners and inspect data through safe references. The browser tests independently read WASM memory. The frame size test checks the last legal pixel count and the next one without allocating a two-gigabyte buffer.
