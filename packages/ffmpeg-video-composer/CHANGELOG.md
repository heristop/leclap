# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.9.0] - 2026-12-24

### Added

- Spoken hesitations ("euh", "um", "äh") can be found in a transcript, in 20 languages (en, fr, es, de, it, pt, nl, pl, sv, da, nb, ca, ro, cs, tr, ru, uk, ja, zh, hi; `FILLER_LANGUAGES`): `findFillers`, `isFiller`, `fillerPrompt` and `FILLER_LEXICON`, exported by every entry. Stretched spellings match ("Euuuh…", "emm"); discourse markers ("du coup", "like") are never fillers unless listed; a word under the confidence floor (0.4) is listed apart. Sounds that are also real words ("ah", "er", "oh") are found only where the sentence makes them a hesitation ("from, ah, from"), never in a reply or a question. Another language finds nothing. `transcribeMediaFile` takes `hesitations: "<language>"` to prompt whisper.cpp to write them down (`--prompt … --carry-initial-prompt`); the FFmpeg `whisper` filter takes no prompt.
- Japanese, Mandarin Chinese and Hindi hesitations are read in every spelling a transcript gives them (half-width and katakana kana, long marks, Devanagari signs, Latin letters). Japanese and Chinese are read by clause, and their captions drop a hesitation written inside a phrase. The characters that whisper.cpp before 1.9 splits between two tokens are put back together. Tried on synthetic voices only.
- `trimSilence.fillers` cuts the spoken hesitations out of a recorded take (Node, opt-in, never implied by `trimSilence: true`). Whisper's filler words are only hints: each cut is recomputed on the audio, as the separate voiced sound next to the hint (within 350 ms, 80 ms to 1.2 s), from where it starts to where it stops being heard, with the short pulse a voice may open or close on (up to 40 ms, next to a pause; the released "t" of the word before stays); a breath, a hiss or a pause is never taken for one, each neighbouring word keeps the voice of a word, and a hint with no plausible sound is left alone. Every join is a 10 ms equal-power crossfade that keeps the room tone, and a hesitation that cannot be told apart from the word next to it is left in. `leclap transcribe` pins the cuts in `meta.resolved.fillers` (`--force` redoes them), a render from the pin runs no Whisper, a pin of another clip or other options is dropped as `fillers_stale`. The spoken language is detected unless `language` names it (`detectSpokenLanguage`), and no hesitation is cut when it is unsure or unknown (`fillers_language_unsure`, `fillers_language_unsupported`). With `fillers`, a silence cut never takes a transcribed word, however quiet the voice. Without whisper.cpp or its model a render cuts the silences, keeps the hesitations and says so (`fillers_unavailable`). New codes `trim_fillers_language`, `fillers_unavailable`, `fillers_coarse`, `fillers_too_long`; `{ edges: false, fillers }` is no longer `trim_silence_noop`. Measured on 10 annotated podcast and interview clips, on the sound that is really gone: `small`, the default here (captions keep `base`), removes 66% of the hesitations, `base` 53%, and 93% of the cuts are one; misses are left in the take.
- `trimSilence.crossfade: true` joins the pieces of a take with a 10 ms audio crossfade when only silences are cut (default `false`: hard joins, as before).
- `trimSilence.dissolve: true` blends the picture over 0.1 s at the joins that would jump inside one shot (default `false`). Small steps and changes of camera stay hard cuts, and the length does not change.
- `findWhisperGap` and `whisperNeeds` (Node) say, before any slow work, what a Whisper pass or a template lacks on this machine: the program, then the model.
- `planTakeTrim(file, trimSilence)` (Node) returns what `trimSilence` cuts from one clip without rendering it: the silences, the hesitations, the windows kept and the seconds removed. `clipSilenceThreshold(file)` reads a silence threshold from the levels of the clip. `pinFillers` is exported with them, and `getInfos` reports the clip's `frameRate`.
- The `walkthrough` layout takes `geometry.radius` (0 to 64 px, default 0): the finished screen, with its dim, focus marks, zoom and cursor, is cut to rounded corners, with no letterbox round it. The evidence block sets it with `layout.screenRadius`; `layout.paneRadius` stays the comparison's.
- The `comparison` layout takes `geometry.arrange: "stack"` (the after under the before), `panes[].crop` (a region of the capture, grown to the shape of its pane and never stretched) and `still` (one frame of each capture for the whole `duration`): two close-ups one above the other. Refused combinations: `comparison_still_alone`, `comparison_crop_alone`, `comparison_stack_wipe`.
- Evidence content for wide and dense screens: `viewports[].reveal: "sequence"` plays the before then the after, each over the full width, and `sides[].closeUp` on both sides adds a section with the two regions one above the other. `evidence_close_up_sides` refuses a close-up on one side, `evidence_sequence_keys_unused` names what a sequence ignores.
- An image behind an evidence video: `evidence.theme.backdrop` in `leclap.config.json` (default null: `theme.surface`), shared by every section, covering the frame without stretching. `evidence_backdrop_transition` names a transition that would move or flash it; `evidenceBackdrop` and `backdropContrast` read it and measure the text against its pixels.

### Changed

- `keep` and `trimSilence` read picture and sound on the clock of the file. When one stream starts after the other, the take keeps that delay (the picture holds its first frame until it starts) and its last frames; the picture used to come early by the delay.
- `decodeMonoPcm` and the passes that analyse a recording read FFmpeg's output as it comes: a transcript works on up to 6 hours of sound, where it stopped at 256 MB of samples. Each pass stops with an error past its limit, when FFmpeg writes nothing for a minute, or after 30 minutes (2 hours for the picture).
- `keep`, `trimSilence` and `leclap transcribe --autotrim` refuse a clip whose timestamps jump too far, before anything is decoded or rendered: a few kilobytes could ask FFmpeg for gigabytes of silence, or for hours of one repeated frame. The sound may jump by 256 MB of silence (11 minutes at 48 kHz stereo), the picture stand still for an hour. A clip longer than 6 hours is refused too, also by `keep`, which used to take it, since many short jumps are as long to fill as a few long ones. The silence detection has the limits of the other passes, and a take cut with hard joins is read once, not once per window kept.
- `videoUrl` with a template variable is resolved for `trimSilence`, which used to render such a clip uncut with a warning.
- Pinned captions never show a hesitation: `subtitles.transcribe` drops the filler words of the transcript's language before mapping and pinning them, and the pin's confidence is the mean of the words kept. A language without a hesitation list pins every word, as before.

### Fixed

- A `walkthrough` layout whose pane has an odd side renders instead of failing. FFmpeg's `pad` rounds an odd side down for 4:2:0 video, so a 1024x768 capture in a 725 px pane was fitted to 725 and padded to 724 ("Padded dimensions cannot be smaller than input dimensions"), after `validate` had passed. The pane is brought to even sides, as a comparison's already is.

## [3.8.1] - 2026-12-21

### Fixed

- The `walkthrough` layout keeps its composition at `global.resolution: "1080p"` and `"4k"`. Its `geometry` (`padding`, `top`, `bottom`, `pane`) stayed in 720p pixels while the texts around it grew, so the pane was too tall and an evidence walkthrough drew its step captions over the page. The geometry now grows with the other authored pixels, and takes the same centring when a template renders in another format; so do the focus marks (`thickness`, `padding`, `radius`, `feather`, `ring.width`, and their defaults). A 720p render is unchanged. A template that wrote 1080p pixels in `geometry` to work around this goes back to its 720p values.

### Changed

- `@ffmpeg/ffmpeg`, `@ffmpeg/util` and `expo-file-system` move from `optionalDependencies` to optional `peerDependencies`, with the same ranges. npm and pnpm install optional dependencies by default, so a Node project that added the engine, or `@leclap/cli` through it, received the Expo and React Native tree (+3.5k to +4.2k lockfile lines). Only the browser entry uses `@ffmpeg/*` and only the React Native entry uses `expo-file-system`: a browser host now adds `@ffmpeg/ffmpeg` and `@ffmpeg/util`, a React Native host adds `expo-file-system`. `ffmpeg-static` stays an optional dependency, the Node fallback.

## [3.8.0] - 2026-12-18

### Added

- `labels.renderer: "html" | "drawtext"` in the evidence block picks what draws the BEFORE and AFTER pill and its chip of the default `labels.position: pane` (and of a wipe). `html`, the default, is the HTML layer below, byte for byte. `drawtext` hands the label and chip back to the `comparison` layout, as 3.7.0 drew them: a square block in the label font, a long chip refused as `label_overflow`. The row, column and caption labels are HTML either way. With `drawtext`, `labels.badgeStyle: tint`, `labels.badgeRadius`, the badge keys below and `theme.fallbackFont` set in the config do not reach the pane pill, and the advisory `evidence_label_renderer_ignored` says so where a viewport draws that pill.
- Eight keys beside `labels.badgeStyle` in the evidence block each change one value of the chosen style, on the pane pill, the row and column badges and the intro card legend: `labels.badgeFill` (opacity of the accent behind the label, 0 to 1), `labels.badgeBorder` (hairline width in px, 0 to 3), `labels.badgeBorderOpacity` (0 to 1), `labels.badgeDot` (the accent dot), `labels.badgeText` (the label colour, a `$color.<name>` token or `#rrggbb`), `labels.badgePadding` (horizontal px, 0 to 32), `labels.badgeCase` (`upper` or `none`) and `labels.badgeTracking` (letter spacing in em, 0 to 0.3). The fill and the hairline stay accent layers at an opacity, never an `@alpha` colour, which the HTML pill draws as black.
- The evidence video is open: `sections` in the content of the `evidence`, `evidence-dark` and `evidence-house` templates adds entries where the author chooses, each at an anchor (`at`: `"intro"`, right after the intro card; a viewport name, right after it; `"end"`, before the outro and after the synthesis, the default), in list order. An entry is a house `card` (`{ title, points?, body?, duration? }`, drawn with the synthesis partial in its frame and width, with the synthesis copy limits) or any template `section`, inserted as written with the shell transition. An anchor that names no viewport fails `evidence_section_anchor_unknown`; an entry that is both or neither fails `evidence_section_entry`. The `synthesis` stays optional and renders as before; without `sections` the shells expand byte for byte as before.
- A `section` field type and the `{ "$section": "<path>" }` slot: a template lets its content give one section where it opens the slot, from a declared field or a repeat item (`entry.section`). The value is checked like content: a plain section judged by the section schema, refused when it is a partial, holds nested `sections`, a `repeat`, a gate, a placeholder or a remote url. A slot that names neither a repeat scope nor a declared field fails `section_slot_unknown`.
- The `evidence-synthesis` partial takes a `body` paragraph under its points, a `seconds` duration and a `sectionName`.
- Eight cursor skins: `arrow-round` (a tailless dart), `touch` (a translucent fingertip with a bright rim, for a phone or a till), and the page cursors `grab`, `grabbing`, `crosshair`, `not-allowed`, `resize-x` and `resize-y`. They work wherever `cursor.skin` does, and take its colours, size and shadow.
- `cursor.follow: "page"` draws those page cursors: a track event's `kind` takes their names, and the capture recorder writes them from the CSS cursor under the pointer (`grab`, `grabbing`, `crosshair` and `cell`, `not-allowed` and `no-drop`, the `ew`/`col` and `ns`/`row` resizes), which were recorded as an arrow.
- `recordCursor` takes `drag(from, to, { steps, hold })`: it presses at `from`, glides to `to` with the button held and releases, so the track shows the page's `grabbing` hand.

### Changed

- The BEFORE and AFTER pill and its chip above each evidence pane (the default `labels.position: pane`) are an HTML layer, like the row, column and caption badges: they take `labels.badgeStyle` (`solid` or `tint`), `labels.badgeRadius`, the label font with `theme.fallbackFont`, and the pill fits its text instead of a width estimated from an average glyph. They sit where the drawtext pill sat, 16 px above the pane, the chip on the label's baseline (centred on a `tint` pill, whose label is smaller), mirrored on the side a wipe enters from. A chip too long for its line is refused as `html_text_overflow` instead of `label_overflow`. The `comparison` layout keeps its drawtext labels for other templates, unchanged.
- The `evidence`, `evidence-dark` and `evidence-house` templates draw the BEFORE and AFTER pills (the pane pill, the row and column badges, the intro legend) as the `tint` pill by default: the accent at 8 % behind the label, a 1 px accent hairline at 22 %, an accent dot, the label in the accent colour. `labels.badgeStyle: "solid"` keeps the square accent block of 3.7.0.
- The synthesis card of the evidence templates no longer pushes in, and it shares one card frame (left edge and width) with the intro and outro cards: in the 1280×720 render it spanned x 141 to 1138 at the end of its push-in against the outro's 160 to 1119, so the fade between them read as a zoom. The `evidence-cards` and `evidence-synthesis` partials take that frame as `cardLeft` and `cardWidth` (with `cardTop`), in place of `cardPosition`.
- The cursor skins are redrawn: the arrows have rounded corners on the body, not only on the rim, the pointing hand shows its fingers, the I-beam has curved serifs, and every skin stands on a two-layer shadow, tight at its foot and wide below, instead of one short hard one. A video that draws a cursor looks different; nothing to change in a template.
- `evidence-house` draws `touch` instead of `dot` on a portrait viewport.
- A cursor sprite's file name carries the revision of its drawing, so a build folder kept from an older engine is never read back as the new skin.

## [3.7.0] - 2026-12-17

### Added

- The walkthrough zoom camera can follow the pointer, `focus.follow: "cursor"` (`motion.zoom.follow` in the evidence block), instead of only the regions the content names ([#297](https://github.com/heristop/leclap/pull/297)). It reads the track the pane already draws, recorded or synthesized from the steps: it pushes in on a dwell or a click, holds inside a dead zone, pans when the travel fits the window and otherwise pulls out and back in, and pulls back after an idle spell. `deadZone`, `idle`, `minDwell`, `easing` (`ease` or `spring`, a damped spring under 3 % overshoot) and `damping` tune it.
- The comparison camera follows the pointer too ([#298](https://github.com/heristop/leclap/pull/298), closes [#295](https://github.com/heristop/leclap/issues/295)): `follow: "cursor"` gives each pane its own track, `before` or `after` makes both panes follow one; the panes hold still on the whole capture through the hold. `region` stays the default and renders as before.
- `evidence.cursor.portraitSkin`: the pointer drawn on `"orientation": "portrait"` viewports ([#294](https://github.com/heristop/leclap/pull/294)). `evidence-house` sets it to `dot`, a touch dot, since a phone has no mouse arrow; where it applies, `follow: "page"` no longer swaps in the hand or the I-beam. A viewport's own `cursor.skin` or `cursor.follow` still wins.
- `labels.badgeStyle: "tint"`, a quiet pill for the BEFORE and AFTER badges and the intro legend: accent fill at 8 %, a 1 px accent hairline, an accent dot ([#296](https://github.com/heristop/leclap/pull/296)). `labels.badgeRadius` overrides either style's corners; `solid` stays the default.
- `cursor.hold: "keep" | "fade"` on a compared pane: the pointer can fade out over the hold and back in after it ([#296](https://github.com/heristop/leclap/pull/296)).
- The walkthrough spotlight has five looks, `focus.look`: `classic` (the spotlight as it was, and the engine default, so a template that names no look renders byte for byte as before), `soft`, `rounded`, `ring` and `lift`. Each preset gives every value; `dim`, `color`, `desaturate`, `radius`, `feather`, `glide`, `settle`, `ring.{width,color,glow,delay}` and `lift.{scale,shadow}` adjust one value within validated bounds. The looks past classic drain and darken the rest of the pane in one `lutyuv` laid through a mask whose hole is a pre-rendered rounded, feathered sprite that glides between regions; the region settles with a light spring bounce (`settle`, 1.015 at 0.4), the ring follows the glides and the lift rises over a shadow. On-device filters only, and a step's branches are trimmed to its window: the house walkthrough renders as fast as with classic. A build missing one of those filters draws classic (`walkthrough_look_unavailable`); look keys under classic warn `walkthrough_look_ignored`. ([#299](https://github.com/heristop/leclap/pull/299))
- The evidence block takes the same keys under `motion.spotlight` (`look`, `desaturate`, `radius`, `feather`, `settle`, `glide`, `ring.*`, `lift.*`), and the `evidence`, `evidence-dark` and `evidence-house` shells draw the walkthrough spotlight in `rounded`: no more washed-out grey halo around the region ([#299](https://github.com/heristop/leclap/pull/299)).

### Changed

- An evidence walkthrough viewport takes up to twelve timed steps, up from four ([#289](https://github.com/heristop/leclap/issues/289)). The `walkthrough` layout's focus `steps`, the `evidence-walkthrough` partial (a caption, a focus and a cue per step), the three evidence templates and their content schema all move together; from ten steps the counter column widens so `10/12` stays legible. Only the active step's caption is on screen, so four remains the recommendation for a short clip. One to four steps lay out exactly as before. At the default focus ramp a twelve-step walkthrough stays under about 1,000 filter instances; the extreme (twelve regions, a 2 s ramp, 60 fps) reaches about 3,000.
- The evidence closing card is still: the `card` style and the synthesis card no longer push the camera in on the outro, so the logo no longer zooms with it; the intro keeps its push ([#294](https://github.com/heristop/leclap/pull/294)).
- The house clap is quieter: `audio.clap.volume` 0.5 to 0.2, about 8 dB ([#294](https://github.com/heristop/leclap/pull/294)).

### Fixed

- A compared pane froze a half-drawn click ripple or a pressed pointer over the highlight for the whole hold; the frame a hold freezes on now shows neither ([#296](https://github.com/heristop/leclap/pull/296)).

## [3.6.1] - 2026-12-09

### Fixed

- The pacing lint counts an HTML layer's per-element `motion.<element>.<property>` tracks as motion. A layer animated only through them, like the title card of the `leclap init` starter, no longer gets a false `dead_air` warning ("nothing moves for 3s") on its first render.

## [3.6.0] - 2026-12-09

### Fixed

- `applyRecordedSides` throws a message ("the content file has no viewports[]: start from the skeleton in the evidence skill", or `viewport "phone" is not in the content file's viewports[]`) when the comparison copy has no `viewports` or lacks a recorded viewport, instead of a raw `TypeError` on `findIndex`; a content file that is not an object (`null`) is refused the same way.

### Added

- `posterDescriptor(template, { fields?, project?, format? })` on the Node entry, and `posterDescriptorBrowser` on the browser entry (loaded on first use): the template as the render drew it (expanded with its fields, then resolved for the format), which the poster reads its moment from. `leclap render --poster`, the MCP `compose_video` poster and the web export now build it here, so the three surfaces cannot land on different moments.

## [3.5.0] - 2026-12-08

### Added

- The capture API on the Node entry: `recordEvidence` records one side of an evidence comparison in a local Chromium (a flow function, or data steps through `flowFromSteps`), `applyRecordedSides` writes each side's `capture` path (relative to the content file, unless already set), its rects and its pointer track into the comparison copy, and `launchCaptureBrowser`, `recordCursor`, `captureRect` and the other cursor and rect helpers are exported with `CaptureError` and its codes (`capture_playwright_missing`, `capture_browser_missing`, `capture_host_refused`, `capture_name_invalid`, `capture_timeout`, `capture_aborted`). `playwright-core` is an optional peer dependency, resolved from the project first; the browser and React Native entries never load it.
- `renderPosterBrowser(outputPath, descriptor, options)` in the browser entry: the WebP poster of the video `compile` wrote, with the same moment (`at`, else `global.poster.at`, else the middle of the first comparison hold) and the same FFmpeg arguments (quality 88, BT.601) as `leclap render --poster`. It runs on the adapters the compile registered, clamps a time past the end to the last frame with the Node warning, and fails with a `PosterError` (`poster_webp_unavailable` when the served `@ffmpeg/core` has no libwebp, `poster_failed` on an empty frame). A footer needs `options.loadHtmlWasm`; without it, or when a font cannot be read, the poster is written without the footer and says so in `warnings`. The poster code loads on first use, so the entry's eager size is unchanged. `PosterError` is not a static export of the browser entry (that would enlarge its eager graph): match on `error.name === 'PosterError'` and `error.code` (the `PosterErrorCode` type is exported), and pass `sizeBytes` so the video is not read back just to measure it.

## [3.4.1] - 2026-12-07

### Fixed

- `leclap render --poster` no longer fails after a good render with "a bundled font of the poster footer could not be read" when the engine is installed from npm (which ships no fonts) and the font download fails, as it does behind a TLS-intercepting proxy. The Node font loader now reads a face an earlier render cached (`~/.cache/leclap/fonts`, or `FVC_FONT_CACHE_DIR`) before it downloads, so the faces the render just staged serve the footer; if a face still cannot be read, the poster is written without its footer and says so in its warnings instead of failing.

## [3.4.0] - 2026-12-07

### Added

- `trimSilence: true` on a video section cuts its silent edges and internal pauses with the default thresholds and margins (the same as `{ gaps: {} }`); the object form still takes custom ones. Switching between `true` and an equivalent object keeps pinned captions, saved fingerprints with explicit defaults included, and standalone transcription drops the words inside a cut and shifts later words onto the edited timeline.
- A `project_video` section's `walkthrough` layout may name the section itself as its `source` (`"source": "before"`): it draws the section's own recording, so a template can bind its captures with `--video before=… --video after=…` and still draw a recorded cursor over each.
- `cursor.click.sound` on a walkthrough cursor and a comparison pane cursor (`true` or `{ volume }`, off by default), and `evidence.cursor.click.sound` with a viewport's `cursor.click.sound: on | off`: a soft click, a short sample the engine synthesizes (no file, no asset), at each planned press of the cursor (a recorded track, a synthesized cursor, a slowed pane), about -24 dBFS by default, at most 24 a section and 96 a render, mixed with the sound effects on the joined timeline; in a wipe each pane clicks only while it shows, and presses past the caps are dropped with `[cursor_clicks_capped]`; the output QC counts planned clicks as expected audio. `evidence.music: { src, volume }` (content `music`) lays a quiet music bed under the whole evidence video through `global.music` (`volume` 0.12 by default; the logo beat keeps the music slot). A render without the keys is unchanged.
- `cursor.synthesize` on a walkthrough layout (and `evidence.cursor.synthesize`, a viewport's `cursor.synthesize: on | off`): a capture with no pointer track gets a cursor made from the `focus` steps, which glides to each region, clicks it and rests, through the same cursor drawing as a recorded track; `cursor.track` becomes optional with it, and a recorded track always wins. Content without the key renders as before.
- `html_text_overflow`, an error of the copy fit (`nodeLabelFit`, which `leclap validate`, `leclap render` and the MCP `validate_template` and `compose_video` run): each paragraph or span of an HTML layer is laid out in its box with the faces the render draws it with, then on its own at the width it was given; copy that needs more than its room (its box, within the layer and every element with a set height) by more than half its leading would be cut at a box edge or run over its neighbours, and is refused at the content field it came from, with the lines it wraps onto and the lines the box holds ("the copy wraps onto 2 lines in the summary layer of evidence_intro, its 864×40 px box holds 1: it is cut at the box edge"). A layer whose face cannot be loaded is not judged.
- A packaged `release-notes` template (`leclap render release-notes --content changes.json`, listed by `leclap samples list`): a title card, one card per change picked by `$when: "item.kind=added|fixed|breaking"`, and an outro, filled from `product`, `version`, an optional `codename` and a `changes` list. It takes no clip and is not a showcase sample.
- `options.redact` on a video section and `redact` on a comparison pane: up to 8 `{ x, y, w, h }` regions, in capture pixels, pixelated (`split`, `crop`, `scale` and `overlay` only) before the fit, the zoom and the hold, so no frame shows the source pixels. Rects round outward to even pixels and clamp to the capture; the block is `evidence.redact.block` (default 16, 4 to 64). A redaction that cannot be applied is an error, never skipped: `redact_unavailable` (no probed capture size, a non-media pane, a section with cutaways or a map that reads the clip twice) and `redact_outside_capture` (a rect fully outside the capture). The `evidence` templates take `viewports[].sides[].redact` on comparisons and walkthroughs, and a walkthrough with `spotlight` warns (`evidence_walkthrough_keys_unused`). Content without `redact` renders as before.
- `$when` on template sections: any section, including a `partial` ref, is kept only when every test holds (`name`, `!name` or `name=value`, a list of up to 8). A top-level gate reads the declared fields and one that names nothing known is `section_when_unknown`, with a suggestion; inside a repeated copy it reads the current item, so a pruned branch never meets a placeholder of an item that lacks it. Lenient validation keeps both branches.
- `$when` on the elements of a section: an entry of `graphics`, `inputs` or `filters`, and of `global.animations`, takes the section's gate, read against the same repeat scopes and declared fields in the same pass. One that holds loses its `$when`, one that fails leaves its list; findings name the element (`sections[2].graphics[1].$when`), and an unknown name outside a partial is `section_when_unknown` with a suggestion. A time reference to an element only a dropped one carried is `when_reference_dropped`, at the referencing key, instead of an `unknown_time_ref` at the pruned index; so is an assertion target, a map `@name` in `maps[].inputs` or a track matte naming a dropped input (instead of `mask_layer_unknown` or an FFmpeg error). In a section whose inputs are gated, a map naming an input by its raw index (`2:v`, a `[2:v]` pad) is `when_input_raw_ref`, kept or not, since a dropped input shifts the indexes after it; an assertion target by position in a list with a gated entry is `when_index_ref`. A `formats` byId patch of an element dropped on this render is skipped, and a `$when` inside `formats` is refused (`when_in_format`). A finding in a repeat copy names its item. The descriptor schema accepts `$when` on these elements.
- The `evidence` templates draw a walkthrough: a viewport with `mode: "walkthrough"`, one capture and up to four timed `steps` is explained by captions (28 px, counter `1/3`) that fade in, with no hold. A compare with one side is refused (`evidence_mode_sides`), as are a step at or past the end of the clip (`evidence_step_after_clip`), a step within 0.3 s of it (`evidence_step_near_end`), steps out of order or less than 0.6 s apart (`evidence_steps_order`), and a compare side without a `pane.title` (`evidence_pane_title`); `steps` on a compare and `freeze`, `slowmo` or `zoom` on a walkthrough are warnings. `at` and `clipSeconds` may be `m:ss`. Evidence findings about a viewport read `viewports[i]…`, not `evidence.viewports[i]…`. Content without `mode` renders as before.
- A `synthesis` card (`{ title?, points }`, one to three points) before the outro of the `evidence` templates. The intro card drops its BEFORE and AFTER legend when no viewport compares.
- The `walkthrough` section layout: one capture shown whole in a pane of the section frame, as the evidence walkthrough shows it. It is redacted first (`redact`, `redactBlock`), trimmed (`trim.from`), contain-fitted with a letterbox (`geometry.padding`, `top`, `bottom`, `pane`, `letterbox`, in frame pixels) and laid on the section background; it plays for the section `options.duration`. A `--video` binding is probed for its size, as a comparison pane is; `size` declares it for a host that cannot probe. A source that names a colour, the section itself or a section with no media file is refused at validation (`walkthrough_source_not_capture`), as is geometry that leaves the pane 2 px or less either way (`walkthrough_pane_collapsed`).
- `focus` on a `walkthrough` layout, style `highlight` or `spotlight`: up to four steps `{ at, rect? }` frame a capture region with a soft-cornered drawbox ring (`highlight`) or dim the pane around it with drawbox veils whose edge two lighter bands feather (`spotlight`, `dim` default 0.5, `color` default black); the mark settles onto its region grown by 12% of its shorter side on every side as it fades in over `ramp` (default 0.3 s, `ease-out-cubic`), holds until the next step and glides to its region (`ease-in-out-cubic`); a step without `rect` releases it in two thirds of the ramp, front-loaded (the dim lifts), and brings it back, showing the whole capture; the last mark releases before the section ends. `color`, `thickness` and `dim` style it. Without a known capture size or without drawbox the pane renders plain with a `[walkthrough_focus_unavailable]` warning; a probed capture a step rect leaves stops the render (`walkthrough_rect_outside_source`).
- The `evidence` templates point at each walkthrough step: `viewports[].steps[].focus` (`{ x, y, w, h }` in capture pixels) renders the walkthrough through the `walkthrough` layout, by default with a spotlight (`motion.spotlight.dim`, `motion.spotlight.color`) that dims the rest of the capture around the region; `motion.focus` (`spotlight`, the default, or `highlight`, a box in `highlight.afterColor` and `highlight.thickness`) picks the style. A walkthrough with no focus renders exactly as before. A focus on a compare step is the `evidence_focus_unused` warning.
- `focus.style: "zoom"` on a `walkthrough` layout: a camera (one `zoompan` on the 2x supersampled capture, after the redaction, so it magnifies the mosaic and never the source) eases onto each step's region over `ramp` (default 0.4 s), holds, travels to the next region and pulls back to the whole capture at a step without `rect`. The zoom runs in log space with the region's shared point held still on screen, and between two regions apart the camera pulls out, travels and pushes back in (van Wijk and Nuij), all lowered to piecewise cubics at compile time. `scale` (1 to 4) and `padding` (0 to 400 pane px) size it as on a comparison zoom. Without zoompan or a known capture size the pane stays unzoomed with a `[walkthrough_focus_unavailable]` warning. The `evidence` templates take it as `motion.focus: "zoom"`, timed and sized by `motion.zoom.ramp` and `motion.zoom.scale`; a step that comes within the ramp of the previous one or of the end of the clip is refused (`evidence_focus_ramp`, as is a `motion.zoom.ramp` of 0 or above 2 that a walkthrough zoom would receive).
- A `$when` inside a partial reads a key that a list item leaves out as absent, as it reads an index past the end of a list (`steps.1.focus` on a step with no focus); a key missing from a plain object (`cornerMark.url` on `cornerMark: {}`) is still `partial_when_unknown`.
- `cursor` on a `walkthrough` layout: a styled pointer drawn from a recorded track (`{ version: 1, size, events: [{ t, x, y, type: move|down|up }] }` in capture pixels, inline or loaded by the host through `ProjectConfig.cursorTracks`; the engine never opens a path), on the pane picture above the capture and under the `focus`. The path is resampled at the frame rate, smoothed by a critically damped spring (`smoothing`) and eased into each press; a press scales the sprite about its hotspot (`click.pressScale`), the path follows the recording while the button is held (a drag), and a fine ring grows and fades from each release (`click.effect: ripple`, `click.color`, lavender by default); at most 24 presses per section are pressed and rippled (`[cursor_presses_capped]`); the cursor fades in before its first move and out when idle (`idle`). Built-in sprites are generated at render time (`skin`: `arrow`, `arrow-light` and `arrow-bold` for dark interfaces, `arrow-sketch` in pen strokes, `hand`, `dot`, `ibeam`; `size`, `color` and `outline` default to the skin's own, `shadow`); `offset` shifts the track. An event may carry the page cursor `kind` (`arrow`, `hand`, `ibeam`) and `follow: page` switches the sprite with it, cut on the frame of the event (at most 48 switches, `[cursor_kind_switches_capped]`). `loop` (`true` or `{ duration }`, 0.6 s by default) glides the cursor back to its first position over the end of the clip, eased like the spring, so it loops (`[cursor_loop_skipped]` on a clip shorter than twice the glide). `visible: false` draws nothing and warns nothing. `idle: false` keeps the cursor on once it appeared. Lowered with `overlay`, `scale`, `loop`, `fade` and `colorchannelmixer` only. A track at another size than the capture stops the render (`cursor_track_size_mismatch`); a missing track or capture size draws the plain pane (`[cursor_unavailable]`). A layout without `cursor` renders byte-identically. The `evidence` templates draw it on a walkthrough side that names its track (`viewports[].sides[].cursor`), styled by `evidence.cursor` (offset `-0.04` s by default, the measured lag of the capture recipe; ripple `#7C83FD`; `follow`, `loop` and `visible` too) and, per viewport, by `viewports[].cursor` (`skin`, `size`, `color`, `outline`, `follow`, `loop` in seconds; `skin: none` hides it). `parseCursorTrack` and `CURSOR_MAX_EVENTS` are exported for hosts that load tracks.
- The cursor rides the walkthrough `zoom` focus: it is drawn on the 2x supersampled capture after the redaction and before the camera, so the zoompan carries it and it grows with the zoom, drawn at the supersampled size so it stays sharp (the `[cursor_unavailable]` for zoom is gone). It moves by quarter pixels instead of whole ones: the sprite is generated four times larger (`cursor:` URLs take `g=4`), cropped per frame by whole cells and scaled back down (`crop` and `scale` on the sprite only), so a slow glide no longer steps. `motionBlur` (`true` or `{ threshold }`, output px per frame, 12 by default) trails three fading ghosts behind a fast move, for at most 24 fast moves a section (`[cursor_blur_capped]`). `cursor` on a `comparison` pane (`panes[i].cursor`, the same keys): drawn on the trimmed capture after the slow motion (resampled once, after it; the cursor is planned on the capture's clock, offset, idle fades and presses included, then slowed with it) and before the fit, the hold, the zoom and an overview's split, which all carry it (a hold freezes it without its blur trail; a slowed overview draws it on each pass); in a wipe each side keeps its own. The `evidence` templates draw it on each compare side that names a track (`viewports[].sides[].cursor`; the `evidence_cursor_unused` warning is gone), with the same `evidence.cursor` and `viewports[].cursor` look, and take `evidence.cursor.motionBlur`. A layout without `cursor` renders byte-identically; a walkthrough cursor's own filters change (the crop and the grid sprite).
- The `evidence` templates let `viewports[].cursor` switch every house cursor option both ways: `visible`, `shadow` and `idle` take `on` or `off` (`visible: on` draws a viewport's cursor even when `evidence.cursor.visible` is `false`; `idle: on` uses the house timing, or 1.5 s and a 0.25 s fade when the house says `false`), `smoothing` and `click.effect` replace the house value, and `loop: 0` switches a house `loop` off. A viewport that names none of them expands as before.
- A cursor `skin` may be the project's own image, `{ image, hotspot }`: a PNG or still WebP the host loaded through `ProjectConfig.cursorImages` (its path, which must also be trusted, its pixel size, at most 512 px a side, and its type, `png` or `webp`), by the `image` string; the engine never opens the path. The image is fitted with its longer side at the cursor height and drawn on the same 4x grid as the built-in sprites (quarter-pixel placement, the press about the hotspot), with the built-in shadow made from its alpha; it is made into the sprite once (`format`, `scale`, `pad`, `split`, `colorchannelmixer`, `gblur`, `overlay`, `loop`) and read by its type alone (`-max_pixels 262144 -f image2 -pattern_type none -c:v png|webp`: no file-name pattern, the decoder pinned, no frame past 512 x 512 whatever the header claims). With `follow: page` the hand and the I-beam stay built-in. An image the host did not load, one too large or without a known type, or a build without `pad`, `split`, `colorchannelmixer` or `gblur`, draws the arrow (`[cursor_skin_unavailable]`); a hotspot past the image is clamped (`[cursor_skin_hotspot_outside]`); an SVG is refused by the schema. `evidence.cursor.skin` takes it too. A cursor with a built-in skin renders byte-identically.
- A `number` or `time` field takes `off`: one value accepted outside `min`..`max`, meaning off; a refusal names it (`0.05 is below the minimum 0.1 (or 0, off)`). The `evidence` templates' viewport cursor `loop` is `0` (off) or 0.1 to 5, refused at `viewports[].cursor.loop` rather than at an expanded layout.
- `reveal: "wipe"` on a `comparison` layout: one pane where a divider sweeps across the hold and uncovers the after over the before, with both labels above it and the after label mirrored to the right edge (the left edge when the after enters from the left). The sweep crosses the fitted capture, never the letterbox around it. `wipe` sets its look: `from` (`right` by default, `left`, `top`, `bottom`), `duration` (0.8 s, at most half the hold), `ease` (`in-out` cubic, `out`, `linear`), `divider` (white at 0.9, 2 px at 720p and 3 px at 1080p, edged with a thin dark keyline, or `false`), `shadow` (a soft shadow cast on the before, on by default) and `handle` (a knob with two chevrons a third of the way across, shown only while the edge is clear of the capture's ends, off by default); the divider, shadow and handle fade in over 3 frames and out over 4. A `wipe` without `reveal: "wipe"` is `comparison_wipe_unused`, and a build without `fade` (or a segment with no extra input) draws a plain divider with a `[comparison_wipe_degraded]` note. Both captures must be the same size: probed sizes that differ were already refused by `comparison_source_mismatch`, which enforces it, and panes that declare different sizes get `comparison_wipe_sizes`. Per-pane `focus.rects`, `spotlight.rects` and `outline.rects` are refused with `comparison_wipe_rects`. Template validation reports both new codes before a render. The `evidence` templates take it as `viewports[].reveal` (`side-by-side` or `wipe`), its look from `motion.wipe` (`from`, `duration`, `ease`, `handle` on, `color`) and its direction per viewport from `viewports[].wipeFrom` (`evidence_wipe_unused` without a wipe), label a wipe with the pane pills whatever `labels.position` says, and show the after highlight and callout once the sweep has uncovered it (a wipe section gets the cue `wipe-end`); a highlight on each side that the zoom, the spotlight or `highlight.follow` would turn into per-pane rects is `evidence_wipe_highlight`, and a walkthrough that sets it or `wipeFrom` gets `evidence_walkthrough_keys_unused`.
- `reveal: "wipe"` on a `comparison` layout: one pane where a divider sweeps right to left across the hold (0.8 s at most) and uncovers the after over the before, with both labels above it and the after label mirrored to the right edge. Both captures must be the same size: probed sizes that differ were already refused by `comparison_source_mismatch`, which enforces it, and panes that declare different sizes get `comparison_wipe_sizes`. Per-pane `focus.rects`, `spotlight.rects` and `outline.rects` are refused with `comparison_wipe_rects`. Template validation reports both new codes before a render. The `evidence` templates take it as `viewports[].reveal` (`side-by-side` or `wipe`) and label a wipe with the pane pills whatever `labels.position` says; a highlight on each side that the zoom, the spotlight or `highlight.follow` would turn into per-pane rects is `evidence_wipe_highlight`, and a walkthrough that sets it gets `evidence_walkthrough_keys_unused`.
- Toggle fields: a part a viewer may leave out is gated on an `enum` whose options are exactly `on` and `off`, with a `default` of `on` or `off`, read by `"$when": "<field>=on"`; `--field <name>=off` drops the part. An on/off enum without a default is no toggle: unanswered, its `x=on` fails and the part drops. `isToggleSpec`, `TOGGLE_ON` and `TOGGLE_OFF` (`core/fields`) are the one definition the builders and the sample metadata share.
- The seven bundled templates gain toggle fields, all `on` by default so they render as before: `logo_sting` (fast-curious, interview, photo-backdrop, present-yourself), `end_card` (fast-curious, product-launch, square-promo, web-app-promo) and `round_3` (fast-curious, its third round and clip). The square-promo subtitle is dropped when its answer is blank instead of drawing an empty line.
- Sample requirements (`setup`) list toggle fields as optional parts, by default (`on by default`, `off by default`) with the `--field` answer that flips one, instead of asking for them as fields to supply.

### Fixed

- The `evidence-house` header keeps clear of a corner mark: with `cornerMark` set, the ticket line and its icon started under the mark at the default position and at `[64, 48]`; the header copy now starts to the right of the mark (explicit `header.position` and `header.band` are left as set).
- A hard cut followed by a dissolve no longer fails the render: the segments feeding an `xfade` are put on a common timebase, which a cut before them had left mismatched.
- The `evidence-house` intro and outro cut a summary that wrapped onto two lines: the `kinetic` cards gave it a 40 px box holding one line, so both lines were clipped, the first under the headline. The summary box now holds two lines of 32 px, centred where one line sat, so a one-line summary draws as before. The outro subtitle gets two lines in a 600 px box that keeps clear of the signature instead of running under it.
- The callout pill of the `evidence` templates cut a callout of more than about 25 characters (the content allows 44): its 32 px pill held one line. It now grows upwards to a second line, and a one-line callout keeps its pill.
- The BEFORE and AFTER badge of the `evidence-house` label row no longer shrinks under a long pane title (it was squeezed to a third of its width, its word cut).
- The `walkthrough` focus: the last mark releases before the clip ends even when its step's ramp runs into the end (the entry is shortened on whole samples so a release fits: half its span when the room allows, otherwise its share of the entry and the release; the two never draw on the same frame, and a transition's samples stop where the next step starts); the spotlight veils stay inside the pane when a declared `size` maps a region past the capture; the spotlight feather steps the light by equal ratios (for the default 0.5 dim, bands at about 0.21 and 0.37 instead of 1/6 and 1/3), and the feather bands and the highlight's soft corners come in over two samples once a mark settles instead of popping on. The marks sample at most 30 times a second, so a 60 fps render steps them every other frame and costs no more drawbox filters than a 30 fps one.
- The `walkthrough` zoom keeps its anchor in place within zoompan's own pixel rounding: the window's corner is computed from the zoom `zoompan` has just evaluated rather than fitted on its own, which drifted by up to an output pixel or so, and a region's view is kept inside the capture. It also pulls back out to the whole capture before the clip ends, as the marks release, over two thirds of `ramp` (less when the last move leaves less room, down to 0.2 s; with less room it holds rather than snapping out on the last frames).
- A capture wider or taller than 8192 px, probed or declared (`size`, `panes[].size`), is no longer zoomed: the zoom's 2x supersample would pass 16,384 px. The `walkthrough` zoom warns `[walkthrough_focus_unavailable]`, the comparison focus `[comparison_focus_unavailable]`, and the pane renders unzoomed.
- A probed `walkthrough` capture shorter than `trim.from` plus the section's duration warns `[walkthrough_source_too_short]` instead of freezing its tail silently, unless the host already measured that capture's length and reported it (`leclap render` does; the engine still warns for a capture the host could not probe or whose clip length it could not read).
- `field_unused` no longer flags a declared field that only a `$when` reads (a section, partial ref, element or animation gate).
- A `formats` section patch (`formats.<f>.sections.<name>`) of a section a gate dropped on this render, including the sections a gated partial ref would have expanded to, is skipped instead of failing with `format_unknown_section`; a section that never existed is still refused.
- A `formats` section patch whose name a kept section still renders under is kept: of gated alternatives sharing a name (`outro` on `style=a`, `outro` on `style=b`), or of a partial that a gated ref and a kept ref both bring in, the kept one is patched instead of losing its patch with the dropped one.
- `field_undefined` no longer flags `{{ transitionDuration }}` and `{{ transitionStartTime }}` in a raw `fade` (the engine fills them), in the exact spellings it replaces.

## [3.3.0] - 2026-12-02

### Added

- The `film-burn` and `light-leak` designed transitions: warm light that peaks on the cut frame. `film-burn` is a cut on the beat under an orange burn blooming from an edge that whites the frame out and decays into the next scene; `light-leak` sweeps an amber and rose leak through a dissolve. Both reuse the `leak` effect's sprite on the frame grid, seeded per boundary, on on-device filters only.
- Opt-in 4K on device. A React Native host passes `ProjectConfig.supportedResolutions: ['720p', '1080p', '4k']` for a compile; the list travels with that compile to `clampResolution`, validation (`ValidateOptions.supportedResolutions`, `Template.setDescriptor(descriptor, options)`) and the build frame (`resolveBuildFrame`/`assertResolutionSupported`), never through shared module state, so two overlapping compiles with different lists do not affect each other. `compileReactNative` then renders a 4K template at 4K and validation accepts it; without it nothing changes (4K is lowered to 1080p with `resolution_downgraded`, and still fails validation with `resolution_unsupported`). The browser stays at 720p.
- With `libopenh264`, a declared 4K frame over what OpenH264 opens (`OPENH264_MAX_FRAME_PIXELS`, 9,437,184 px: cinema 21:9, a 4:1 aspect) is lowered to 1080p with the `resolution_downgraded` warning, naming the frame, like an undeclared 4K (`clampResolution` takes the reason). Other device encoders are not limited.
- `compileReactNative` throws a typed `CompileError` (`kind`: `validation` for a refused template, `engine` for a failed render), so a host decides what to retry from the kind and never from the message text.
- fx sprites are rasterised at most 1024 px on a side (soft shapes) or 2048 px (masks, strokes, rims) and scaled back up in the filtergraph, so a 4K sprite no longer exceeds the 4096 px limit (its `sprite:` URL was read as a file path and the render failed) and a 1080p one stages in seconds on a phone instead of tens (50 s for four sprites on a Galaxy Note20). A sprite under its cap is unchanged; the `present-yourself` golden's 1356 px glow now stages at 1024 px with a `scale`.
- A generated-image URL (`sprite:`, `panel:`, `trace:`, `shape:`, `mask:`) the engine cannot produce now fails with a clear error instead of being read as a file path; the same image staged by several graphics at once is produced once, and a failed one leaves nothing pending.
- fx sprites are read once and held, not looped: the extra input is a plain `-i` and the graph repeats its frame with `loop=loop=-1:size=1`, and a sprite stream cuts its window from the start of the still and shifts it to section time. The endless `-loop 1` demuxer decoded full RGBA frames far ahead of the graph; on a six-fx feed template the peak fell from 1.68 GB to 0.91 GB at 1080p and from 3.59 GB to 2.17 GB at 4K (host measurements, identical frames). Goldens with fx, stroke or path sprites change accordingly.
- `libopenh264`'s bitrate follows the output frame: `-b:v` of the quality tier (the 720p value) times 1 up to a 720 short side, 2 up to 1080 and 4 above (`bitrateFactorFor` in `core/encoding.ts`; standard: 4M, 8M, 16M). 720p arguments are unchanged; the 1080p of a device render (and the 1080x1080 default of a square one) now gets twice the bitrate it had. The hardware encoders (`h264_mediacodec`, `h264_videotoolbox`) keep their tier bitrates (4M / 8M / 12M): nothing is measured on them. `mpeg4` (quality based) is unchanged.
- `grade.temperature` (-1 cool to +1 warm) and `grade.tint` (-1 green to +1 magenta): white balance for footage
  shot under warm indoor light, lowered to one `colorchannelmixer` of channel gains (black stays black) with the gains that
  keep a neutral's luma. Zero emits no filter; no new filter is needed on any backend.
- `inputs[].options.removeBlack` drops the black of a black-background layer (sparks, fire, smoke, light leaks) so
  it lights the picture beneath: a screen blend, measured to survive H.264 compression better than a black key. Layers
  without it composite as before.
- `removeBlack` on `inputs[].options` and `global.animations[]` drops the black of a black-background clip (sparks,
  fire, light leaks, glows) so it lights the picture beneath: a screen blend, not a key, so it adds light and washes
  out dark or opaque artwork. `opacity` scales the light; `blend` can only be `screen` or `add` beside it. Without the
  `blend` filter the black is keyed out with `colorkey` and a warning says so. Layers without it composite as before.
- `animation_format_unsupported` advisory (and a compile warning) for an `animation` input whose format is skipped
  (only `.apng`, `.webp`, `.gif` and `.webm` are sourced; an `.mp4` is not).
- The `echo` fx primitive (`graphics[].type: "fx"`, `effect: "echo"`): a motion trail on the target's own footage. A
  `tmix` over the last `frames` frames (2 to 8) weights the newest frame 1 and each older one `decay` times the next
  (`mode: "trail"`: consecutive frames, a smooth smear; `mode: "ghost"`: every other frame, separated delayed copies
  that reach twice as far back). The `tmix` runs ungated over the whole window so a pass never averages stale frames
  across a gap; only the composite is gated per pass, so rest frames stay byte-identical to the source. Absent under
  reduced motion; skipped with `fx_skipped` without `tmix`.
- `scaleX`, `scaleY` and `blur` element tracks for HTML layers (`inputs[].motion`): scale about the element's
  `transform-origin` and a 0 to 64 px blur, for wipes, reveals and focus pulls. Layers that use none of them draw as
  before.
- The `impact` graphic (`graphics[].type: "impact"`): one hit made of several effects, with `intensity`, `at`,
  `repeat` and `every`. It expands into a `chromatic` split, a `zoom-blur` pulse, a 2-frame `strobe` flash and a
  windowed camera shake, time-aligned on the frame grid, so the lowered graph is only existing primitives and the
  frames between hits stay byte-identical to the source. The shake follows the zoom-blur's timing at any motion
  energy, and a hit whose flash the strobe train drops warns `impact_flash_dropped`.
- `global.cover { at }` replaces frame 0 of the video with the frame at `at` (seconds or a time reference such as
  `intro.end-0.6`), so an inline player shows a drawn frame before play; the frame count and the audio do not change.
  A cover selects the filter assembly even when every boundary is a cut. `cover_time_invalid` (error: not placeable), `cover_time_clamped` (advisory: past the end of the video or 10 s, the cover uses the last frame inside it) and `cover_needs_assembly` (advisory) report a bad time and a one-section template. The
  evidence shells set it for the `card`, `kinetic`, `flat` and `document` intro cards.
- Evidence: `labels.columnSide: right` puts each phone at the left of its half with its copy column at its right
  (`geometry.columns: "right"`, `options.anchor.edge: "right"`); the default `outer` keeps today's layout.
- `evidence.theme.fallbackFont`: a family appended to the font stacks of the evidence cards and comparison text, for
  glyphs the theme fonts lack (`null`: none, the default). Badges and chips keep `glyph_missing`. An HTML layer's font stack now loads every family
  it names (generic families after the first excepted), so the renderer falls back per glyph; a family is letters,
  digits, spaces and hyphens.
- `snapshotMoments` with `perSection` settles a comparison with a hold in the middle of that hold, using the new
  `comparisonHoldSpan`, the one place the poster, the preview and the snapshot read a hold from.
- Node only: `renderPreview` and `previewWindow` write the looping animated WebP of the first comparison hold that
  `leclap render --preview` uses (`PREVIEW_DEFAULTS`, `PreviewError`), and `selectedFfmpeg` exports the binary of the
  selected FFmpeg adapter.
- Comparison layout: `layout: { type: "comparison", panes: [before, after], duration }` plays two captures side by
  side and in step, with an optional freeze (`hold`), a zoom on a rectangle (`focus`), slow motion (`slowmo`), a
  `spotlight`, pane labels and chips (`labels`) and `geometry` (portrait captures get narrow centred panes). The
  section length is derived. A capture shorter than `trim.from + duration` is refused
  (`comparison_source_too_short`), as are captures of different sizes (`comparison_source_mismatch`) and a source
  rectangle outside the capture (`comparison_rect_outside_source`). Lowered to the on-device filter set.
- Graphic and fx targets on a comparison pane: `{ pane, rect, space }` (capture or frame pixels), and `frame` on
  strokes with target `pane:<i>`.
- Structured fields: `global.fields` takes `list` (`items`, `minItems`, `maxItems`, 24 by default, 64 at most) and
  `object` (`properties`) types, read as `{{ name.key }}` / `{{ name.0.key }}`. A list or object alone in a
  whole-string placeholder keeps its type; inside text it is `field_structured_in_text`.
- Repeated sections: `repeat: { over: "<list field>", as?: "item" }` on a section or partial ref renders one copy per
  item, `{{ item.<path> }}` and `{{ item.index }}` filled per copy (`repeat_empty`, `repeat_unknown_list`).
- Partials: typed `variables` (number, boolean, list, object; null leaves a slot out), named `variants` picked by a
  ref's `variant`, `$when` to drop an object while a variable is null or false, and `escape: true` to treat every
  variable as untrusted copy. Ref variables are pre-filled from merged scopes, `{{ project.* }}` and the repeat
  item before the partials expand. One budget per template (`partial_variables_too_large` / `_too_deep`). A partial
  file validated on its own (`evidence-comparison.json`) reports its schema errors.
- Merged scopes: `global.scopes: { "<name>": { project?, defaults? } }`, read as `{{ <name>.<path> }}`: the
  defaults, then the project block, then the render's values, key by key. A scope may read another of its own
  values, declared later or inside a list; references that only read each other back are refused
  (`scope_reference_loop`).
- `global.poster { at?, footer? }`: where the poster still is taken and an optional HTML footer strip with
  `{{ poster.* }}` placeholders.
- `global.fonts` faces now also drive drawn text (kinetic text on line units, captions, title cards, comparison
  labels) through `font: "Family"` or `{ family, weight?, style? }`; subtitle tracks keep the registry. WOFF2
  faces are accepted on Node.
- SVG images (`global.watermark.url`, image inputs) are rasterised to PNG on Node before FFmpeg reads them. The
  staged PNG is keyed on the SVG content, so an edited file under the same name is drawn again. The browser and
  React Native entries refuse them with `image_svg_unsupported`.
- Two packaged templates, `evidence` (light) and `evidence-dark`: a before/after video for a pull request,
  rendered from a content file and the `evidence` block of `leclap.config.json`. They are samples outside the
  showcase. See `docs/evidence-video.md`.
- `ProjectConfig.project` (values for `{{ project.* }}` and the project blocks of merged scopes) and
  `ProjectConfig.trustedFiles` (Node only, trusted callers only: exact files readable outside the assets, build
  and temp directories).
- `ProjectConfig.ffmpegPath` (Node only): the FFmpeg binary `compile()` spawns, ahead of `LECLAP_FFMPEG_PATH` and
  detection. A path that does not run fails the render and names it.
- New exports from the Node entry: `expandSectionsSafe`, `repeatValues`, `expandRepeats`, `RepeatError`,
  `nodeLabelFit` (with the `LabelFit` and `LabelFitOptions` types), `ProjectFileSchema`, `PROJECT_BLOCK_SCHEMAS`,
  `projectFileJsonSchema`, `EvidenceConfigSchema`, `evidenceConfigJsonSchema`, `contentJsonSchema`,
  `fieldJsonSchema`, `nodeGlyphWarnings` (with the `GlyphCheckOptions` type), and the types `FieldInput`,
  `ProjectFile`, `EvidenceConfig` and `FxPaneRectTarget`.
- Missing glyphs: `nodeGlyphWarnings` reports the advisory `glyph_missing` for a character none of an html layer's
  fonts can draw (it renders as a box), naming the character and the fonts; a comparison label or chip gets the
  same advisory for its label font through `nodeLabelFit`.
- Partial `$when` tests compare and negate: `"style=kinetic"` needs that value, a leading `!` the opposite.
- Comparison layout: `geometry.border` (0 to 8 px) and `geometry.borderColor` draw a square border around each pane;
  a hold also names the cue `hold-end`.
- Kinetic blocks: `maxLines` refuses copy that wraps onto more lines (`kinetic_too_many_lines`).
- The `evidence` block takes the parity knobs: `cards.style` (`card` or `kinetic`), `cards.mark`, `cards.wordmark`,
  `cards.headlineGradient`, `cards.glow`, `cards.sheen`, `theme.introGlow` / `outroGlow`, `audio.clap`,
  `outro.summary`, `header.signature`, `labels.position` (`pane` or `row`), `callout.delay`, `text.descWeight` and
  `layout.paneBorder`. Left unset, `evidence` and `evidence-dark` render as before.
- Packaged template `evidence-house`: LeClap's own evidence look, the dark template with those knobs on.
- The `evidence` block takes the lineage knobs: `cards.style: flat` (centred lines that rise in, a rule drawn from the
  centre, stacked rows), `cards.logoBeat` (a logo animation with its sound, then its mark moved into the corner),
  `cornerMark` (a mark on every section after the beat), a weight per role (`cards.headlineWeight`, `summaryWeight`,
  `ticketWeight`, `badgeWeight`, `text.titleWeight`, `labels.weight`, `callout.weight`; `evidence_font_weight` names
  the face that draws a weight the family lacks) and the label row's `labels.badgeWidth`, `labels.gap`,
  `callout.markSize`, `markStroke`, `top` and `text.descGap`. Left unset, the three shells render as before.
- A gated scope default may name a path of its own scope (`"{{ cards.logoBeat.audio }}"`).
- `global.music.url` may name a local sound file, in any audio format: a path under the assets directory, or an
  absolute path inside the assets, build or temp directories or to a file the host trusts (`trustedFiles`).
- `leclap validate` reports the comparison findings of a content-driven template
  (`comparison_pane_off_frame`, `comparison_anchor_*`), and advise when `labels.position: row` meets
  `layout.orientation: auto` (`evidence_row_layout`) or a row-only key has no row to apply to.
- The `evidence` block takes the lineage-B knobs: `cards.style: document` (left-aligned cards under a header band and a
  hairline, a rule drawn from the left, the outro subtitle after a square), `outro.kind`, `labels.position: column`
  (badge, title, description and callout beside portrait panes; `evidence_column_unused` when no viewport is
  portrait), `layout.ring` (a ring of the side colour around each pane), `header.band`, `header.meta` (the viewport
  line, `MOBILE 393×851 · BEFORE / AFTER`) and `theme.inkFaint`. Left unset, the three shells render as before.
- `poster.style: player` in the `evidence` block draws a video player mock under the poster (play disc, name ·
  duration · size, the track at the poster moment, DOWNLOAD MP4) from theme tokens, its look typed in
  `poster.player`; `evidence-house` draws its bar with the same implementation. The default stays the plain bar.
- Scope defaults: a `$when` test may compare a value (`style=player`) or negate (`!`), `{ "$first": [ … ] }` picks the
  first case that holds, and a template string may write a scalar of the scope (a plain token when the project or
  the content set it).
- The poster footer draws a family declared in `global.fonts` in its own face (`renderPoster` takes `fontDirs` and
  `assetsDir`).
- Comparison layout: `focus.rects` and `spotlight.rects` give each pane its own rect; `focus.delay` waits that long
  into the hold and keeps the zoom inside it (`comparison_focus_delay` without a hold), `focus.padding` keeps a
  margin around the rect (`scale` becomes a cap) and `focus.frame: pane` zooms the whole pane, letterbox included.
  `spotlight.follow` and the new `outline` draw on each pane before the zoom, for the whole hold, so they show before
  a delayed zoom and move with it (`comparison_outline_needs_hold`, `comparison_marks_unavailable`). Lowered to
  `drawbox` and `zoompan`.
- Partial variables take `{ "$first": [ … ] }`: the first case whose `$when` holds. A holder's own `$when` is
  checked first; a non-list `$first` or a key beside it is `partial_when_invalid`. A value the ref gives an escaping
  partial, or content, carrying `$first` is refused with `content_structure`.
- The `evidence` block takes the lineage-C knobs: `cards.style: slate` (a still page: mark, wordmark and its accent
  end, kind, a dashed rule, the headline, a brush mark, the summary, a footer and a tag) with `cards.slates` (a title
  slate before each comparison, from the viewport's `title`), `cards.slateDuration`, `cards.marker`,
  `cards.footer`, `cards.tag`, `cards.wordmarkAccent` and `theme.accent`; `outro.subtitleLength` (the outro subtitle
  up to 240 characters, `evidence_copy_too_long` past the project's length); `labels.position: caption` (the badge as
  text above the pane, the title under it); `header.productSize`, `productWeight`, `productColor` and `position`;
  `highlight.follow`; `motion.zoom.target`, `delay`, `padding`, `frame`; `motion.spotlight.target` and `follow`. The
  content gives a viewport its own `hold` and a slate `title`, and a pane without `desc` draws no generic line.
  Left unset, the three shells render as before.
- `labels.position` in the `evidence` block takes one layout per orientation, `{ landscape, portrait }`
  (`landscape`: `pane`, `row` or `caption`; `portrait`: `pane` or `column`; left out: `pane`), so a video with a
  desktop and a phone viewport draws the row on the desktop and the column beside the phones, and its long chips
  stay on the intro card instead of failing `label_overflow`. The rules read the row-only and column keys per
  viewport. A scalar keeps its meaning. A render value a union refuses is reported at the leaf it missed
  (`evidence.labels.position.portrait`).
  `evidence_column_layout` advises when a phone set to the column is laid out in landscape panes by
  `layout.orientation: landscape`, and an unknown key under the object names the nearest one.
- `text.wrap` in the `evidence` block (`balance` or `wrap`) sets how every title and description breaks its lines in
  every label position: lines of even length, or each line filled before the next. Left out, each layout keeps its
  own breaks.
- `paneInset` on a `frame` or `corners` graphic aimed at a pane rectangle (and `highlight.paneInset` in the `evidence`
  block, default 0): px between the drawn frame's outer edge and the pane edge. 0 sits on the edge (today's look with
  the default clearance), positive keeps the frame inside, negative runs past it (`-6` overshoots by 6 px), never off
  the video nor beyond the middle of the gap between the panes. It is refused without a pane rectangle.
- Evidence: `layout.portrait` (`top`, `bottom`, `padding`, `gap`, `paneRadius`, `paneBorder`, `ring`, `ringColor`)
  holds the layout keys a phone viewport reads instead of the top-level ones, and `layout.ringColor` (default: each
  ring takes the accent of its side) colours the rings. A portrait `top` or `bottom` sizes each phone pane to the room
  they leave, at the aspect of the viewport (`geometry.pane: "fit"`, held inside the frame width, `comparison_pane_collapsed`
  when no room is left); it needs `labels.columnSide: right` (`evidence_portrait_needs_right_column`). A landscape
  viewport keeps the top-level values.

### Changed

- Stricter evidence font names: every font family of the `evidence` block (`theme.displayFont`, `bodyFont`,
  `monoFont`, `labelFont`, `fallbackFont` and the poster's `player.titleFont` and `metaFont`) is letters, digits, spaces
  and hyphens, 64 at most. A family with `_`, `.`, `/`, `\`, `(` or a quote that passed 3.2.0 now fails validation at
  its path.
- A `$when` gate, in a partial and in scope defaults, reads an empty text as absent, like `null` and `false`.
- Stricter content guard: in a partial with `escape: true`, and for every declared field, scope or repeat value, a
  value placed in `css`, a style element, a style attribute or an unquoted attribute is refused
  (`partial_variable_unsafe`, `scope_unsafe_value`) when it holds `{ } ; < > url( image-set( expression(
  @import`, a backslash or a comment, and a value placed in a raw filter value is refused when it holds a
  filtergraph separator. Templates that passed 3.2.0 with such values now fail validation. Content can no longer
  supply a partial ref, a section or a node `type` (`content_structure`).
- Types: `ProjectConfig.fields` is `Record<string, FieldInput>` (was `Record<string, string>`), the typed field
  `default` may be a list or an object, and a partial ref's `variables` take typed values. `SampleSummary.showcasePath`
  and `preview` are now optional (the evidence samples have neither): code that reads them as always present must
  check them. The probe results of `getInfos()` gain `width`, `height` and `tagDuration`.
- `LECLAP_FFMPEG_PATH` now ranks below `ProjectConfig.ffmpegPath`.
- Packaging: `wawoff2` is a new runtime dependency (Node only; it stays out of `dist/browser.js` and
  `dist/reactnative.js`).

### Deprecated

- The sample `backend` notion: the `SAMPLE_BACKENDS` and `SampleBackend` exports, `SampleSummary.backend` (always
  `native`) and the `backend` filter of `listSamples` (accepted and ignored). Every packaged sample renders natively.

### Removed

- The `examples/llm-remotion-title` workspace package: no packaged sample is rendered by a separate backend any more.
- The `house-evidence` showcase sample and its preview media: the packaged `evidence-house` template replaces it, and
  the Python build script it rendered from is gone.

### Fixed

- The React Native entry no longer calls `Array.prototype.toSorted`, `toReversed`, `findLast`, `findLastIndex` or `Map.groupBy`, which Hermes lacks: caption planning, repeat scopes, partial variable guards, emoji fades, the echo, mosaic and comparison-focus effects and motion spans could throw "undefined is not a function" on device. A guard test scans the entry's import graph for them.
- `baseFormatOf` no longer calls `Array.prototype.toSorted`, which Hermes lacks: a custom `global.aspect` threw "undefined is not a function" in the Release app on device.
- A template with `global.aspect` and a `global.platform` is now written in the aspect's own frame, not the platform's orientation: an aspect wins over the platform default, as the docs say. Templates without an aspect keep their authored frame.
- The geometry check (`text_out_of_frame`, overflow, collisions, subtitle and glyph checks) measures the frame
  `global.resolution` renders (1920x1080 at 1080p landscape) instead of always the 720p one, for every format.
- A `$format` branch (or a `formats` override) that restates the default's value, such as
  `{ "default": 640, "feed": 640 }` or `"w-150"`, is in its own frame like any other branch value; before, it was
  taken as the authored position and moved with the default. The bundled `present-yourself` feed and tall name card
  now keeps its 600:130 shape instead of being squashed (its sample renders differ).
- A position that is a line of time, `"640+10*t"` or `"-200+300*t"`, now moves its anchor with the frame and the
  resolution like a plain number, and its rate (px per second) scales by the same factor, so the motion covers the same
  share of the frame. Other expressions that read `t` are left as written.
- `spin_aspect_fallback`: a `spin` / `spin-ccw` that falls back to a crossfade because the frame is too wide or too
  tall for the turn (wider or taller than about 3.3:1 at 720p, 2.65:1 at 1080p, 1.8:1 at 4k) now says so in the motion
  warnings.
- An animated HTML card (`inputs[].motion`) with `options.animate` opacity, scale or rotate keys after its motion span
  now follows them: its last frame is held on the layer's own leg instead of the overlay repeating a frozen output, so
  a card fades out at the section end. Still cards and animated cards without those tracks render as before.
- A non-default `highlight.clearance` no longer shifts the frame relative to the pane edge: `paneInset` measures from
  the pane edge to the frame's outer edge whatever the clearance (a frame running past its pane is held at the middle
  of the gap by `paneInset` alone, not by the inset plus the clearance).
- An `edge: "over"` anchor grows the layer by its `gap` in output px, not scaled with the frame, so an html ring (its
  padding and shadow) stays one width with it at any frame size.
- `evidence_column_too_small` measures the column beside the phone the portrait layout gives (`layout.portrait.padding`,
  `gap`, `top`, `bottom` and the viewport size), not the default pane.
- An `image` input that is a `.gif` (the evidence corner mark, for one) is stream-looped instead of given `-loop 1`,
  which the GIF demuxer rejects ("Option loop not found"); every other image is still held with `-loop 1`.
- The audio of a video assembled with transitions ends with its picture. Each segment's AAC audio decodes up to
  one frame past its last picture and the joins added the excess up section after section, so a four-section
  evidence video ended its audio 0.044 s late and a five-section one failed QC (`av_drift`). Every audio leg is now
  cut to its probed video length (and padded to it, except on the on-device engine, which has no `apad`) before
  the crossfade or concat. Picture frames are unchanged.
- Colours the engine draws decode as authored: the output is tagged BT.709, but drawbox, drawtext, pad, rotate,
  the color source, gradient backgrounds and fx lights, and the conversion of PNG/HTML layers encoded with BT.601,
  so `#f96f99` came out `#ff7f99`. Drawn colours (and colorkey/chromakey keys) are now pre-compensated, hex and the
  named colours red, lime, green, blue, yellow, cyan, aqua, magenta, fuchsia, orange, purple, pink, gold, navy, teal,
  maroon and olive (other names draw as before: write them in hex), image layers enter through an explicit BT.709
  conversion, LUT/curves/colorbalance looks read BT.709 RGB, and every input is labelled alike so FFmpeg 6, the WASM
  core and FFmpeg 8 / the device convert the same way. Recordings are never
  converted, only labelled (FFmpeg 7.1+ used to convert a capture laid over a colour canvas). JPEG photos now decode
  as JFIF intends, so their pixels shift slightly. Colours BT.601 cannot reach that way (pure primaries) are
  clamped. `fade` colours are unchanged.
- Expansion: one budget per request (a `compile()`, a CLI command or watch pass, an MCP tool call or worker job; a
  library call outside one gets its own; in the browser and React Native, where it cannot follow an `await`, each
  pass of a request gets its own) caps what expanding and filling the template costs: 64 000 000 characters
  written and 2 000 000 nodes (`partial_expansion_too_large`), refused before anything walks the result. Every pass
  of the request shares it: partials, `repeat`, the pre-fill of ref variables, the merged scopes, the
  `{{ project.* }}` fill, the declared-field pass, and the advisories, label check and snapshots that expand the
  template again. It counts what each placeholder writes, text variables included, a list or object placed whole
  at its serialised size, the literal each fill copies around a placeholder, every node of the sections partial
  refs splice in (each copy a shared ref brings in counted again) and every node a fill rebuilds. The typed-value
  budget (`partial_variables_too_large`) stays per template expansion, so a command that expands many templates is
  bounded only by the request's caps. Nested refs that repeat their parent's text, a large literal next to a
  placeholder brought in by many refs, a field written into the sections shared refs multiply, or a section with
  thousands of entries fanned out by shared refs, could turn kilobytes of template into gigabytes of memory or
  minutes of validation. New exports: `inNewRequestBudget` and `inRequestBudget`, for hosts that run their own
  requests.

## [3.2.0] - 2026-10-23

### Added

- Layer blend modes: `inputs[].options.blend` (`normal`, `multiply`, `screen`, `overlay`, `add`, `darken`,
  `lighten`, `difference`) mixes an image, animation or html layer into the picture inside its own alpha,
  with CSS mix-blend-mode formulas in RGB: transparent areas leave the picture untouched and half-transparent
  edges mix by their alpha. Lowered to `blend` over a transparent copy of the frame.
- Motion blur: `motionBlur` (`true` or `{ shutter 0-360, samples 2-16 }`) on layers with position, scale or
  rotate tracks and on travelling kinetic blocks. Only the moving frames are supersampled on a sub-frame
  shutter clock and averaged with `tmix`; resting frames and the background stay sharp. Bounded per element
  (`motion_blur_capped`).
- The on-device engine adds `blend` and `tmix` (LGPL); a build without them composites normally or draws
  sharp, with a `blend_unavailable` / `motion_blur_unavailable` compile warning (validation reports them only
  when `getMotionWarnings` is given the target build's capabilities). Validation also advises
  `motion_blur_static` and `motion_blur_ignored`.
- Sample `blend-motion-blur` and motion-review fixtures `layer-blend` and `motion-blur`.
- Six more packaged samples: `html-motion` (animated html cards), `vector-shapes`, `line-draw`, `fx-burst`,
  `fx-liquid` and `fx-glitch-iris-sheen`. `layer-keyframes` and `kinetic-type` blur their fast moves with
  `motionBlur`, and `effects-tour` adds shaped-iris and bands beats plus blend-mode, mask, shape and motion-blur
  beats. 59 samples in all.
- Masks and track mattes: an image, animation or html layer takes `options.mask`, and a video or project_video
  section takes `options.mask`. A mask is a `shape` (`rect` with `radius`, `ellipse`, or a `path` `d` of
  M/L/H/V/C/Q/Z, 4000 characters at most) drawn once at compile time into a grey image, or a `layer`, another
  layer of the section read as a track matte (`mode` `alpha` or `luma`; the matte layer is not drawn). `invert`
  shows outside the mask, `feather` softens its edge (px), and `animate` moves a shape with the layer tracks
  (`x`/`y` offsets, `scale`, `scaleX`, `scaleY`, `rotate` about `origin`). A section mask shows `background` (a
  colour token) outside; layers and text draw on top. The element is drawn on a copy of the frame as before,
  the copy takes the mask as its alpha and goes back over the frame, so a layer keeps its own transparency
  (`split`, `format`, `lutyuv`, `overlay`, `alphamerge`, `colorchannelmixer`, `gblur`, all on device). Without
  `alphamerge` a shape falls back to its resting box and a track matte draws both layers (`mask_unavailable`).
  New validation codes: `mask_layer_unknown`, `mask_layer_self`, `mask_layer_shared`, `mask_layer_chained`,
  `mask_not_layer`, `mask_with_clip`, `mask_with_composite` (a mask next to a non-normal `blend` or a
  `motionBlur`), `mask_path_invalid`, `mask_too_large`.
- Clip boxes: a kinetic block takes `clip` (`"block"`, its own resting box; `"line"`, one box per line; or
  `{ x, y, w, h }` in px) and an image, animation or html layer takes `options.clip` (a box). The element only
  shows inside the box, so a `rise` reveals out of an invisible slot above an underline, on any background,
  footage included, without a background-coloured panel. The frame is split, the element is drawn on one copy
  exactly as before, and the copy is cropped to the box and laid back over the frame (`split`, `crop`,
  `overlay`, all on device). Elements without a clip compile to the same filters as before.
- `bands`, a designed transition: `count` parallel colour bands (2–8, default 4) at `angle` degrees (default 30) sweep in along their length, staggered (`stagger`, default 0.06 s), cover the frame at the midpoint,
  then carry on and uncover the next scene. `colors` default to the theme's brand, accent, accent2 and fg.
  Each band is a rectangle turned once by `rotate` and held by `loop`; per frame only overlay positions move.
- Iris shapes: a designed `iris` takes `shape` (`circle` by default, unchanged, or `star`, `heart`,
  `rounded-square`). A shape opens from `origin` on the `ease` through a reveal field drawn once at compile
  time (per pixel, the scale the shape must reach to cover it), compared with the eased level on a half-size
  `xfade` mask like the circle's.
- Zoom through a window: a designed `zoom-through` takes `through`, a letter's counter
  (`{ text, glyph?, font?, size?, x?, y? }`, laid out exactly as the kinetic block with the same values draws
  it: the O of ZOOM) or a shape (`{ shape, size, x?, y? }`). The window is a compile-time matte, read from the
  font's TrueType outlines; the outgoing scene and the matte run through the same zoom chain about the
  window's centre, so the letter and its hole stay locked together, and the next scene shows through the
  hole until it covers the frame. A window that cannot be drawn falls back to the plain zoom-through with a
  warning. Shaped irises and windows add their matte image as an input of the transition assembly.
- Reference structure: `analyzeStructure` reads a reference clip's format (shots with their length, the
  transition into each (cut, dissolve → `fade`, dip → `fadeblack`), light or dark ground, where the main
  element sits on a 3×3 grid and motion) plus its rhythm, from the frames the style analyzer already
  samples. `structurePromptRules` turns it into binding generation rules (24 shots listed at most) and
  `structureDrift` holds a template to it. `analyzeStructureFile` decodes a clip on Node. Format only: never
  the reference's subjects, logos or text.
- Brand kits: `fetchBrandKit(url)` reads a website's name, colours (theme-color, brand-named custom properties, the most used declared colours), fonts (heading, body, code) and logo over HTTPS from public addresses only, with size, time and redirect caps; `saveBrandKit` writes the kit and keeps it when the logo fails (`logoError`); `brandTheme(kit)` turns it into a `global.theme` (roles with WCAG contrast, the nearest bundled fonts plus the exact families as `FontRef` suggestions) and `brandPromptRules` into binding generation rules.
- Animated HTML cards: elements tagged `data-motion="name"` move on the input's `motion` map
  (`{ name: { x, y, scale, rotate, opacity, stagger } }`, keyframes as in `options.animate`), so a card's tag,
  lines and chips can come in one after another. The card is drawn at the output fps over the animated span
  only, held frames drawn once, joined into one animated PNG and composited with the overlay path (no new
  filter; the `apng` demuxer is on every backend), holding its final frame. Bounded (8 s, 240 frames, 500
  megapixels: `html_motion_too_long`), `html_motion_unmatched` for a name no element carries, and a still in
  its final state (`html_motion_static`) when the frames can't be produced. Sample:
  `examples/motion-design/html-motion.json`.
- A `shape` graphic: a filled vector shape for a sticker star, a heart, an arrow pointing at a detail, a blob
  behind a headline or an icon. The outline is a `preset` (`star`, `polygon`, `heart`, `arrow`, `blob` with a
  seed, `rect` with rounded corners) laid in a box (`x`, `y`, `width`, `height`, px or fractions of a
  `target`), or an SVG `d` of M/L/H/V/C/Q/Z, mapped into the box by a `viewBox` for icons. Star, polygon,
  heart and blob keep their proportions in portrait and square. It takes a `color` or a linear / radial
  `gradient`, `fillRule` (`nonzero`, `evenodd`), and a `stroke` that is either part of the shape or drawn on
  (`stroke.draw`, the path graphic's reveal, then the fill fades in). It moves with the layer keyframe tracks
  (`animate`: `x`, `y`, `scale`, `scaleX`, `scaleY`, `rotate`, `opacity`, springs included; `origin` is the
  pivot), or fades in over `duration`. The shape is rasterised once at compile time (`shape:` images, the same
  bytes on every platform) at its on-screen size, twice that for a growing scale track, never past 4 MP
  (the render log reports `shape_downsampled`; advisories are logged at compile time and `validate` does not rasterise). It renders on device with the filters keyframed image layers use. Advisories:
  `shape_too_large`, `shape_unavailable`, `shape_draw_unavailable`, `shape_target`, `shape_empty`,
  `shape_color`.
- Validation: `invalid_keyframes` for a shape's tracks (keys out of order, opacity outside 0..1, scale outside
  0..10, relative values on scale or opacity).
- Keyframe tracks on image, animation and html layer inputs: `inputs[].options.animate` takes `x`, `y`,
  `scale`, `scaleX`, `scaleY`, `rotate` and `opacity` tracks, with the same `{ t, v, ease? }` keys, easings,
  springs, tokens and time references as the drawtext tracks. Cards, badges and icons can now pop in with an
  overshoot, squash and stretch, flip (`scaleX` 1 → 0 → 1 across two layers), swing like a needle or drift in
  parallax, instead of only entering with `options.motion`. `options.origin` (`center` by default, or an edge
  or corner) is the point that stays put while the layer scales or turns. `x`/`y` take pixels or offsets from
  `options.position`; `rotate` takes degrees, absolute or relative to `options.rotation`; `opacity` multiplies
  `options.opacity`. A track overrides the same property of `options.motion`. Scale and rotate tracks need the
  layer box: an html layer has it, an image or animation needs `options.scale` as `"W:H"` pixels. Every filter
  runs on the layer's own frame and is in the on-device build (`fps`, `scale`, `rotate`, `colorchannelmixer`,
  `overlay`); a property without a track adds nothing, and templates without `animate` compile to the same
  commands as before.
  - Validation: `invalid_keyframes` for layer tracks out of order, an opacity outside 0..1 or a scale outside
    0..10, relative values on scale or opacity, a scale or rotate track on a layer whose size is unknown, and
    tracks on an input that is not a layer; an unknown track name is an `unknown_key` with the nearest name.
  - Layer tracks appear on the motion timeline as `animate` events, so the pacing lint no longer reports dead
    air over a section whose layers are moving.
  - A new packaged sample, `layer-keyframes` (`examples/motion-design/layer-keyframes.json`): a pop-in with
    overshoot, squash and stretch, a two-face flip, a needle that settles and three-depth parallax.
- A `path` graphic: a line that draws itself along any path, for a chart line with a dot riding its end, a
  circle drawn around a detail, a hand-drawn swash or a progress ring. The path is `points` (optionally
  `smooth` through them and `closed`), a `shape` (`circle`, `ellipse`, `arc`, `wave`) or an SVG `d` limited to
  M/L/H/V/C/Q/Z, in px or fractions of a `target`. It takes `thickness`, round or butt `caps`, `dash`,
  `from`/`to` (stop a ring at 75 %, or undraw), a `head` dot, and an `exit` that fades or retracts in drawing
  order. The drawing end moves by arc length, so a linear ease runs at constant speed on any shape. The stroke
  and a map of each pixel's position along the path are rasterised once at compile time (`trace:` images,
  same bytes on every platform); one `lutyuv` per output frame thresholds the map, so the reveal is
  anti-aliased and smooth on every frame with the on-device filters (`lutyuv`, `alphamerge`, `overlay`,
  `crop`, `trim`, `split`, `fps`, `fade`). Once drawn, a still of the stroke replaces the reveal. Example:
  `examples/motion-design/line-draw.json`.
- fx `burst` (marks): a one-shot radial burst from a point, the impact lines of a like-button pop or a
  "BAM!". Thin rays shoot out from `origin`, grow then shrink between an inner and an outer radius as they
  fade, with optional `dots` between them. `rays` (4–24), `radius` ([inner, outer]; by default each ray starts
  just outside the target's edge along its own direction, so a burst around a pill or a badge clears it),
  `thickness`, `length`, `spread` (180 = a half burst), `rotation` and a seeded `jitter` (each ray starts
  0–30 ms late and is ±20 % long at the default, so no burst looks stamped). It snaps: 0.4 s by default on an
  expo-out, every ray and dot gone by 70 % of the duration so nothing faint lingers, and `dots: true` puts
  few, larger dots in every other gap. Each ray is a compile-time sprite already turned to its angle
  (opposite rays share one), moved and scaled by per-frame expressions: no `rotate`, only on-device filters
  (`scale`, `fade`, `colorchannelmixer`, `overlay`). Reduced motion: the rays rest at mid travel and fade in
  and out. It is in the motion catalog, the JSON schema, the builder's animation library (with a live canvas
  preview) and `examples/motion-design/fx-burst.json`.
- fx `goo` (a fifth family, liquid): blobs that stretch, split into droplets and merge back with smooth
  gooey necks, as a solid shape in one colour (default the theme accent). Without `blobs`, a seeded
  choreography plays: the blob pops in, 1–4 droplets (`droplets`) stretch out along `angle` over `spread`,
  bounce apart, drift, run back to merge on the same frame, then the blob shrinks away (`pop: false` keeps it
  whole at both ends). `blobs` places up to eight blobs and keyframes their `x`, `y` and `r` with the layer
  tracks' `{ t, v, ease }` keys; `goo` (0–1) sets how far apart blobs still fuse. Each blob is a gaussian
  sprite placed per frame; they are united on a canvas the size of their bounding box and cut by one `lutyuv`
  threshold with a one-pixel ramp, then used as the alpha of the fill. On device; about 3.4 ms per frame for
  three droplets at 720p on one laptop thread. Reduced motion: one still blob that fades in and out. The
  builder lists it under Celebrate, with a thumbnail and a live canvas preview.
- `drip` designed transition: a wall of paint runs down over the outgoing scene in drips of seeded lengths
  with rounded ends, covers the frame at the midpoint, then the incoming scene runs down over the paint.
  `color` sets the paint (default the theme accent) and `ease` each half. The drip shape is drawn once as a
  still silhouette and scaled per frame, so it runs on device (about 13 ms per transition frame at 720p on
  one laptop thread). Every other transition lowers to the same commands as before. `goo` and `drip` are
  shown in `examples/motion-design/fx-liquid.json`.
- Glitch row tearing: `graphics[].tear` (2–24, off by default) on a `glitch` cuts the frame into that many
  horizontal bands of seeded heights and shifts each one sideways, up to 12 % of the width at intensity 1, on
  top of the RGB split and colour slices. The tear comes in 2–3 seeded bursts, nearly still between them, and
  each band holds its offset for `hold` frames (default 2, sometimes one more) before it jumps, so it reads as
  a torn signal rather than per-frame noise. 16–24 bands slice a title into thin displaced rows. It lowers to
  one `split`/`crop`/`overlay` sub-graph that is off outside the hit, and an untorn glitch compiles to the
  same filters as before.
- Iris origin, ease and rim: a designed `iris` transition takes `origin` (`{ x, y }` in frame fractions) to
  open the circle from a point of the frame, such as the icon the next scene grows out of, and now honours
  `ease` (default `linear`). The circle grows to the frame corner farthest from the origin. The mask is drawn
  per pixel at a quarter of the frame size (an `xfade` custom expression), scaled up and applied with
  `alphamerge`, which costs about 1/16 of a full-size per-pixel transition and stays on the on-device build.
  A `rim` (`"#RRGGBB"`, off by default) outlines the opening circle in the colour of the element it opens
  from, so the circle grows out of it. An iris without `origin`, `ease` or `rim` is still the built-in
  centred `circleopen`, byte for byte.
- Sheen `profile: "gloss"`: a broad, flat-topped band, twice as wide as the specular one by default, for flat
  graphics such as a badge, a pill or a button. On a flat target (`layer:<i>`, `text:<i>` or a rectangle) its
  ceiling is 0.7 instead of 0.35. Over the frame or a pane it keeps 0.35, and the new `fx_gloss_target` lint
  warns about it. The other profiles render as before.
- `examples/motion-design/fx-glitch-iris-sheen.json`: a torn title, an iris from a sun icon that grows into
  it, and a glossed premium pill with a glint.
- The motion catalog's art-direction rules cover the new layer tracks, the `path` graphic, glitch `tear`,
  iris `origin` and `rim`, and the `drip` transition.

### Changed

- fx `glint`: each star is now a 12–14 frame twinkle (scale up from 0, turn 15°, gone) instead of filling
  the pass duration, so a star no longer sits almost still on its spot for half a second; `duration` only
  has to cover the stagger. Repeated passes start at least 1.5 s apart, whatever `every` asks. The glint
  picker thumbnail and the fx gallery sheet are regenerated.
- Raw filters are allow-listed by default. A template's `filters`, input filters and map filters may use only
  file-free filters (text, boxes, fades, geometry, colour, blur, a few audio filters) with their listed option
  names and positional options; anything else is the validation error `filter_not_allowed` with the nearest
  allowed filter, and a build that skipped validation stops before any FFmpeg command. Templates that use a
  filter outside the list now need `ProjectConfig.allowRawFilters` (trusted local templates only). See the raw
  filter allow-list in the template reference.
- Browser entry: the template validator loads on demand, like the compile pipeline. It lowers every overlay
  (text, lower thirds, kinetic type, subtitles, graphics) to find where text lands, so it made up most of what a
  page loaded before its first compile, and every new graphic or effect added to it. The eager load drops from
  636 KB to 299 KB (the schemas, models, adapters and catalogs). **Breaking** for code that validates with the
  browser entry's `Template` before compiling: `await loadTemplateValidation()` (new export) first, then
  `setDescriptor`, `loadFromJSON` and `validateDescriptor` stay synchronous; before it they throw. A compile and
  `resolveTemplateEffects` (still async, same signature) load the validator themselves. The Node and React
  Native entries are unchanged.

### Fixed

- Animations settle without shaking on their last frames. A lowered easing curve that never overshoots now
  stays monotone and inside 0..1 (slope-limited pieces, clipped), so an ease-out such as `$expo` no longer
  dips past its end and pops a layer 1-2 px a frame before it lands. Overlay and drawtext motion offsets
  (`motion` rise and slide, text reveals and exits, `animate` x/y tracks, kinetic piece tracks) are rounded to
  the nearest pixel instead of truncated, so a spring that rings within half a pixel of rest holds it. In
  animated HTML cards, element scales are planned on the 0.01 grid Satori draws transforms at and a turn
  within 0.29° of rest holds it, so a springing element no longer drifts up to a pixel off its own centre.
- A `video` section with a clip and an overlay layer (HTML, image or animation) no longer fails in FFmpeg with
  "Stream specifier ':v' matches no streams". Overlays now sit on the clip instead of the silent audio track
  that muted sections (the default) add.
- A `setpts` filter with an explicit expression (the fx time shift `PTS+<at>/TB` of the sheen, leak, bloom and goo
  effects, the first-frame hold of the ambient ones) is no longer rewritten to the section speed. Only `PTS` and
  `<n>*PTS` still take `options.speed`; the shift was silently lost and those effects ran from section start.
- `trace:` and `shape:` image URLs: a wave of zero width and a denormal wavelength threw a `TypeError` while
  flattening (its step count was NaN), and numbers were read with `Number()`, so blanks, empty fields and hex
  such as `M0x10_1` were accepted. Numbers are now read strictly, a NaN length flattens to the minimum step
  count, and the paint work budgets of `trace:` and `shape:` images drop from 20M to 5M (a hostile 60 KB URL
  cost several seconds; bundled shapes use a small fraction of it).
- Browser entry: validating a template with a `global` block overflowed the stack. The build rewrote every
  `global` in the code to `globalThis`, locals and object keys included, so resolving a theme walked
  `globalThis`; only the free identifier is rewritten now. Error messages no longer read `globalThis.beats`.
- fx `confetti` and `glint`: a turning piece no longer leaves trails. Their `rotate` filled the corners of the
  turned sprite with `c=none`, which leaves whatever FFmpeg's frame pool last held there, so each piece
  smeared its earlier angles and a paper strip read as a filled square. The corners are now cleared with the
  piece's own colour at alpha 0, which also keeps the scale after the turn from pulling in a dark fringe.
- `drip` transition: `color` now only accepts a `#RRGGBB` colour or a `$color.<name>` theme token, and the
  render falls back to the default paint for any other value instead of passing it to FFmpeg as is. The
  same applies to an iris `rim` that is not a hex colour, which is now dropped. A template could otherwise
  slip FFmpeg filter syntax into the render through these fields.
- `drip` transition: a section drip without its own `color` now takes the colour of the global drip
  transition before falling back to the theme accent.
- Section `backgroundColor`: only a single colour (hex, a name, an `@alpha` suffix, a `$color.<name>` token or
  a `{{ VARIABLE }}`) is accepted, and the render refuses any other resolved value, so the colour can no
  longer carry FFmpeg filter syntax into the section's input.
- Colour fields: every colour that reaches a filter (chroma key, title card fade, text, caption, kinetic,
  graphics, layout divider, outline and shape colours) accepts a single colour token only, and the render
  refuses a resolved drawtext/drawbox or chroma key colour that is not one, so a colour can no longer close a
  quoted option or chain filters.
- Gradient background layers and the remaining colour fields named otherwise (progress tracks, highlight
  markers, celebration palettes) take a single colour token too, and the render refuses a gradient stop
  that is not one.
- Raw filter values: the render refuses file-reading option keys, a font file that is not a bare font name,
  and a value that would end its option or its filter, so a raw value can no longer read a file or add
  options. `fontcolor_expr` is passed as a plain expression value.
- Raw filters: a filter `type` must be a plain filter name, filters that read files, run commands or load
  models are refused, a scalar `value` gets the same checks as `values` (including the filters it chains),
  more file-capable option keys are refused, a dangling escape is refused, and a LUT look takes a bare
  preset name only.
- Raw filters: positional options could still reach file options with no key, so authored filters are now
  checked against an allow-list (see Changed); map pad labels are limited to streams, `@input` references and
  plain labels, `url:` LUT looks and authored graph blocks need the opt-in, and the render-time deny-list also
  refuses absolute or `..` paths in any filter option.
- Transitions: a compile that skips validation now renders an unknown transition `type` as a fade instead of
  writing the name into the filter graph.
- Raw filters: the allow-list now also holds on the descriptor the build lowers, after `$format` values,
  partial variables, declared fields and theme tokens are substituted, so none of them can bring in a refused
  filter; a `$format` block or a placeholder in a filter `type` or `value` is a validation error, a field cannot
  fill one, an input name is a plain label (also checked on every pad label at render), a scalar drawtext
  `fontfile` must be a bare font name, and the deny-list refuses a protocol prefix (`file:`, `http:`…) in an
  unescaped option value.
- Expression fields: an overlay `position`/`scale` (inputs and global animations), a `crop` effect's
  rectangle and a background layer's box only take FFmpeg expressions (numbers, names, arithmetic and
  parentheses, `:` between the parts), checked at validation and where the engine writes them into the filter
  graph, so they can no longer chain filters; an authored `values.textExpr` is refused in every mode, and an
  unsafe raw `values` entry is reported at validation.
- Grade `curvesPreset`: only FFmpeg's curves preset names are accepted, at validation and where the engine
  writes `curves=preset=…`, so it can no longer chain a filter.
- Section names: a name takes letters, digits, `_`, `-` and `.` only (no `..`), at validation and again at
  render, since it becomes output file names in the FFmpeg command and pad labels in the filter graph; a
  space, a quote or a filtergraph separator in a name could add an FFmpeg argument or splice in a graph.
  A name needs at least one letter or digit, effect sections follow the same rule, and a staged `videoUrl`
  keeps a letters-and-digits extension only (`mp4` otherwise), so none can steer a file out of the build dir.
- Overlay rotation, opacity, start and duration and layer keyframe values are checked as numbers (or
  `+n`/`-n`) where the engine writes them, for callers that skip validation; so are a layer's rotation and
  an overlay's loop `start`, `duration` and `loops`.
- React Native entry: device renders always run with `-nostdin`. The engine runs FFmpeg inside the app
  process, where it otherwise read the app's stdin and took over `SIGQUIT`, which Android sends for its
  stack dumps: a render that had written every frame could still exit 255 as if cancelled.

## [3.1.0] - 2026-10-11

### Added

- Template fonts for HTML layers. `global.fonts` declares the faces a template brings,
  `{ family, src, weight?, style? }`, one entry per weight or style; an HTML layer selects one with
  `font-family` in its `css`, and a declared family wins over a bundled family of the same name. `src` is a
  TrueType (`.ttf`), OpenType (`.otf`) or WOFF (`.woff`, unpacked to TrueType by the engine's own pure-JS
  inflate, no new dependency) file, or a base64
  `data:` URI, at most 8 MB. WOFF2 is refused with the command that converts it (Satori and HarfBuzz read
  neither WOFF2 nor its Brotli tables). Drawn text (drawtext, kinetic, captions) keeps the font registry.
- `ProjectConfig.fontDirs` (Node): read-only directories a `src` path resolves in, before the assets dir. A
  relative `src` is looked up in each in turn, an absolute one must lie inside one of them, and symlinks are
  resolved before the check. Template fonts are never fetched over the network, and the temp and build dirs
  other staged media may come from are not searched.
- A layer drawn with a template font is named by the hash of the font's bytes: the same font file gives the
  same frames, and a changed file under the same name is drawn again rather than reused.
- Validation: `font_woff2_unsupported` and `font_format` for a `src` that is WOFF2 or no font, `font_too_large`
  for an oversized data URI, and the `font_unused` advisory for a declared family no HTML layer selects.
  `templateFontErrors(descriptor, { assetsDir, fontDirs })` (Node entry) opens the files the way a render
  reads them and reports `font_not_found`, `font_unreadable`, `font_format`, `font_woff2_unsupported` and
  `font_too_large`. `loadTemplateFonts` and `templateFontSpecs` are exported from the Node and browser
  entries; `renderHtmlLayerPreview` takes the loaded faces as `templateFonts`.

### Changed

- CSS `@font-face` is still dropped, and its `html_unsupported_css` finding now points at `global.fonts`.
  `html_font_unknown` says the family is neither declared in `global.fonts` nor in the registry.
- The packaged evidence samples (`house-evidence`, `pr-evidence`, `before-after`) take LeClap's evidence look:
  ink cards, BEFORE in rose and AFTER in lavender, Oswald headlines in the brand gradient and engine motion
  (kinetic `scramble` and `cascade`, drawn rules, a `sheen`). `house-evidence` now records one `sidebyside`
  clip, BEFORE and AFTER composed side by side, instead of six sections; `pr-evidence` and `before-after`
  keep their sections and gain a `ticket` variable.

### Fixed

- Speed ramps no longer judder at constant speed. The ramp's `setpts` now rounds to whole ticks instead of
  truncating, so a source frame that lands on a half tick (a 120 fps clip at 1x) stops falling either side of
  the frame-rate conform with float noise, which cadenced 5, 3 source frames instead of 4, 4.
- Files read on the phone (React Native) keep their last bytes: the Expo filesystem adapter decoded base64 with
  its own helper, which turned the final one or two bytes of any file whose size is not a multiple of 3 into
  `0xFF`. An image inside an HTML layer (a JPEG losing its end marker) drew blank on the phone, and fonts or
  other staged files could be cut the same way. The adapter now uses the engine's shared base64 helpers.
- A muted `project_video` section (`muteSection: true`) with layers (HTML, image or animation inputs, `@video`
  maps, chroma key) no longer fails with "Stream specifier ':v' … matches no streams". The muted section
  puts its silent audio input first, so the recorded clip is input 1, but the overlay graph still read the
  video from input 0 and numbered the layers from 1.
- The phone's HTML layer page (`dist/html-rasteriser.html`) loads on older WebViews again: it called
  `Promise.withResolvers` (Chrome 119, Safari 17.4), so every HTML layer failed on an Android System WebView
  before 119 or iOS before 17.4. The page now supports Android System WebView 87+ and iOS 16.4+: its build
  targets them and it polyfills `Array.prototype.at` for Satori where missing. Rendered bytes are unchanged.
- The before/after wipe (and `split` panes) no longer stutters. A still or clip pane arrived at the image
  demuxer's 25 fps and was never conformed to the section's frame rate, so the wipe's `crop`, timed on that
  leg, drifted from the `overlay` at the output rate: the revealed picture crept a few pixels a frame, then
  snapped back every 6 frames at 30 fps. Media and clip panes now run at the section frame rate.
- Boxed caption plates draw their rounded corners row by row instead of in three coarse steps, so the corners
  no longer look pixelated when the frame is scaled up. Each plate line stays within about 25 `drawbox`
  filters: an anti-aliased version cost 77 to 193 per line and made long boxed transcripts render many times
  slower, so it was not kept.

## [3.0.0] - 2026-10-09

A motion, effects, footage, audio and agent-tooling release: HTML layers, composed sound effects, typed
template fields, auto-captions, per-format compositions and a determinism contract. Validation is stricter
and renders are no longer byte-identical to 2.5.0, hence the major version.

Upgrading from v2? See the [migration guide](MIGRATION.md#upgrading-from-v2-to-v3).

### Added

- HTML layers, on Node, in the browser and on the phone. An `inputs[]` entry of `type: "html"` takes `html`,
  `css`, `width` and `height` and lays out a card, badge, price tag or stat row in a flexbox subset of CSS
  (tag, `.class` and descendant selectors). The markup is sanitised (no scripts, iframes, forms, SVG, event
  handlers or links), `{{ name }}` placeholders are filled HTML-escaped from typed fields, variables and form
  values, and `$color.*` / `$font.*` tokens resolve in `css` and `html`. Fonts come from the registry
  (variable fonts are pinned to static weights with HarfBuzz; layers of one section may share a font); images
  must be template assets or PNG/JPEG data URIs. Satori, resvg and HarfBuzz draw the layer at 2× into a transparent PNG named by content hash
  (`html:<hash>`, cached per process), which composites as a still image, so `position`, `scale`, `start` and
  `motion` work unchanged. One pipeline (`core/html/satori-raster.ts`) runs on every host, so a layer's PNG is
  byte-identical everywhere; only where its WebAssembly comes from differs:
  - Node reads it from `node_modules`.
  - The browser engine (`compileBrowser`) takes it from the host through `BrowserCompileOptions.loadHtmlWasm`
    (the web app serves it under `/html-engine/<version>/`); the engine never fetches it from a third party.
    It loads on the first HTML layer, in lazy chunks. `renderHtmlLayerPreview(request, { loadHtmlWasm })`
    draws one layer with the advisories its render reports, for a live preview.
  - Hermes has no WebAssembly, so the React Native entry takes a rasteriser from the host
    (`registerHtmlRasteriser`). The build ships `dist/html-rasteriser.html`, one self-contained page (5.2 MB,
    the pipeline and its WebAssembly inlined) that a hidden WebView runs, spoken to with
    `createRasterSession` / `readRasterReply` (JSON messages, PNG and fonts as base64, each font sent once per
    page).

  A host with no rasteriser registered (a browser compile without `loadHtmlWasm`, a React Native host that
  registered none) refuses the template with `html_unavailable`; validators that only check templates (the
  MCP server, the CLI) accept HTML layers. Validation also fails on `html_too_large` (a side over 1920 px).
  Advisories `html_unsupported_css`, `html_unsupported_markup`, `html_font_unknown`, `html_missing_field` and
  `html_overflow` (measured in the Node geometry checks); `motionCatalog().html` lists the subset and four
  recipes. Samples: `html-card` (a listing reel), `html-testimonial` (a Reels quote card), `html-speaker` (a
  conference lower third) and `html-stats` (a square stat dashboard), in `examples/motion-design/`.

- Composed sound effects. An `sfx` cue takes a `sound` instead of an `id`: layers of `tone`, `noise`,
  `strike` and `silence` shaped by envelopes, filter chains, glides, drive, pan and sequences, with
  whole-sound saturate/crush/room/echo, bounded to 4 s and 8 layers. A pure TypeScript synth renders it,
  seeded by `global.seed` and the cue path, to `build/sfx/<hash>.wav`, mixed like a library file: the same
  sound and seed give the same file on a given platform, while Node, browsers and Hermes can differ in the
  last bit (each JavaScript engine computes `Math.sin` and `Math.exp` its own way). A note shorter than its
  attack plus release (a tick, a fast roll) stays audible, and jittered, accelerating rolls keep every hit.
  Every library sound is also a recipe (`SOUND_PRESETS`); `sound.preset` varies one by `pitch`, `length`,
  `brightness` and `room`, while `id` cues keep playing the shipped files. A sound's notes add up to at most
  32 s of audio, so its render cost stays bounded. Advisories `sound_silent`, `sound_clipped`,
  `sound_harsh`, `sound_muddy`, `sound_long`, `sound_repeated` and `sound_overlap`;
  `motionCatalog().audio.compose`; `renderSound`, `analyzeChannels`, `soundSpec` and `SoundSchema` exports.
- Typed template fields: `global.fields` declares a template's inputs (map or list of `{ name, type, default?,
  required?, maxLength?, min?, max?, options?, label?, description? }`, types text, color, url, media, number,
  enum and time). Values come from `ProjectConfig.fields`, then `default`; each is coerced by its type and
  filled into `{{ name }}` after partial expansion — a whole-string placeholder takes the typed value, so
  `"duration": "{{ HOLD }}"` lands as a number — then the slot's own schema judges it. A render fails before
  encoding on a missing required or ill-typed value; `validateTemplate(t, { fields })` checks strictly,
  without `fields` it probes. New advisories (`getFieldWarnings`, also in `getMotionWarnings`):
  `field_undefined`, `field_unused`, `field_type_mismatch`, `field_missing_required`. Node entry exports
  `resolveFields`, `assertFieldsResolved`, `coerceFieldValue` (pluggable coercers and `encode`),
  `declaredFields`, `fieldAdvisories` and `resolveTemplate`. Templates without `global.fields` are unchanged.
  Colours follow FFmpeg's grammar (`#rgb(a)` and `rgb()`/`rgba()` normalised to `#rrggbb(aa)`, names from
  FFmpeg's list, `@alpha` in 0–1); urls take http(s), data, `media://` or relative paths; a field value with
  filtergraph separators is refused in a raw filter value. Validation without values returns the authored
  descriptor; the resolved descriptor drops `global.fields`, so resolution is idempotent. A form field bound
  to a non-text declared field may omit `maxLength`.
- Auto-captions: `subtitles.transcribe: { from?, language?, model? }` asks for a section's speech as word
  timings. Transcribe once, then pin: a Node resolve pass (whisper.cpp — the `whisper-cli` binary with DTW word
  alignment, else an FFmpeg built with `--enable-whisper`) replaces the request with `subtitles.words` and records
  engine, model, language, clip digest and date in `meta.resolved.transcripts`; renders only read pinned words.
  Word times are mapped from clip to section seconds through `clip`, `speed`, speed ramps, freeze holds and kept
  take windows. The Node compile resolves an unpinned request itself; the browser and on-device engines report
  `transcribe_unavailable`. New advisories `transcript_low_confidence` and `transcript_stale` (the clip changed
  since the pin), new error `invalid_transcribe_source`, and optional `confidence` on words. Node exports
  `transcribeMediaFile`, `transcribeTemplate`, `ensureWhisperModel` (models downloaded once on explicit opt-in to
  `~/.cache/leclap/whisper`, SHA-256-verified, never bundled) and the platform-neutral `mapTranscriptWords`,
  `pinTranscript`, `transcriptSrt` (also on the React Native entry). Pins also record a fingerprint of the
  section's edits, and `transcript_edit_changed` reports a pin whose clip, speed, trim, ramp or freeze changed
  since. `CompileReporter.signal` (Node) cancels a build, transcription included.
- Template links (Node entry): `createBuilderLink`, `encodeTemplatePayload` / `decodeTemplatePayload` and
  `mediaToRebind` carry a template, compressed, in a builder URL's `#t=` fragment (never sent to a server),
  listing the media only the source machine can read (local paths, `file:`, `media://`, unsupported schemes).
  A base URL other than `https://leclap.dev` adds a warning, since that page can read the fragment.
- `applyJsonPatch(doc, operations, { maxOps })` and `parsePointer(pointer)` (Node entry): RFC 6902 JSON
  Patch (`add`, `remove`, `replace`, `move`, `copy`, `test`) over RFC 6901 pointers (`-` append, `~0`/`~1`
  escapes). Atomic (runs on a copy, the input is never mutated); rejects `__proto__`/`prototype`/`constructor`
  segments and keys and anything deeper than 64 levels; failures throw a `JsonPatchError` with a `code`, the
  failing operation's `index` and its `path`.
- `templateRevision(template)`: stable SHA-256 of a template's canonical JSON (object key order ignored),
  synchronous and platform-neutral; matches a `node:crypto` digest of the same JSON byte for byte.
- `findingLine`, `invalidTemplateText` and `summarizeErrors` (Node entry): the plain-text renderings of
  validation findings `@leclap/mcp` uses, now shared with other agent surfaces.
- Effects tour (`examples/motion-design/effects-tour.json`): a six-minute tour of every motion effect in ten chapters (chapter 5 now shows every fx primitive), first in the Effects & editing showcase (51 samples).
- `samples`: new `effects` category with 16 native samples (effects tour, FX pack, word captions, formats, kinetic fills, split layouts, right-to-left type, emoji type, beat grid, theme/roles/safe zones, footage editing, sound design, and four HTML layer samples: listing reel, testimonial, speaker card, stats dashboard).
- Determinism contract. `global.seed` roots every procedural effect. A deterministic encoder profile
  (bit-exact muxing, pinned libx264 threads) is applied to every command through one adapter tap; it is on
  by default and `ProjectConfig.deterministic: false` opts out. A render manifest is delivered through
  `CompileReporter.onManifest`. Raw filters that read the wall clock or `random()` raise the advisory
  `nondeterministic_expression` (their renders are not reproducible).
- Motion system: physical springs, cubic-bezier, the named curve set,
  `steps()` and point curves, all lowered to piecewise polynomials in `t` within 0.1%. `global.motion`
  tokens (springs, curves, durations, energy) and built-ins mirror the app's motion curves. `animate`
  keyframe tracks (`x`, `y`, `opacity`, `scale`) on positioned `drawtext`. The energy dial scales every
  travel distance. Each section chain is conformed to CFR and `noise` filters are seeded.
- Kinetic typography (`sections[].kinetic`): 14 presets (cascade, rise, drop, slide, pop,
  impact, tracking-in, typewriter, scramble, wave, highlight, counter, split, fade) laid out with real
  metrics of the bundled fonts (generated advance table) and animated per word, glyph or line as native
  `drawtext`. Accents, highlight markers, carets, seeded scramble/random order, exits, energy scaling, a
  shared baseline, and automatic wrapping and alignment. `motionCatalog()` exposes presets, defaults and
  art-direction rules for agents.
- Effects: a section `camera` (push-in, pull-out, drift, orbit, handheld presets; zoom/x/y/
  rotate tracks; beat `hits`; seeded shake; over-scanned so edges never show), animated `graphics` (flash,
  bars, underline, frame, corners, wipe, panel; frame-exact boxes), and designed transitions (`push-*`,
  `swipe-*`, `zoom-through`, `iris`, eased or spring-driven) composed from per-frame filters on the xfade
  timeline.
- Exports: `core/determinism` (hashing, seeds, manifest), `core/motion` (curves, easing, tokens, tracks),
  `ENGINE_VERSION`, `digestRenderedFile`.
- Agent-grade validation: findings carry optional `hint`, `suggestion` and `kind` (`format` = safe to
  auto-apply, `judgement` = ask the author first). Unknown keys are reported as `unknown_key` with a
  "did you mean" suggestion, including on objects that used to drop them silently; enum and unknown-type
  errors suggest the nearest value; schema and rule findings come back together, deduplicated.
- Time references: time fields accept `"<id>.start"`, `"<id>.end"`, `"50%"`, `"end - 0.5"`, `"beat:12"`,
  `"bar:3"` and `"cue:drop"`, resolved to seconds at compile time. Optional `id` on kinetic blocks,
  graphics and drawtext filters; `sections[].cues`; `global.beats` (`{ bpm, offset?, beatsPerBar? }` or
  `{ times }`). Codes `unknown_time_ref`, `circular_time_ref`, `unresolvable_time_ref`, `negative_time`,
  `duplicate_time_id`.
- Motion feedback: `motionTimeline()` and `TemplateValidator.getMotionWarnings()` (advisory
  `ease_monotony`, `front_loaded`, `stagger_too_long`, `starts_at_zero`, `transition_monotony`,
  `exit_before_transition`, `dead_air`, `tempo_flat`, each with a hint). Section `assert` (`visibleBy`,
  `before`, `inFrame`, `keepsMoving`) fails validation with `assertion_failed`. `motionCatalog()` adds a
  doctrine per genre, 10 validated scene blueprints, and a verb / `useWhen` / `avoidWhen` / `pairsWith`
  on every preset, transition and graphic.
- `global.theme`: twelve built-in themes (leclap, midnight, editorial, bold, neon, paper, sunset, ocean, mono,
  candy, retro, corporate; `fg` and `muted` at WCAG AA on `bg`, accents at 3:1) or
  `{ extends, colors, fonts, radius, motion }`; `$color.<name>[@alpha]` / `$font.<name>` resolve before
  lowering, so a themed template renders exactly like its literal version. `unknown_theme`,
  `unknown_theme_token`, advisory `accent_overuse`; `themeCatalog()`.
- `global.platform` (tiktok, reels, shorts, youtube, x, linkedin, facebook, square-feed, plus aliases):
  default orientation, captions lifted above the app's bottom UI, `loudnorm` aimed at -14 LUFS / -1 dBTP,
  and advisory `platform_ui_overlap`, `platform_duration_exceeded`, `platform_fps_mismatch`,
  `platform_orientation_mismatch`. `platformCatalog()`.
- Glyph coverage: text drawn with a bundled font that lacks glyphs fails validation with
  `font_missing_glyphs` (listing the characters and a bundled font that covers them). `pnpm generate:font-advances` also writes a per-font coverage table.
  The advance tables cover General Punctuation (curly quotes and apostrophes, dashes, ellipsis, bullet,
  primes, guillemets) and the euro sign; a character the kinetic font really lacks is reported as
  `kinetic_glyph_unmeasurable` instead of the block vanishing.

- Output QC (`ProjectConfig.qc`, `CompileReporter.onQc`, manifest `qc`): format checks (duration, frame
  count, A/V drift, pixel format, colour tags, audio present) and an optional content pass (black, frozen,
  silence, loudness, true peak) with a `verified` verdict; unmeasurable checks report "not checked".
- Render manifest `planHash`, and a Node per-section render cache (`ProjectConfig.cacheDir`, manifest
  `cache`) whose warm renders are byte-identical to cold ones.
- `loudnorm` re-checks the true peak after AAC encoding and retries with a lower ceiling (manifest
  `loudness`); it targets the delivery platform's loudness when `global.platform` is set.
- Final output on the Node/static adapters is published atomically; a render whose output is one of its
  inputs is refused.

- Per-format compositions: top-level `formats` overrides (deep-merge patches, `byId`, `remove`) and
  `{ "$format": { … } }` responsive values, resolved right after partial expansion. `ProjectConfig.format`
  picks one; validation runs per declared format, with advisories `format_crop_only` and
  `format_story_diverges`. Exports `resolveFormat`, `declaredFormats`, `usesFormats`, `FORMAT_NAMES`.
- Footage editing on `video` / `project_video`: `fit` (`cover`, `letterbox`, `blur`, `off`) with `fill` and
  cover `focus` (anchors, points, keyframed pans), `clip` in/out points, `speedRamp` presets or keys with
  `rampAudio`, `freeze` frames with an optional flash, `trimSilence` (Node `silencedetect`) and explicit
  `keep` windows, and `cutaways[]` B-roll with `a`/`b`/`mix` audio. Edited lengths drive the timeline,
  transitions, music and QC; an edited clip pads its audio only up to the edited length, so the audio never
  overruns the picture. New validation codes (including `take_edit_combination`) and advisories;
  `motionCatalog().footage`.
- `look: { preset, strength }` dials a LUT look toward the untouched footage, and `grade.lut: { url, strength? }`
  applies a user `.cube` (single `lut3d`, parsing errors name the line).
- Media probes report HDR (`pq`, `hlg`, `dolby-vision`), colour primaries and transfer, bit depth, VFR and
  rotation; HDR clips are tone-mapped to SDR on Node when the build has `zscale` and `tonemap` (read from
  the `-filters` listing of FFmpeg 7 and of FFmpeg 8 and later), otherwise the render logs
  `hdr_source_sdr_pipeline`.
- Word-timed `sections[].subtitles` from words, cues or SRT/WebVTT: phrase grouping, fit-then-balanced
  wrapping, splitting, platform safe zones, six caption styles (`clean`, `loud`, `keynote`, `documentary`,
  `boxed`, `neon`), karaoke `word` / `fill` / `pop` and a crown line, lowered to `drawtext` / `drawbox`.
  Errors `invalid_srt`, `invalid_word_timings`, `invalid_subtitle_cue`, `subtitle_font_unmeasurable`;
  advisories `caption_split`, `caption_shrunk`, `subtitle_past_end`, `caption_crown_repeated`;
  `motionCatalog().captions`. Opt-in `caption.wrap` / `caption.fit` and `kinetic[].wrap: "balanced"`.
  Karaoke styles that enlarge the spoken word (`loud`, `neon`, pop) leave room for it on both sides, and the
  line stays still as the highlight moves.
- Audio polish: `options.voice` presets (`clean`, `broadcast`, `warm`, `rumble-cut`, `room-gate`),
  `options.audioAutomation` and `global.audio.automation` (music bed, before ducking), section and global
  `sfx` from ten bundled sounds, `global.audio.sfx: "auto"` (whooshes, hits and risers from the motion),
  whole-video time references for global fields, and `motionCatalog().audio`.
- Beat analysis: `analyzeBeats`, `analyzeMusicFile` and `applyMusicAnalysis` measure tempo, the downbeat, a
  confidence and drop/build/end cues. `global.beats: { analyze: "music" }` is measured during the Node
  compile (`beats_analysis_unavailable` elsewhere); section `options.duration` accepts `{ beats }` /
  `{ bars }` (`beat_duration_needs_bpm`); advisory `beat_grid_low_confidence`.
- Motion roles: `global.motion.roles` (`micro`, `panel`, `camera`, `headline`, `accent`, `mascot`) with
  built-in defaults, `$role.<name>` tokens and `role` on kinetic blocks, graphics, drawtext filters, title
  cards, lower thirds and the camera; advisories `overshoot_overuse` and `headline_hold_short`;
  `motionCatalog().roles`.
- Section `purpose` / `role` metadata, and `meta.brief` / `meta.requirePurpose` opting into the advisory
  `section_without_purpose`.
- Motion FX: kinetic `trail` echoes, `whip-left|right|up|down` designed transitions, `glitch`, `focus`,
  `progress`, `ticker` and `bars-chart` graphics, and `lowerThird.style` (`clean-bar`, `side-rule`,
  `kicker`, `stack-bars`, `pill`); `motionCatalog().lowerThirds` and `kinetic.trail`. Whips model a 144°
  shutter: the blur follows the push's real speed, ramps in and out with the ease, is centred on its frame
  and is capped at 4.5 % of the travel axis.
- `above: true` graphics are drawn after the section's own authored `filters` and masks, so an authored mask
  or a text plate does not hide them. An `underline` and an fx on a `text:<i>` target default to above.
- Compositing: `kinetic[].fill` (gradient, texture or shimmer inside the letters, through `alphamerge`) and
  `sections[].layout` split screens and before/after wipes; errors `unknown_layout_source`,
  `layout_unsupported_section`, `layout_wipe_out_of_range`; advisory `mask_unavailable`;
  `motionCatalog().compositing`.
- Right-to-left and complex scripts: `text_shaping` follows the real build (libfribidi), such kinetic text
  animates per line (`kinetic_unit_coarsened`, `rtl_unshaped`), and the bundled `noto-arabic` /
  `noto-hebrew` fonts.
- Colour emoji in drawn text render as bundled image overlays that share the text's timing, motion and fade;
  `global.emoji` (`image`, `strip`, or `error` to fail with `emoji_unsupported`) and advisories `emoji_missing_asset`, `emoji_overlay_cap`,
  `emoji_stripped`; `resolveBundledEmoji` filesystem hook.
- Reference style: `analyzeStyle` / `analyzeStyleFile` derive a theme and style guide (palette roles with
  WCAG AA contrast, grain, pacing, motion energy, genre) from an image or clip, deterministically.
- Advisory `palette_drift` (off-palette hex colours, more than two font families) with `global.theme` set;
  `findPaletteDrift`.
- Capability doctor: `probeCapabilities()` probes the Node FFmpeg (listings plus one-frame renders, cached
  per binary and version); renders drop unusable filters with a warning and fall back to cuts without
  xfade; `TemplateValidator.getCapabilityWarnings()` returns `feature_unavailable`. `FVC_CAPABILITY_PROBE=0`
  skips the probe.
- Elastic partials: `envelope`, `syncPoints`, `jobs` / `useWhen` / `avoidWhen` on definitions, and ref
  `duration` and `align`; sync points become cues; advisory `partial_compressed`;
  `motionCatalog().partials` and `partialCatalog()`.
- Inspection (Node): `renderSnapshots`, `compareSnapshots` and `lookSnapshots` save PNG frames at
  whole-video time references, at transitions or once each section settles, with contact sheets,
  platform safe-zone shading, crops, variant and look grids, and per-format rendering. `videoTimeline()`
  places sections, motion events, beats and cues on video seconds; `searchMotionCatalog()` ranks catalog
  entries, including captions, sound effects, voice, footage, roles, compositing, lower thirds and formats.
- On-device engine: `acompressor`, `adelay`, `agate`, `alimiter`, `equalizer` and `alphamerge` join the
  filter allowlist and the build links libfribidi (rebuild the engine).

- Light and effects: `graphics[]` entries with `type: "fx"`, 13 procedural primitives lowered at output
  resolution and clipped to a `target` (`"frame"`, `"pane:<i>"`, `"layer:<i>"`, `"text:<i>"` or a
  `{ x, y, w, h, radius }` rectangle in px or frame fractions). Light: `sheen`, `leak`, `edge-glow`, `bloom`.
  Marks: `ripple` (`ring` / `tap`), `glint` (`scatter` / `corners` / `orbit`), `confetti`. Ambient (≤ 0.12,
  absent at `global.motion.energy: 0`): `bokeh`, `dust`, `vignette-breathe`, `grain`. Surfaces: `glass`,
  `resolve`. Shared fields `at`, `duration` (≤ 30 s), `ease`, `until`, `repeat`, `every`, `color` (theme
  tokens), `intensity` (0–1 of the primitive's ceiling), `seed` and `above`; omitted parameters derive from the
  target size, the theme accent, the motion energy and the seed, deterministically. Every primitive uses
  on-device filters with fallbacks (compile-time sprites without `gradients`), has a reduced-motion form, and
  is skipped with `fx_target`, `mask_unavailable` or `fx_skipped` when it cannot render. `motionCatalog().fx`
  (and `searchMotionCatalog` kind `fx`) lists each primitive's parameters, defaults and design intent from
  `FX_DOCS`; that prose is loaded lazily, outside the browser's eager load. `leak`, `bloom` and
  `vignette-breathe` dither their soft light with a fine static grain, so they do not band after libx264
  encoding at crf 23.
- Strokes: `frame`, `corners` and `underline` draw even-pixel strokes that trace from the top-left with a head
  fade and leave before `until`, and take `target`, `clearance` (24), `radius`, `trace`, `exit`,
  `exitDuration` and `contrast` (`auto` | `shadow` | `none`); `corners` adds `spread`, `underline` adds round
  `caps` and `settle`.
- Kinetic `counter`: tabular digits, locale grouping and decimal marks (`locale`, `grouping`), `overshoot`,
  an exact landing on `to`, and `to` read from the first number of the block text (`"{{ form_price }}"`) when
  omitted. Without a duration the roll lasts 0.6–1.6 s by range.
- Sameness lint on the motion feedback channel: `fx_untuned`, `effect_repeated`, `library_animation_sample`,
  `effect_off_theme`, `decor_overload`. `motionCatalog().samples` maps each library APNG to the primitives
  that replace it.
- Packaged samples: the six effect recipes (interface-focus, product-spotlight, celebration-burst,
  focus-lock, light-pass, frame-reveal) are built from engine primitives instead of APNG overlays.

### Changed

- `compile()` leaves error reporting to a reporter that takes `onError` (no console message or stack trace).
- **Breaking:** validation is stricter, so some templates that passed in 2.5.0 now fail:
  - keys that strip objects used to drop silently (section options, transitions, discriminated unions) are
    reported as `unknown_key` errors; remove or rename them (the finding suggests the nearest key);
  - text drawn with a bundled font that lacks its glyphs fails with `font_missing_glyphs`.
- **Breaking:** renders are no longer byte-identical to 2.5.0: the deterministic encoder profile is on by
  default (`ProjectConfig.deterministic: false` restores the previous encoder settings), every section is
  conformed to CFR and zooms are rendered at sub-pixel precision. Pin golden files again after upgrading.
- Five bundled app templates draw their cards with HTML layers (in the `samples` catalog too): Interview's
  lower third (name, role and an "On the record" badge in one padded box), Product Launch's offer tag, spec
  card and call-to-action pill, Web App Promo's feature chips, App Tutorial's numbered step badges and Story
  Reel's chapter cards (story progress segments and "01 / 03" above each caption, inside the Reels and TikTok
  safe zones). Field and form names are unchanged.
- Browser entry: `zod` is no longer inlined into `dist/browser.js`. It is imported from the `zod`
  runtime dependency (like `tslib`), so the host's bundler shares one copy with the app. Validation
  also no longer loads the background sugar presets or the rounded-panel PNG encoder at startup.
  Together these cut the eager load from 806 KB to 587 KB, and `Template` still validates synchronously.

### Fixed

- A letterboxed clip (`fit: "letterbox"` or `forceOriginalAspectRatio`) under an image, animation or HTML
  input keeps its bars: the overlay path cover-cropped the footage to fill the frame.
- Zooms and pans (camera rig, Ken Burns, pulse, `resolve`, `zoom-through`) no longer stutter: `zoompan`
  cropped a whole-pixel window, so a slow push-in held for one to four frames and then jumped by up to a
  pixel, sometimes backwards. Every zoom now lowers to an exact sub-pixel zoom with the same on-device
  filters, at about the same cost; a moving zoom rests at a 1.5 px over-scan that fades out by zoom 1.05, so
  eased zooms do not hold their first and last frames before a half-pixel jump.
- A cut between sections that also use designed transitions is joined with `concat`: the 0.001 s xfade shorter than a frame ended the output early on FFmpeg 6.x.
- No false text-collision warning for a global overlay on back-to-back sections (sub-millisecond overlaps are ignored).
- Node renders pass a filtergraph longer than 64 KB through a file, so a long stepped or per-frame graph no
  longer fails to spawn with E2BIG: `-/filter_complex <file>` (and `-/vf`, `-/af`) on FFmpeg 7.0 and later,
  `-filter_complex_script` / `-filter_script` on FFmpeg 6 (`ffmpeg-static`). A command FFmpeg cannot start
  (E2BIG, ENOENT) reports the system error instead of an empty failure.
- FFmpeg 8 no longer crashes on animated text sizes: a drawtext whose `fontsize` changes over time (kinetic scale presets, the karaoke word pop, `animate.scale`) is drawn as one constant-size drawtext per run of frames.
- Backslashes in drawtext text (captions, title cards, overlays, kinetic counter prefix/suffix) render
  literally instead of being swallowed; escaping is shared and verified against a real FFmpeg.
- FFmpeg 7.1+: Rec.709 tags are set through libx264 parameters, avoiding an unintended colour conversion.
- `project_video` sections whose audio is shorter than the video no longer lose video frames to
  `-shortest` (the clip's audio is padded).
- Normalisation now runs when music is enabled but no track resolves.
- FFmpeg 9 support: long filtergraphs no longer use `-filter_complex_script` / `-filter_script`, which FFmpeg 9
  removed (see above).
- FFmpeg 9: a music mix no longer loses its last 0.1 s of video. With the video stream-copied, FFmpeg 9's
  `-shortest` dropped the last frames, so the mix now ends at the planned timeline length (`-t`) on every
  release, and still reads the segment list directly. Version checks now live in `core/ffmpeg-version.ts`.

## [2.5.0] - 2026-10-03

### Added

- Versioned JSON `effect` sections with validated props and asset slots. The exported
  `resolveTemplateEffects` API runs optional preflight checks, renders effects through a host-supplied
  backend, and lowers them to ordinary `project_video` clips with bindings and provenance. The core
  does not execute React or require Remotion; resolve effect sections before calling a compile entry.
- The `ffmpeg-video-composer/samples` entry point exports `listSamples` and `getSample`, with 32
  showcase descriptors, creative direction, required clips/form fields, assets and setup requirements.
  It supports ESM and CommonJS without loading the renderer. Media and effect implementations are
  supplied separately.
- `meta.creativeDirection` records the intended audience, visual hierarchy, pacing and motion in the
  descriptor and survives schema validation.
- Configurable entrance/exit easing (`linear`, `ease-out`, `ease-in-out`, `ease-out-back`) and title-card
  line `stagger`. Back easing allows position overshoot while keeping alpha within 0..1. Omitted
  settings preserve existing animation timing.
- `{ "type": "scale", "value": "output" }` preserves aspect ratio and pads a custom scene to the
  configured output dimensions with square pixels.

### Fixed

- Unresolved effects, including those inside active nested partials, fail before platform setup or
  composition instead of reaching an unsupported segment path.
- Geometry checks use the configured title-card stagger, including empty-line handling.
- Sample asset requirements include effective font files introduced by text presets.

## [2.4.0] - 2026-09-28

### Added

- `CompileReporter.onError(error)`: called with the cause when `compile()` resolves `null`, so a
  host can report why a render failed instead of a generic "no output": the error that stopped
  the director (a failed section, an FFmpeg command it rejected, a segment it could not probe) or
  the validation error `compile()` caught itself. A failure the director reported as a bare
  string arrives as that string, not JSON-quoted.
- **`compileBrowser` takes a `loadFFmpegCore` option,** for a host that serves the ffmpeg.wasm
  core itself rather than having every visitor fetch it from unpkg (the LeClap web app now
  self-hosts it, which also keeps rendering available offline). `FFmpegWasmAdapter` takes the
  same loader as its second constructor argument, and `FFMPEG_CORE_VERSION` names the
  `@ffmpeg/core` version to serve. Without the option nothing changes: that pinned version,
  0.12.10, still comes from unpkg.
- **Any Google Fonts family, by name.** A text `font` now also accepts
  `{ family, weight?, style? }` (e.g. `{ "family": "Playfair Display", "weight": 700,
  "style": "italic" }`), resolved from Google Fonts at render time. `weight` is 100..900 in steps
  of 100 (default 400), `style` is `normal` or `italic`. Registry ids and `.ttf` filenames keep
  working unchanged, and a typo in a registry id is still a validation error rather than a network
  lookup. A family that does not exist fails the render with an error naming it — a missing font is
  never silently swapped for another face.
- **A persistent font cache (Node).** Faces resolved by family, and catalog fonts, are copied to
  `~/.cache/leclap/fonts` (override with `FVC_FONT_CACHE_DIR`), so a repeat render of the same font
  needs no network. Entries are written atomically; an unwritable directory only costs the
  re-download.
- `isFontRef`, `FontRef` and `FontInput` are exported from every entry point, and `FontRefSchema` /
  `FontInputSchema` from the Node entry.
- `TemplateValidator.getGeometryWarnings()` catches templates that are valid but visually broken,
  before anything renders. It lowers each section through the renderer's own text and box filters
  (captions, title cards, lower thirds and their badges, global text overlays, authored
  `drawtext`/`drawbox`) and reports text that runs off the frame or out of the title-safe area,
  collides with other text on screen at the same time, is drawn under a band or panel that paints
  over it, is too small to read on a phone, has too little contrast against what it sits on, or sits
  over footage or an image with no box, outline or shadow. Each finding says what to change.
  Findings are advisory: they never enter `errors` and never change `success`. At most 20 are
  returned, worst first; when more exist, the last one says how many were left out.
- Widths come from the real fonts. The Node entry exports `createBundledFontLoader` (bundled fonts
  first, then the LeClap asset catalog the renderer uses, 5s timeout per font) and
  `nodeGeometryWarnings` / `geometryApproxNote`, plus the `GeometryWarning` and `FontLoader` types.
  A finding drawn from an estimate says why: `(approx: font unavailable, width estimated)`,
  `(approx: {{ variable }} length unknown until render)` or `(approx: section duration assumed)`.
- `renderedGeometryWarnings()` (Node entry) measures text contrast from rendered pixels, on request.
  The render-free check never sees a pixel: text over a picture, under a grade or a look is only
  flagged for lacking a box, outline or shadow. This renders the sections that hold text twice — the
  second time with every glyph recoloured, so the glyphs are exactly the pixels that change — reads
  one frame per piece of text where it rests, and scores it against the pixels around it (lower
  quartile, WCAG ratio). It reports `text_low_contrast_rendered` below 3:1, and over a fixed
  backdrop (colour card, picture) it replaces the render-free contrast and over-footage findings
  for that text. It costs seconds and needs a native FFmpeg with `drawtext`; without one, or when
  the render fails, it returns the render-free findings and says why in `unavailable`. The FFmpeg it
  would render with is asked for its filter list first (once per binary), so a build without
  libfreetype is named, with what to install, instead of failing every section mid-render.

### Changed

- **`AbstractMusic.process` returns the track to mix.** It resolves `{ rc, musicPath }`: the
  track it was handed when that already covers the video, else a looped copy in the build
  directory. It no longer writes the loop over its input, so a custom `AbstractMusic` must now
  return `musicPath`; the bundled Node, browser and device adapters do.
- The browser/WASM backend cannot request a TrueType face from Google, so it now rejects a template
  that names a font by family up front, before any section is encoded, with an error listing where.
  Ship the fonts you need, or use a bundled font id or a `.ttf` filename.

### Fixed

- In the browser, a segment FFmpeg fails to write no longer passes for a fresh render. ffmpeg.wasm's
  in-memory filesystem outlives a render, so an output an earlier render left at the same path
  counted as this command's output: a failed segment "succeeded", and a clip FFmpeg couldn't read
  rendered as the previous render's clip. `FFmpegWasmAdapter` now deletes a command's output path
  before running it, unless the command also reads that path.
- A section that fails to build now fails the whole compile. The build error (an asset or font
  that can't be resolved, for instance) used to be logged and swallowed: the section rendered
  nothing, the concat skipped it, and `compile()` resolved `output.mp4` without that section.
  `compile()` now resolves `null` on the first failing section, the browser and React Native
  entries reject, and the cause is a `SectionError` whose message names the section —
  `Section "outro" failed: <cause>`. A segment whose render exits non-zero or leaves no output
  file fails the compile the same way instead of being dropped from the concat.
- Looping a background track shorter than the video no longer rewrites that track. The loop is
  written to the build directory and mixed from there. Earlier versions replaced the track in
  place — in the CLI's `assets/musics`, the MCP media library, the package's bundled tracks, or a
  device's staged copy — with a longer MP4/AAC file still named `.mp3`, so later renders no longer
  looped it. Tracks already rewritten are not repaired.
- After a failed compile in a long-lived process (e.g. `leclap render --watch`), a compile with
  music enabled but no track resolved no longer mixes the failed compile's track.
- A background track shorter than the video now loops whatever its container. The Node loop
  joined copies of the file byte for byte, which only loops a bare MP3 stream: an MP4 container
  named `.mp3` (`pop.mp3`, `point-being.mp3` and `future-bass-energy.mp3` in the bundled library,
  or a track an earlier version rewrote in place) played once and then fell silent, and an MP3
  with embedded cover art (`air-prelude.mp3`, `anxiety.mp3`, `arcadia.mp3`) failed the render,
  on device too. Both loops now repeat the track's demuxed audio alone.
- A failed FFmpeg command on Node (system FFmpeg or `ffmpeg-static`) now reports the lines
  FFmpeg failed on, instead of its whole stderr: ten lines of version banner, then a dump of
  every input and of the stream mapping, ahead of the line naming the problem. Both adapters
  run FFmpeg at `-loglevel error` and keep the last 20 lines of what it prints.
- Bundled fonts now resolve from a built `dist/` (the CLI, the MCP server, any installed consumer),
  not only when running from source.
- A bundled asset name carrying a path separator or a leading dot is no longer resolved, so a
  descriptor font such as `../../etc/passwd.ttf` cannot read a file outside the library.

## [2.3.0] - 2026-08-16

### Changed

- **`FFmpegLeclapAdapter` is renamed to `FFmpegDeviceAdapter`.** The adapter drives any
  injected `NativeEngine` and imports no app or Expo code, so the old name named the wrong
  thing; its siblings (`FFmpegNodeAdapter`, `FFmpegWasmAdapter`, `FFmpegStaticAdapter`) are
  named for how they run. Code importing `FFmpegLeclapAdapter` from
  `ffmpeg-video-composer/reactnative` must import `FFmpegDeviceAdapter` instead — no alias is
  kept. Behaviour and the `NativeEngine` interface are unchanged, so
  `createReactNativeContainer` consumers need no edit.

## [2.2.1] - 2026-08-15

### Fixed

- Partial `codecConfig` / `hardwareConfig` / `audioConfig` / `videoConfig` blocks now merge
  over the defaults instead of replacing them wholesale — a partial `audioConfig` used to
  drop `channelLayout` and fail every blank-audio section with an invalid
  `anullsrc=channel_layout=:` argument.
- `compile()` now fails when the music-mix or overlay finalize pass errors, instead of
  resolving success with a missing or half-built `output.mp4`.
- Probing a stream that carries no duration (e.g. WebM/MKV browser captures) yields `null`
  instead of `NaN`, so the declared `options.duration` fallback applies instead of the
  render aborting with "No section info found".
- Music display names with spaces or quotes no longer break the mix: staged music filenames
  are slugged, and music paths are argv-guarded before command assembly.
- `@name` map references are matched escaped, end-anchored, and longest-first — an input
  named `logo` can no longer corrupt `@logo2`, and names carrying regex metacharacters
  resolve literally instead of misfiring.
- Animated `drawtext` with numeric `x`/`y` anchors at the authored position instead of the
  frame origin, and `end={{ section_duration }}` in a filter `range` resolves to the section
  duration instead of emitting an always-false `between(t,…,NaN)` enable.

## [2.2.0] - 2026-07-27

### Added

- Effects pack: film grain and cinemascope letterbox, stylized look presets, shake and
  pulse motion effects, and section-level audio effect presets.
- `global.watermark` — a global image watermark from an upload or a URL, with explicit
  still-image handling and URL validation.
- Named render-quality tiers, with tier-aware video segment selection.
- `global.fps` on the descriptor: optional, default 30, so frame rate is a creative
  choice rather than a hardcoded engine constant.
- A generated runtime capability matrix plus a device filter capability set. Filters a
  given FFmpeg build cannot provide are now dropped (or approximated) with a warning
  instead of failing silently — closing the LGPL/on-device gap.
- Descriptor validation on the Node `compile()` path, with a `skipValidation` opt-out on
  `ProjectConfig` for callers that have already validated upstream.
- Music cross-fade is decoupled from the video transition, so the audio curve no longer
  has to match the cut.
- Gradient shapes and angles, overlay flip and easing, layer borders, and global
  animation motion.
- Entrance options for shapes and layers, accent-bar reveal sync, and transition
  duration bounds.
- Rounded panel assets.

### Changed

- **`compile()` now validates by default on the Node path.** A malformed descriptor
  fails fast with a structured summary instead of failing late inside the engine or
  rendering something wrong. Descriptors that previously compiled despite schema errors
  will now throw; pass `skipValidation: true` to restore the old behaviour.
- fps and scale defaults are centralised rather than scattered across the builder and
  the editor.
- Editor utility modules are grouped under `editor/utils`, and remaining util modules
  are renamed to kebab-case.
- Effects and section schemas are split into `effects-visual` and `section-media`.
- Library packages use function-declaration style throughout.

### Fixed

- Build state is now fully reset between compiles, so back-to-back compiles in a
  long-lived process (browser / on-device) stay independent — a leftover `videoInputs`
  entry no longer makes the next compile probe a prior build's segment.
- The music timeline uses rendered durations and hardens leg state, and stays aligned
  with transition overlaps instead of drifting against them.
- Still images loop correctly in whole-video overlays.
- Letterbox and grain edge guards.
- Segments are built from a section copy, so compiling the same descriptor twice yields
  identical commands.
- `drawbox` is centred using `iw` rather than the box width.
- Gradients freeze at minimum speed under wasm.
- Sugar is preserved in overlay graphs.

## [2.1.1] - 2026-06-29

### Added

- `TemplateValidator` (plus `ValidationResult` / `ValidationError` types) is now
  exported from the entry, so consumers can validate a descriptor without compiling.

## [2.1.0] - 2026-06-29

### Added

- `compile()` accepts an optional `CompileReporter` (`onProgress(fraction)` +
  `onLog(line)`) for live compilation progress and forwarded engine logs; the
  Node and browser entries share the same listener wiring.
- Partial-expansion mechanism and font registry now ship in the engine
  (`findFont`, `expandPartials`/`expandPartialsSafe`, exported from the entry),
  with a `TemplatePartialSchema` and an optional `partials` field on the root
  descriptor schema. Partials travel with the descriptor (`descriptor.partials`).
- Asset-source helpers (`assetBaseUrl`/`fontAssetUrl`/`musicAssetUrl`/
  `catalogAssetUrl`) resolving catalog media to the public repository.

### Changed

- Fonts and music are no longer bundled in the package — `dist/fonts` and
  `dist/musics` (~106 MB) are gone, dropping the install size to ~1 MB. Catalog
  fonts (by registry id), tracks referenced by name, and catalog media
  (`videos/…`, `pictures/…`) are fetched on demand from the public LeClap
  repository; the base URL is overridable via `FVC_ASSET_BASE_URL`. Standard font
  families still fall back to Google Fonts, and an explicit music `url` is used
  as-is.
- The package no longer depends on the private `@leclap/creative-kit`; a catalog
  supplies its shared partials by merging them into `descriptor.partials` before
  compiling.

### Fixed

- Generated type declarations: the `TextEffect` type is no longer emitted as a
  dangling `TextEffect$1` alias, so `dist/index.d.ts` typechecks cleanly for
  consumers (previously `error TS2552`).

### Removed

- Dropped unused `boxen`, `cli-spinners`, `figlet`, `gradient-string`, and
  `pino-pretty` dependencies (CLI cosmetics that moved to `@leclap/cli`).

## [2.0.0] - 2026-06-27

Stable release of the 2.0.0 line (consolidates the `2.0.0-beta.*` prereleases).

Upgrading from v1? See the [migration guide](MIGRATION.md). The npm package name
is **unchanged** (`ffmpeg-video-composer`); the `le-clap`→`leclap` rename was
internal to the monorepo and does not affect consumers.

### Added

- Multi-platform package entries: a `react-native` entry
  (`ffmpeg-video-composer/reactnative`) and a dedicated `browser` entry alongside
  the default Node entry, with native engine adapters and codec-aware segment
  rendering backed by a shared command parser.
- On-device FFmpeg engine with in-flight run cancellation (an `AbortSignal`
  cancels the native run), an iOS `xcframework` build, Android 16 KB page
  alignment, and a build-from-source orchestrator
  (`scripts/ffmpeg/build-engine.sh`) with tracked engine crate and FFmpeg
  toolchain sources.
- `TemplateDescriptorSchema` exported from the package entry for consumers that
  want to validate templates with the library's own Zod schema.
- Effect sugar: `text` (reveal / title-card / lower-third), `lut3d` colour looks,
  `chromaKey`, and `overlayMotion` effects, backed by compiler registries and
  global descriptor decorations; animated text can exit as well as reveal.
- Overlay system: overlay animations in the core engine with bundled overlay
  assets in the creative kit.
- Descriptor schema: `captureMode` / `allowedCaptureModes` (camera / screen /
  upload) on project-video sections.
- Performance: parallel segment rendering, automatic hardware H.264 encoder
  selection (VideoToolbox / MediaCodec) when available, and a perf-timer plus
  bench harness instrumenting the compile pipeline.
- bt709 colour metadata on re-encoded output, and validation that flags unknown
  caption and overlay fonts.
- Creative kit: refreshed bundled template catalog and an expanded music
  library, with tutorial / launch and square-promo templates and a flash-card
  partial.
- `CONTRIBUTING.md`, `SECURITY.md`, and GitHub issue/PR templates.

### Changed

- **Breaking:** `engines.node` now requires Node `>=24.11.0` (was `>=22.14.0`).
- **Breaking:** the CLI is no longer bundled in the core package — it ships
  separately as `@leclap/cli`.
- **Breaking:** package layout reworked for publishing — the standalone
  `compile.js` / `diagnose.js` scripts are no longer shipped (use `@leclap/cli`),
  and the `./src/index` export was dropped (the `.`, `./browser`, and
  `./reactnative` entries remain). `prepack` builds `dist`.
- **Behavior:** FFmpeg is now invoked via `execFile` (no shell), and template
  string values used as ffmpeg argv tokens (color / url / section values) reject
  embedded whitespace and NUL — a template whose value contains a raw space now
  throws instead of silently injecting extra ffmpeg arguments.
- **Behavior:** server-side remote media fetches now enforce an SSRF guard —
  private/reserved/metadata IPs are rejected, redirects are re-validated per hop,
  and non-http(s) schemes are refused.
- Performance: cut redundant finalize re-encode passes by folding single-segment
  concat and fusing the xfade + animation-overlay graphs into one pass.
- Completed the cutover to the native engine, replacing the `ffmpeg-expo` plugin
  with an NDK config plugin and removing orphaned `ffmpegArgs`.
- Configurable log level via `LECLAP_LOG_LEVEL`.
- Refreshed documentation: on-device engine references and the on-device
  compilation architecture doc.

### Fixed

- Surface the real FFmpeg error from the WASM log stream instead of the benign
  trailing `Aborted()`.
- Add silent audio to video-only clips so transitions don't abort, and cap xfade
  transition duration to prevent short-clip collapse.
- Fall back to the declared duration when ffprobe can't read a clip.
- Make the perf-timer browser-safe, derive WASM compile progress from elapsed
  time, and drop ineffective dynamic imports in the Node entry.
- Panic-safe (RAII) file-descriptor restore in engine output capture.
- Guard the postinstall build so the published package installs cleanly.

## [1.0.0] - 2025-10-11

### Added

- Custom error types with detailed FFmpeg logs.
- `dependency-cruiser` for module-graph checks.

### Changed

- Migrated the build from tsup to tsdown for faster builds.
- Improved formatter speed management (#9).
- Reworked CLI error handling and process exit codes, and removed direct
  console logging from the director's error handling.
- Upgraded dependencies; added funding metadata.

## [0.3.0] - 2025-02-19

### Changed

- Dropped the bundled `ffmpeg-static` dependency.
- Applied the stone theme to the sample template.
- Documentation: added a Mermaid architecture graph and refreshed the feature
  list.

## [0.2.0] - 2024-09-07

### Changed

- Updated template asset URLs and the bundled sample.
- Updated dependencies.

## [0.1.1] - 2024-05-03

### Changed

- Maintenance release.

## [0.1.0] - 2024-05-01

### Added

- Initial release: an FFmpeg video composer with a director/compilation
  pipeline and a sample template.
- Custom output path on compilation.
