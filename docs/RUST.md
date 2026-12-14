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
