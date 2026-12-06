# Evidence video: motion and design overhaul

Status: plan, nothing implemented. Scope: the packaged `evidence`, `evidence-dark` and `evidence-house` templates, their partials (`packages/leclap-creative-kit/src/partials/evidence-*.json`), and a reference showcase video that exercises every evidence feature.

How this was reviewed: contact sheets at 2 fps with burnt-in timecodes, plus full-size frames, of seven committed renders under `.github/pr-media/` (`evidence-video-v3`, `evidence-walkthrough`, `evidence-cursor-render`, `evidence-click-sounds`, `evidence-redact`, `evidence-from-config`, `walkthrough-focus-polish`). Picture only: the audio was not auditioned, so the sound section is a design, not a critique.

## 1. Diagnosis

The video is competent and reads as generated. The reason is not one effect, it is that every decoration the engine can do is switched on at once, on a layout that gives the chrome more room and more time than the evidence.

| #   | What                                          | Where (file under `.github/pr-media/`, timecode)                                                                                                                                                                        | Why it reads as slop                                                                                                                                                                             |
| --- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | The cards outlast the evidence                | `evidence-video-v3/leclap-shop-123-evidence.mp4`: intro 0.0 to 3.9 s, comparison 4.0 to 9.0 s, outro 9.5 to 12.3 s                                                                                                      | 5 s of proof in a 12.3 s video (41%). The film is mostly its own packaging.                                                                                                                      |
| D2  | A SaaS card floating in a glow                | Same file, 2.5 s: a 960 x 382 rounded, bordered plate, centred, over a lavender radial glow (`cards.glow`, `theme.introGlow`); pink glow on the outro at 10.0 s                                                         | Rounded card + border + radial glow + centred is the landing-page hero every model produces. Nothing is anchored to a grid.                                                                      |
| D3  | Three-stop gradient headline, on every card   | Same file, 1.0 to 3.5 s and 9.5 to 12.3 s (`cards.headlineGradient: ["#aeb2fb", "#ffa8bf", "#fff685"]`)                                                                                                                 | Lavender to pink to yellow across a title is the single strongest AI tell. Three accents in one word, before BEFORE (pink) and AFTER (lavender) even appear beneath it.                          |
| D4  | Reveal effects that leave dirty paused frames | 0.5 s in every file: the headline is half dimmed mid-cascade and the ticket reads as garbage (`iKKT&PZ7`, the `scramble` preset); outro at 10.0 s: `Mad`, then `Made with LeClap\|` with a caret (`typewriter`)         | Three text effects on one card. A client who pauses at 0.5 s sees noise. Scramble and typewriter are novelty presets, not typography.                                                            |
| D5  | The sheen                                     | `evidence-video-v3` 11.0 s, `evidence-click-sounds` 14.0 s, `evidence-walkthrough` 28.0 s; `evidence-redact/evidence.mp4` 13.0 s, where it is clipped into the card's bottom-right corner and looks like a render fault | A diagonal light sweep over a text card is stock-template shine. It has no meaning and it crosses the copy while it is being read.                                                               |
| D6  | Cross-dissolves that double-expose            | `evidence-video-v3` 4.0 s and 9.0 s, `evidence-redact` 4.0 s and 11.0 s, `evidence-cursor-render` 4.0 s                                                                                                                 | The 0.5 s `fade` lays the headline over the product page. Two layouts are readable at once; the transition says nothing about what follows.                                                      |
| D7  | Dead bands inside the panes                   | `evidence-video-v3` 7.0 s: each pane is about 592 x 446 and holds a 592 x 333 capture, so a quarter of the pane is black bars; below, 124 px carry two lines of grey text                                               | The hero is 26% of the frame area per side. Letterbox bars inside a bordered box look like a broken embed.                                                                                       |
| D8  | The walkthrough capture is a postage stamp    | `evidence-cursor-render` 5.0 to 17.5 s: the capture takes about 46% of the frame width, flanked by two darker slabs; `evidence-click-sounds` 5.0 to 11.5 s the same                                                     | The one mode with a single capture gives it less room than a compare pane pair. The slabs (letterbox against surface) read as empty placeholders.                                                |
| D9  | The spotlight greys the product               | `evidence-click-sounds` 5.0 to 8.5 s and 10.0 to 11.5 s (`motion.spotlight.dim: 0.5`, black)                                                                                                                            | A white interface under 50% black looks disabled, and it stays so for 3.5 s. The lit hole is a hard white box.                                                                                   |
| D10 | Type too small and too many voices            | `evidence-video-v3` 7.0 s: Oswald caps, Oswald labels, Rubik descriptions, Roboto Mono callout, ticket and signature; 14 px kind line and signature, 16 px callout                                                      | Four voices per frame. At GitHub's inline width (about 850 px) a 14 px line is 9 px. Tracked-out micro caps (`E V I D E N C E`) are filler.                                                      |
| D11 | The signature three times                     | `evidence-video-v3`: `Made with LeClap` in the comparison header (4.0 to 9.0 s) and typed on the outro, next to the logo mark                                                                                           | Branding on every frame of a 12 s clip is a watermark, not a signature.                                                                                                                          |
| D12 | The synthesis is a small box in a large void  | `evidence-walkthrough` 15.0 to 18.5 s (nested) and 22.0 to 25.5 s: a centred card, rows at about 16 to 18 px, a third of the card empty under the last row                                                              | The conclusion of the film is its smallest text.                                                                                                                                                 |
| D13 | Placeholder content                           | `evidence-walkthrough` 8.0 to 14.5 s: SMPTE colour bars stand in for a capture; `evidence-redact` holds one static form for 6.5 s with nothing moving                                                                   | Test bars in a film about a product. A fixture is fine in a test, not in the reference media.                                                                                                    |
| D14 | Uniform timing                                | Tally of `evidence-cards.json`: `ease-out-cubic` 18 times, `$expo` 11 times, `rise` 11 times, duration 0.5 s 11 times, delays spread from 0.1 to 1.6 s                                                                  | Everything rises by the same amount on the same curve for 1.6 s. No hierarchy: the kind line arrives with the weight of the headline.                                                            |
| D15 | An empty first half second                    | 0.0 s in all seven files: an empty outlined plate before anything is drawn                                                                                                                                              | `global.cover` should replace frame 0 with the settled card; the sampled files do not show it. Confirm on a fresh render, and fix or remove the dependence on it (see T1: nothing starts empty). |

What already works and stays: the cursor (spring smoothing, quarter-pixel glide, press, ripple), the highlight ring on the capture, the before/after colour coding, the redaction, the copy-fit refusal (`html_text_overflow`). The craft is in the engine; the template buries it.

## 2. Design direction

**Point of view: the editorial slate.** Swiss typography for everything that is not footage, Apple keynote demo grammar for everything that is. Two reasons. First, the product is a clapperboard: a slate is a typographic object (scene, take, one rule), flush left on a grid, and `cards.style: slate` already names it. Second, a keynote demo has exactly this job: one screen, one pointer, one thing changing, the camera going to it. Both lineages work by subtraction, which is what this needs.

The rule that drives every decision below: **the capture is the hero; type is the caption; the brand signs once.**

### Type

Two families and one utility face, each with one job.

| Role                                             | Face                         | Size at 1280 x 720 | Notes                                                      |
| ------------------------------------------------ | ---------------------------- | ------------------ | ---------------------------------------------------------- |
| Headline (intro, outro, synthesis title)         | Oswald 500, caps             | 72 / 76            | One line, flush left, solid `theme.ink`. No gradient.      |
| Pane title, step caption                         | Rubik 500                    | 28 / 34            | Sentence case.                                             |
| Summary, description, synthesis point            | Rubik 400                    | 24 / 32            | Two lines at most.                                         |
| Identifiers: ticket, viewport size, step counter | Roboto Mono 400              | 22 / 28            | Only for literal identifiers. Never for prose or callouts. |
| Badge (BEFORE / AFTER)                           | Oswald 500, caps, tracking 1 | 22                 | The only filled accent shape.                              |

Floor: **no text under 22 px** (14.6 px at an 850 px inline player). No tracked-out micro caps.

### Colour: an accent budget

Surface `#141416`, ink off-white, one muted grey. Three accents with fixed meanings:

- **Pink `#FF8AAE` means before.** Badge and ring of the before side only.
- **Lavender `#7C83FD` means after.** Badge, ring and callout of the after side only.
- **Yellow `#FFF685` means now.** The click ripple and the active step tick. Nothing else.

Budget: at most two accent hues in a frame, at most one accent area larger than a badge, zero accents on the intro headline. The brand gradient appears once, in the logo mark. No glow, no sheen, no glass.

### Grid and safe areas

12 columns, 64 px side margins (5%), 16 px gutters, 48 px top and bottom, 8 px baseline. Everything is flush left to column 1; nothing is centred except the logo beat. Today `layout.padding` is 32 and `watermark.margin` 24: both inside the title-safe band.

Area targets: a compare pair covers at least 55% of the frame, a walkthrough capture at least 60%, and a pane hugs its capture (no bars inside a pane).

### Motion language

Five named moves, mapped to tokens the engine already has (`docs/template-configuration.md`, motion tokens and roles):

| Name       | Used for                        | Curve                                     | Duration     | Properties                                                            |
| ---------- | ------------------------------- | ----------------------------------------- | ------------ | --------------------------------------------------------------------- |
| **Arrive** | Text and marks entering         | `$expo` (`cubic-bezier(0.16, 1, 0.3, 1)`) | 0.5 s        | Opacity 0 to 1, a 12 px rise, a blur clearing from 6 px. Whole lines. |
| **Leave**  | Anything exiting                | `cubic-bezier(0.4, 0, 1, 1)`              | 0.25 s       | Opacity only. Exits are half an entrance and never travel.            |
| **Camera** | Zoom, focus travel, pane push   | `cubic-bezier(0.65, 0, 0.35, 1)`          | 0.7 to 0.9 s | Scale and position together. Never linear, never under 0.6 s.         |
| **Mark**   | Highlight ring, rule, step tick | `$smooth`                                 | 0.35 s       | Drawn along its path (`highlight.trace: path`).                       |
| **Cut**    | Between two shots of footage    | none                                      | 0            | A hard cut. Footage to footage never dissolves.                       |

No overshoot anywhere (`$bouncy`, `$juicy`, `ease-out-back` are out). No `scramble`, `typewriter`, `cascade` by word, or any reveal that masks or dims part of a line.

Choreography:

1. **One thing moves at a time.** One primary mover (camera, or cursor, or a text group) and at most one secondary (a mark). When the camera moves, the cursor has landed. When text arrives, the footage is frozen or has not started.
2. **Stagger by rank, three at most.** Headline, then 0.08 s (`$stagger` is 0.06; use 0.08), then the supporting line, then the legend. The kind line and the ticket do not animate: they are there on the first frame. A whole entrance ends within 0.9 s.
3. **Read after settle.** The reading clock starts when the last element has arrived.
4. **Content leaves before the cut.** A card's text plays Leave in its last 0.3 s, the surface holds for 2 frames, then the footage starts. No frame ever shows two layouts (fixes D6 without a new transition). The one exception is the clap cut (section 2a).
5. **Transitions mean something.** Card to footage: leave, then cut. Viewport to viewport: cut. Whole capture to detail: camera. Before to after in one pane: wipe. Footage to synthesis: the footage dims to surface (0.3 s), then the points arrive.

### Sound that serves the cut

Three sound classes, and silence stays a valid house choice.

- **Bed** (`music`): `0.10`, in under the intro, ducked 6 dB under the jingle and the clap (`sidechaincompress` is on device), out over the outro's last second.
- **Clicks** (`cursor.click.sound`): the engine's own 40 ms tick at about -24 dBFS. They are the only sync sound inside footage.
- **One clap** (`audio.clap`): on the cut from the intro to the first shot, not floating at `end - 1`. It is the slate closing, in sync with the stick of the signature move (section 2a): the brand's one audible signature.

No whooshes, no risers, no sound on text.

### Rhythm

- Reading: **at most 3 words per second**. Hold = 0.5 s + 0.35 s per word, never under 1.2 s, counted after settle. An 8-word caption holds 3.3 s.
- Walkthrough captions: 8 words at most. Pane titles: 5. Callouts: 4.
- Beats per section: intro 3 (headline, summary, legend), compare 5 (play, freeze, mark, callout, camera), walkthrough 1 per step, synthesis 1 per point, outro 2.
- Share: cards (logo, intro, synthesis, outro) take at most 30% of the runtime; footage at least 70%. Intro `2.8` s, outro `3.2` s.

## 2a. Signature move

Subtraction alone gives a clean video, not a recognisable one. The film needs one gesture nobody else has, used so rarely it stays an event. All timings are frames at 30 fps; `C` is the first frame of footage.

### Candidates

**A. The clap cut.** The intro slate carries a clapper stick: a 420 x 20 px bar hinged at its left end on the slate's rule (x 64), open at 26° (the angle of the logo's stripes), five stripes in ink and off-white. It closes, and the contact is the cut.

| Frames         | The stick                                                          | Curve                                          | Everything else                                   |
| -------------- | ------------------------------------------------------------------ | ---------------------------------------------- | ------------------------------------------------- |
| 0 to `C-10`    | Rests open at -26°, drawn from frame 0                             | none                                           | The slate arrives and is read; the stick is still |
| `C-9` to `C-7` | Anticipation: lifts from -26° to -31° (3 frames)                   | `ease-out-quad`                                | Text holds still, fully opaque                    |
| `C-6` to `C-2` | Falls from -31° to 0° (5 frames); the last frame travels about 12° | `cubic-bezier(0.55, 0, 1, 0.45)` (gravity, in) | Holds still                                       |
| `C-1`          | Contact: flush on the rule at 0°. One frame, no bounce, no squash  | none                                           | Holds still                                       |
| `C`            | Gone: hard cut to the first shot, footage already playing          | Cut                                            | The clap sound's transient lands on `C-1`         |

**B. The stripe wipe.** Nine bands leaning 26° open across the frame in a wave from the left, the web app's "slate stripes" theme switch (`apps/leclap-web/src/lib/slate-wipe.ts`). Each band opens over 10 frames on `$expo`, one frame after its neighbour: 18 frames in all, with the card under the bands and the footage through them. Nothing else moves.

**C. The handover line.** A 416 x 2 px hairline under the headline tells "before, then after": it draws left to right in pink over 10 frames (`$smooth`), holds 6, then lavender overtakes it from the left over 10 frames on the same curve and stays. The same line returns as the timer of each compare hold.

### Pick: A, the clap cut

- It is the logo's own gesture, and the product already does it: the web player claps as playback starts (`DESIGN.md`). The evidence video would share a motion with the app instead of inventing one.
- It is picture and sound in sync, which no reveal effect can be: one transient on one frame. That is what makes it recognisable with eyes off the screen.
- It motivates the most important cut in the film, from words to proof. "Slate, clap, take" is how footage has always been introduced.
- It is 9 frames, one rigid part, and it ends on a cut: nothing lingers, nothing to tire of.

B is a transition-pack wipe with nine movers, and it double-exposes card and footage, the defect of D6. C is an underline: tasteful, invisible at a glance. C's idea survives without motion in the colour discipline (pink is before, lavender is after).

### Where it recurs

Three appearances, only one of them the full gesture:

1. **Intro to first shot: the clap cut**, complete, with sound. Once per video. This cut is the one exception to "content leaves before the cut": the slate does not fade, the stick closes on it.
2. **Outro: the answer.** The stick lies closed on the outro's rule from the section's first frame; after the headline has settled it opens from 0° to -26° over 12 frames on `$expo`, silent, and holds open through the last frame. The video ends in the logo's pose.
3. **Poster and frame 0: the still.** The open stick on the slate, not moving.

Never between viewports, never on the synthesis, never on a hold. With `cards.intro: false` there is no clap: the gesture belongs to the slate. With no sound configured it plays silent and still reads.

### Build

Template only, inside the on-device filter set:

- The stick is one `html` input of `evidence_intro` and `evidence_outro` (a 420 x 20 box, the stripes a CSS `repeating-linear-gradient` at 26° in `theme.ink` and `theme.surface`, a 6 px hinge dot in `theme.neutral`).
- Its motion is a `rotate` track in `options.animate` with `options.origin: "left"` ([layer keyframes](../template-configuration.md#layer-keyframes-optionsanimate)): keys at `end - 0.333` (-26), `end - 0.233` (-31), `end - 0.067` (0), with the two curves above as each key's `ease`. It lowers to `fps`, `scale`, `rotate`, `format`, `colorchannelmixer` and `overlay`, all LGPL and already audited.
- The cut: the intro's boundary with the first viewport takes no transition (T8).
- The sound: the existing `audio.clap`, with `at` moved from `"end - 1"` to the contact frame (`"end - 0.033"`), and the file's transient trimmed to its first sample.
- New keys: `cards.stick: true | false` (house default `true`, `false` in `evidence` and `evidence-dark`) and `cards.stickAngle` (26); the audio stays `audio.clap`. No new primitive.
- To verify before committing to it: that `rotate` about `left` keeps a 20 px bar's edge clean at 12° per frame (the `rotate` filter is bilinear; if the edge shimmers, render the layer at 2x and scale down), and that an arbitrary `cubic-bezier` is accepted as a key's `ease`. No motion blur: a one-frame smear would dirty the paused frames.

### Checking it on paused frames

- Frame 0 and the poster: stick open at 26°, stripes crisp, hinge on the rule at x 64.
- `C-7`: the highest point, 31°. `C-4`: mid-fall, one sharp stick, no ghost. `C-1`: flush on the rule, the slate text unchanged and fully opaque. `C`: footage only, no stick, no trace of the card.
- Stepping `C-9` to `C`: the stick is the only pixel change on the slate.
- Sound: the peak of the audio falls within one frame of `C-1` (read it with `astats` on the host).
- Outro: 12 frames from closed to open, then at least 45 still frames to the end.
- Count across the whole video: one closing, one opening.

## 3. Feature-to-screen map

The showcase: **SHOP-482, "A cart you can finish"**, on the Moo Mug shop. About 53 s, 1280 x 720, 30 fps, four viewports (the maximum). Every capture is a real recording of a working page with real copy.

### Shot list

Timecodes assume the durations of section 3's content file and a 0.25 s overlap between sections.

`freeze.at` is read on the section's timeline, after the slow-motion stretch: with `slowmo { at: 2.4, span: 1 }` at half speed the stretch adds 1 s, so the desktop's `freeze.at: 4.3` lands 3.35 s into the capture, with the drawer fully open (3.4 froze it half open, at 2.9 s of capture). The PR 1 captures fixed the freeze times below: desktop 4.3, checkout 3.4.

| TC               | Shot                                                                                                          | Features shown                                                                                                                                                            | Motion                                                                                                                                                   | Sound                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 0:00 to 0:03.2   | Logo beat on the surface colour; the mark travels to the top-left corner                                      | `cards.logoBeat` (media, `until`, `text`, `mark`), `cornerMark`, house brand from `leclap.config.json`                                                                    | The logo animation plays; the mark moves on Camera (0.6 s) to where every later shot draws it                                                            | Jingle (`logoBeat.audio`); bed fades in under it |
| 0:03 to 0:05.7   | Intro slate, flush left: ticket (mono), headline, summary, BEFORE and AFTER legend                            | Intro card, `ticket`, `summary`, `sides.*.badge` and `chip`, brand theme (`brand.theme` from `leclap brand <url>`), house fonts                                           | Headline, summary, legend Arrive in rank order (0.9 s total); hold 1.6 s; the stick claps shut on the cut (2a)                                           | Bed. Clap on the cut out                         |
| 0:05.5 to 0:15.7 | **Compare, desktop.** Two panes hugging their captures, both playing in step; a cursor on each                | Compare mode, `sides[].cursor` on both panes, custom cursor image (`cursor.skin: { image, hotspot }`), `cursor.motionBlur`, click sounds                                  | Cut in. Footage plays 2.4 s. The before click bumps a counter; the after click opens the drawer                                                          | Two clicks, 0.2 s apart                          |
|                  | The drawer opening, slowed                                                                                    | `slowmo: { at, span }`, `motion.slowmo.factor`                                                                                                                            | Half speed for 1 s of capture; cursors slow with it                                                                                                      | Bed only                                         |
|                  | Freeze on the change (`freeze.at: 4.3`, after the stretch)                                                    | `freeze.at`, `hold`, `highlight` on both sides, `callout`, `motion.zoom.target: highlight`                                                                                | Freeze. Rings draw along their path (Mark, pink then lavender, 0.15 s apart). Callouts Arrive. Then one Camera push onto each highlight; hold; pull back | Silence under the hold (bed ducked)              |
| 0:15.5 to 0:23   | **Compare, phone.** Two portrait captures as phones, copy in the outer columns                                | `orientation: "portrait"`, `labels.position.portrait: "column"`, `layout.portrait`, `layout.ring`, per-viewport cursor (`skin: "dot"`, `click.sound: "off"`), `spotlight` | Cut in. A touch dot taps; freeze; the spotlight eases in at dim 0.3 around the pinned button                                                             | No clicks here: the override, audibly            |
| 0:22.8 to 0:31.8 | **Compare, checkout.** The form before and after; the email is typed, the email and card number are pixelated | `sides[].redact`, `redact.block`, `cursor.follow: "page"` (arrow, hand, I-beam), viewport cursor override (`skin: "arrow"` over the house image)                          | Cut in. The I-beam appears over the field as the cursor crosses it; typing; freeze at 3.4; ring on the new inline error; callout                         | One click on focus                               |
| 0:31.5 to 0:45.5 | **Walkthrough, desktop.** One capture, full stage, a lower-third caption with `1/4` to `4/4`                  | `mode: "walkthrough"`, `steps` (four, with `focus`), `motion.focus: "zoom"`, `cursor.synthesize`, motion blur on the long glide                                           | Per step: caption Arrives, cursor glides (0.6 s) and clicks, then Camera pushes to the region; pulls back on the step without `focus`                    | A click per step                                 |
| 0:45.3 to 0:50.4 | Synthesis: the last frame dims to surface; title and three numbered points, full grid width                   | `synthesis.title`, `synthesis.points`                                                                                                                                     | One point Arrives per beat (1.3 s apart); nothing else moves                                                                                             | Bed                                              |
| 0:50.1 to 0:53.3 | Outro slate: headline, subtitle, signature once; optional receipt line (Q4)                                   | Outro card, `outro.subtitle`, `outro.signature`, `outro.summary`                                                                                                          | Headline and subtitle Arrive; the stick opens (2a); hold 2 s on the logo pose                                                                            | Bed out over the last second                     |

### Features that live around the video

| Feature                 | Where it shows                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Poster (`--poster`)     | `poster.at` on the desktop hold with both rings and callouts drawn; `poster.style: "player"`. It is the image of the showcase PR and of `docs/evidence-video.md`.     |
| PR block (`--pr-block`) | The showcase PR's own description is the generated `out/evidence.pr.md`, unedited apart from the two URLs.                                                            |
| Manifest and QC         | `--manifest --qc` run in the showcase's render script; the PR links the manifest and pastes the QC lines. Optionally the outro's receipt line (Q4).                   |
| `leclap brand <url>`    | The showcase's `brand/brand.theme.json` is generated by the command, committed, and named by `brand.theme` in `leclap.config.json`.                                   |
| Music as a file         | The showcase uses a library `track`; a second, 12 s variant render with `music.src` covers the file form in the docs.                                                 |
| Wipe reveal             | Not in the main cut (four viewports are taken). A variant of the checkout viewport with `reveal: "wipe"` is rendered for the docs; confirm it composes with `redact`. |

### Content shape

```jsonc
// leclap.config.json (house)
{
  "brand": { "logo": "assets/brand/logo.png", "icon": "assets/brand/icon.png", "theme": "brand/brand.theme.json" },
  "project": { "name": "kiln & co." },
  "evidence": {
    "cards": {
      "logoBeat": {
        "media": "assets/brand/logo-intro.gif",
        "duration": 3.2,
        "until": 2.4,
        "audio": "assets/brand/jingle.m4a",
        "mark": { "…": "…" },
      },
    },
    "watermark": null,
    "cornerMark": { "url": "assets/brand/mark.png", "position": [64, 48], "width": 48 },
    "music": { "volume": 0.1 },
    "cursor": {
      "skin": { "image": "assets/cursors/pointer.png", "hotspot": [3, 2] },
      "motionBlur": true,
      "click": { "sound": true },
    },
  },
}
```

```jsonc
// content.json (this pull request)
{
  "ticket": "SHOP-482",
  "summary": "Add to cart opens a drawer you can check out from",
  "intro": { "headline": "A CART YOU CAN FINISH" },
  "outro": { "headline": "REVIEW THE CART DRAWER", "subtitle": "Start with the button, then the checkout form" },
  "music": { "track": "afterword-zen-lofi" },
  "viewports": [
    {
      "name": "desktop",
      "clipSeconds": 6,
      "freeze": { "at": 4.3 }, // read after the slow-motion stretch: 3.35 s of capture
      "hold": 3.2,
      "slowmo": { "at": 2.4, "span": 1 },
      "sides": [
        {
          "capture": "raw/desktop-before.webm",
          "cursor": "raw/desktop-before.cursor.json",
          "highlight": { "…": "…" },
          "callout": "Only the count moves",
          "pane": { "title": "A link nobody sees" },
        },
        {
          "capture": "raw/desktop-after.webm",
          "cursor": "raw/desktop-after.cursor.json",
          "highlight": { "…": "…" },
          "callout": "The cart opens",
          "pane": { "title": "One obvious button" },
        },
      ],
    },
    {
      "name": "phone",
      "orientation": "portrait",
      "clipSeconds": 5,
      "freeze": { "at": 2 },
      "hold": 2.6,
      "spotlight": { "…": "…" },
      "cursor": { "skin": "dot", "click": { "sound": "off" } },
      "sides": [
        { "capture": "raw/phone-before.webm", "cursor": "…", "pane": { "title": "Hidden under the copy" } },
        { "capture": "raw/phone-after.webm", "cursor": "…", "pane": { "title": "Pinned in reach" } },
      ],
    },
    {
      "name": "checkout",
      "clipSeconds": 6,
      "freeze": { "at": 3.4 },
      "hold": 3,
      "cursor": { "skin": "arrow", "follow": "page" },
      "sides": [
        {
          "capture": "raw/checkout-before.webm",
          "cursor": "…",
          "redact": [{ "x": 412, "y": 300, "w": 320, "h": 28 }],
          "pane": { "title": "Errors after submit" },
        },
        {
          "capture": "raw/checkout-after.webm",
          "cursor": "…",
          "redact": [
            { "x": 412, "y": 300, "w": 320, "h": 28 },
            { "x": 412, "y": 420, "w": 260, "h": 28 },
          ],
          "highlight": { "…": "…" },
          "callout": "Checked as you type",
          "pane": { "title": "Errors where they happen" },
        },
      ],
    },
    {
      "name": "tour",
      "mode": "walkthrough",
      "clipSeconds": 14,
      "cursor": { "synthesize": "on" },
      "steps": [
        { "at": 0.6, "text": "Add to cart is one button", "focus": { "…": "…" } },
        { "at": 1.6, "text": "The drawer opens in place", "focus": { "…": "…" } },
        { "at": 6, "text": "Quantity edits without a reload" },
        { "at": 10, "text": "Check out is one click away", "focus": { "…": "…" } },
      ],
      "sides": [{ "capture": "raw/tour.webm" }],
    },
  ],
  "synthesis": {
    "title": "In short",
    "points": ["Add to cart is a real button", "The drawer keeps you on the page", "Checkout validates as you type"],
  },
}
```

Planned length: 3.2 + 2.8 + 10.2 + 7.6 + 9 + 14 + 5.1 + 3.2, less 7 overlaps of 0.25 s: about 53 s.

### Implementation notes (PR 1)

PR 1 committed the showcase in `examples/evidence-showcase/`: the captures, cursor tracks and house assets as plain blobs (`raw/`, `media/`, the `.gitattributes` rule beside `examples/showcase/media`), `record.ts` to re-shoot them, and `rig.ts`, which renders from the committed files only and writes the baseline to `.github/pr-media/evidence-showcase-baseline/` (the mp4, 24 fixed moments in three sheets, `moments.json`, the per-section sheet). A re-run from a clean checkout is byte-identical. Section 3 as it rendered differs from the plan in these points (the review added the tenth):

| #   | Gap                                                                                                                                                                                                                                                                                                          | Closed by                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | No `brand.theme`: `leclap brand <url>` reads public HTTPS hosts only, not the local demo shop. The house dark theme is used.                                                                                                                                                                                 | **No owner.** Needs `leclap brand` to accept a local file or URL, or a hand-written theme file; to decide before PR 7.                |
| 2   | A logo beat with `media` drops the music bed (`music_bed_ignored`): the showcase has the jingle and clicks only, and QC reports 93% silence.                                                                                                                                                                 | T9, PR 6.                                                                                                                             |
| 3   | `motion.zoom.target` is video-wide: every compare side needs a highlight (added to the phone and the checkout before side), and the walkthrough, which has no hold, still gets the "a side of viewport 3 has none" warning.                                                                                  | PR 4 (T5): a per-viewport target, or the rule skipping walkthroughs. Template or engine work; not in T5's text yet.                   |
| 4   | `freeze.at` is read after the slow-motion stretch; the planned times froze the desktop with the drawer half open and the checkout late.                                                                                                                                                                      | Fixed in this plan (desktop 4.3, checkout 3.4).                                                                                       |
| 5   | `cornerMark` at [64, 48] sits on today's header ticket line in every compare and walkthrough frame (the showcase sets `header.icon: null` to avoid a second clash).                                                                                                                                          | T4, PR 4 (the grid and the 64 px margin).                                                                                             |
| 6   | `spotlight` is per viewport, not per side: on the phone it lights the after's pinned button region on both panes, and the hold zoom hides most of it.                                                                                                                                                        | **No owner.** Closest is PR 4 (T5's hold choreography); needs a per-side region or a decision that zoom and spotlight don't mix.      |
| 7   | Synthesized clicks land at a fixed 40% / 45% of the step's `focus`, so the focus regions are built around the click points, not framed for the zoom; the last step zooms onto the checkout page's order summary.                                                                                             | **No owner.** PR 5 (T6) touches the walkthrough camera but not the click point; an explicit `steps[].click` point would belong there. |
| 8   | Small highlights ("Cart (1)", "add to cart") zoom to 4x and turn soft at the hold.                                                                                                                                                                                                                           | PR 4 (T4/T5): a zoom cap, or larger highlights once the panes hug the capture.                                                        |
| 9   | `poster.at`, the `--pr-block` description, the 12 s `music.src` variant and the wipe checkout variant are not rendered by the rig.                                                                                                                                                                           | PR 7, as planned.                                                                                                                     |
| 10  | Frame 0 flashes a poster-like still (the finished intro card) that frame 1 replaces with the logo beat's dark first frame: the video opens on a jump, not an entrance. The rig's `f1 first motion` moment, next to `start`, shows it on every baseline.                                                      | PR 3 (T3, the cards): frame 0 must be the first frame of the entrance.                                                                |
| 11  | The kinetic intro does not draw its static elements on frame 0: the plate fades over 0.3 s, the head rises at 0.4 s, the rules draw at 0.45 s and 1.35 s, the ticket scrambles at 0.7 s. The timings are hard-coded in the kinetic variant of `evidence-cards.json`, not house keys, so PR 2 (T1) left them. | PR 3 (T2/T3, the editorial cards: kind line and ticket static).                                                                       |
| 12  | The synthesis plate fades in over 0.3 s (`cardMotion` in `evidence-synthesis.json`): its first frames show a half-drawn card. Found in PR 2 (T1, "every section draws its static elements on frame 0").                                                                                                      | PR 5 (T7, the synthesis on the grid with no box).                                                                                     |

## 4. Template changes

`evidence` and `evidence-dark` are other repositories' defaults: their pixels change only where the present output is a defect (T1, T4's bars, T6). The direction lands in `evidence-house`, which is LeClap's own look (Q2).

| #   | Change                                                                                                                                                                                                                                                                                                                      | Files                                                                                                                       | Kind                                                                                 | Compatibility                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | **Subtract.** House defaults: `cards.glow: false`, `cards.sheen: false`, `cards.headlineGradient: null`, `header.signature: null`, `theme.letterbox` equal to `theme.surface`, `motion.spotlight.dim: 0.3`, `highlight.trace: "path"`, `cursor.click.color: "#FFF685"`. Every section draws its static elements on frame 0. | `templates/evidence/evidence-house.json`                                                                                    | Template only                                                                        | Each key still exists; a repository that liked the old look sets them back.                                                              |
| T2  | **`cards.style: "editorial"`**: intro, outro and title slate on the grid, no plate, no border; the kind line and ticket static; headline, summary and legend on Arrive; text plays Leave before the section ends. House default. `kinetic` stays as it is.                                                                  | `partials/evidence-cards.json` (new variant sections), `partials.generated.ts`, both schema JSONs, `evidence-house.json`    | Template only, if T3 needs no engine work                                            | New enum value. `card`, `kinetic`, `flat`, `document`, `slate` untouched.                                                                |
| T3  | **The Arrive reveal**: opacity, 12 px rise, blur clearing. First try the existing focus-in surface effect (`schemas/fx-surface.schemas.ts`) targeted at `text:N` over a kinetic `fade`. If the cost per HTML layer is too high, add a kinetic preset `focus`.                                                               | `partials/evidence-cards.json`; or `schemas/kinetic.schemas.ts`, `editor/presets/kinetic.ts`                                | Template only, else engine                                                           | **LGPL:** `gblur` is in `DEVICE_FILTERS`. Fallback without it: fade and rise. Add the case to `tests/lgpl-filter-audit.test.ts`.         |
| T4  | **Panes hug their capture.** The pane takes the capture's aspect; the label row, the pair and the text block are centred as one group in the frame; `layout.padding: 64`. Type floor: `text.descSize: 24`, `callout.fontSize: 22`, callout in `theme.bodyFont`.                                                             | `partials/evidence-comparison.json`; `editor/presets/layout-comparison.ts` if the pane box cannot be derived in the partial | Likely a small engine change (a `layout.fit: "hug"` value)                           | `contain` and `cover` unchanged. House opts in.                                                                                          |
| T5  | **Hold choreography.** Order inside the hold: ring (before), ring (after) 0.15 s later, callouts, then the camera. `motion.zoom.delay: 0.9`, `motion.zoom.ramp: 0.7`, `callout.delay: 0.5`, `highlight.delay: 0.15` and a new `highlight.stagger` (0.15) for the second side.                                               | `evidence-house.json`, `partials/evidence-comparison.json`, `editor/presets/layout-comparison-marks.ts`                     | Template, plus a small engine key (`highlight.stagger`)                              | Default `0`: no change elsewhere.                                                                                                        |
| T6  | **Walkthrough stage.** The capture fills the grid (1152 px wide or the full stage height); the caption is a lower third on the grid, 28 px, with the counter in mono and one tick per step, the active one in yellow. House `motion.focus: "zoom"`.                                                                         | `partials/evidence-walkthrough.json`; `editor/presets/layout-walkthrough*` if the stage size is engine-owned                | Template first                                                                       | The four-step limit stays. Caption copy boxes stay checked by `html_text_overflow`.                                                      |
| T7  | **Synthesis on the grid.** No box. Title 72 px, points 32 px, numerals in mono, one point per beat. Duration from the reading rule instead of the fixed 3 / 3.9 / 5.1 s.                                                                                                                                                    | `partials/evidence-synthesis.json`                                                                                          | Template only                                                                        | Duration changes for the house only; other templates keep the table.                                                                     |
| T8  | **Leave before the cut.** House `transition: { "type": "fade", "duration": 0.25 }` between surfaces that are already empty, and no transition between two viewports (a cut).                                                                                                                                                | `evidence-house.json`, the section list of the three shells                                                                 | Template only if a per-boundary transition can be expressed; else a small engine key | The global `transition` key keeps its meaning.                                                                                           |
| T9  | **Sound mix.** The logo beat's jingle, the bed and the clicks coexist: today `cards.logoBeat.audio` is "the video's only sound". Duck the bed under jingle and clap. Clap default `at: "end"` in the house.                                                                                                                 | `core/audio/*`, `editor/utils/sfx-mix.ts`, `partials/evidence-cards.json`                                                   | Engine                                                                               | A beat with audio and no `music` renders as today. **LGPL:** `sidechaincompress`, `amix`, `afade`, `adelay` are on device.               |
| T10 | **Rhythm advisories** at `leclap validate`: `evidence_copy_pace` (a caption or hold shorter than the reading rule), `evidence_type_floor` (a size key under 22), `evidence_cards_share` (cards over 30% of the runtime). Warnings, never errors.                                                                            | `schemas/evidence-mode-rules.ts`, `services/take-validation.ts`, tests                                                      | Engine                                                                               | Advisory only.                                                                                                                           |
| T11 | **Receipt line** (optional, Q4): `outro.receipt: true` prints the planned length, the viewport count and the short digest of the inputs in mono on the outro.                                                                                                                                                               | `packages/leclap-cli/src/commands/render.ts`, `partials/evidence-cards.json`                                                | CLI and template                                                                     | Off by default. The output digest cannot appear in its own video; inputs only.                                                           |
| T12 | **Docs.** New defaults, the motion vocabulary, the showcase as the worked example. Fix two stale lines of Limits ("the cursor is drawn from a recorded track only", "there is no click sound"), which contradict the synthesis and sound sections.                                                                          | `docs/evidence-video.md`, `docs/gallery.md`, `.agents/skills/pr-evidence/SKILL.md`                                          | Docs                                                                                 | n/a                                                                                                                                      |
| T13 | **The clap cut** (section 2a): the stick layer on the editorial intro and outro, its `rotate` track about `left`, `audio.clap.at` on the contact frame, no transition into the first viewport. New keys `cards.stick`, `cards.stickAngle`.                                                                                  | `partials/evidence-cards.json`, `evidence-house.json`, both schema JSONs                                                    | Template only                                                                        | Off in `evidence` and `evidence-dark`. **LGPL:** `rotate`, `scale`, `overlay`, `colorchannelmixer`, already audited for layer keyframes. |

No new FFmpeg filter is needed anywhere. Anything that turns out to need one stops and comes back for a decision.

## 5. Phasing

Each PR ships alone and carries its own before and after evidence video, rendered with the template it changes.

| PR  | Goal                                                                                                                                                             | Changes                                                                                                                                                                                    | Verify                                                                                                                                                                                                                                                                                                                 | Risk                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | **Review rig and real captures.** The showcase's captures, cursor tracks, content and config, rendered with today's template: the "before" for everything after. | New `examples/evidence-showcase/`, a script wrapping `leclap snapshot --per-section --sheet` plus sheets at fixed timecodes (0.0, 0.5, each cut ± 2 frames, each mid-hold, the last frame) | The sheets exist and are committed as the baseline. No template change.                                                                                                                                                                                                                                                | Low. Media size: the inputs (~3.5 MB) are plain blobs in git, like `examples/showcase/media` (see 3, PR 1 notes). |
| 2   | **Subtract** (T1, T12's stale lines).                                                                                                                            | One shell                                                                                                                                                                                  | Sheets at 0.5 s, 2.5 s, mid-hold, outro + 1.5 s: no glow, no sheen, no gradient, one signature. `evidence-house-render.test.ts` and the expanded-template snapshot updated.                                                                                                                                            | Low. The house look changes for every future PR video at once.                                                    |
| 3   | **Editorial cards and the clap cut** (T2, T3, T8, T13).                                                                                                          | Cards partial                                                                                                                                                                              | Frame at 0.0 s is a complete, readable slate. Frames at cut ± 2 show one layout. A paused frame at any 0.1 s step of the entrance shows whole lines only. Expanded-template test for the new variant; LGPL audit entry. The clap: the six paused frames of section 2a, and the audio peak within one frame of contact. | Medium: the cost of `gblur` on HTML layers; fall back to fade and rise if a render slows by more than 15%.        |
| 4   | **Comparison stage** (T4, T5).                                                                                                                                   | Comparison partial, layout preset                                                                                                                                                          | Mid-hold frame: the pair covers at least 55% of the frame, no bars inside a pane, nothing inside the 64 px margin. Portrait and wipe viewports re-sheeted. `evidence-partials.test.ts`, `evidence-rules.test.ts`.                                                                                                      | Medium: label layouts (`pane`, `row`, `column`, `caption`) times two orientations.                                |
| 5   | **Walkthrough and synthesis** (T6, T7).                                                                                                                          | Two partials                                                                                                                                                                               | Sheet at each step's `at` + 1 s: capture at least 60% of the frame, caption on the grid, the right tick lit. Synthesis sheet at each point's arrival + 0.6 s.                                                                                                                                                          | Medium: focus zoom on a larger stage changes the camera maths; `footage-take-render` goldens.                     |
| 6   | **Sound** (T9).                                                                                                                                                  | Engine audio                                                                                                                                                                               | A loudness trace per section (`ebur128` on the host, test only): the bed drops under the jingle and the clap; clicks peak near -24 dBFS; a silent house stays bit-identical.                                                                                                                                           | Medium: the audio graph is shared with every template. TDD on the mix plan.                                       |
| 7   | **The showcase film** (T11 if accepted, T12).                                                                                                                    | Example, docs, pr-media                                                                                                                                                                    | The acceptance checklist below, applied to the fixed-moment sheets and to the film played once at inline size. `--manifest --qc` clean; the file under 10 MB.                                                                                                                                                          | Low. 53 s at 720p under 10 MB is tight: fall back to `fps: 24` before trimming shots.                             |
| 8   | **Rhythm advisories** (T10).                                                                                                                                     | Validation                                                                                                                                                                                 | Unit tests on the rules; the showcase content validates with no advisory.                                                                                                                                                                                                                                              | Low.                                                                                                              |

## 6. Acceptance criteria

Paused-frame checklist (apply to every fixed-moment sheet):

- [ ] Frame 0 and the last frame are complete compositions. No empty box, no half-drawn rule.
- [ ] No frame shows two layouts, a partly masked or dimmed line, random characters or a text caret.
- [ ] Text is flush left on the grid; nothing but the logo beat is centred.
- [ ] No glow, sheen, glass or gradient outside the logo mark.
- [ ] The capture is the largest thing in every footage frame, with no bars inside a pane and no slab beside a capture.
- [ ] Every capture shows a real page with real copy. No test pattern, no empty state, no lorem.
- [ ] Pink only on before, lavender only on after, yellow only on a click or the active step.
- [ ] `Made with LeClap` appears once, on the outro.
- [ ] The clap: stick open on frame 0, flush one frame before the first shot, absent on it; one closing and one opening in the whole video.

Measurable rules:

| Rule                | Threshold                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Reading hold        | At least 0.5 s + 0.35 s per word after settle, never under 1.2 s (3 words per second at most) |
| Simultaneous movers | At most 1 primary and 1 secondary; footage playing counts as the primary                      |
| Entrance            | Whole group settled within 0.9 s; at most 3 staggered elements                                |
| Accents per frame   | At most 2 hues; at most 1 accent area larger than a badge                                     |
| Type                | No text under 22 px; at most 2 families plus mono per frame                                   |
| Safe area           | Nothing but the capture's own pixels within 64 px of the sides or 48 px of the top and bottom |
| Hero area           | Compare pair at least 55% of the frame; walkthrough capture at least 60%                      |
| Cards share         | At most 30% of the runtime                                                                    |
| Camera              | No move under 0.6 s; no linear move; no overshoot anywhere                                    |
| Sound               | Bed at or under 0.12; clicks near -24 dBFS; nothing audible on a text entrance                |
| Delivery            | 45 to 75 s for the showcase, under 10 MB, `--qc` clean, on-device filter audit green          |

## Decisions (2026-12-06)

The user approved the plan and asked to implement it; the open questions were settled on the recommended side and can be revisited:

1. Gradient: confined to the logo mark; headlines are flat.
2. The new look lands in `evidence-house` in place (and the shared partials, so `evidence` and `evidence-dark` follow).
3. Showcase subject: the Moo Mug demo shop.
4. Manifest and QC stay artifacts in the PR description; no receipt line on the outro.
5. Sound stays off by default in `evidence-house` (the user: "default no music"); the showcase turns the bed and clicks on.

## 7. Open questions

1. **The gradient.** `DESIGN.md` calls the lavender-to-pink gradient the identity. This plan confines it to the logo mark and removes it from headlines. Agreed, or should one sanctioned use survive (a two-stop hairline under the intro headline)?
2. **Where the new look lands.** Change `evidence-house` in place (every future LeClap PR video changes; recommended) or ship it as a new template id and leave the house look alone for now?
3. **The showcase subject.** The Moo Mug shop again (a fictional product, fully controlled captures) or LeClap's own web builder (real product, heavier captures, doubles as marketing)?
4. **Manifest and QC on screen.** Keep them as artifacts shown in the PR description (recommended), or add the optional receipt line to the outro (T11)?
5. **Sound by default.** Should `evidence-house` turn the bed and the clicks on by default, given GitHub plays inline video muted, or stay silent with sound reserved for the showcase?
