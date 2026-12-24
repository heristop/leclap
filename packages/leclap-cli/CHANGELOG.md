# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.13.0] - 2026-12-24

### Added

- `leclap transcribe <media> --fillers [lang]` lists the spoken hesitations of a take ("euh", "um", "äh") in the language detected, printed with its confidence, or in the one named (en, fr, es, de, it, pt, nl, pl, sv, da, nb, ca, ro, cs, tr, ru, uk, ja, zh, hi): whisper.cpp is prompted to write them down, and each one found is printed with its start, end and confidence, then those under the confidence floor. The model defaults to `small` here (488 MB, downloaded only with `--download-model`); `--model` still wins, and captions keep `base`. With `--json`, they are in `fillers` and `skipped`. Report only: nothing is cut.
- `leclap transcribe <video> --autotrim [--out file]` writes the video without its leading and trailing silence and its long pauses, picture and sound, to `<name>.trimmed.mp4` next to the input (or `--out`), at the clip's own size and frame rate. The silence threshold is set from the levels of the clip's own speech and room tone, so a quiet recording keeps its soft words. No Whisper model is needed. With `--fillers [lang]` it cuts the spoken hesitations too, and `--keep-pauses` then leaves every silence alone. Silences and hesitations are reported apart (count, seconds, each cut), with the total removed; a video with nothing to cut says so. It renders a one-section template with `trimSilence`, so the file is what a template render of the same clip gives.
- A join of `--autotrim` that would make the picture jump is blended over 0.1 s; `--hard-cuts` turns this off.
- `leclap transcribe` and `leclap render` check for Whisper and its model before any slow work. At a terminal with Homebrew they offer to install the program, then to download the model, as two questions; Enter alone installs nothing, and CI, pipes and `--json` are never asked. Without Whisper, `--autotrim --fillers` cuts the silences and keeps the hesitations, and says so; with `--keep-pauses` it stops, since nothing is left to cut.
- `leclap diagnose` lists the Whisper program and the models found.
- `leclap transcribe <template>` pins the hesitation cuts of `trimSilence.fillers` into `meta.resolved.fillers` and prints them; `--force` looks for them again.
- `leclap validate` and `render` read the size of each capture and refuse a `sides[].closeUp` that is not fully inside it (`evidence_close_up_outside_capture`).
- `leclap validate` and `render` refuse an `evidence.theme.backdrop` that is missing, leads outside the assets directory or is not a still picture (`media_missing`, `media_outside_project`, `media_not_media`) and warn when the text colours do not read on it (`evidence_backdrop_contrast`).

### Changed

- Needs `ffmpeg-video-composer` 3.9.0, which finds and cuts the hesitations and draws the new evidence layouts.

### Fixed

- `leclap render` no longer prints the `trim_silence_host_only` advisory: it is about browser and on-device renders, and the CLI renders on Node, where `trimSilence` is applied. `leclap validate` still reports it.

## [0.12.1] - 2026-12-21

### Fixed

- `leclap init --evidence` on a pnpm repository writes `ffmpeg-static: false` under `allowBuilds` in the root `pnpm-workspace.yaml` when it adds `@leclap/cli` to the devDependencies (creating the file, appending the block, or inserting the entry first under an existing `allowBuilds`, every other line kept byte for byte; an entry already there is kept). pnpm 11 fails the install with `ERR_PNPM_IGNORED_BUILDS: ffmpeg-static` otherwise. It is `false` because the evidence skill already needs an FFmpeg with `libwebp` on `PATH`, so the 70 MB download would be wasted in every CI install. The output reports the change; npm, yarn and bun write nothing. pnpm 10 reads approvals from `onlyBuiltDependencies`, not `allowBuilds`: this is for pnpm 11 and later.

### Changed

- Every command written for a project that has `@leclap/cli` installed is `npx @leclap/cli …` instead of `npx leclap …` (the evidence skill, the plain init README, `examples/evidence-ci` and the docs). npx still runs the project's own install, at the version `package.json` pins; the scoped name cannot be taken by anyone else, so without an install npx fetches this package and never an unrelated `leclap`.
- Needs `ffmpeg-video-composer` 3.8.1, which no longer installs Expo and React Native with it.

## [0.12.0] - 2026-12-21

### Added

- `leclap init --evidence` keeps the CLI version in one place, the project's `package.json`. With a `package.json` it adds `@leclap/cli` to `devDependencies` at the exact running version (and `playwright-core` when the project has no Playwright), keeping the file's indentation, key order and trailing newline and leaving an existing `@leclap/cli` entry alone (listed as skipped). Nothing is installed: the next steps name the install command of the package manager the lockfile shows. The skill opens with an "Update LeClap" step (`pnpm add -D -E @leclap/cli@latest`, or the npm, yarn or bun form), runs every command as `npx leclap …` with no version, and the example's `$schema` points at `node_modules/@leclap/cli/schemas/…`, relative to each file. A question on a terminal and `--save-dev` / `--no-save-dev` answer it; without a terminal, in CI or with `--yes` the default is yes when there is a `package.json`. Without one, or with `--no-save-dev`, the skill keeps the zero-install commands pinned to the running version, and tells the agent to read the latest with `npm view @leclap/cli version`.
- `leclap init` is guided on a terminal: it asks what to create (a video project, evidence videos or a production folder), the project name (a valid npm package name, not an existing non-empty folder; an invalid answer asks again in place), whether to wire an agent (MCP), an optional creative direction, and whether to install now with the detected package manager under a spinner. Files are written after the last answer, so Ctrl+C writes nothing and exits 130; a failed install keeps the project, prints the command to rerun and exits 1. The summary lists the files and only the steps that remain.
- `leclap init` asks which package manager the project uses: pnpm (the default answer), npm, yarn or bun, flagging the one that ran it. The project's README, agent skill, next steps and install use the answer. `--package-manager <pnpm|npm|yarn|bun>` (`--pm`) answers it; an unknown value exits 1. Without a question the package manager that ran `leclap` is kept, as before.
- `leclap init --install` / `--no-install` answers the install question. Nothing is installed without it unless the terminal question says yes.
- `leclap init` never asks with `--yes`, without a terminal, or in CI: it names no agent, so any agent that runs it without a terminal gets no prompt. It keeps its previous result (a video project, MCP on, no install) and prints one `defaulted` line per choice it made, with the flag that changes it.

- `leclap init --evidence` asks where to install when a terminal is attached: the repository (the git root or the current folder, asked only from a subfolder), the skills folder (`.agents/skills`, any `.<tool>/skills` folder the repository already has, flagged, or another folder inside the repository), whether to write the example, and the style (`evidence`, `evidence-dark` or `evidence-house`), which the skill's render, validate and snapshot commands then name. Each question has a flag: `[dir]`, `--skills-dir <path>`, `--example` / `--no-example` and `--template <name>`; a flag that is given is never asked again. With `--yes`, in CI or without a terminal on stdin or stdout nothing is asked and the defaults apply. Ctrl+C writes nothing and exits 130; an invalid flag value exits 1.
- `leclap init --evidence` writes an example next to the skill, never over an existing file: `leclap.config.json` (desktop and mobile viewports, badges and chips, a `$schema` pinned to the CLI version), `evidence/content.example.json` (to copy to `pr/content.json` before capturing) and `evidence/flow.mjs` (a commented Playwright flow). They need no font or image. `--no-example` skips them.

### Changed

- `leclap init` pins `@leclap/cli` to the exact running version (it was a caret range), and its skill opens with an "Update LeClap" step that takes the latest release with the project's package manager, as an exact version. `package.json` stays the only place the project names the version, as with `init --evidence`.
- `leclap init` no longer writes `CLAUDE.md`: the project's agent guidance is `AGENTS.md` and its skill.
- `--yes` on `leclap init` skips the questions in every mode, not only `--evidence`. A project name that is not a valid npm package name (for example `My Video`) is refused instead of written into `package.json`.
- `--yes` on `leclap init --evidence` now means something: it skips the questions. Its help no longer says "init never prompts". The prompts come from `@clack/prompts`, loaded only when a question is asked.

## [0.11.1] - 2026-12-18

### Changed

- Needs `ffmpeg-video-composer` 3.8.0, which draws the BEFORE and AFTER pill and its chip above each evidence pane as an HTML layer: `labels.badgeStyle`, `labels.badgeRadius` and the fallback font reach them, and a chip too long for its line fails `html_text_overflow`. The range moves to `^3.8.0`, and the published `schemas/evidence.{config,content}.schema.json` say so.
- The published `schemas/evidence.config.schema.json` and `schemas/evidence.content.schema.json` take `labels.renderer` (`html` or `drawtext`) of `ffmpeg-video-composer` 3.8.0, which picks what draws the pane pill and chip, and say that the pane pill follows `theme.fallbackFont` with `html` only. They take the badge keys of 3.8.0 too (`labels.badgeFill`, `badgeBorder`, `badgeBorderOpacity`, `badgeDot`, `badgeText`, `badgePadding`, `badgeCase`, `badgeTracking`), and describe `tint` as the default style of the evidence templates.
- The published `schemas/evidence.content.schema.json` takes `sections` of `ffmpeg-video-composer` 3.8.0: cards and template sections the author adds at an anchor (`intro`, a viewport name or `end`). `leclap validate evidence` and `leclap render evidence` check and bind the files a section names like a capture (inside the project, an image, a video or a sound), and the `leclap init --evidence` skill says the synthesis is optional and the structure is the author's.
- The published `schemas/evidence.config.schema.json` and `schemas/evidence.content.schema.json` take the new cursor skins of `ffmpeg-video-composer` 3.8.0 (`arrow-round`, `touch`, `grab`, `grabbing`, `crosshair`, `not-allowed`, `resize-x`, `resize-y`), and `leclap capture --cursor` records the page cursors among them.

## [0.11.0] - 2026-12-17

### Changed

- `leclap validate evidence` and `leclap render evidence` accept up to twelve timed steps per walkthrough viewport, up from four ([#289](https://github.com/heristop/leclap/issues/289)); the published `schemas/evidence.content.schema.json` says so. Needs `ffmpeg-video-composer` 3.7.0, which draws them: the range moves to `^3.7.0`.
- The published `schemas/evidence.config.schema.json` and `schemas/evidence.content.schema.json` take the options of `ffmpeg-video-composer` 3.7.0, so an editor validating against them accepts them: the spotlight looks under `motion.spotlight` (`look`, `desaturate`, `radius`, `feather`, `settle`, `glide`, `ring`, `lift`), `motion.zoom.follow` and its tuning, `cursor.portraitSkin`, `cursor.hold`, and `labels.badgeStyle` and `badgeRadius`.

## [0.10.1] - 2026-12-10

### Changed

- `leclap init --evidence` writes a skill that runs the CLI zero-install, pinned to the version that wrote it (`npx -y @leclap/cli@<version> …`), instead of telling the project to add `@leclap/cli` and `@playwright/test` as dev dependencies. Capture uses the project's own Playwright when its `package.json` lists one, otherwise it brings `playwright-core` in the same `npx` call (`npx -y -p @leclap/cli@<version> -p playwright-core leclap capture …`). The content file's `$schema` points at the pinned schema on unpkg rather than at `node_modules`.
- `examples/evidence-ci/` runs `npx -y "$LECLAP_CLI"`, pinned once per job, and no longer installs the project's dependencies to render.

## [0.10.0] - 2026-12-09

### Removed

- The copied recipes of `examples/evidence-ci/` (`capture.spec.ts`, `capture.sh`, `playwright.config.ts`, `capture-rects.mjs`, `capture-cursor.mjs`, `attach-gitlab.mjs`, their `.d.mts` types and `attach-github.js`), deprecated in 0.9.0: use `leclap capture` and `leclap attach` (`leclap attach github --script` prints the former `attach-github.js`). The folder keeps the README and the two CI jobs; the GitLab one now runs `npx leclap attach gitlab`.

### Fixed

- `leclap capture` checks the content file before it launches the browser: a file without `viewports[]`, or without one of the project's viewports, now fails at once with `pr/content.json has no viewports[]: start from the skeleton in the evidence skill` (or `viewport "phone" is not in pr/content.json`, or names a viewport without the side being recorded), instead of crashing with a `TypeError` after the video was recorded.

## [0.9.0] - 2026-12-08

### Added

- `leclap capture <before|after> --flow <file.mjs>`: records one side of an evidence comparison in Chromium at every viewport of `leclap.config.json`, writes `pr/raw/<viewport>-<side>.webm` and updates `pr/content.json` with the highlight, zoom or spotlight, redact rects and pointer track (`--highlight`, `--focus`, `--redact`, `--cursor`). `--serve`, `--app`, `--build` and `--port` build and serve the app and stop it on Ctrl-C; `--base-url` records one that runs; the opt-in, repeatable `--allow-host` restricts the page to the app host plus the hosts named.
- `leclap attach gitlab <file>` uploads a file to a GitLab project and prints the Markdown or, with `--url`, the path (the token comes only from `GITLAB_TOKEN`; the API and project from `CI_API_V4_URL` and `CI_PROJECT_ID`, or `--api` and `--project`). `leclap attach github --script` prints the browser script that attaches a video on a pull request page.

### Changed

- The skill `leclap init --evidence` writes records with `leclap capture` from a short `evidence/flow.mjs` and attaches with `leclap attach`, instead of asking to copy the files of `examples/evidence-ci`.

### Deprecated

- The copied recipes of `examples/evidence-ci/` (`capture.spec.ts`, `capture.sh`, `capture-rects.mjs`, `capture-cursor.mjs`, `playwright.config.ts`, `attach-gitlab.mjs`, `attach-github.js`): use `leclap capture` and `leclap attach`. They are removed in 0.10.0; the README of the folder lists the migration.

## [0.8.1] - 2026-12-07

### Changed

- `leclap init` starts a project with its title drawn as an HTML layer (Bebas Neue and Rubik, a short entrance) instead of a `drawtext` filter, so the starter renders on an FFmpeg without libfreetype. The README and the agent skill it writes no longer ask for `drawtext`, and the evidence skill asks only for `libwebp` (poster and preview).

## [0.8.0] - 2026-12-07

### Added

- `leclap validate` and `leclap render evidence` read the music bed of `evidence.music.src` (leclap.config.json, relative to the project root) or `music.src` (a content file, relative to its folder) like a capture: a regular audio file of at most 64 MB inside the project, the real path that passed handed to the engine and trusted by exact path; a URL, a missing file, one outside the project or one that is not audio is refused (`music_bed_unreadable`); a content `music.src` that was a URL is now refused too. The file is opened once (no last link followed, no wait on a FIFO), copied to a plain-named temporary file (`music-<sha8>.<ext>`) that the engine reads and trusts, and a bed a logo beat leaves out gets the advisory `music_bed_ignored`. The JSON Schemas carry `evidence.music` and `evidence.cursor.click.sound`.
- `leclap validate` and `leclap render evidence` accept a walkthrough viewport with `cursor.synthesize` and no cursor track file: the cursor is made from the steps' focus regions (`evidence.cursor.synthesize`, a viewport's `cursor.synthesize`). See `docs/evidence-video.md#synthesize-the-cursor-from-the-steps`.
- `leclap validate` and `leclap render` refuse copy that an HTML layer would cut at a box edge (`html_text_overflow`), naming the content field, the lines it wraps onto and the lines its box holds (`summary: the copy wraps onto 2 lines in the summary layer of evidence_intro, its 864×40 px box holds 1`), measured in the fonts the render uses. `leclap render evidence-house` no longer cuts a two-line summary on its intro and outro cards.
- `leclap validate` and `leclap render` refuse a `viewports[].sides[].redact` rect that is not fully inside its probed capture: the error `evidence_redact_outside_capture`, at `viewports[i].sides[j].redact[k]` (the engine would clamp it and leave part of a secret showing). A `highlight`, `zoom` or `spotlight` past the capture stays the `evidence_rect_outside_capture` warning.
- The `examples/evidence-ci` recipe takes `EVIDENCE_REDACT='<selector>,…'`: every node a selector matches is written, clamped to the capture, as the side's `redact` list (a box off the capture is dropped with a warning; more than 8 regions, or selectors matching nothing, fail the run; a run without the variable clears the list). See `docs/evidence-video.md#redact`.
- `leclap render evidence`: the poster and the preview of a video with no comparison come from the first step of its first walkthrough (the poster one second after the step starts), instead of looking for a comparison hold. The `--pr-block` text says `Walkthrough of <viewport>.` for a walkthrough-only video and `Before and after on <a>, and a walkthrough of <b>.` for a mix; compare-only videos read as before.
- `leclap render evidence` reads `viewports[].steps[].focus` (`{ x, y, w, h }` in capture pixels) on a walkthrough: the capture dims around the region with the step's caption (a spotlight) and the lit hole glides to the next step's region, through the engine's new `walkthrough` section layout. `motion.focus` in the evidence block picks the style (`spotlight`, the default, or `highlight`, a box). The generated content and config schemas list both; `leclap validate` warns `evidence_focus_unused` for a focus on a compare step, and a step focus past the capture joins the `evidence_rect_outside_capture` warning at `viewports[i].steps[j].focus`.
- `motion.focus: "zoom"` in the evidence block zooms a walkthrough onto each step's region instead of dimming around it, over `motion.zoom.ramp` (0.4 s by default) at `motion.zoom.scale`, and back out at a step without a focus. The generated config schema lists it, and `leclap validate` refuses a step within the ramp of the previous one or of the end of the clip (`evidence_focus_ramp`, as is a `motion.zoom.ramp` of 0 or above 2 that a walkthrough zoom would receive).
- `leclap render evidence` draws a cursor on a walkthrough from the side's recorded pointer track (`viewports[].sides[].cursor`, a `.cursor.json` path): the CLI reads the file from inside the project, like a capture, and hands it to the engine, which glides a styled cursor along it with a press and a ripple on each click (`evidence.cursor` in `leclap.config.json`). `leclap validate` and `leclap render` refuse a track that cannot be read (`cursor_track_unreadable`: missing, outside the project, over 2 MB, not JSON or not a version 1 track) and `leclap validate` one recorded at another size than its capture (`cursor_track_size_mismatch`). The `examples/evidence-ci` recipe takes `EVIDENCE_CURSOR=1`: the flow drives the mouse through `recordCursor` (`capture-cursor.mjs`) and the spec writes `pr/raw/<viewport>-<side>.cursor.json` and names it as the side's `cursor`; it records the page cursor (`kind`: `hand` over a link, `ibeam` over a text field) where it changes, which `evidence.cursor.follow: page` draws. `evidence.cursor` takes seven skins, `follow`, `loop` (a glide back to the first position, so the clip loops) and `visible`; a walkthrough viewport restyles its own cursor with `viewports[].cursor` (`skin: none` hides it). See `docs/evidence-video.md#draw-the-cursor`.
- `leclap render evidence` draws the cursor on each compare pane whose side names a track, and under the walkthrough zoom; `leclap validate` and `leclap render` read and size-check both sides' tracks of a compare viewport (no more `evidence_cursor_unused`). The cursor glides by quarter pixels, and `evidence.cursor.motionBlur` trails ghosts behind fast moves.
- `leclap render evidence`: a viewport's `cursor` switches the house look both ways (`visible`, `shadow` and `idle` take `on` or `off`, `smoothing`, `click.effect`, and `loop: 0` to switch a house loop off). The CLI reads the track of a viewport whose `visible: "on"` brings back a cursor the house hides, and skips the one of a viewport with `visible: "off"`. See `docs/evidence-video.md#restyle-a-viewports-cursor`.
- The `examples/evidence-ci` recorder (`capture-cursor.mjs`) records the I-beam over plain page text, as the browser shows it although the computed cursor is `auto`: the caret under the pointer lands in a non-blank, selectable text node (`user-select` not `none`) outside a link or a button, and a glyph around it covers the point. The hit test runs only for an `auto` cursor; `pageCursorAt` is exported.
- `leclap render evidence` draws a project's own cursor image: `cursor.skin: { image, hotspot }` in `leclap.config.json` (the path relative to the project root) or in `content.json` (relative to the content file; it wins). `leclap validate` and `leclap render` read it like a pointer track and refuse it with `cursor_skin_unreadable` when it is missing or outside the project (one message for both, through a link or not), not a regular file (read once, never following a link swapped in after the check nor waiting on a FIFO), over 1 MB, not a PNG or a still WebP by its bytes (an SVG, a GIF, a JPEG, an animated PNG, or a WebP that is animated or whose extended header gives another size than its bitstream), 0 or over 512 px a side, or a URL. The checked bytes are written to a plain-named copy in a private temp folder (`cursor-<hash>.png|webp`), handed to the engine as `cursorImages` with their type, and trusted. The house image is not read when every shown viewport hides its cursor or sets a built-in skin. See `docs/evidence-video.md#bring-your-own-cursor`.
- `leclap render evidence` reads `viewports[].reveal` (`side-by-side` or `wipe`) from the content file: `wipe` shows one pane where a divider sweeps across and uncovers the after over the before, with a soft shadow and a knob on a keylined divider that crosses the capture itself, not its letterbox; the after highlight and callout appear once the sweep has uncovered it. `motion.wipe` in `leclap.config.json` sets `from` (`right` by default, `left`, `top`, `bottom`), `duration` (0.8 s), `ease` (`in-out`, `out`, `linear`), `handle` (on) and `color` (white), and `viewports[].wipeFrom` turns one viewport (`evidence_wipe_unused` without a wipe). Its labels are the pane pills whatever `labels.position` says. The generated content and config schemas list them, `leclap validate` refuses a wipe with a highlight on each side when the zoom or the spotlight targets the highlights or `highlight.follow` is on (`evidence_wipe_highlight`), and a walkthrough that sets it or `wipeFrom` gets the `evidence_walkthrough_keys_unused` warning.

### Fixed

- `leclap validate` and `leclap render` warn `walkthrough_capture_too_short` when a walkthrough capture is shorter than its `trim` plus `clipSeconds` (6 s by default), at `viewports[i].sides[0].capture`: the render would freeze its tail on the last frame. A render reports it once: the CLI tells the engine which captures it measured, so the engine does not repeat it for those and still checks any capture the CLI could not. A `clipSeconds` or `trim` that does not read as seconds is not checked.

## [0.7.0] - 2026-12-02

### Removed

- **Breaking:** the Remotion starter of `leclap init`. `--remotion` now exits 1 with a pointer to HTML layers
  before writing anything; `--no-remotion` is still accepted and ignored. The generated README, skill,
  `.mcp.json` and `package.json` no longer mention Remotion.
- `leclap samples list --backend` and the backend column of `samples list` and `samples show`: every packaged sample
  renders natively.

### Added

- `leclap render` and `leclap validate` check each capture against the `width` and `height` of its viewport (on the
  item, or the `leclap.config.json` viewport of the same name): the capture must be that size times one factor from 1
  to 4, else `capture_size_mismatch` refuses it. A `highlight`, `zoom` or `spotlight` rect past the capture is the
  `evidence_rect_outside_capture` advisory.
  A capture whose size cannot be read (no `ffprobe`) is the `capture_not_probed` notice (severity `info`): its size
  and rects were not checked.
- `leclap init --evidence [dir]` writes `.agents/skills/leclap-evidence/SKILL.md` into an existing repository (the
  current one by default), never over an existing file: record both sides, write `pr/content.json`, validate, check
  the hold, render and attach, with the package runner taken from the lockfile and the host from the CI files.
- `leclap render --preview` writes `<output>.preview.webp`, a looping animated WebP of the first comparison hold
  (640 px, 12 fps, at most 4 s, 2 MB budget), and adds its line to the `--pr-block` output. `--json` carries `preview`
  and `previewWarnings`; a failed preview keeps the video and exits 1.
- `leclap render --pr-block github|gitlab` writes `<output>.pr.md`, a three to five line description block (ticket,
  summary, viewports, video) with `{{VIDEO_URL}}` for the attach step: a bare line on GitHub, GitLab's inline video
  Markdown on GitLab. `--json` carries `prBlock`.
- `leclap render` advises (`output_over_attachment_limit`) when an evidence video is over 10 MB, the attachment limit of
  a pull request on a free plan, naming the size and the keys to lower. `--max-size <MB>` fails any render whose output
  is larger (exit 1, the video kept, `bytes` in the `--json` result); `--formats` checks every output. It takes a plain
  number of MB (`8`, `1.5`, `8MB`).
- `leclap render` prints the validation advisories (evidence rules, geometry findings, `glyph_missing`) on stderr before
  compiling, each with its hint, and `render --json` carries them in a `warnings` array.
- Packaged templates by id: `leclap render evidence`, and likewise `validate`, `snapshot`, `compare` and `resolve`,
  take a packaged template id where they took a file.
- `--content <file>` on `render`, `validate`, `snapshot`, `compare` and `resolve`: the values of one render
  (fields, and any key of the project's `evidence` block) from a JSON file. Every capture it names is checked first
  (a regular image or video file inside the project root, by its magic bytes) and then read by its real path. An
  `-o` that names one of these captures (compared by real path) is refused instead of overwriting it. The logo-beat
  and corner-mark files it names are checked the same way (an image or video, a sound for `cards.logoBeat.audio`), so
  `validate` reports a wrong one with its key instead of the render failing on it, and then read by their real path,
  so one outside the assets directory renders too.
- `leclap.config.json`, found by walking up from the working directory or passed with `--config <file>` (same five
  commands): the repository's `evidence` block (brand, fonts, colours, wording, motion), `project.*` values, a brand
  theme and `ffmpeg`. Only `--config` (or your own `LECLAP_FFMPEG_PATH`) chooses the FFmpeg binary.
- `leclap render --poster`: a WebP still next to the video (`global.poster`), with an optional HTML footer.
- The package ships the evidence JSON Schemas for editor autocompletion:
  `@leclap/cli/schemas/evidence.config.schema.json` and `@leclap/cli/schemas/evidence.content.schema.json`.
- `leclap render evidence-house`: LeClap's own evidence look (kinetic cards, clap, label row, player bar), every
  piece a key of the same `evidence` block.
- `leclap render evidence` reaches hand-written card lineages from `leclap.config.json`: slate cards with a title
  slate before each comparison, plain captions above and under the panes, a heading line, and a zoom, a spotlight
  and a frame on each pane's own highlight that wait inside the hold. A viewport may hold longer than the others.
- The evidence templates take flat cards, a logo beat with its jingle, a corner mark, a weight per text role and the
  label row's badge, gap and callout mark from the `evidence` block; `validate` shows the comparison findings.
- The evidence templates take document cards, the copy column beside portrait panes, a ring around the panes and a
  header band with the viewport line from the `evidence` block.
- `--poster` sets the bar in the faces the project brings (`fonts`), and the evidence templates draw a player bar with
  `poster.style: player`.
- `validate` and `render` (on stderr) report the advisory `glyph_missing` for a character none of an html layer's
  fonts can draw, naming the character and the fonts; a comparison label or chip gets it for its label font.

### Changed

- `leclap init` asks nothing. The default is a light project: the MCP wiring (`.mcp.json`, fetched by `npx -y`)
  stays on; `--no-mcp` skips it. `--yes`, `--no-remotion` and `--mcp` keep working, so scripts need no change.
  The prompts are gone.
- `render` refuses copy that does not fit a comparison pane label (`label_overflow`) before it renders.
- Packaging: the package gains an `exports` map (`./schemas/*.json`, `./package.json`) and a `schemas/` directory.
  Deep imports of other files of the package are no longer resolvable.

### Fixed

- `leclap render` stops before rendering, exit 1, when the template needs a filter the selected FFmpeg cannot run
  (a title with an FFmpeg built without `libfreetype`, no `drawtext`): it names the filter, the section, the FFmpeg
  binary and the fix, and writes no output. It used to drop the text and print `Rendered`. `--allow-degraded` renders
  anyway, prints each dropped filter as a warning, and ends with `Rendered (degraded: drawtext dropped)`. The engine
  row of the header reads `⚠ ffmpeg … · no drawtext` on such an FFmpeg.

## [0.6.0] - 2026-10-23

### Added

- `leclap init` writes agent guidance: an `AGENTS.md` pointer (imported by a one-line `CLAUDE.md`) and `.agents/skills/authoring-leclap-videos/SKILL.md`,
  with or without the `.mcp.json` option. It covers the validate/render loop (through the project's package
  manager, since `leclap` is a devDependency), the sugar tier before raw `filters[]`, the re-encode cost model and
  the traps that never surface as errors, and points at `llms.txt` instead of restating the schema.
- `leclap reference <clip>` prints a reference clip's format as binding rules (`--json`, `--out`);
  `--check template.json` exits 1 on drift. `leclap compare --reference <clip>` adds the reference's frame
  as the first tile.
- `leclap render --allow-raw-filters` and `leclap verify --rerender --allow-raw-filters` trust a template's
  raw filters (trusted local templates only). Without it, raw filters are allow-listed by the engine and a
  template that uses a filter outside the list fails with `filter_not_allowed`.
- `leclap brand <url>` writes a brand kit, a theme and binding rules.
- `leclap samples` lists 59 samples: `layer-keyframes` animates cards and shapes with layer keyframe tracks
  (pop-in, squash and stretch, flip, needle, parallax), `blend-motion-blur` mixes layers with blend modes and
  blurs their motion, `masks` cuts layers and a video section with shape masks and track mattes, and
  `html-motion`, `vector-shapes`, `line-draw`, `fx-burst`, `fx-liquid` and `fx-glitch-iris-sheen` join the list.
- `leclap render` and `leclap validate` take everything `ffmpeg-video-composer` 3.2.0 adds: layer keyframe
  tracks (`options.animate`, `options.origin`), the `path` and `shape` graphics, animated html cards
  (`data-motion` with the input's `motion` map), layer blend modes (`options.blend`) and `motionBlur`, masks and
  track mattes (`options.mask`), the `burst` and `goo` fx, the `drip` and `bands` transitions, clip boxes
  (`clip`, `options.clip`), shaped iris, `zoom-through` windows, glitch `tear`, iris `origin`/`ease`/`rim` and
  sheen `profile: "gloss"`.

### Changed

- Requires `ffmpeg-video-composer` ^3.2.0.

### Fixed

- `leclap verify --rerender` validates the manifest's template before rendering it again, instead of
  skipping validation.

## [0.5.0] - 2026-10-11

### Added

- `global.fonts` support: `leclap render` and `leclap validate` resolve a template font's `src` against
  the template's own directory first, then each `--fonts <dir>` (repeatable), then the assets dir, and read
  nothing outside them. `leclap validate` opens the declared files and fails on one that is missing,
  outside those dirs, not a TTF/OTF/WOFF font, WOFF2 or over 8 MB.

### Changed

- Requires `ffmpeg-video-composer` ^3.1.0.
- `leclap samples`: the three evidence samples (`house-evidence`, `pr-evidence`, `before-after`) take LeClap's
  evidence look; `house-evidence` now takes one `sidebyside` clip, and the other two a `ticket` variable.

## [0.4.0] - 2026-10-09

### Added

- Typed template fields: `leclap render --set name=value` (repeatable) fills a declared `global.fields`
  entry, coerced to its type (`--field` still works; `--set` wins); `leclap resolve <template> [--set …]`
  prints the descriptor a render would see and exits 1 listing every value it would refuse.
- `leclap studio <template> [--open] [--base <url>] [--json]` prints a link that opens the template in the
  web builder. The template travels compressed in the URL fragment, which browsers never send to a server;
  media only this machine can read are listed to re-bind. `--open` starts the platform's browser opener;
  flags may come before the template.
- `leclap transcribe <template|media>`: pins every `subtitles.transcribe` request of a template into
  `subtitles.words` with whisper.cpp, locally (`--section`, `--language`, `--model tiny|base|small`, `--force`,
  `--out`, `--video section=path`, `--json`), or prints a media file's words / SRT (`--json`, `--srt`).
  `--download-model` fetches the model once (checksum-verified); `leclap render --download-model` allows the
  same when a render resolves an unpinned request.
- `leclap samples list --category effects`; the catalog now has 51 samples.
- `leclap render --qc` prints output QC findings and exits non-zero on a failing check (`--json`
  includes the report); `--cache <dir>` reuses unchanged sections across renders. `--output` is written
  atomically and refused when it equals the template or a `--video` input.
- `leclap render --manifest` writes `<output>.manifest.json`. Renders use the deterministic encoder
  profile by default (`--no-deterministic` turns it off).
- `leclap verify <manifest> [--rerender]` checks a video against its render manifest, or re-renders the
  recorded template and compares the template, asset, filtergraph and output digests.
- `leclap validate` prints a `→ hint` line under each error that has a known fix, plus advisory motion
  pacing findings that never change the exit code; `--json` includes `hint`, `suggestion`, `kind` and
  `motionWarnings`.
- `leclap render --format <name>` renders one composition of a template with `formats`; `--formats all|a,b`
  renders each to `<output>-<format>.mp4`.
- `leclap style <image|clip> [--json] [--out style-guide.md]` derives a theme and style guide from a reference.
- `leclap beats <audio> [--json]` measures tempo, the beat grid, confidence and drop/build/end cues.
- `leclap init --studio <dir>` scaffolds a production folder; `leclap studio status|pass` tracks its gates.
- `leclap diagnose` reports which features the FFmpeg build can run, with fixes; `--json` prints the
  capability report.
- `leclap snapshot`, `leclap compare` and `leclap timeline [--json]` look at a template's frames, compare
  variants and list where everything sits; all take `--format`.

### Changed

- Built on `ffmpeg-video-composer` 3: `leclap validate` and `leclap render` reject templates with unknown
  keys (`unknown_key`) and text a bundled font cannot draw (`font_missing_glyphs`), which 0.3.0 accepted.

## [0.3.0] - 2026-10-03

### Added

- `leclap samples list` discovers the 32 packaged showcase samples, with category/backend/query
  filters and JSON output. `samples show <id>` reports creative direction, required inputs, assets,
  registered effects and setup instructions.
- `leclap samples export <id>` writes a self-contained descriptor to stdout or creates a new file
  with `--output`; existing files are never overwritten. Media is not included. Registered effect
  samples require the configured MCP effect backend rather than direct CLI rendering.

### Changed

- Requires `ffmpeg-video-composer` 2.5.0 or later for sample discovery and the new JSON motion controls.
- Package tarballs include this changelog.

## [0.2.5] - 2026-09-28

### Added

- `leclap validate` reports geometry warnings — text off the frame or out of the title-safe area,
  colliding, hidden under a band, too small, low-contrast, or unguarded over footage. The headline
  counts them and lists them under it; `--json` carries them on a `warnings` key (absent when there
  is nothing to report). They never change the exit code, so `validate` stays usable as a CI gate.
- When a font is not bundled, `validate` fetches it from the LeClap asset catalog (5s timeout per
  font); offline, it falls back to an estimate and marks the finding approximate.
- `leclap validate --render` also renders the sections that hold text and measures their contrast
  from real pixels, settling text over pictures, grades and looks that the render-free check can
  only flag as unguarded. It costs seconds and needs a native FFmpeg with `drawtext` — it checks
  the FFmpeg it would render with first, and names a build without libfreetype rather than failing
  mid-render. Without one, or when the render fails, it prints the render-free findings and says
  why. The exit code is unchanged.

### Fixed

- `leclap init` approves dependency builds in a scaffolded `pnpm-workspace.yaml` (`allowBuilds`
  for `ffmpeg-static` and `esbuild`) instead of the `package.json` `pnpm.onlyBuiltDependencies`
  field, which pnpm 11+ ignores — a fresh project's `pnpm install` failed on the unapproved
  `ffmpeg-static` build, so the first `render` had no ffmpeg.
- `leclap render` no longer reports success for a video missing a section. When a section fails
  to build, the render exits 1 and prints the engine's cause, naming the section
  (`Section "outro" failed: …`) — also in the `--json` error payload — instead of
  "Compilation failed to produce output". Requires `ffmpeg-video-composer` 2.4.0.
- The same goes for any other render that fails inside the engine: `render` prints the reason it
  gave (the filter FFmpeg rejected, the missing ffprobe, the segment it could not probe), and
  `--json` returns it as `error`, so an agent driving the CLI can act on it.
- A failure the engine reported is no longer followed by the FFmpeg install hints
  (`leclap diagnose`, `npm i ffmpeg-static`, …). They matched any message mentioning FFmpeg, so a
  filter FFmpeg rejected was answered with "reinstall FFmpeg". They still follow an engine that
  fails to start.

## [0.2.3] - 2026-08-15

### Fixed

- `--orientation` now overrides `descriptor.global.orientation` (validated against the
  engine's own enum) — it used to be forwarded to a config field no engine code reads,
  silently no-opping and, worse, flipping portrait templates to landscape by clobbering
  the default video config.
- `leclap init --remotion` scaffolds `.mcp.json` with `LECLAP_MCP_ALLOW_REMOTION=1`, so
  the `render_remotion_clip` workflow the generated README documents is actually
  registered by the server.

## [0.2.2] - 2026-08-13

### Changed

- Refreshed the build toolchain (`@yao-pkg/pkg`, `tsdown`, `tsx`) and dropped a
  redundant cast in `leclap validate`. No user-facing behaviour changes.

## [0.2.1] - 2026-07-24

### Fixed

- Restore the terminal cursor on Ctrl-C during a render — interrupting a render no
  longer leaves the shell with a permanently hidden cursor.
- Keep `leclap render --watch` alive when an OS-level file-watcher error occurs (editor
  rename/replace, `EMFILE`, the watched dir being removed) instead of crashing the process.
- `--json` mode now emits a machine-readable `{ "ok": false, "error": … }` object on
  failure (missing template, bad `--field`/`--video`) instead of coloured stderr text.
- Count physical terminal rows when repainting, so a progress header that wraps on a
  narrow terminal no longer corrupts the live render block.

## [0.2.0] - 2026-06-29

### Added

- `leclap validate <template.json>` — validates a template against the engine schema
  and semantic rules without rendering; path-pointed errors, exit 1 on failure,
  `--json` for a machine-readable result.
- `leclap render` input flags: `-o, --output` (copy the result to a path), repeatable
  `--field key=value` (template variables / form fields) and `--video section=path`
  (project_video inputs), `--locale`, `--orientation`, and `--assets` / `--build`
  directory overrides. Previously only fully-static templates could be rendered.
- `leclap render --watch` re-renders on template/asset changes until Ctrl-C; a failed
  pass is reported but never stops the watcher.
- `leclap render --json` (machine-readable `{ ok, output, bytes, durationMs }`) and
  `-q, --quiet` (final summary only) for CI/scripting.
- Live render progress: an in-place region with a spinner, progress bar, percent,
  elapsed time, and a streaming tail of the latest engine/ffmpeg log lines
  (driven by the engine's new `CompileReporter`); collapses to a one-line summary
  on success and leaves the failing context on screen on error.
- A cohesive "marquee / clapperboard" terminal theme, with the wordmark title in a
  lavender → pink gradient mirroring the web `brand-gradient` (per-glyph on truecolor
  terminals, single-hue fallback elsewhere); status colour reserved for meaning.

### Changed

- Requires `ffmpeg-video-composer` 2.1.1 (the `validate` command uses its exported
  `TemplateValidator`); fonts, music, and catalog media are fetched on demand from
  the public repository (nothing bundled).
- `leclap init` now detects the package manager (npm / pnpm / yarn / bun) and
  prints matching install/run steps, pins `@leclap/cli` to the current version
  (a bare `^0.1.0` excluded `0.2.0`), tracks `@leclap/mcp` and Remotion at
  `latest`, and approves pnpm's native builds so `ffmpeg-static` unpacks.

## [0.1.0] - 2026-06-27

Initial release. The CLI was extracted from `ffmpeg-video-composer` into its own
`@leclap/cli` package.

### Added

- `leclap` binary with [citty](https://github.com/unjs/citty) subcommands:
  `render` (compile a video from a JSON template) and `diagnose`.
- `leclap init` project scaffolder, with prompts to set up the MCP server and
  Remotion.
- Quiet, consistent terminal output.
- Command errors are preserved and surfaced with the right exit code.
