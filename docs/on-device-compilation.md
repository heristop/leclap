# 📱 On-Device Compilation

The Expo app renders templates on-device through the same `ffmpeg-video-composer` core used by Node and browser hosts. Rendering uses an embedded FFmpeg CLI rather than a compile server. Bundled assets are staged locally; templates with remote assets may still need downloads.

> For the overall system architecture — including how FFmpeg detection selects a backend — see [`architecture.md`](./architecture.md#cross-platform-support).

## Host configuration

The app's `CoreCompilationService` builds `ProjectConfig` from the descriptor and recorded clips.
It stages assets locally, maps effective section names into `userVideoPaths`, passes form `fields`,
and forwards an optional `qualityTier`. Android uses `libopenh264` + AAC; iOS uses
`h264_videotoolbox` + AAC. The host sets `hwaccel: null` and `preset: 'medium'`; these encoder
families use their own bitrate arguments rather than libx264 presets.

Descriptor `global.orientation` resolves dimensions and `global.fps` overrides host fps. Segment
rendering is serial, regardless of `hardwareConfig.maxRenderConcurrency`, because the native
engine serializes FFmpeg invocation. `compileReactNative` always validates descriptors.

MCP settings such as the worker timeout configure the separate Node server, not this engine. An
`effect` section must be resolved by a host `EffectRenderer` and supplied as a compatible clip;
unresolved `effect` sections are rejected before native platform initialization. Native motion, text easing and APNG
overlay recipes use the on-device FFmpeg route. See [engine configuration](./engine-configuration.md)
for the complete field/default reference and reproducibility limits.

## Expo dependency upgrades and validation

The reference app uses Expo SDK **57**, React Native **0.86.3**, React **19.2.3**,
Reanimated **4.5.1** and Worklets **0.10.1**. Expo modules follow the SDK's bundled version
recommendations. Keep the workspace lockfile, run `expo install --check` and Expo Doctor,
then regenerate native projects and install iOS pods after upgrading. The
`expo-build-properties` plugin enables the scene lifecycle required by iOS 27; the existing
NDK 27.1 and iOS deployment target plugins still apply.

Build the Android ARM64 debug app and unsigned iOS ARM64 simulator app as described in the
[mobile README](../apps/leclap-expo/README.md#native-build-checks). Native app builds use the
staged FFmpeg/Rust binaries; they do not rebuild that toolchain.

The `leclap://ffmpeg-spike` diagnostic compiles a bounded JSON descriptor twice through the
production `compileOnDevice` service. It covers title/caption reveals, footage, a zoom pulse
and bundled music. Each pass verifies H.264/AAC, 1280×720, 30 fps and approximately three
seconds with native ffprobe. Unit tests also reject invalid duration, frame rate, dimensions,
audio and failed native calls. Hydrate the bundled sample from Git LFS and start Metro first.
A simulator/emulator check does not replace signed release builds or physical-device testing.

The `leclap://all-templates-test` device check compiles every bundled template through
`compileOnDevice`, one after another in one process, with the bundled sample clip in each recorded
slot (`?only=interview,story-reel` narrows it). Each template logs a `LECLAP_ALLTEMPLATES <id>=OK|FAIL`
line with its render time, so a run reads from `adb logcat` or the simulator log. With a Release build
installed, `maestro test apps/leclap-expo/.maestro/all-templates.yaml` runs it and fails on any FAIL.

## 4K bench (issue #212)

On device `global.resolution: "4k"` is refused (`resolution_unsupported`), and 1080p is still downgraded to 720p by
`compileReactNative`, because nobody has measured what the phone encoders do with large frames. The bench produces
those measurements on a real phone, so the refusal can be lifted behind a capability probe or documented as staying.

**What it does.** It renders a fixed matrix of 5 s clips, one after another: each encoder x 1080p, 2160p x landscape
(1920x1080, 3840x2160), portrait (1080x1920, 2160x3840). Android runs `libopenh264` (what exports use) and `mpeg4` (the
LGPL software fallback); iOS runs `h264_videotoolbox` (what exports use; iOS ships no openh264) and `mpeg4`. Each case
is a title card and a captioned clip (the native engine check's template, without music). The only way past the
refusal is `compileReactNativeForBench`, called from `CoreCompilationService` built with the bench option. That is a
constructor argument, not a descriptor field, and `compileOnDevice` (the builder and every export) never passes it;
`tests/reactnative-bench-entry.test.ts` and `compileOnDevice.test.ts` pin that a 4K template still gets
`resolution_unsupported` / the 720p downgrade.

**Running it on a phone** (do it on the low-end and on a recent one):

1. Hydrate `apps/leclap-expo/assets/sample.mp4` from Git LFS (a pointer file cannot be decoded), build the engine and stage
   the assets: `pnpm --filter ffmpeg-video-composer build && node scripts/copy-core-assets.ts`, with the engine
   binaries staged as in [Building the engine locally](#building-the-engine-locally).
2. Install a dev build, release variant for honest timings: `pnpm --filter @leclap/expo exec expo run:android --variant release --device`
   (iOS: `expo run:ios --configuration Release --device`). A debug build also works with Metro running (and `adb reverse` on Android).
3. Keep the phone plugged in with the screen on (Android: Developer options, Stay awake; iOS: Auto-Lock to Never). A thermally
   throttled phone is itself a result: let it cool between devices.
4. Open the hidden screen by deep link; nothing in the UI links to it. Android:
   `adb shell am start -a android.intent.action.VIEW -d "leclap://resolution-bench?label=pixel-3a"`. iOS: type
   `leclap://resolution-bench?label=iphone-15` in Safari on the phone (simulator: `xcrun simctl openurl booted ...`).
   `label` is free text copied into the report; iOS does not expose the model name to JavaScript, so set it there.
5. Tap **Start bench** and wait. Each case shows `OK`, `FAIL` with the engine's message, or `KILLED`. If the system kills the
   app (likely memory), relaunch the same link: the case that was running is recorded as `KILLED` and **Continue** carries on.
   **Reset** clears the saved state.
6. Tap **Share report (JSON)** (the share sheet has Copy), or read it from the log:
   `adb logcat -s ReactNativeJS | grep LECLAP_RESBENCH` (one line per case, then `LECLAP_RESBENCH_REPORT <json>`).

**Reading the report** (`BenchReport`, `schema: 1`): `device` (platform, OS version, model, label), `engine.ffmpegVersion`, and
for every case:

| Field                           | Meaning and how it is obtained                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `outcome`, `error`, `errorKind` | `ok`, `error` or `crashed` (app killed mid-case, detected on relaunch). `error` is the engine's exact text, including any H.264 level or frame size limit message; `errorKind` is a coarse reading (`level_or_size_limit`, `out_of_memory`, `encoder_unavailable`, `cancelled`, `other`).                                                                                                                                                                                                                                                                                                              |
| `renderMs`                      | Wall clock around the whole compile of that case, asset staging included.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `outputBytes`                   | Size of the output file, read before it is deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `probe`                         | `ffprobe` read back through the device engine: codec, profile, **level**, width x height, pixel format, frame rate, duration. `mpeg4` reports no level.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `dimensionsMatch`               | The probed frame equals `expectedWidth` x `expectedHeight`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `memory`                        | Android only: the app process's resident set read from `/proc/self/status`. `peakRssKb` is the highest `VmRSS` sampled every 250 ms during the case (a spike shorter than that can be missed), `rssBeforeKb` / `rssAfterKb` bracket it, and `processPeakKb` is the kernel's `VmHWM` for the whole process so far (it never drops between cases, so use it as an upper bound). The engine runs in the app process, so this is the engine plus the app. iOS exposes nothing to JavaScript: `source: "unavailable"`; use Instruments (Allocations) on the run, and rely on `KILLED` as the memory signal. |

`verdict.device` summarises the production encoder alone: `capable` when both 2160p cases rendered, came out at the frame
asked for, and took at most `BENCH_MAX_REALTIME_FACTOR` (8) times the clip length (40 s for 5 s); `refuse` otherwise, with
`verdict.reasons` naming the cases; `inconclusive` when the 1080p baseline failed or a case is missing (the bench, not the
phone, is then at fault: rerun). `verdict.mpeg4Renders2160p` says whether the fallback encoder managed 2160p.

**Decision rule for #212.**

- Both phones `capable`: lift the refusal behind a capability probe (frame size and level accepted by the encoder, free memory) with a fallback
  to 1080p and a `resolution_downgraded` warning when the probe fails.
- The recent phone is `capable` and the low-end one is `refuse` or `KILLED`: lift it only if the probe can tell them apart
  from a signal the app can read before rendering (total RAM, a trial encode of one 2160p frame); otherwise it stays refused.
- Neither is `capable`, or a `capable` phone only manages it with `mpeg4`: keep the refusal and document why (the
  measured level or size error, the time, the memory) in the engine configuration docs. An `mpeg4` 4K file is not a
  baseline to ship: it is MPEG-4 Part 2 at far higher bitrates, with poor player support.
- Whatever the verdict, 1080p on device (still clamped to 720p) is a separate question the same report answers: its cases
  show whether 1080p can stop being downgraded.

## Why

The native backend embeds the FFmpeg `ffmpeg`/`ffprobe` programs (pinned to n8.0, with `drawtext` enabled) in a Rust library. It is another `AbstractFFmpeg` implementation in the existing director/builder pipeline: shared managers build commands, and the backend executes them. Runtime support depends on the built codecs/filters and available media, rather than a promise that every descriptor renders offline.

## Two halves

| Half                | Lives in                                                                                          | Role                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **Build toolchain** | `scripts/ffmpeg/`                                                                                 | Compiles FFmpeg + deps into static libs (`libfftools.a` …) per target |
| **Runtime engine**  | `packages/ffmpeg-engine/` (Rust) + `apps/leclap-expo/modules/leclap-ffmpeg/` (Expo native module) | Wraps those libs and exposes `run`/`probe`/`version`/`cancel` to JS   |

---

## Runtime flow — compiling a template

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'fontFamily': 'system-ui',
    'fontSize': '13px',
    'primaryColor': '#fff',
    'primaryTextColor': '#2A3F4D',
    'primaryBorderColor': '#7C8D9D',
    'lineColor': '#7C8D9D',
    'tertiaryColor': '#fff'
  }
}}%%
graph TD
    classDef entry fill:#FFF4E6,stroke:#E8A364,stroke-width:2px
    classDef app fill:#EDF7FF,stroke:#4B83B8,stroke-width:2px
    classDef core fill:#E8F3EC,stroke:#67B58A,stroke-width:2px
    classDef native fill:#F9F3FF,stroke:#9D7AB8,stroke-width:2px
    ui["Builder / recording flow (Expo)"]:::entry
    gate["compileOnDevice()<br/>native availability + capability checks"]:::app
    error["Failed CompileVideoResult<br/>no compile-server fallback"]:::app

    subgraph Expo ["📱 On-device service"]
        ccs["CoreCompilationService.compile()<br/>stage assets, build ProjectConfig + NativeEngine"]:::app
        mod["leclap-ffmpeg module<br/>run / probe / version / cancel"]:::native
    end

    subgraph Core ["💎 Shared composition core"]
        crn["compileReactNative()"]:::core
        director["TemplateDirector / SegmentBuilder<br/>VideoEditor / MusicComposer / AnimationComposer"]:::core
        adapter["FFmpegDeviceAdapter.execute(cmd)<br/>parseCommand → engine.run(args)"]:::core
        fs["FilesystemExpoAdapter"]:::core
    end

    subgraph Native ["⚙️ Native engine"]
        kt["Kotlin / Swift module (uniffi)"]:::native
        rust["Rust run / probe<br/>serialized by ENGINE_LOCK"]:::native
        shim["C shim<br/>prepends argv[0]"]:::native
        ff["patched fftools<br/>ffmpeg_main / ffprobe_main"]:::native
    end

    out[("output .mp4 in cacheDirectory")]:::core

    ui --> gate
    gate -->|"available"| ccs --> crn --> director --> adapter
    gate -->|"unavailable"| error
    crn -.-> fs
    adapter -->|"args: string[]"| mod --> kt --> rust --> shim --> ff --> out
    out -->|"file:// URI"| ccs
    ccs -->|"engine failure"| error
```

`compileOnDevice()` checks availability via the native module's `version()` and returns an error when the engine is absent (for example, Expo Go). `describeOnDeviceCapability()` currently returns `{ capable: true }`; it does not reject animation maps. The old ZIP-frame overlay path has been replaced by single-file APNG/WebM overlays. Engine failures are returned to the caller, with no server fallback.

`CoreCompilationService` stages bundled fonts, emoji, music, videos, animations, backgrounds, and watermarks into the cache assets directory through one helper (`bundled-asset.ts`). In an Android release build, expo-asset gives a bundled image its drawable resource name as `localUri` instead of a file. The helper therefore uses `localUri` only when it is a `file://` file that exists, and otherwise copies the resource out through ExpoAsset's native download. It then maps recorded clips to real paths, and invokes `compileReactNative`. The native adapter can inject `-progress <file>` and poll output time every 500 ms for intra-segment progress. An `AbortSignal` listener calls the native `cancel()` hook during compilation; it is removed when the call settles.

### HTML layers

Hermes has no WebAssembly, so HTML layers (`inputs[].type: "html"`) are drawn in a hidden
`react-native-webview`. The engine build writes `dist/html-rasteriser.html` (5.2 MB, about 1.9 MB gzipped): the
same Satori + resvg + HarfBuzz pipeline as Node, with its three WebAssembly modules inlined.
`scripts/copy-core-assets.ts` stages it as `apps/leclap-expo/assets/html-rasteriser/html-rasteriser.html`
(build the engine first; the staged copy is not committed).

The page runs on the phone's own web engine, which the app does not ship, so it supports a baseline:
**Android System WebView 87 or later** (Satori needs `Intl.Segmenter`, new in 87; Android 7+ updates the
WebView from the Play Store) and **iOS 16.4 or later** (the app's deployment target; WKWebView is Safari's
engine). The page build targets `chrome87` and `safari16.4`, so newer syntax is lowered, and
`src/html-raster-webview/compat.ts` adds the built-ins its dependencies call that those engines lack
(`Array.prototype.at`, for Satori's gradients), only where missing. The engine's own code avoids newer
built-ins (`core/deferred.ts` stands in for `Promise.withResolvers`, Chrome 119 / Safari 17.4).
`tests/html-raster-webview-page.test.ts` fails the build when the bundled page calls a built-in newer than the
baseline, and draws the golden card with those built-ins deleted.

`CoreCompilationService` registers the app's rasteriser with `registerHtmlRasteriser` before each compile.
When the descriptor has an HTML layer, `<HtmlRasterView />` (mounted in the root layout) opens the page while
the other assets stage. The page is reused for every layer of the render and torn down when the compile ends.
Layers go over `postMessage` one at a time as JSON: the element tree, the box, and each font's bytes in base64
the first time the page needs them. The PNG comes back in base64. A page built against other engine versions
is refused, and a WebView process that dies fails its layer, so the next layer opens a new page.

The PNGs match Node's byte for byte; `tests/html-card-sample.test.ts` and the device check pin the same
hashes. Run the check with `leclap://ffmpeg-spike?check=html` (or the **HTML layers** button). It compiles the
`html-card` sample and logs the page load time, each layer's time, and whether its bytes match Node's.

Measured with the debug build and Metro, on a host under heavy load:

| Device                             | Page ready | Price tag 300×120           | Card 560×300 with a 40 px shadow |
| ---------------------------------- | ---------- | --------------------------- | -------------------------------- |
| iPhone 16 Pro simulator (iOS 18.6) | 0.9–1.5 s  | 14–16 ms (9–11 ms drawing)  | 1.7–1.9 s                        |
| Pixel 3a emulator (API 34, arm64)  | 2.1–2.5 s  | 73–83 ms (42–67 ms drawing) | 7–25 s                           |

A layer without a large shadow fits the 150 ms budget. A big `box-shadow` blur costs about the same on Node
(2–3 s for that card), so it comes from resvg's blur, not from the WebView. The page is kept on screen
(one pixel, nearly transparent) and loaded from its file: Android barely ran an off-screen page, and handing
it 5 MB as an inline string took the emulator 20–60 s.

The table was measured on the first, one-scene `html-card`. The sample is now a three-scene reel of six layers
whose cards keep their shadows to a 24 px blur for that reason; the check reports each layer by its box size.

---

## Build toolchain — producing the engine

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'fontFamily': 'system-ui',
    'fontSize': '13px',
    'primaryColor': '#fff',
    'primaryTextColor': '#2A3F4D',
    'primaryBorderColor': '#7C8D9D',
    'lineColor': '#7C8D9D',
    'tertiaryColor': '#fff'
  }
}}%%
graph LR
    classDef build fill:#FFF4E6,stroke:#E8A364,stroke-width:2px
    classDef artifact fill:#E8F3EC,stroke:#67B58A,stroke-width:2px
    classDef native fill:#F9F3FF,stroke:#9D7AB8,stroke-width:2px

    deps["freetype 2.13.3 · harfbuzz 8.5.0<br/>openh264 2.5.0 · libvpx 1.14.1<br/>(build-deps.sh / build-deps-ios.sh)"]:::build
    scripts["scripts/ffmpeg<br/>build-{host,android,ios}.sh<br/>patch-fftools.sh"]:::build
    dist["dist/[target]/lib<br/>libfftools.a + FFmpeg n8.0 static libs"]:::artifact
    crate["packages/ffmpeg-engine<br/>build.rs links via pkg-config"]:::native
    so["libleclap_ffmpeg_core (.so / .a)<br/>bindings regenerated separately"]:::artifact
    jni["modules/leclap-ffmpeg<br/>android jniLibs/[abi] · iOS LeclapFfmpegCore.xcframework"]:::native

    deps --> scripts --> dist --> crate --> so --> jni
```

`patch-fftools.sh` renames FFmpeg's `main` → `ffmpeg_main` / `ffprobe_main` and resets the FFmpeg render globals at entry, making the CLI **re-entrant** so it can be called repeatedly in-process. `patch-fftools.sh` also injects the cancellation hook into FFmpeg's translation unit. `build.rs` links `libfftools.a` before its FFmpeg/dependency libraries, producing an Android engine `.so` with no separate runtime FFmpeg library dependency. Android embeds openh264 and libvpx; iOS embeds libvpx and enables VideoToolbox instead of openh264. The macOS host test library dynamically links Homebrew openh264/libvpx. Versions are pinned in `scripts/ffmpeg/versions.env`.

### Building the engine locally

The staged engine binaries (`apps/leclap-expo/modules/leclap-ffmpeg/android/src/main/jniLibs/<abi>/*.so`,
`apps/leclap-expo/modules/leclap-ffmpeg/ios/LeclapFfmpegCore.xcframework`) are **not committed** — build them from
source. Run these commands from the repository root. The current Android scripts select the macOS NDK host toolchain (`darwin-x86_64`); iOS requires macOS + Xcode. Versions and target minimums are in `scripts/ffmpeg/versions.env` (Android API 24, iOS 13.0):

```bash
# one-time prerequisites
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android \
  aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
cargo install cargo-ndk   # android; also needs NDK 27.1 (see versions.env)

bash scripts/ffmpeg/build-engine.sh          # both platforms; a cold build can be lengthy
bash scripts/ffmpeg/build-engine.sh android  # or one platform
```

---

## Boundary contracts (the schema)

Each hop and exactly what crosses it:

| Boundary            | Call                                                                 | Input                                                                   | Output                                                               |
| ------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| App → compile entry | `compileOnDevice(descriptor, recordedVideos, options)`               | descriptor, section-keyed clips, optional quality/progress/abort signal | `CompileVideoResult { success, outputUri?, error? }`                 |
| Entry → service     | `CoreCompilationService.compile(input, options)`                     | `CompileInput { descriptor, clips, qualityTier? }`, `CompileOptions`    | `CompileResult { success, outputUri?, error? }`                      |
| Service → core      | `compileReactNative(projectConfig, descriptor, engine, onProgress?)` | `ProjectConfig`, resolved `TemplateDescriptor`, injected `NativeEngine` | output path or `null`; can throw                                     |
| Core → adapter      | `FFmpegDeviceAdapter.execute(cmd)` / `getInfos(src)`                 | command string without program name / media path                        | `{ rc: number }` / `FFMpegInfos`; throws on non-zero native code     |
| Adapter → module    | `engine.run(args)` / `engine.probe(args)`                            | argv without program name                                               | `{ code, log }` / `{ code, output }`                                 |
| Module → Rust       | uniffi `run` / `probe`                                               | `Vec<String>`                                                           | `RunResult { code: i32, log }` / `ProbeResult { code: i32, output }` |
| Rust → C shim       | `leclap_ffmpeg_run` / `leclap_ffprobe_run`                           | argc and argv without `argv[0]`                                         | integer exit code                                                    |
| C shim → fftools    | `ffmpeg_main` / `ffprobe_main`                                       | argc + 1, argv with program name                                        | exit code; writes output files or probe output                       |

- `NativeEngine` avoids importing the app's native module into shared code. It requires `run`/`probe` and optionally supplies `progressFilePath`/`readTextFile`. The RN filesystem adapter itself imports `expo-file-system/legacy`.
- Rust `run` and `probe` serialize behind `ENGINE_LOCK` because fftools uses global state. `run` captures stderr, and `probe` captures stdout through file-descriptor redirection. Empty argv or an interior NUL returns `ARGV_ERROR` (`-2`) without invoking fftools.
- `version()` is synchronous and used as a presence check. `cancel()` bypasses the mutex and requests cooperative shutdown of the current `run`, normally returning code 255. It does not cancel `probe`; idle cancellation is cleared when the next run resets its flags.
- `FFmpegDeviceAdapter.getInfos()` extracts the outer JSON object from probe output; malformed JSON with a zero exit code yields no streams so callers can use declared duration. A non-zero probe code throws.
- Android output uses **libopenh264** (software H.264) + AAC. iOS uses **h264_videotoolbox** + AAC, selected in `CoreCompilationService.codecConfig`. The build disables GPL and includes no libx264.
- Compilation entry points require effect sections to be resolved before rendering; the native executor does not render motion JSON itself. See [template configuration](./template-configuration.md) for the effect-resolution contract.

---

## Filter capability matrix

The supported filter inventory and device compatibility rewrites are **generated, not hand-maintained**: see [`docs/runtime-capabilities.md`](./runtime-capabilities.md). It's produced by `pnpm --filter ffmpeg-video-composer generate:capabilities` from `ENGINE_EMITTED_FILTERS` + `FILTER_COMPAT` (engine) and the device build's `--enable-filter` list (`scripts/ffmpeg/common.sh`). The command also writes `packages/ffmpeg-video-composer/src/editor/utils/device-filters.generated.ts`. Two guard tests keep the artifacts current: `tests/capability-matrix.test.ts` (the doc matches the generated render) and `tests/lgpl-filter-audit.test.ts` (declared filter emissions and preset outputs are covered by the allowlist or compatibility rewrites). The matrix assumes full Node/WASM builds; it does not probe an installed binary. Changes to the allowlist require rebuilding/staging the native engine and updating the app build; existing binaries may lack newly listed filters.

---

## Key files

| Concern                                    | Path                                                                                                                                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local compile entry + capability gate      | `apps/leclap-expo/src/services/compile/{compileOnDevice,capability,ffmpegAvailability}.ts`                                                                                        |
| On-device service (builds config + engine) | `apps/leclap-expo/src/services/compile/CoreCompilationService.ts`                                                                                                                 |
| Expo native module (JS surface)            | `apps/leclap-expo/modules/leclap-ffmpeg/index.ts` (+ Android Kotlin, iOS Swift, `jniLibs/`)                                                                                       |
| Core RN entrypoint                         | `packages/ffmpeg-video-composer/src/reactnative.ts`                                                                                                                               |
| FFmpeg adapter (core ⇄ engine)             | `packages/ffmpeg-video-composer/src/platform/ffmpeg/FFmpegDeviceAdapter.ts`                                                                                                       |
| Device filesystem adapter                  | `packages/ffmpeg-video-composer/src/platform/filesystem/FilesystemExpoAdapter.ts`                                                                                                 |
| Rust engine crate                          | `packages/ffmpeg-engine/{Cargo.toml, src/lib.rs, csrc/ffmpeg_shim.c, build.rs}`                                                                                                   |
| FFmpeg build toolchain                     | `scripts/ffmpeg/{versions.env, common.sh, build-engine.sh, build-deps.sh, build-host.sh, build-android.sh, build-ios.sh, patch-fftools.sh}`                                       |
| In-app smoke test                          | `apps/leclap-expo/app/(fullscreen)/ffmpeg-spike.tsx`                                                                                                                              |
| All-templates device check                 | `apps/leclap-expo/app/(fullscreen)/all-templates-test.tsx`, `apps/leclap-expo/.maestro/all-templates.yaml`                                                                        |
| HTML layer rasteriser (WebView)            | `apps/leclap-expo/src/services/compile/html-raster/`, `apps/leclap-expo/src/components/compile/html-raster-view.tsx`, `packages/ffmpeg-video-composer/src/html-raster-webview.ts` |
