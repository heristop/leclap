# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.10.2] - 2026-12-24

### Changed

- The schema guidance says that `trimSilence.fillers` knows 20 languages, Japanese, Mandarin Chinese and Hindi included.
- Needs `ffmpeg-video-composer` 3.9.0. The template schema, validation and renders know `trimSilence.fillers`, `crossfade` and `dissolve`, rounded walkthrough screens, stacked close-ups and evidence backdrops.

## [0.10.1] - 2026-12-09

### Changed

- The `compose_video` poster reads its moment from the engine's `posterDescriptor` (ffmpeg-video-composer 3.6.0), the same function `leclap render --poster` and the web export use. No visible change.

## [0.10.0] - 2026-12-08

### Added

- `record_capture`, behind `--allow-capture` (`LECLAP_MCP_ALLOW_CAPTURE`): records one side of an evidence comparison from a running web app in a local Chromium, from a flow of data steps, and returns the videos, the highlight and redact rects and the pointer track under `<output-dir>/captures/<captureId>/`. The browser reaches only `--capture-hosts` (`LECLAP_MCP_CAPTURE_HOSTS`, default `localhost,127.0.0.1,[::1]`; every port of an allowed host); the tool is absent from the tool list without the opt-in.
- `compose_video` reads clips from `<output-dir>/captures/` as well as the media dir (only with `--allow-capture`), binds the captures its `fields` name, and takes `cursorTracks` (a name to a `.cursor.json` under the captures folder) for a walkthrough or compare side's `cursor`.
- `compose_video` takes `poster` (`true` or seconds): the render worker writes a WebP still beside the video (`<outputBaseName>.webp`) and returns `posterPath`, `posterAt` and `posterWarnings`. A poster that cannot be written (an FFmpeg without libwebp) is a warning, never a failed render.
- `get_capabilities` reports whether capture is on and its hosts.

### Fixed

- `compose_video` renders a template with scopes and declared fields (the `evidence` template) instead of stopping with `"viewports" is not a key of evidence`.

## [0.9.0] - 2026-12-07

### Added

- `get_template_schema` carries `cursor.click.sound` on a walkthrough and a comparison pane cursor (a soft generated click at each press; `true` or `{ volume }`), through the engine's JSON Schema.
- `get_template_schema` carries `cursor.synthesize` on a walkthrough layout (a cursor made from the `focus` steps, with no track), through the engine's JSON Schema; `track` is optional with it.
- `validate_template` and `compose_video` refuse copy an HTML layer would cut at a box edge (`html_text_overflow`, with the field, the lines it wraps onto and the lines its box holds) before anything renders. The copy-fit error now reads `Copy does not fit:` instead of `Comparison labels do not fit:`, as it covers both.
- `get_template_schema` carries `options.redact` on a video section and `redact` on a comparison pane (up to 8 `{ x, y, w, h }` capture-pixel regions, shown pixelated) through the engine's JSON Schema; `validate_template` and `compose_video` report `redact_unavailable` and `redact_outside_capture` instead of rendering a region unredacted.
- `get_template_schema` carries `$when` on sections (the engine's conditional sections), and `validate_template` checks them with no content: both branches of a gated section are validated, and a gate naming nothing declared is reported as `section_when_unknown` with a suggestion (`section_when_invalid` for a malformed one).
- `get_template_schema` carries `$when` on the elements of a section (`graphics`, `inputs`, `filters`) and on `global.animations`, gated like sections, and teaches variants as one template with gated branches; `validate_template` keeps both branches with no content and reports `when_reference_dropped` when a time reference names an element its gate dropped.
- `get_template_schema` carries the `walkthrough` section layout (one capture shown whole in a pane, redacted first, trimmed and letterboxed) and its `focus` (style `spotlight`, a dim around each step's region, or `highlight`, a box; the mark eases in on each region and glides between them) through the engine's JSON Schema; `validate_template` reports `walkthrough_source_not_capture` for a source that is not a capture and `walkthrough_pane_collapsed` for geometry that leaves the pane no room, and `compose_video` reports `walkthrough_rect_outside_source` and the `[walkthrough_focus_unavailable]` warning.
- The `get_template_schema` guide teaches the `walkthrough` layout, its step `focus` styles and the comparison `reveal: "wipe"`, which the JSON Schema already carried.
- `get_template_schema` carries the walkthrough `focus.style` `zoom` (a camera that eases onto each step's region, sized by `focus.scale` and `focus.padding`) through the engine's JSON Schema; `compose_video` reports the `[walkthrough_focus_unavailable]` warning when the build has no zoompan.
- `get_template_schema` carries `cursor` on the `walkthrough` section layout (a styled pointer drawn from an inline recorded track, with a press and a ripple on each click, eased and smoothed; seven skins, the recorded page cursor with `follow: page`, a glide back with `loop`, `visible: false`) through the engine's JSON Schema; `validate_template` reports `cursor_track_unreadable` for a malformed track, and `compose_video` reports `cursor_track_size_mismatch` for a track recorded at another size than the probed capture. A track named by path is not read: inline it.
- `get_template_schema` carries `cursor` on a `comparison` pane (`panes[i].cursor`, the walkthrough cursor's keys) and `cursor.motionBlur`; a walkthrough cursor now rides the `zoom` focus and glides by quarter pixels.
- `get_template_schema` carries the cursor image skin (`cursor.skin: { image, hotspot }`, a PNG or still WebP the host loaded; SVG refused) on the walkthrough layout and the comparison panes. The MCP server loads no cursor image, so an image skin draws the built-in arrow with a `[cursor_skin_unavailable]` warning.
- `get_template_schema` carries `reveal` on a `comparison` layout (`side-by-side` or `wipe`, one pane with a divider that sweeps across) and its `wipe` look (`from`, `duration`, `ease`, `divider`, `shadow`, `handle`); `validate_template` and `compose_video` report `comparison_wipe_unused` for a `wipe` without `reveal: "wipe"`, and `comparison_wipe_rects` and `comparison_wipe_sizes` for a wipe with per-pane rects or declared pane sizes that differ, and `compose_video` reports `comparison_source_mismatch` when the probed captures differ in size.
- `get_template_schema` carries `reveal` on a `comparison` layout (`side-by-side` or `wipe`, one pane with a divider that sweeps right to left); `validate_template` and `compose_video` report `comparison_wipe_rects` and `comparison_wipe_sizes` for a wipe with per-pane rects or declared pane sizes that differ, and `compose_video` reports `comparison_source_mismatch` when the probed captures differ in size.
- The `get_template_schema` guide teaches toggle fields: a part a viewer may leave out is gated on an `on`/`off` enum defaulting to `on`, read by `"$when": "<field>=on"`, which builders show as an include switch.

## [0.8.0] - 2026-12-02

### Removed

- **Breaking:** the Remotion backend. `render_remotion_clip`, `get_effect_schema` and `render_preview` are gone (the
  server registers the 15 always-on tools, plus `extract_brand` behind `--allow-network`), the `@remotion/bundler`
  and `@remotion/renderer` peer dependencies are dropped, and `edit_template` no longer takes `effectProps`.
  `get_samples` has no `backend` filter. `--allow-remotion`, `--remotion-entry`, `--remotion-browser` and
  `--effect-catalog` exit with code 2 (`Unknown option …: the Remotion backend was removed`); their
  `LECLAP_MCP_*` environment variables, and `--effect-cache-max-bytes` /
  `LECLAP_MCP_EFFECT_CACHE_MAX_BYTES`, are ignored. A template with a `type: "effect"` section now fails
  `validate_template`, `compose_video` and `edit_template` (a patch that adds one) with `effect_backend_unavailable`: animate the look with an HTML layer
  (`inputs[].type "html"` with a motion map) instead.

### Added

- The `get_template_schema` guide lists the `grade.temperature` and `grade.tint` white-balance fields.
- `get_template_schema` teaches `removeBlack` (light on black over the picture) on layers and `global.animations`.
- `get_template_schema` teaches `removeBlack` (light on black over the picture) on layers and `global.animations`, and the `.mp4` animation input that is skipped (`animation_format_unsupported`).
- `get_template_schema` and `get_motion_catalog` list the `film-burn` and `light-leak` designed transitions.
- `get_template_schema` lists the `scaleX`, `scaleY` and `blur` element tracks of HTML layer motion.
- `get_template_schema` teaches the comparison layout, pane targets, `list` and `object` fields, repeated sections,
  typed partial variables, variants, `$when` and `escape`, merged scopes, `global.poster`, and `global.fonts` for
  drawn text (including WOFF2).
- `get_template_schema` teaches per-pane comparison rects, the zoom delay, padding and pane frame, the follow
  spotlight and the outline, `$first` in partial variables and `scope_reference_loop`.
- `compose_video`, `validate_template` and `render_frames` take list and object values in `fields`. With `format`
  (or a template with `formats`), repeated sections and merged scopes are expanded with the call's `fields`.

### Changed

- `compose_video` and `validate_template` fail on comparison labels that do not fit (`label_overflow`) and report
  `label_unmeasured` as advisory.
- `validate_template` judges field advisories against the call's `fields`.

### Fixed

- Each tool call (and each render-worker snapshot or geometry job) is one request with one expansion budget:
  64 000 000 characters written and 2 000 000 nodes across all its passes (partials, `repeat`, ref-variable
  pre-fill, merged scopes, declared fields, the advisories and the label check), the nodes of every section a
  shared partial ref splices in counted per copy, refused before the schema walks them. Every tool that takes a template (`compose_video`, `validate_template`,
  `render_frames`, `edit_template`, `render_preview`) refuses one past it (`partial_expansion_too_large`) instead
  of building it. Nested partial refs that copy a text, a large literal next to a placeholder, a field written into
  sections that shared refs multiply, or the plain nodes of those sections, could exhaust the server's memory, and
  a label check per authored section could hold its event loop for minutes, from kilobytes of input.

## [0.7.0] - 2026-10-23

### Added

- `get_template_schema` and `get_motion_catalog` teach layer blend modes (`options.blend`) and motion blur
  (`motionBlur` on layers and kinetic blocks); `validate_template` advises `motion_blur_static`
  and `motion_blur_ignored`. A build without `blend` or `tmix` falls back at render time (a normal composite,
  or sharp) with a `blend_unavailable` / `motion_blur_unavailable` warning in the compile log; validate_template
  does not know the target build, so it does not report those two.
- `get_template_schema` and `get_motion_catalog` teach masks and track mattes (`options.mask`,
  `compositing.masks`).
- `extract_structure`: a reference clip's format (shots, rhythm, transitions, grounds, layout) as binding
  rules, from at most 480 sampled frames.
- `get_template_schema` and `get_motion_catalog` teach animated HTML cards: `data-motion` names, the input's
  `motion` map with its stagger, the budget (`html_motion_too_long`, `html_motion_unmatched`) and a
  `staggeredList` recipe.
- `get_template_schema` and `get_motion_catalog` teach the engine's `shape` graphic: presets or an SVG `d` with
  `viewBox`, colour or gradient fill, stroke, layer tracks or a drawn-on outline, and its `shape_*` advisories.
- `--allow-raw-filters` / `LECLAP_MCP_ALLOW_RAW_FILTERS` (off by default) trusts a template's raw filters for
  trusted local use; `get_capabilities` reports which mode the server runs in, and the template guide says so.
- `extract_brand` (behind `--allow-network` / `LECLAP_MCP_ALLOW_NETWORK`): a website's brand kit as a theme and binding rules, saved under the media dir.
- `get_template_schema`'s guide describes layer keyframe tracks (`options.animate` with x/y/scale/scaleX/
  scaleY/rotate/opacity and `options.origin` on image, animation and html inputs), the `path` graphic and the
  `drip` and `bands` transitions, clip boxes, shaped iris and `zoom-through` windows. `get_motion_catalog` lists the `burst` and `goo` fx and the art-direction rules for the
  new effects; `validate_template` and `compose_video` accept everything `ffmpeg-video-composer` 3.2.0 adds.

### Changed

- Raw filters in agent templates are allow-listed by the engine: a filter outside the list is a
  `filter_not_allowed` validation error instead of a render. A drawtext `fontfile` is a bare font name; fonts
  from the media dir go through `global.fonts`.
- Requires `ffmpeg-video-composer` ^3.2.0.

### Fixed

- `validate_template`, `compose_video` and `render_preview` refuse a template whose string fields (a
  transition colour, for instance) carry FFmpeg filter syntax that opens files or URLs, not only the filter
  `value` and `values`. Ordinary copy with semicolons or commas is unaffected.
- The template guard also sees through backslash-escaped filter names and refuses the command, socket and
  model-loading filters, and file options chained into a filter.
- The template guard also refuses the LUT, SOFA, mask, OCR, speech and neural-network filters that load files,
  and more file-capable filter options.
- The template guard also refuses a protocol hidden behind an escaped colon (`'file\:/…'`, `'http\://…'`), and
  the server warns on stderr at start-up when `--allow-raw-filters` is on.

## [0.6.0] - 2026-10-11

### Added

- `global.fonts` support. `--fonts-dir` / `LECLAP_MCP_FONTS_DIR` adds a read-only directory template fonts
  resolve in, before the media dir; nothing outside the two is read (realpath-checked) and fonts are never
  fetched. `validate_template` and `compose_video` refuse a declared font that is missing, outside those
  dirs, not a TTF/OTF/WOFF font, WOFF2 or over 8 MB, naming the entry and the fix.
- `get_template_schema` describes `global.fonts` in its schema and guide.

### Changed

- Requires `ffmpeg-video-composer` ^3.1.0.

## [0.5.0] - 2026-10-09

### Removed

- Breaking: four 0.4.0 tools are gone, merged into others or dropped, because every tool's name and
  description is sent to the agent on every turn and overlapping tools dilute its choice. No aliases;
  call the replacement:

  | Removed                     | Call instead                                                       |
  | --------------------------- | ------------------------------------------------------------------ |
  | `ping`                      | the MCP protocol `ping` request                                    |
  | `patch_template { edits }`  | `edit_template { template, expectedRevision, effectProps: edits }` |
  | `list_samples { …filters }` | `get_samples { …filters }`                                         |
  | `get_sample { id }`         | `get_samples { id }`                                               |

  Fourteen tools are always registered (seventeen with the Remotion opt-in): `analyze_music`,
  `analyze_sound`, `compose_video`, `edit_template`, `extract_style`, `get_capabilities`,
  `get_motion_catalog`, `get_samples`, `get_template_schema`, `open_in_builder`, `probe_media`,
  `render_frames`, `transcribe_media` and `validate_template`, plus `get_effect_schema`,
  `render_preview` and `render_remotion_clip` with Remotion.

### Changed

- `get_samples` replaces `list_samples` and `get_sample`: without `id` it lists (it accepts `category:
  "effects"`; 51 packaged samples), with `id` it returns the sample and its template, plus a
  `partialCatalog` summary.
- `validate_template` takes `include: ["resolved" | "timeline"]`, plus `fields` and `format` for them:
  `resolved` is `{ descriptor, values }`, the descriptor `compose_video` would render for the given
  `fields` (a refused field value is still an error), and `timeline` is the resolved section timeline.
  Without `include`, validation is unchanged.
- Template revisions (`expectedRevision` / `revision`) and the validation finding text now come from the
  engine (`templateRevision`, `invalidTemplateText`), so other surfaces compute the same revision for the
  same JSON; values are unchanged.
- Built on `ffmpeg-video-composer` 3: `validate_template`, `edit_template` and `compose_video` reject
  templates with unknown keys (`unknown_key`) and text a bundled font cannot draw (`font_missing_glyphs`),
  which 0.4.0 accepted.

### Added

- HTML layers (`inputs[].type: "html"`): `compose_video` and `render_frames` draw a card, badge or price
  tag laid out in HTML and CSS and composite it like an image; its images must be template assets under the
  media dir. `validate_template` reports `html_unsupported_css`, `html_unsupported_markup`,
  `html_font_unknown`, `html_missing_field` and a measured `html_overflow`, and fails on `html_too_large`.
  `get_template_schema` documents the input and `get_motion_catalog` lists the CSS subset and four layout
  recipes under `html`.
- `analyze_sound`: renders an `sfx[].sound` (composed layers, or a library preset varied by pitch, length,
  brightness and room) with the engine synth and returns its length, peak and RMS dBFS, raw
  pre-normalisation peak, spectral centroid, energy above 8 kHz / under 250 Hz, attack time and the sound
  advisories it raises, plus a spectrogram and a waveform PNG. An optional `cue` path
  (`sections.intro.sfx[0]`) seeds the render exactly like the mix; a silent sound reports −120 dB and
  `sound_silent`.
- Typed template fields: `compose_video` and `render_frames` take `fields` (declared `global.fields`) as
  strings, numbers or booleans and refuse a missing required or ill-typed value before rendering;
  `validate_template` lists the declared contract as `fields`, reports `field_undefined`, `field_unused`,
  `field_type_mismatch` and `field_missing_required`, and with `include: ["resolved"]` returns the
  descriptor the given values produce or every value it would refuse.
- `open_in_builder`: returns a `https://leclap.dev/studio/builder#t=v1.…` link that opens the template in
  the web builder for a person to edit, with `mediaToRebind` (local paths and uploads the browser cannot
  read) and `warnings`. The template travels compressed in the URL fragment, which browsers never send to a
  server; `baseUrl` targets a locale prefix or a local dev server, with a warning off `https://leclap.dev`.
- `transcribe_media`: transcribe a local audio/video file's speech with whisper.cpp on the host → words, SRT,
  language, mean confidence and the "pin, then review" advice. `compose_video` resolves `subtitles.transcribe`
  before rendering. The model is never downloaded by the tool: the operator opts in once
  (`leclap transcribe --download-model` or `LECLAP_WHISPER_DOWNLOAD=1`).
- `edit_template`: an RFC 6902 JSON Patch over inline template JSON under `expectedRevision` (stale →
  `revision_conflict`), all-or-nothing and validated after applying; returns the template, its new
  `revision` and `changedPaths`. It also takes `effectProps` (`[{ section, props }]`, the former
  `patch_template` edits), applied after the `operations` in the same batch and checked by the effect
  backend, and then returns `changedSections`; `operations` is optional when `effectProps` is given. The
  web builder's WebMCP tools share the name, operations and revision, along with `get_template_schema`,
  `get_motion_catalog`, `validate_template` and `render_frames`.
- `compose_video` runs the engine's output QC and returns it in `structuredContent.qc` with a one-line
  verdict.
- `get_motion_catalog` returns the engine's motion catalog: kinetic typography presets with
  defaults, exits, stagger orders, the easing grammar, built-in tokens, art-direction rules and a starter.
  `get_template_schema` and the `compose-video` prompt point agents at it.
- `compose_video` renders with the deterministic encoder profile.
- `validate_template` returns every finding with its hint (`structuredContent.errors` with `hint`,
  `suggestion`, `kind`) and advisory `motionWarnings`; failing section assertions are validation errors.
- `get_motion_catalog` also returns genre doctrine, scene blueprints, per-preset verbs and guidance,
  built-in themes, delivery platforms and the time-reference grammar; the registry manifest lists it.
- `get_template_schema` describes `global.platform`; the `compose-video` prompt adds motion pacing rules.
- New always-registered tools: `extract_style` (theme and style guide from a reference under the media
  dir), `analyze_music` (beat grid and cues), `get_capabilities` (local FFmpeg capability report) and
  `render_frames` (PNG frames, contact sheets, safe zones, variant and look grids).
- `get_motion_catalog` accepts `{ query, kind? }` and returns ranked matches; a query that matches nothing
  is appended to the catalog gap log (`--catalog-gap-log` / `LECLAP_MCP_CATALOG_GAP_LOG`, confined to the
  output dir).
- `compose_video` and `render_frames` accept `format`; the template is resolved to that format before
  validation, the sandbox guard and the render. `validate_template` takes it for `include`.
- `validate_template` adds `featureWarnings` from the local capability probe and reports
  `partial_compressed`.
- `probe_media` reports `hdr`, `colorPrimaries`, `colorTransfer`, `bitDepth`, `vfr` and `rotation`.
- The `get_template_schema` guide covers formats, footage editing, subtitles, voice/automation/sfx, music
  timing, motion roles and section purpose, trails, the new graphics, whips, lower-third styles, fills,
  layouts, right-to-left text and emoji.
- `get_motion_catalog` lists the `type: "fx"` primitives (parameters, defaults, design intent, reduced
  motion) under `fx`, and the library APNGs under `samples` with the primitives that replace them; `kind:
  "fx"` searches them. `get_template_schema` and the `compose-video` prompt steer agents to compose motion
  from these primitives, tuned to the brief, and `validate_template` returns the sameness lint
  (`fx_untuned`, `effect_repeated`, `library_animation_sample`, `effect_off_theme`, `decor_overload`).

## [0.4.0] - 2026-10-03

### Added

- Always-available `list_samples` and `get_sample` tools expose all 32 packaged showcase descriptors,
  creative direction and required inputs without executing effects or downloading media.
- Always-available `patch_template` edits descriptors with revision checks. Opt-in `get_effect_schema`
  and `render_preview` tools let agents discover strict versioned effect contracts and inspect selected
  frames or a frame range before composition. Built-in contracts include `leclap.title-reveal@1.0.0` and
  `leclap.web-app-promo@1.0.0`.
- Operator effect catalogs register custom IDs/versions, prop defaults and bounds, asset slots,
  compositions and output contracts with `--effect-catalog` / `LECLAP_MCP_EFFECT_CATALOG`.
- `compose_video` preflights and resolves registered effects through the operator's trusted Remotion
  entry before FFmpeg composition. Remotion execution remains disabled by default; enable it with
  `--allow-remotion`, install the optional Remotion peers, and configure the trusted entry/browser.
- Registered-effect artifacts use a bounded persistent cache (512 MiB by default; configurable with
  `--effect-cache-max-bytes` / `LECLAP_MCP_EFFECT_CACHE_MAX_BYTES`, zero disables it). Rendering runs
  in bounded workers with timeouts and cancellation; cache identity includes source, contracts,
  assets and runtime information.

### Changed

- Requires `ffmpeg-video-composer` 2.5.0 or later. Registry metadata and the authoring guide describe
  sample discovery, custom effects and the new engine configuration.
- Package tarballs include this changelog.

### Fixed

- Effect preflight rejects incompatible catalogs, props, assets and output contracts before rendering.
- Descriptor patching rejects unsafe keys and preserves named clip bindings when editing partials.
- Asset policies confine effect inputs to regular files within the configured media root and isolate
  staged files for each render. Catalog defaults and file reads are bounded.

## [0.3.5] - 2026-09-28

### Added

- `render_remotion_clip` now reports render progress on stderr. Remotion's per-frame callback is
  throttled to the same 2% step `compose_video` uses, so a long clip render prints roughly fifty
  `[render_remotion_clip] render <id> <n>%` lines instead of one per frame — a render that used to
  look hung now shows it is moving. Non-finite progress values are dropped rather than logged, so a
  missing figure can neither print `NaN%` nor disable the throttle for the rest of the render.
  stdout is untouched: it stays the JSON-RPC framing channel, and the tool's result payload is
  unchanged.
- `validate_template` returns geometry findings on a new optional `geometry` field, one line each:
  text off the frame or out of the title-safe area, colliding, hidden under a band, too small,
  low-contrast, or unguarded over footage. They are advisory and never change `valid`. A finding
  drawn from an estimate carries an `(approx: …)` note saying why.
- `validate_template` accepts `render: true` to also render the sections that hold text and
  measure their contrast from real pixels. A new optional `render` field reports how many texts
  were measured and how long it took, or why nothing was rendered; the render-free findings are
  returned either way and `valid` never changes. The check runs in the same forked render worker
  as `compose_video`, under the same timeout and cancellation, so a render that hangs or crashes
  takes down the worker rather than the server — and a timeout degrades to the render-free
  findings instead of an error.

### Fixed

- `compose_video` no longer returns a successful result for a video missing a section. When a
  section fails to build, the tool returns `isError` with the engine's cause, naming the section
  (`Section "outro" failed: …`), instead of a bare "compilation failed". Requires
  `ffmpeg-video-composer` 2.4.0.
- Any other render that fails inside the engine — an FFmpeg command it rejects, a segment it
  cannot probe — also leads the `compose_video` error with the engine's reason instead of
  "compilation failed"; the worker's log tail still follows it.

## [0.3.4] - 2026-08-24

### Changed

- The MCP registry name moves from `dev.leclap/mcp` to `dev.leclap/video`. The registry's
  `search` parameter matches the server **name** only — descriptions are not indexed, so
  `dev.leclap/mcp` was unreachable from the one query with real intent behind it. The domain
  proof already covers the whole `dev.leclap/*` namespace, so no DNS change is involved.

## [0.3.3] - 2026-08-24

### Changed

- The MCP registry name moves from `io.github.heristop/leclap` to `dev.leclap/mcp`, matching
  the project's own domain rather than a personal GitHub handle. `mcpName` is validated from
  the published tarball, which is why the rename needs a release.

### Added

- `bugs` now points at the issue tracker explicitly instead of being inferred from
  `repository`.

## [0.3.2] - 2026-08-15

### Fixed

- `ffmpeg-video-composer` is depended on by a plain semver range. 0.3.0 and 0.3.1 shipped the
  literal string `workspace:*` — npm publishes it verbatim, so both releases fail to install
  with `EUNSUPPORTEDPROTOCOL`. Use 0.3.2 or later.
- `serverInfo.version` reports the real published version rather than a stale constant.

## [0.3.1] - 2026-08-15

### Fixed

- `validate_template` and `compose_video` now run the engine's full `TemplateValidator`
  (schema plus section-reference, transition, motion, animation, watermark, and font rules)
  with partials expanded first — a template can no longer validate clean and then fail
  mid-render, and a `project_video` living inside a partial now surfaces in
  `requiredClips` and the clip-coverage checks.
- `compose_video` passes the configured media dir as the engine's assets root, so
  descriptor asset paths under `LECLAP_MCP_MEDIA_DIR` resolve during renders — they were
  rejected as "outside the staged media directories" while `probe_media` accepted the
  same paths.
- The `probe_media` ffprobe fallback is honest: the name-swapped `ffmpeg-static` path is
  existence-checked (the package ships no ffprobe) and a missing binary yields an
  actionable install message instead of a raw spawn error.

### Changed

- The README documents the real media allowlist default (`~/.leclap/media`, not the home
  directory) and the `--allow-remotion` / `LECLAP_MCP_ALLOW_REMOTION` opt-in that gates
  `render_remotion_clip`.

## [0.3.0] - 2026-08-13

### Added

- `compose_video` now returns a `resource_link` alongside its text and structured
  content — a `file://` URI for the rendered `video/mp4`. Clients open or fetch the
  file themselves instead of the server inlining megabytes of base64 into the
  conversation.
- Render progress. The forked worker reports fractional progress over the IPC channel,
  throttled to 2% steps (the terminal 100% always gets through, exactly once), and
  `compose_video` writes it to **stderr** as `[compose_video] render <id> NN%`. It is
  not a protocol notification: the per-request log channel is deprecated in the
  2026-07-28 revision, which names stderr as the replacement for stdio servers, and
  stdout remains reserved for JSON-RPC framing.

### Changed

- Migrated from the monolithic `@modelcontextprotocol/sdk` v1 to the split SDK v2
  (`@modelcontextprotocol/server`), which implements the
  [2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) protocol
  revision — the stateless one, with `server/discover` in place of the `initialize`
  handshake. Clients still on a 2025-era revision keep working: the stdio entry serves
  both eras from the same tool definitions.
- `tools/list`, `prompts/list`, and `server/discover` now advertise cache hints
  (5-minute TTL, `private` scope) instead of the SDK's conservative `ttlMs: 0`. The
  tool surface is fixed for the process lifetime, so a real freshness window is
  correct; `private` because the listing depends on this server's configuration.
- Tool and prompt argument schemas are declared as `z.object(...)` (the raw-shape
  overload is deprecated in v2), and handlers now receive the v2 `ServerContext` —
  cancellation moved from v1's flat `extra.signal` to `ctx.mcpReq.signal`.

## [0.2.0] - 2026-07-24

### Security

- `compose_video` now contains the descriptor's raw filter chain before it reaches
  ffmpeg: file/URL-reading filter types (`movie`, `amovie`, `subtitles`, `ass`, and
  plugin loaders such as `frei0r`/`ladspa`) are rejected, as are file/URL tokens
  smuggled through a scalar filter `value` (e.g. `curves=psfile=/etc/passwd` or an
  `http://…` URL). This closes an arbitrary-file-read + SSRF escape past the media-dir
  sandbox that only the `userVideoPaths` inputs were previously guarded against.

### Changed

- **Opt-in required:** `render_remotion_clip` — which bundles and executes
  caller-supplied code in headless Chromium — is now **disabled by default**. Enable it
  with `--allow-remotion` or `LECLAP_MCP_ALLOW_REMOTION=1` for trusted local design-time
  use. Callers of an existing server must add the flag for the tool to appear.
- `outputBaseName` on `compose_video` is now honoured, naming the output `.mp4`
  accordingly (previously validated but ignored).

### Fixed

- Forked render workers now have an `error` listener, so a spawn/IPC failure fails only
  that render instead of crashing the whole MCP server.
- The render worker flushes its IPC result before exiting, so a successful render is no
  longer reported as a failure.
- Concurrent renders are capped, client cancellation kills the worker immediately
  (freeing its slot), and intermediate render files are pruned to bound disk usage.
- `serveUrl` containment for `render_remotion_clip` is now realpath-based (symlink-safe),
  and `probe_media` plus the Remotion setup steps (`bundle`/`ensureBrowser`/
  `selectComposition`) are timeout-bounded.
- The stdout guard is installed before the engine's module graph loads, so a load-time
  write can no longer corrupt the JSON-RPC framing.

## [0.1.0] - 2026-06-27

Initial release: an MCP server exposing `ffmpeg-video-composer` as
agent-callable video composition tools.

### Added

- MCP tools for composing and rendering videos from JSON templates, plus a
  compose guide covering orientations (including square).
- Remotion clip rendering.

### Fixed

- Tightened local render access.
