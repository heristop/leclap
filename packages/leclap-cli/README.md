# @leclap/cli

The command-line interface to LeClap, the JSON template engine for video. People and agents can discover samples, validate templates, inspect frames and render locally with FFmpeg. Keep the JSON editable and iterate on individual scenes.

Start with the [agent guide](../../docs/ai-agents.md) for a complete author, preview, revise and render workflow, or scaffold your first project below.

## Quick start

```bash
pnpm dlx @leclap/cli init my-video   # scaffold a light starter project
cd my-video
pnpm install
pnpm render                          # runs the scaffolded `leclap render template.json` script
```

## Commands

```bash
leclap init [name]        # scaffold a starter project (template.json + assets/ + README + scripts); asks on a terminal, nothing otherwise
leclap init --studio <dir> # scaffold a production folder (brief, style guide, shot list, gates)
leclap init --evidence [dir] # write an evidence-video agent skill (and an example) into an existing repository; asks where on a terminal
leclap studio <template>  # a link that opens the template in the web builder (--open, --base <url>, --json)
leclap studio status [dir] # passed production gates and what the next one needs (also `studio pass <gate>`)
leclap render <template>  # compile a video from a template JSON, or from a packaged template id
leclap validate <template> # check a template without rendering (schema + text layout)
leclap samples list       # discover showcase samples (also --category, --query, --json)
leclap samples show <id>  # inspect direction and requirements (also --json)
leclap samples export <id> # raw descriptor JSON to stdout (or --output <new-file>)
leclap verify <manifest>  # check a video against its render manifest (--rerender to re-render and compare)
leclap style <reference>  # derive a theme + style guide from an image or clip (--json, --out style-guide.md)
leclap reference <clip>   # a reference clip's format (shots, rhythm, layout) as binding rules (--json, --out, --check)
leclap brand <url>        # read a website's brand (name, colours, fonts, logo) into brand-kit.json, a global.theme and binding rules for an agent or the builder (-o brand-kit, --json); HTTPS and public hosts only
leclap beats <audio>      # tempo, beat grid, confidence and drop/build cues for global.beats (--json)
leclap transcribe <t|media> # speech → word-timed captions with whisper.cpp, pinned into the template (--srt, --json)
leclap snapshot <template> # render and save still frames (PNG) of chosen moments, contact sheets
leclap compare <a> <b>    # the same moment of several templates in one labelled grid
leclap timeline <template> # sections, motion events, beats and cues on video seconds (--json)
leclap resolve <template>  # the descriptor a render would see, global.fields filled (--set name=value)
leclap capture <side>     # record the before or after side of an evidence comparison from a Playwright flow (--flow, --serve, --highlight, --cursor)
leclap attach <host>      # github --script prints the PR-page upload script; gitlab <file> uploads and prints the Markdown (--url)
leclap diagnose           # check your FFmpeg setup and what it can render (--json for the report)
leclap --help             # usage (per-command help with `leclap <command> --help`)
leclap --version
```

`leclap <template.json>` is a shorthand for `leclap render <template.json>`.

`render`, `validate`, `snapshot`, `compare`, `timeline` and `resolve` take a template file or the id of a packaged template (`leclap samples list`): `leclap render evidence --content content.json` renders the packaged evidence template with the house style of the `evidence` block of `leclap.config.json`. A file that exists always wins over an id. The package ships the JSON Schemas of both files for editor autocompletion: `"$schema": "./node_modules/@leclap/cli/schemas/evidence.config.schema.json"` in `leclap.config.json` and `evidence.content.schema.json` in a content file. Every key and its default: [evidence videos from configuration](https://github.com/heristop/leclap/blob/main/docs/evidence-video.md).

`render` reads assets from `<cwd>/assets` and writes output under `<cwd>/build`.

## Render configuration

```bash
leclap render template.json \
  --assets ./assets --build ./build \
  --video demo=./clips/screen.mp4 \
  --field form_1_title="Your next release" \
  --locale en --orientation landscape --output ./exports/promo.mp4
```

A template that declares typed inputs in `global.fields` takes them with `--set NAME=value` (repeatable;
wins over `--field`). Each value is coerced to its declared type before anything renders, and a missing
required or ill-typed value fails the render up front. `leclap resolve template.json --set HOLD=4` prints
the descriptor those values produce and exits 1 listing what a render would refuse.

Use the descriptor's effective section and field names. Repeat `--video` and `--field` to bind
multiple inputs; later values win for the same key. All relative file/directory paths resolve from
the working directory. `--orientation` overrides `template.global.orientation` and `--resolution 720p|1080p|4k`
overrides `template.global.resolution` (the frame's short side; `4k` renders 3840x2160 on Node and needs several
times the time and memory of 720p, see [Engine configuration](../../docs/engine-configuration.md#resolution-cost-and-4k)), while frame rate
comes from `global.fps`. `--output` copies the finished video atomically after successful compilation,
and refuses a path that is the template or a `--video` clip.

Renders use the deterministic encoder profile by default (bit-exact muxing, pinned encoder threads):
the same template, assets and FFmpeg build always produce the same bytes. `--no-deterministic` turns
it off. `--manifest` writes `<output>.manifest.json` next to the video, with the template, asset,
filtergraph and output digests.

```bash
leclap render template.json --output out.mp4 --manifest
leclap verify out.mp4.manifest.json             # is out.mp4 still that render?
leclap verify out.mp4.manifest.json --rerender  # render the recorded template again; compare every digest
```

A template with [`formats`](../../docs/template-configuration.md#formats-one-story-several-compositions)
renders one composition with `--format landscape|portrait|square`, or several with `--formats`:

```bash
leclap render story.json --format portrait -o story-vertical.mp4
leclap render story.json --formats all -o story.mp4    # story-landscape.mp4, story-portrait.mp4, story-square.mp4
```

`--formats all` renders every declared format (or list them: `--formats landscape,portrait`), each to
`<output>-<format>.mp4` (`<template>-<format>.mp4` without `-o`). With `--json` it prints
`{ ok, outputs: [{ format, output, bytes }], durationMs }`. `--formats` ignores `--watch`.

A template that needs a filter the FFmpeg cannot run (`drawtext` without `libfreetype`, for the titles) stops before
rendering with exit 1, naming the filter, the section, the FFmpeg and the fix; run `leclap diagnose` to see what
yours can do. `--allow-degraded` renders anyway without that filter, prints each dropped filter as a warning, and ends
with `Rendered (degraded: drawtext dropped)`.

`--qc` checks the finished file (duration, frame count, A/V drift, pixel format, colour tags, audio,
black and frozen frames, silence, loudness and true peak), prints a findings table and exits non-zero
when a check fails. `--cache <dir>` reuses sections whose command, inputs and FFmpeg build are
unchanged, so iterating on one scene re-encodes only that scene.

```bash
leclap render template.json --output out.mp4 --qc --cache .leclap-cache
```

`verify --rerender` takes `--assets`, `--build` and repeatable `--input section=path` for
`project_video` clips. It exits 1 on any mismatch and prints the first filtergraph command that
differs. Use `--json` for machine-readable checks.

Raw `filters` in a template are checked against the engine's
[raw filter allow-list](../../docs/template-configuration.md#raw-filter-allow-list); a filter outside it
fails with `filter_not_allowed`. `--allow-raw-filters` (on `render` and `verify --rerender`) trusts the
template's raw filters instead: only for templates you wrote or reviewed, since some FFmpeg filters read
or write files anywhere and open URLs, and the render-time deny-list that stays on is best-effort.

Codec, quality tier and segment concurrency are configured through the library's `ProjectConfig`;
the published CLI has no flags for those fields. MCP server flags belong to `leclap-mcp`, not
`leclap render`. See [engine configuration](../../docs/engine-configuration.md) for all defaults,
platform constraints and environment-variable scope.

## `samples` — discover and adapt a showcase

The installed CLI includes the same samples as the [web showcase](https://leclap.dev/showcase/):
native templates and HTML-layer motion samples. Discovery and export work without a repository checkout
or FFmpeg, and do not download media.

```bash
leclap samples list --category typography --query blur
leclap samples list --category effects --json
leclap samples show web-app-promo
leclap samples show editorial-blur-rise --json
leclap samples export web-app-promo --output app-demo.json
leclap samples export native-timing > timing.json
# Customize copy and supply media before validating and rendering:
leclap validate app-demo.json
leclap render app-demo.json
```

`list --json` returns a metadata array. `show --json` returns the selected metadata plus `template`.
`export` returns only the descriptor, with referenced partials embedded. `--output` creates a new file
and fails if that path exists. Unknown IDs or invalid category filters exit 1 with a stderr
error; successful JSON stdout contains only JSON. Categories are `templates`, `typography`, `effects`,
`overlays` and `evidence`.

Read `show` before rendering: it reports creative direction, project clip names/durations/capture hints,
form fields and copy limits, variable defaults/placeholders, asset references and setup requirements.
Supply your own media and fonts; preview videos/posters and showcase media are not shipped. Asset paths
remain authored references and must resolve in your configured assets directory or be replaced.
Effective font files from text presets are marked `source: "preset"`, with font family metadata when available.
For native samples needing project clips or form inputs, pass repeatable `--video section=path` and
`--field key=value` flags, or use the library's `userVideoPaths`/`fields` or MCP `compose_video` bindings.

No packaged sample carries an `effect` section: the CLI does not render those directly, and the animated
samples are HTML layers with motion tracks.

## `validate` — check before you render

`validate` checks a template against the schema without touching FFmpeg, then reads where the renderer
will draw every piece of text and warns about text that runs off the frame or out of title-safe,
collides with other text, sits under a band, is too small, lacks contrast, or sits over footage with no
box, outline or shadow. Each warning says what to change.

```bash
leclap validate template.json         # human report; exit 1 only for schema errors
leclap validate template.json --json  # { success, errors?, warnings? } for scripts and agents
```

Warnings never change the exit code, so `validate` is safe as a CI gate. At most 20 are shown, worst
first. Widths come from the real fonts; when a font is not bundled, `validate` fetches it from the
LeClap asset catalog (5s timeout) and, offline, falls back to an estimate marked `(approx: …)`.

The check above never sees a pixel, so text over a picture, a grade or a look can only be flagged for
lacking a box, outline or shadow. `--render` settles those: it renders the sections that hold text
through FFmpeg (twice, the second time with the glyphs recoloured to find them), reads one frame per
piece of text where it rests, and measures its contrast against the pixels around it.

```bash
leclap validate template.json --render         # seconds, not milliseconds; reads <cwd>/assets
leclap validate template.json --render --json  # adds { render: { measured, seconds, unavailable? } }
```

It needs a native FFmpeg with `drawtext` (`leclap diagnose`). It checks the FFmpeg it would render
with first — a build without libfreetype has no `drawtext` — and without one it reports the
render-free findings and says why it skipped. Text over a user recording (`project_video`) is not
measured — the recording does not exist yet — and over template footage one frame is only one
frame, so that finding keeps the render-free one beside it.

## `snapshot` — look at the result

`snapshot` renders a template (through the per-section cache, so a second look costs a copy, not an
encode) and saves still frames as PNGs. Moments are seconds or time references read on the whole
video: a section edge (`intro.end`), an element id (`title.end + 0.2`), `50%`, `end`, `beat:8`, `bar:2`,
`cue:drop`.

```bash
leclap snapshot template.json --at 1.5,intro.end      # explicit moments (comma-separated or repeated)
leclap snapshot template.json --at-transitions        # each cut, 0.1 s before and 0.2 s after
leclap snapshot template.json --per-section           # each section once its entrances have landed (default)
leclap snapshot template.json --at-transitions --sheet 3x2 --safe tiktok --out frames/
leclap snapshot template.json --at 4 --zoom 0.5,0,0.5,0.5   # crop x,y,w,h (fractions, or pixels)
leclap snapshot template.json --at 2 --looks          # the section at 2 s, once per LOOK preset, in one grid
leclap compare a.json b.json --at 3                   # the same moment of each template, labelled
leclap compare remix.json draft.json --at 3 --reference clip.mp4  # the reference clip's frame at that moment is the first tile
leclap timeline template.json --json                  # where everything sits, without rendering (--content, --config)
leclap snapshot template.json --format portrait       # one format of a template with `formats` (default: its own)
```

`--sheet COLSxROWS` tiles the frames into labelled contact sheets (time and section on each tile);
`--safe <platform>` shades that platform's UI zones in translucent red, so text hiding under the
caption block or the action buttons is obvious. `--cache <dir>` names the section cache (default: a
shared temp directory); `--json` prints every frame's path, time, section and size. Frames land in
`./frames` unless `--out` says otherwise.

## `brand` — read a website's brand

```bash
leclap brand https://example.com                 # summary; writes ./brand-kit/
leclap brand https://example.com -o acme --json  # the kit, theme, font refs and any logoError as JSON
```

Writes `brand-kit.json`, `brand.theme.json` (`{ global: { theme } }`), `brand-rules.txt` (binding rules for an
agent) and, when it can be downloaded, `logo.<png|svg|jpg|webp|ico>` (the extension follows the image type the
site returns). A logo that is missing, not an image or over 2 MB is not an error: the kit is still written and
the summary says `logo: not saved (<reason>)`. Only `https://` URLs on public hosts are fetched.

`brand-rules.txt` points the logo at `/assets/brand/<file>`, a served path. Copy the logo to `assets/brand/` so
it resolves: `leclap render` reads relative asset paths from `<cwd>/assets`, so keep `assets/` next to your
template (the web builder serves its own `/assets/`, where you upload the logo instead). If your template lives
elsewhere, change that path in the rules to wherever your assets resolve. A raster icon is preferred over an SVG
one; an SVG or ICO logo is kept, but an image layer reads SVG only where FFmpeg has librsvg (not in the browser
or on the phone) and never reads ICO, so the rules ask for a PNG conversion first.

## `style` — match a reference look

```bash
leclap style reference.mp4                       # roles, contrast, pacing and the global.theme snippet
leclap style poster.png --out style-guide.md     # also writes style-guide.md + style-guide.theme.json
leclap style reference.mp4 --json                # the full analysis: { theme, styleGuide, confidence }
```

FFmpeg decodes the reference into small frames (every 0.25 s for clips, at most 240). The palette is
clustered in OKLab and assigned to theme roles, with `fg` and `muted` moved to WCAG AA (4.5:1) on `bg`
when they fall short; clips add the average shot length, cuts per minute, motion energy and a
suggested genre. Only the palette, texture and pacing carry over — subjects, logos and text in the
reference are never copied. The same reference (and `--seed`) always gives the same theme.

## `reference` — follow a reference clip's format

- `leclap reference <clip> [--json] [--out rules.txt] [--check template.json]` — read a reference clip's format (shots, rhythm, transitions, grounds, where the main element sits) as binding rules; `--check` exits 1 when a template drifts from it. The format only: never the reference's subjects, logos or text.

## `beats` — measure a music track

```bash
leclap beats track.mp3                  # BPM, beat 1, confidence, build/drop/end cues and the global.beats block
leclap beats track.mp3 --json           # the full analysis, including every beat time
leclap beats waltz.mp3 --beatsPerBar 3  # bar length for the downbeat estimate (default 4)
```

Paste the printed `{ bpm, offset, beatsPerBar }` into `global.beats` and the drop into the `cues` of the
section playing at that moment. When the pulse is not reliable (calm or ambient music), pace by phrases
instead. A template can also ask the Node compile to measure its own track with
`global.beats: { "analyze": "music" }`; see [time references](../../docs/template-configuration.md#time-references).

## `studio <template>` — open a template in the web builder

```bash
leclap studio launch.json                              # prints https://leclap.dev/studio/builder#t=v1.…
leclap studio launch.json --open                       # also opens it in the default browser
leclap studio launch.json --base https://leclap.dev/fr # the builder in French
leclap studio launch.json --base http://localhost:5173 # a local `pnpm app:web`
leclap studio launch.json --json                       # { url, length, mediaToRebind, warnings }
leclap studio --open --base http://localhost:5173 launch.json # flags may come before the template too
```

The link carries the whole template, compressed, in its `#fragment`. Browsers never send the fragment to a
server, so nothing is uploaded: the page loads from the static site and decodes the template locally. The
builder opens it as a new, unsaved draft. Media only your machine can read (absolute or `./` paths, `file:`
URLs, `media://` uploads from another browser) cannot travel in a link: the command lists them, and the
builder opens those scenes empty for the person to film, upload or pick again. Library names, `/assets/…`
paths and `https://` URLs resolve as usual. Effect sections cannot be edited in the builder yet. Links
over 8,000 characters still open, but chat apps may truncate them; templates whose link would pass 512 KiB
are refused (export the JSON and use Import in the builder instead). Media under any other URL scheme
(`javascript:`, `ftp:`, …) is listed and dropped too. A `--base` other than `https://leclap.dev` adds a
warning: whatever page that origin serves can read the template in the fragment, so only share such a link
when you trust it (a local dev server is fine). `leclap studio open <template>` is the explicit form;
`leclap studio status` and `leclap studio pass` remain the gate commands, so a template file cannot be named
`status`, `pass` or `open` without the explicit form.

## `transcribe` — captions from speech

```bash
leclap transcribe promo.json --video talk=talk.mov   # pin every subtitles.transcribe request in place
leclap transcribe promo.json --section talk --out pinned.json --language fr --model tiny
leclap transcribe promo.json --force                 # re-transcribe sections that are already pinned
leclap transcribe talk.mov --srt                     # a media file: its SRT (--json: words, language, confidence)
leclap transcribe talk.mov --download-model          # first run: fetch the whisper model once
leclap transcribe take.mov --fillers                 # list the hesitations (um, euh…) with their times; nothing is cut
leclap transcribe take.mov --fillers fr              # ... in a language you name instead of the detected one
leclap transcribe take.mov --autotrim                # write take.trimmed.mp4 without its silences (no model needed)
leclap transcribe take.mov --autotrim --fillers      # ... and without its hesitations
leclap transcribe take.mov --autotrim --fillers --keep-pauses      # hesitations only, every silence left alone
leclap transcribe take.mov --autotrim --hard-cuts    # never blend the picture at a join
```

Runs [whisper.cpp](https://github.com/ggml-org/whisper.cpp) on this machine: the audio never leaves it.
It needs the whisper.cpp CLI (`brew install whisper.cpp`, or `whisper-cli` on `PATH`, or
`LECLAP_WHISPER_CLI`) or an FFmpeg built with `--enable-whisper` (captions only: it does not time words). The model (`base` by default, 148 MB;
`tiny` 78 MB) is downloaded only with `--download-model`, into `~/.cache/leclap/whisper`, and checked
against its published SHA-256. A template's requests are replaced by `subtitles.words` and recorded in
`meta.resolved.transcripts` (engine, model, language, clip digest, date), so every render reads the same
words; review them before publishing. A pin whose clip changed is reported as `transcript_stale`, one
whose section was re-cut since (clip, speed, ramp, freeze, trim, duration) as `transcript_edit_changed`.
`leclap render` resolves an unpinned request on the fly (and `--download-model` allows the model
download there too). Pinned captions never show a hesitation ("euh", "um", "äh").
`--fillers` detects the spoken language, says which with its confidence, and prompts whisper.cpp to write its hesitations down (it drops most of them
otherwise) and lists each one with its start, end and confidence, in the file's own seconds, then those
under the confidence floor (0.4); `--json` adds them as `fillers` and `skipped`. It only reports: nothing is
cut. Hesitations default to the `small` model (488 MB, fetched once with `--download-model`), which
finds more of them than `base`; `--model base` uses the captions' one.

`--fillers <lang>` names the language instead: en, fr, es, de, it, pt, nl, pl, sv, da, nb, ca, ro, cs, tr, ru, uk, ja, zh or hi. Only `en`
is measured on annotated recordings and `fr` partly; the others are tried on synthetic voices only. When the detection
is unsure or the language is not in the list, no hesitation is cut and the command says why. Some hesitations are always
missed: listen to the result before publishing.

Whisper is checked before any slow work, and `leclap diagnose` lists what it finds:

| Command                   | Without Whisper                                                         |
| ------------------------- | ----------------------------------------------------------------------- |
| `--autotrim`              | works: it never needs Whisper                                           |
| `--autotrim --fillers`    | cuts the silences, keeps the hesitations, and says so                   |
| ... with `--keep-pauses`  | stops: nothing is left to cut, no video is written                      |
| `--fillers`, captions     | stops, with how to install it                                           |
| `render`                  | keeps the hesitations and says so; captions that are not pinned stop it |
| `render` from pinned cuts | works: it never needs Whisper                                           |

At a terminal, with Homebrew there, the CLI offers to run `brew install whisper.cpp`, then, as a second question, to
download the model (488 MB for `small`). Enter alone installs nothing. In CI, a pipe or with `--json` it never asks and
never installs. A Whisper that is there and fails is an error, never a silent fallback.

`--autotrim` cuts, picture and sound, and writes `<name>.trimmed.mp4` next to the input (always an MP4, an
existing one is replaced) or `--out file`, at the clip's own size and frame rate:

| Flags                                       | Leading and trailing silence, pauses of 0.6 s or more | Hesitations |
| ------------------------------------------- | ----------------------------------------------------- | ----------- |
| `--autotrim`                                | cut                                                   | left        |
| `--autotrim --fillers [lang]`               | cut                                                   | cut         |
| `--autotrim --fillers [lang] --keep-pauses` | left                                                  | cut         |

The silence threshold follows the recording: it is set from the levels of its own speech and room tone, so a quiet take
loses its pauses and not its soft words. When the two are too close to tell apart, no silence is cut and the report
says so. Without `--fillers` nothing is transcribed, so a second voice far quieter than the main one (about 16 dB, an
interviewer off camera) counts as silence and can be cut: add `--fillers`, which keeps every transcribed word, or
`--keep-pauses`. A join that would make the picture jump is blended over 0.1 s
(`--hard-cuts` leaves every join a hard cut). Silences and hesitations are reported apart (count, seconds, each cut), then the total removed; a video with
nothing to cut says so and keeps its full length. Whisper runs only with `--fillers`. A video without an audio track is refused. It renders a one-section template with `trimSilence`,
so the file is what a template render of the same clip produces; see
[cutting hesitations](../../docs/template-configuration.md#cutting-hesitations-trimsilencefillers).

See [auto-captions](../../docs/template-configuration.md#auto-captions-transcribe-then-pin).

## `studio` — a production folder

```bash
leclap init --studio launch-film        # brief.md, style-guide.md, shotlist.md, template.json, assets/, reviews/, out/, studio.json
leclap studio status launch-film        # passed gates with their time, the next gate and its missing artifacts
leclap studio pass assets-approved launch-film   # record a gate once its artifacts exist (--force to override)
```

The scaffolded `template.json` has one section per beat, each with a `purpose`, a `role` and a headline,
and sets `meta.brief`, so validation flags a section that loses its purpose. Gates pass in order:
assets-approved, style-approved, stills-checked, rough-cut, repaired, delivered. `--studio` refuses a
non-empty directory.

## `diagnose` — what your FFmpeg can render

`leclap diagnose` reports the FFmpeg it found and probes what that build can actually do (drawtext and
text shaping, LUTs, tone-mapping, blur, alpha masks, transitions, loudness, encoders), with a fix for each
missing feature. `leclap diagnose --json` prints the capability report; see
[FFmpeg capability probe](../../docs/engine-configuration.md#ffmpeg-capability-probe).

## `init` — scaffold a project

`init` writes a minimal, immediately-renderable project: a no-external-media `template.json` (so the
first `render` just works), `package.json`, `README.md`, `assets/`, and a `pnpm-workspace.yaml` whose
`allowBuilds` lets pnpm 11+ run the `ffmpeg-static` download (npm, yarn and bun ignore it).

It also writes agent guidance — an `AGENTS.md` pointer and `.agents/skills/authoring-leclap-videos/SKILL.md` —
so an AI agent opening the project knows the validate/render loop, which authoring layer to prefer,
and the traps that never surface as errors. Its commands go through the package manager (`leclap` is
a devDependency, not a global install), and it links to `llms.txt` rather than restating the schema,
so it cannot drift out of date on a user's machine. When the MCP option below is on, the skill also
tells the agent to iterate through `validate_template` and render with `compose_video`.

**The version lives in `package.json`.** `@leclap/cli` is a devDependency at the exact running version, the only place
the project names it. The skill opens with an "Update LeClap" step that takes the latest release with the chosen
package manager (`pnpm add -D -E @leclap/cli@latest`, or the npm, yarn or bun equivalent), so the bump is a diff of
`package.json`; a dependency bot can do the same.

`init` is guided on a terminal and silent everywhere else. At a terminal it asks, in this order, and skips every
question a flag answers:

1. **What do you want to create?** A video project (default), evidence videos for this repository's pull requests
   (the `--evidence` flow below, with its own questions) or a production folder (`--studio`, which asks only for the
   folder name).
2. **Project name:** `my-leclap-video` by default. It must be a valid npm package name and not an existing non-empty
   folder; an invalid answer shows the reason and asks again in place.
3. **Wire an agent (MCP)?** Yes by default. It only writes a project-scoped `.mcp.json` for
   [`@leclap/mcp`](../leclap-mcp), fetched by `npx -y`.
4. **Creative direction:** optional (1 to 4000 characters); an empty answer skips it.
5. **Package manager:** pnpm (default), npm, yarn or bun; the one you ran `init` with is flagged. The project's
   README, agent skill and next steps use it.
6. **Install dependencies now?** Yes by default, with that package manager and a spinner. If the install fails, the project is kept, the command to rerun is printed and `init` exits 1.

Files are written after the last answer, so Ctrl+C writes nothing and exits 130. The summary lists the files and only
the next steps that remain: with the install done, only the render command is left.

Every question has a flag: `--evidence` / `--studio <dir>`, `[name]`, `--mcp` / `--no-mcp`, `--creative-direction`,
`--package-manager <pnpm|npm|yarn|bun>` (`--pm`) and `--install` / `--no-install`. A video-only flag (`--mcp`,
`--creative-direction`, `--package-manager`, `--install`) already says
"video project", so the menu is not shown.

```bash
leclap init                                # asks
leclap init my-video --yes                 # light default: MCP wiring on, nothing installed, nothing asked
leclap init my-video --no-mcp --install    # bare CLI-render starter, installed
```

#### For agents and scripts

Nothing is asked with `--yes` / `-y`, without a terminal on stdin or stdout, or in CI (`CI` set). No agent is recognised by
name: an agent that runs `init` without a terminal, or with `--yes`, is never asked. The result is today's: a
video project, MCP wiring on, and **no install unless you pass `--install`**, so an agent never triggers an install
it did not ask for. The output says what it decided, one line per choice that was defaulted and the flag that changes
it, so a run can be repeated with the right flags:

```text
defaulted mode: video (use --evidence or --studio)
defaulted name: my-leclap-video (pass a folder name)
defaulted mcp: on (use --no-mcp)
defaulted creative direction: the starter default (use --creative-direction)
defaulted package manager: npm, the one that ran leclap (use --package-manager)
defaulted install: off (use --install)
```

An invalid name or a non-empty folder exits 1 before anything is written. The former Remotion starter is gone:
`--remotion` exits 1 with a pointer to HTML layers, and `--no-remotion` is ignored.

### `init --evidence` — add the evidence skill to a repository

`leclap init --evidence` writes the `leclap-evidence` agent skill into an existing repository, plus an example to
start from. On a terminal it asks, in this order, and skips every question a flag answers:

1. **Repository:** the git root or the current folder (asked only from a subfolder, and never with `[dir]`).
2. **Skills folder:** `.agents/skills` (default), any `.<tool>/skills` folder the repository already has (flagged as
   existing, whatever the tool), or another folder inside the repository.
3. **devDependencies:** add `@leclap/cli` to the repository's `package.json` (default yes; asked only when there is one).
4. **Example:** write the example files (default yes).
5. **Style:** `evidence` (default), `evidence-dark` or `evidence-house`. The commands in the skill name it.

| Flag                                                   | Answers                                         |
| ------------------------------------------------------ | ----------------------------------------------- |
| `[dir]`                                                | the repository (relative to the current folder) |
| `--skills-dir <path>`                                  | the skills folder, relative to the repository   |
| `--save-dev` / `--no-save-dev`                         | `@leclap/cli` in the project's devDependencies  |
| `--example` / `--no-example`                           | the example files                               |
| `--template <evidence\|evidence-dark\|evidence-house>` | the style                                       |

Nothing is asked with `--yes`, in CI (`CI` set) or when stdin or stdout is not a terminal: the defaults apply (the
current folder or `[dir]`, `.agents/skills`, `--save-dev` when there is a `package.json`, the example, `evidence`), so scripts and agents never hang. Ctrl+C
writes nothing and exits 130. A bad flag value, a skills folder outside the repository or one that is a file exits 1.

**The version lives in `package.json`.** With a `package.json`, `init --evidence` adds `@leclap/cli` to `devDependencies` at
the exact running version, no caret, and `playwright-core` too when the project has no Playwright (the version `leclap
capture` is tested with). It keeps the file's indentation, key order and trailing newline, keeps an existing
`@leclap/cli` entry as it is (listed as skipped) and never installs: the next steps print the install command of the
package manager the lockfile names (`pnpm-lock.yaml`, `yarn.lock`, `bun.lock`/`bun.lockb`, else `package-lock.json`; the one
that ran `leclap` when there is none). The skill then opens with an "Update LeClap" step (`pnpm add -D -E @leclap/cli@latest`
or the equivalent), runs everything as `npx @leclap/cli …` with no version, and the example's `$schema` points at
`node_modules/@leclap/cli/schemas/…`. A dependency bot (Renovate, Dependabot) bumps the version like any other.
Without a `package.json`, or with `--no-save-dev`, the skill keeps the zero-install commands pinned to the running version
(`npx -y @leclap/cli@<version> …`), tells the agent to read the latest with `npm view @leclap/cli version` first, and the
`$schema` URLs are unpkg ones. `--save-dev` without a `package.json` exits 1.

The example files sit at the repository root and are never overwritten (a file that exists is listed as skipped):
`leclap.config.json` (desktop and mobile viewports, the BEFORE and AFTER badges and chips, a `$schema` pointing at the
installed CLI, or pinned to this CLI version without `--save-dev`), `evidence/content.example.json` (the content skeleton; copy it to `pr/content.json` before capturing, so
no placeholder text lands in a pull request) and `evidence/flow.mjs` (a commented Playwright flow). None needs a font
or an image.

```bash
npx -y @leclap/cli init --evidence                                    # asks
npx -y @leclap/cli init --evidence --yes                              # defaults, no question
npx -y @leclap/cli init --evidence --skills-dir docs/skills --template evidence-dark --no-example
```

## Creative direction

Every starter includes `meta.creativeDirection`, an editable visual brief describing its initial
composition. Supply your own when scaffolding:

```bash
leclap init demo --no-mcp \
  --creative-direction "Bold editorial. Dark ink, white type, restrained motion and a readable final hold."
```

The brief is plain text (1–4000 characters), validated with the descriptor and preserved by the editor.
It guides a human or agent; the flag does not redesign the starter or change rendering automatically.
Translate it into explicit sections, filters or HTML layers, then validate and inspect the
render. For a stronger native headline beat, set `reveal.easing` to `"ease-out-back"`; it allows a small
travel overshoot while keeping opacity bounded.

See the [creative-direction workflow](../../docs/creative-direction.md).

## Relation to `@leclap/mcp`

The CLI and the MCP are two front-ends to the **same** engine:

- **`@leclap/cli` — the manual/human path.** Scaffold + render `template.json` on disk yourself.
- **[`@leclap/mcp`](../leclap-mcp) — the agent path.** An AI agent authors, validates, and renders the
  same descriptors over MCP, inside your own project. A `template.json` from `leclap init` is equally
  usable by the MCP's `compose_video`.

Animated intros are HTML layers in the descriptor itself, so no extra renderer or project is needed.

> The generated `.mcp.json` uses absolute env paths (this machine). Regenerate or edit them if you move
> the project.

## FFmpeg

The engine resolves FFmpeg in this order: system FFmpeg (fastest) → `ffmpeg-static` → `@ffmpeg/ffmpeg`
(WASM). Run `leclap diagnose` to see what your environment provides.

When a render fails, `render` prints the reason the engine gave (the filter FFmpeg rejected, the file it
could not probe, the section that failed) and exits with code 1. With `--json`, the same reason is the
`error` field. The default output also writes the full engine log to `build/render.log`.

`ffmpeg-static` ships `ffmpeg` but no `ffprobe`. Templates with transitions, music, whole-video overlays
(`global.animations`, `global.watermark`) or `project_video` clips need an ffprobe to read their media,
so on that path LeClap looks for one in two places:

- the optional `ffprobe-static` package (large: it bundles a binary for every platform);
- an `ffprobe` next to the `ffmpeg-static` binary, for example when `FFMPEG_BIN` points at an FFmpeg
  build that ships both.

With neither, the render stops before encoding anything and names the missing binary and how to install
it.

Installing FFmpeg (`brew install ffmpeg`, `sudo apt install ffmpeg`) provides both binaries, and
LeClap then uses it instead of `ffmpeg-static`. For templates that draw text, that FFmpeg needs the
`drawtext` filter.

## Standalone binaries

`pnpm build:exe` produces self-contained executables (Windows / macOS / Linux) under `dist/bin` via
[`@yao-pkg/pkg`](https://github.com/yao-pkg/pkg).
