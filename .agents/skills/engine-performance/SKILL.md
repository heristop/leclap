---
name: engine-performance
description: Use when measuring or optimizing the speed or memory of the LeClap engine (packages/ffmpeg-video-composer) - a slow render, validation or dry-run compile, a pass that grows faster than the template, heap growth across back-to-back renders, a module-level cache, a leaked listener, child process, temp file or MEMFS file, or a perf PR that must keep output byte-identical.
---

# Engine performance

A render is FFmpeg-bound (historically 78-98% of wall time, `docs/perf-findings.md`), so the TypeScript layer only
matters when it **scales badly** (a pass superlinear in sections, chains, words or keyframes), when it runs **on
every parse** (validation, lint, each format), or on slow hosts (Hermes on device, WASM in a tab). Measure first,
optimize the measured share, and never change a byte of output.

## 1. Measure

| Question                                   | Tool                                                                                                                                                                                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Where does one real render spend its time? | `FVC_PERF=1 pnpm compile <template.json>`: per-phase table + `build/perf-<name>.json` (`src/utils/perf-timer.ts`)                                                                                                                                                        |
| Did a change move real renders?            | `BENCH_RUNS=6 pnpm --filter ffmpeg-video-composer bench [fixtures]` (median, delta vs the previous `build/bench-<sha>.json`). It runs built `dist`: rebuild after each src change, and keep/commit the first run's bench file before the second (same SHA overwrites it) |
| Does a pass scale with the template?       | `pnpm --filter ffmpeg-video-composer perf:probe tests/perf/scaling.probe.ts`                                                                                                                                                                                             |
| Does memory grow across renders?           | `pnpm --filter ffmpeg-video-composer perf:probe tests/perf/memory.probe.ts`                                                                                                                                                                                              |
| What exactly is hot?                       | CPU profile (below), then summarize self time per function                                                                                                                                                                                                               |
| What is FFmpeg itself doing?               | add `-benchmark` (prints `utime/stime/rtime/maxrss`) or `-progress pipe:1` to the logged command and rerun it by hand                                                                                                                                                    |

Details `docs/performance.md`; history and implemented wins `docs/perf-findings.md`.

### Probes (`tests/perf/*.probe.ts`, `vitest.probe.config.ts`)

Kept out of the unit suite: they print, never assert. They run `src` through vitest (swc keeps tsyringe's decorator
metadata) with the **dry-run FFmpeg adapter** (`tests/fixtures/dry-run-ffmpeg.ts`), so they time the TypeScript
layer alone, in milliseconds, without media.

- **Scaling** (`scaling.probe.ts`): a bundled template grown to N sections (`scaledTemplate` in `probe-kit.ts`, with
  the creative-kit partials attached) through `validateForRender`, `getMotionWarnings`, `expandForBuild`,
  `prepareMotion` and a full dry-run compile, plus one section with a growing subtitle track. Prints the growth
  exponent `k` between sizes: ~1 linear, ~2 quadratic, ~3 cubic. Knobs: `PROBE_SIZES=10,40,160,640`,
  `PROBE_TEMPLATE=story-reel`, `PROBE_RUNS`, `PROBE_DENSE=100,400,1600`. Single runs are noisy: trust a `k` only when
  it holds over two size steps and a profile names the culprit.
- **Memory** (`memory.probe.ts`): the same template compiled back to back, heap read after a forced GC (`--expose-gc`
  is set by the config), with process listeners, `os.tmpdir()` entries and live child processes counted.
  `PROBE_RENDERS`, `PROBE_SECTIONS`, `PROBE_HEAP_SNAPSHOT=<dir>` (writes `after-warmup` / `after-renders`),
  `PROBE_REAL=<fixture>` renders `tests/fixtures/<fixture>.json` with the real FFmpeg (put mise's first on `PATH`:
  `PATH="$(dirname "$(mise which ffmpeg)"):$PATH"`; Homebrew's lacks drawtext; `gradient` needs no media). Read the
  slope after ~20 renders: the first renders grow while V8 tiers code up. Diff the two snapshots by node type and
  name; growth that is all `code` / `FeedbackVector` / `BASELINE` is JIT, not a leak.
- **CPU profile of a probe**: vitest's fork worker exits before `--cpu-prof` writes, so profile in-process with
  `node:inspector/promises` (`Profiler.start` / `Profiler.stop`) around the call, write the `.cpuprofile`, and sum
  `timeDeltas` per `callFrame` for self time. Warm the call once first, unless you are measuring the cold path (the
  first compile of a vitest run also downloads fonts into a fresh `FVC_FONT_CACHE_DIR`).

Run one engine suite or probe at a time and check `uptime` first: a loaded host blows director timeouts and makes
timings meaningless.

## 2. Known hot paths and their complexity

| Path                                                                                             | Complexity                                    | Notes                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `encodeBt709Colours` on every command (`core/bt709-colours.ts`, via the determinism command tap) | O(command length + chains)                    | `toneMappedInputs` walks back from each `zscale` once. It used to walk forward from every input, rescanning every chain: cubic in sections, 20 s of a 400-section compile                                                                                                            |
| Transition assembly (`editor/VideoEditor.ts`, `buildTransitionsCommand`)                         | O(sections) chains, one `-filter_complex`     | Every per-command pass over its graph must stay linear in chains                                                                                                                                                                                                                     |
| Spring easings (`core/motion/curves.ts`)                                                         | settle scan: 6000 closed-form steps, memoized | `springSettleTime` is asked by every parse of the same easing (validation, lint, each format, lowering); keyed by its four numbers, bounded                                                                                                                                          |
| Validation (`services/TemplateValidator.ts`)                                                     | O(sections) per pass, ~10 passes              | Each advisory module re-runs `expandSectionsSafe`; linear, ~0.2 ms per section                                                                                                                                                                                                       |
| Expansion (`core/expand-sections.ts`: repeat → prefill → partials → scopes → comparison timing)  | O(descriptor)                                 | `expandForBuild` deep-clones once (`structuredClone`): sugar mutates `section.filters` in place                                                                                                                                                                                      |
| `prepareMotion` (theme → motion tokens → time refs → auto sfx → raw-filter gate → pixel scale)   | O(descriptor)                                 |                                                                                                                                                                                                                                                                                      |
| LUT staging (`editor/managers/AssetManager.ts` `fetchLuts`, `presets/lut-library.ts` `cubeFor`)  | 17³ lines per generated cube                  | A generated cube is built only when it is not staged yet (the build dir keeps `luts/` across renders); a user `url:` cube is always read and validated, and its staged copy is replaced when the source changed (the name follows the URL: the filter graph is built before staging) |
| Render manifest (`services/render-manifest-node.ts`)                                             | O(bytes of every source and the output)       | Node-native SHA-256 in 1 MiB chunks. The portable `core/determinism/sha256.ts` runs ~50 MB/s and buffers twice: keep it for strings and non-Node hosts                                                                                                                               |
| Section cache keys (`services/section-cache-node.ts`)                                            | one streamed digest per input file            | `fileDigest` memoizes by path + inode + size + mtime + ctime (bounded, LRU)                                                                                                                                                                                                          |
| Subtitles (`editor/presets/subtitles.ts`)                                                        | linear in words (≤ 5000)                      |                                                                                                                                                                                                                                                                                      |

Measured on this branch's probes (Apple Silicon, loaded host, dry run): `fast-curious` scaled to 640 sections
compiles in ~1.9 s, every pass `k ≈ 1`.

## 3. Memory and leak checklist for this codebase

- **Module-level caches** (`grep -rn "^const .* = new Map" src`): each must be keyed by a bounded domain (generated
  tables: `font-coverage.ts`, `kinetic/layout.ts`) or evict with `rememberBounded` (`src/utils/bounded-cache.ts`; store again on a hit for LRU, and size the cap well above one template's working set).
  A key with a digest, an mtime, a user font or a spring is unbounded in a long-lived host (MCP server, studio,
  browser tab, the app). Bounded today: `command-inputs-node` digests, `footage-analysis-node` silences,
  `satori-raster` font instances, `stage-html-layer` `PROCESS_MEMORY`, `mask-raster` `OUTLINES`, spring settle times.
- **tsyringe singletons holding per-render state**: `project`, `template`, `segment` are `registerInstance`d once
  per process. Every per-render field must be reset at the start of a compile (`Project.resetBuildState`), not only
  in `clean()`, which an errored render skips. New accumulating fields (arrays, maps) go into that reset, cleared in
  place.
- **Listeners**: `attachCompilationListeners` returns `detach()`, called when the compile settles; `EventManager`
  makes a new emitter per `connect()`. Any `on(...)` / `addEventListener` added must have its `off` on every exit
  path. The memory probe counts process listeners.
- **Timers**: clear every `setInterval` / `setTimeout` on success, failure and cancel (`FFmpegDeviceAdapter`
  progress polling, `FFmpegWasmAdapter.waitForReady`).
- **Native and WASM objects**: every `new resvg.Resvg(...)` and its `render()` image is `free()`d in `finally`
  (`satori-raster.ts`, `svg-raster-node.ts`); the GC never returns WebAssembly memory. Apply the same to any new
  wasm handle (harfbuzz blobs/faces, resvg).
- **WASM MEMFS** (`FFmpegWasmAdapter`): inputs are re-copied into MEMFS before every command and outputs read back,
  but nothing is unlinked after the command. Files stay until the same path is overwritten, so distinct clip paths
  accumulate across renders in one tab, and one render holds every input and intermediate at once (the ~2 GB
  ceiling in AGENTS.md is hit earlier). Unlink what a command bridged once its output is read back.
- **Child processes**: the memory probe's `PROBE_REAL` mode counts children still alive after each render (expect
  0). Long measurements (`runMeasurement`, `style-frames-node.ts`) must kill on timeout.
- **Temp files**: staging writes through a temp name then renames (`atomicCopy`; `AssetManager.writeAtomically` for generated LUTs/panels and user cubes); concat lists and music temps are
  unlinked. Segment outputs (`<section>_output.mp4`) and staged fonts/LUTs stay in `buildDir` after a successful
  render (bounded per template, but a host rendering many templates into one build dir grows on disk).
- **Large buffers**: never `readFileSync` a clip or an output to hash or copy it; stream or chunk (the manifest
  digest and `fileDigest` do).

## 4. Keeping an optimization deterministic

Determinism is a product promise (`docs/engine-configuration.md#deterministic`, `core/determinism/`, the render
manifest, `leclap verify`):

- Same input, same bytes: an optimization may change how a value is computed, never the value. Memoize only pure
  functions, keyed by every input that reaches the result (normalize defaults the way the function does; keep `-0`
  apart from `0` when the arithmetic could tell them apart). Eviction must only ever cost a recomputation, which holds only when the cache key covers every input that reaches the value (a path is not the bytes behind it).
- No new dependence on iteration order of hash maps over unordered sources, time, randomness or concurrency
  completion order (the manifest sorts sections by name for that reason).
- Gates before merging: `tests/filtergraph-goldens.test.ts` (the exact command set of every bundled template, node
  and device profiles; run with `TMPDIR=/tmp`, the goldens normalize that temp root), `tests/pixel-goldens.test.ts`,
  `tests/determinism-*.test.ts`, `tests/fx-determinism.test.ts`, plus the unit suite of each touched module.
  Never refresh a golden (`-u`) to make a perf change pass.
- Platform reach: `src/core/**` runs in Node, the browser and Hermes. `node:crypto`, `node:fs` and friends only in
  `*-node.ts` services and Node adapters.

## 5. TDD and reporting

- Red first: a test that pins the cost (e.g. a 600-input transition graph labelled in < 1 s, a 32 MB digest in
  < 300 ms, 5000 repeated spring asks in < 250 ms) with a margin of 3-10x over the fixed time, so a loaded CI
  runner never flakes, and a correctness test that pins the exact output alongside it.
- Report each finding as: file:line, the evidence (profile share, probe exponent, before/after ms at named sizes,
  host and load), the fix, and whether goldens stayed byte-identical. Rank by impact (share of a realistic render
  or of a scaling cliff) times confidence. Leave risky refactors as follow-ups with their numbers.
- In the PR (pr-creation skill): `perf(engine): <outcome>` title, the defect first, `No visible change: engine
  performance`, the measured numbers in Tests.
