# "LeClap for agentic development": film rework

> **Status: shelved (2026-12-07).** After seeing phases A to D, the user kept the current film. The work is on the `feat/agentic-film-rework` branch of the brand-motion repo (closed draft PR #2) for reference; nothing here is scheduled.

Status: plan, nothing implemented. Scope: the `LeClapAgentic` film (EN, FR, landscape and portrait) in the private repo `leclap-brand-motion`, and its web exports under `apps/leclap-web/public/videos/films/`. Companion to [`2026-12-06-evidence-video-motion.md`](./2026-12-06-evidence-video-motion.md): the film adopts that plan's editorial slate and shows its reworked evidence video as the payoff.

How this was reviewed: contact sheets at 2 fps (EN landscape) and 1 fps (FR landscape, EN portrait) of `out/leclap-agentic*.mp4`, four full-size frames, the scene sources under `src/agentic/`, the storyboard, `timeline.ts`, `voice-lines.ts`, `copy.ts`, `voice-manifest.json` and `audio/scores/agentic.ts`. The files served by the site (`leclap-agentic.{en,fr}.mp4`, 6.9 MB each, plus two portrait cuts) are real exports of those renders, not pointers. The sound was read from the scripts and measured (`ebur128`: -16.0 LUFS integrated, 3.5 LU range), not auditioned. Nothing in the brand-motion repo was touched.

## 1. Diagnosis

The film is well made in the trailer idiom: flares, sparks, a gauge, a mascot, a rail. That idiom is the problem. It sells "cinema" for 36 seconds and shows the product's actual output, small, for 7. And the output it shows is the old before/after template, which the evidence plan retires.

| #   | What                                         | Where (EN landscape)                                                                                                                                                              | Why it hurts                                                                                                                                                                            |
| --- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Trailer effects on a developer tool          | 6.0 s (white flash, anamorphic flare, chromatic split on the title, sparks, two spot beams), 43.0 s (flare again), 46.5 s (flash, sparks)                                          | Three of the five scene changes are a flash. Paused at 6.0 s the headline reads `DON'T DESCRIBE THE` in RGB fringes over grey. It is the stock "epic title" every generated promo has. |
| F2  | Gradient headlines and gradient pills        | 3.0 to 6.0 s ("HAS TO IMAGINE IT."), 7.5 to 10 s ("SHOW IT." at 250 px), every step chip (`01 · IMPLEMENT`), "MERGE.", the wordmark                                                | The lavender-to-pink gradient appears on seven elements. The evidence plan confines it to the logo mark. Film and product would not read as one brand.                                  |
| F3  | A permanent letterbox, vignette and grain    | 0 to 50 s: black bars of about 58 px top and bottom at 1080p, vignette 0.55, grain 0.08                                                                                            | 11% of the frame is spent on bars in a film whose UI shots are already too small. Grain over UI text softens it.                                                                        |
| F4  | The hook's PR is tilted and unreadable       | 0 to 6 s: the PR card sits in 3D perspective on the right half, body text about 16 px at 1080p, scrolling                                                                         | The whole premise ("it reads as prose, `Screenshots: —`") is in text nobody can read. The joke is on screen and invisible.                                                              |
| F5  | The squint gauge                             | 1.0 to 6.0 s and 32.4 to 43 s: a dial with a frowning emoji and `REVIEWER SQUINT`                                                                                                  | A face on a prop (only Clappy has one), and a fake metric. In the review scene it sits beside the evidence and competes with it.                                                        |
| F6  | The loop is a slide deck                     | 10 to 32 s (44% of the film): rail with four dots, gradient chip, caps caption, two small panes, four times                                                                        | Four identical layouts on a 4, 6, 8, 4 s grid. The caption restates the VO. Panes are 28% of the frame each; pane text is 12 to 14 px (the diff, the agent log).                        |
| F7  | Empty and waiting states                     | 10.0 to 11.0 s (two empty panes), 20.0 to 23.5 s (`IDLE`, `WAITING FOR THE TEMPLATE…` for 3.5 s), 28.5 to 29.0 s (`EVIDENCE VIDEO · PENDING`)                                      | Five seconds of the film show a black box with a status label: the empty states the client flagged twice on the other film.                                                             |
| F8  | Typed-in text                                | 14.5 to 16.5 s (`reviewFocus: "Button con`), 20.5 to 22.5 s (five JSON values typed at once)                                                                                       | Half-typed strings on every paused frame; the evidence plan bans typewriter reveals for the same reason.                                                                                |
| F9  | MCP is on screen and invisible               | 22.6 to 28 s: `mcp ▸ validate_template` at the foot of the JSON pane, dark grey on near-black                                                                                      | The one line that explains how the agent plugs in cannot be read at full size. The VO never says MCP.                                                                                   |
| F10 | The evidence is shown twice, the second time small | 23.5 to 27.4 s (in the render monitor, 22% of the frame), then 32.4 to 42.3 s (in a bordered card, about 49% of the frame)                                                   | The payoff is spoiled eight seconds early, then replayed. At its largest the proof never fills the frame, and the film's own label, gauge and mascot surround it.                       |
| F11 | The evidence itself is the old look          | 32.8 to 42.3 s: a grey caption slab over the page's thumbnail row, an Anton-style caption, a red `BEFORE` and a teal `AFTER` tag, then a card that fades in over an empty box (40.0 s) | Sequential before then after, not the side-by-side compare; red and green instead of pink and lavender; the caption covers real page content; an empty bordered box for a full second. |
| F12 | Two code colour systems                      | 10 to 14 s (red and green diff), 14 to 20 s (`BEFORE` red, `AFTER` green), 20 to 28 s (blue keys, pink strings, green `VALID`)                                                     | Seven hues in the loop. Nothing means anything consistently.                                                                                                                            |
| F13 | The outro is three beats of ornament         | 43.5 to 46.5 s: word-by-word pops, three outlined proof pills at about 13 px; 46.6 s: flash, Clappy drop, sparks; 49.1 s: the letterbox closes                                      | The proof pills are the film's smallest text. The address line (`leclap.dev · examples/agentic-pr-video`) is about 14 px.                                                               |
| F14 | Clappy is in four scenes                     | 3.5 to 10 s (hop, clap, free fall), 37 to 43 s (cheering beside the evidence), 46.6 to 50 s                                                                                       | "Kept subtle" does not survive a mascot that occupies a corner for 40% of the runtime. His clap at 5.8 s is the cut to the title, so the signature is spent on a headline, not on proof. |
| F15 | Sound scored like a trailer                  | Score script: risers at 4, 9, 30 and 42 s, whooshes at 10, 14, 20, 28 and 36 s, hits at 6, 32 and 43 s, a clap roll at 31 s, boom and crash at 46.6 s                             | 15 transition sounds in 50 s. The evidence plan's rule is no whooshes, no risers, no sound on text.                                                                                     |
| F16 | FR parity                                    | FR cut: French text, English voice. 43.5 s: the voice says "Lights, camera, merge." under `SILENCE, ON MERGE.`; the PR title and body stay English while the chrome is French      | A decided trade-off (the French voice was rejected in September), but the word-by-word pops make the mismatch as visible as it can be.                                                  |
| F17 | Portrait cut                                 | Portrait 31 to 43 s: `BEFORE` and `AFTER` as 60 px red and green headings above a 936 x 527 evidence; a blurred ghost of the PR under it                                           | The evidence is 24% of the frame; the film's captions are larger than the proof.                                                                                                        |

What works and stays: the argument (don't describe the change, show it), the two lines "Composition, not generation." and "Lights, camera, merge.", the Moo Mug shop and its real recordings, the real engine render, the single clock on bar lines, the bilingual `copy.ts` with `satisfies CopyTree`, `FadeReveal` (already opacity, rise and blur), the chunked render and the offline mix. Speech covers 28.2 s of 50 (56%), a healthy density; it is the picture that is busy.

There is no 1:1 cut of this film today (only the v3 film has one). The cut-downs are the two portrait cuts.

## 2. Design direction

**The film is a slate too.** Same point of view as the evidence template: Swiss typography for everything that is not footage, keynote demo grammar for everything that is. One rule, restated for the film: **the proof is the hero; the film is its caption; the brand signs once.**

### Shared with the evidence template

| System | In the film (1920 x 1080; the evidence plan's 1280 x 720 values times 1.5)                                                                                                                                                                                                                              |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type   | Oswald 500 caps for headlines (108 / 114), Rubik 500 for shot captions (42 / 51), Rubik 400 for supporting lines (36 / 48), Roboto Mono 400 for literal identifiers only: tool names, file names, the PR number (33 / 42). Floor: **33 px**. No tracked-out micro caps, no kicker pills.                 |
| Colour | Surface `#141416`, ink off-white, one grey. Pink `#FF8AAE` means before, lavender `#7C83FD` means after, yellow `#FFF685` means now. At most two accent hues per frame. The gradient appears once, in the logo mark at the end.                                                                          |
| Grid   | 12 columns, 96 px side margins, 24 px gutters, 72 px top and bottom, flush left. Only the closing lockup is centred. No letterbox: the film uses the full 1080 lines.                                                                                                                                    |
| Motion | The five moves, same curves and durations: **Arrive** (0.5 s, expo, opacity + 18 px rise + blur clearing, whole lines), **Leave** (0.25 s, opacity only), **Camera** (0.7 to 0.9 s, `cubic-bezier(0.65, 0, 0.35, 1)`), **Mark** (0.35 s, drawn along its path), **Cut** (footage to footage, 0 frames). |
| Rhythm | One primary mover at a time. Three staggered elements at most, 0.08 s apart, settled within 0.9 s. Hold = 0.5 s + 0.35 s per word after settle. Content leaves before the cut.                                                                                                                          |
| Sound  | A quiet bed, clicks as the only sync sound inside footage, one clap. No whooshes, no risers, no hits, nothing on a text entrance.                                                                                                                                                                       |

Out, with no replacement: `Letterbox`, `Grain`, `Vignette`, `Flash`, `AnamorphicFlare`, `Sparks`, `Shockwave`, `DriftGlow`, `ImpactCamera`, `WarpLines`, `KineticWords`, `Kicker`, `BRAND_TEXT` on any headline, the step rail, the squint gauge, whip and punch scene exits.

### The clap cut in the film

The evidence plan allows one closing and one opening per video. The film keeps that count across its whole length, and **it does not own the clap: the evidence video does.**

1. **The still (30.0 to 33.2 s).** The pull request shows the attached video's poster: the evidence intro slate, stick open at 26°. The film's web poster is exported from this shot, so the first thing a visitor sees is a PR with a LeClap slate in it.
2. **The closing (36.0 s).** The reviewer's cursor presses play. The camera goes to the player until the evidence fills the frame. The evidence's own stick falls and its own cut lands: the film's one cut from words to proof is the product's cut, on the product's frame, with the product's clap sound (the evidence file's audio, mixed as a stem). The film adds nothing on top: no flash, no hit, the bed silent for two beats before contact.
3. **The opening (48.2 s).** On the film's closing slate a stick lies closed on the rule from the first frame, then opens to 26° over 12 frames, silent, and holds.
4. **The match cut (50.0 s).** A hard cut to the lockup puts Clappy's own top stick exactly where the slate's stick was, at the same angle. The slate turns out to have been the mascot. That is Clappy's only appearance.

So: never Clappy clapping mid-film, never a stick on the hook or the title, never a second closing.

### Film-only

- **A narrator.** The evidence video has none. The VO is the film's caption, so on-screen prose is cut to what the VO does not say: identifiers, the PR text, the evidence's own labels.
- **Two pieces of chrome**, drawn flat on the surface with a 1 px hairline and no shadow or glow: an agent session (a terminal pane) and a pull request page. They are generic, not a copy of a real product's UI. Their text obeys the 33 px floor, which forces them to show less and show it large.
- **Yellow as "look here".** In the evidence, yellow is the click ripple and the active step. The film extends it to one more thing: the Mark under the line the VO is talking about (the `Screenshots: —` line, the tool call that is running). Never two yellow marks at once.
- **No diff, no syntax palette.** Code is ink on surface, keys in grey. The film does not show a red and green diff: those are not this brand's before and after.
- **Clappy**, once, at the end, in the logo's pose, with one blink. No drawing change, so the web copy stays in sync.

## 3. Beat sheet

54 s at 30 fps (1,620 frames), 120 BPM kept: a bar is 2 s and every scene boundary sits on a bar line. `C` is 36.0 s, the evidence's first frame of footage.

The evidence footage is a film-specific render of the reworked `evidence-house` template: **PR #482, `SHOP-482`, one desktop compare viewport**, about 16 s (intro slate 2.8 s, compare 10 s, outro 3.2 s). It is what a real single-change PR produces, and it reuses the desktop captures and cursor tracks of the evidence plan's showcase. The film plays its first 12.8 s untouched.

| TC             | Shot                                                                                                                                                                                                                                           | VO (EN)                                                                                         | On-screen text                                                                                                                                                              | Motion                                                                                                                                                      | Sound                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 0:00 to 0:06   | **The description.** The PR page, flat, on the grid, complete on frame 0: title, `#482` and `14 files changed · +312 −87` in mono, six lines of the real body at 36 px, ending on `Screenshots: —`                                              | 0.6 "Your agent shipped the change." 2.6 "The description is thorough. Under Screenshots: a dash." | The PR's own text only. No headline over it                                                                                                                                 | Nothing moves for 2.6 s. At 4.4 s a yellow Mark draws under `Screenshots: —` on the word "dash". Text Leaves at 5.7 s                                         | Bed: pad and sub only, no pulse                                                               |
| 0:06 to 0:10   | **Title slate.** Flush left, two lines                                                                                                                                                                                                          | 6.6 "Don't describe the change. Show it."                                                       | `DON'T DESCRIBE THE CHANGE.` / `SHOW IT.` (same size, solid ink)                                                                                                            | Line 1 Arrives at 6.5 s, line 2 on the spoken "Show" (cue re-measured). Hold 1.4 s. Leave at 9.7 s                                                           | The marimba enters at 6.0 s. No hit                                                           |
| 0:10 to 0:16   | **The capture.** Two real recordings of the Moo Mug page side by side, playing, each hugging its capture; 62% of the frame                                                                                                                      | 10.4 "So it records the page. Before the change, and after."                                    | Badges `BEFORE` (pink) and `AFTER` (lavender); mono `main` and `fix/add-to-cart`; a mono timer counting real seconds                                                        | Cut in, footage already playing. Before: the faint link is clicked, only the count moves. After: the button, the drawer opens. Nothing else moves. Cut out   | Two clicks from the recordings' cursor tracks                                                 |
| 0:16 to 0:26   | **The template, over MCP.** One agent session pane, full grid width. Left: the calls, one per beat. Right: the content the agent wrote, eight lines, already whole                                                                              | 16.4 "Then it writes a template over MCP: what to show, and what to look at." 22.4 "LeClap validates it," | Mono: `get_template_schema`, `validate_template`, each with its result (`valid · 3 sections`). The content: ticket, summary, the two captures, the two callouts             | Each call Arrives whole on a beat (17.0, 20.0, 22.5 s); a yellow tick marks the running call, then turns ink. At 20 s one Camera move to the callout lines  | One soft tick per tool result. Pulse enters half-time                                         |
| 0:26 to 0:30   | **The render.** Same pane, same shot: the third call and its real result                                                                                                                                                                        | 26.3 "and renders the video. Composition, not generation."                                      | Mono: `compose_video` → `evidence.mp4 · 16.0 s · 1280×720` (the real file's figures); a thin progress rule fills over 1.6 s                                                  | The rule draws (Mark). No preview of the video: the payoff is not spent here. Leave at 29.7 s                                                                | One tick on completion                                                                        |
| 0:30 to 0:36   | **The pull request, with proof.** The PR page again, same layout as shot 1: the `Screenshots: —` line is now the attached player showing the evidence poster (the slate, stick open). At 33.2 s the cursor presses play; the camera goes to the player | 30.4 "Your workflow attaches it to the pull request." Then silence from 33 s                    | PR text; in the player, the evidence's own slate: `SHOP-482`, `MAKE ADD TO CART OBVIOUS`, summary, legend                                                                   | Cursor glides 0.6 s, clicks (yellow ripple) at 33.2 s. Camera 0.9 s to full frame by 34.3 s. The slate holds; the stick falls at `C-6`; contact at `C-1`    | Click at 33.2 s. Bed out from 35.0 s. **The clap, on `C-1`**, from the evidence's own audio   |
| 0:36 to 0:46   | **The evidence, full frame.** The compare viewport as rendered: both panes play 2.4 s, the drawer in slow motion, the freeze, the two rings (pink, then lavender), the callouts, one camera push, the hold                                      | 36.8 "Before: a faint link. Only the count moves." 40.6 "After: one button, and the cart opens." 44.0 "Nothing left to imagine." | Only the evidence's own: pane titles `A link nobody sees` / `One obvious button`, callouts `Only the count moves` / `The cart opens`. The film overlays nothing            | The film does not move: it is the evidence playing. Hard cut out at 46.0 s on the end of the hold                                                           | The evidence's two clicks. The bed returns at 36.5 s, four-on-the-floor at low level          |
| 0:46 to 0:50   | **Closing slate.** Flush left; a stick lies closed on the rule                                                                                                                                                                                  | 46.5 "Lights, camera, merge."                                                                   | `LIGHTS, CAMERA, MERGE.` / Rubik: `LeClap renders the video. Your workflow attaches it.`                                                                                    | Headline and line Arrive in rank order (settled by 47.4 s). The stick opens at 48.2 s over 12 frames and holds                                              | The music-box motif under the line. No clap                                                   |
| 0:50 to 0:54   | **Lockup.** Centred: Clappy where the slate's stick was (match cut on the stick), the wordmark in ink, the address                                                                                                                              | 50.6 "LeClap."                                                                                  | `LeClap` / mono `leclap.dev/evidence`                                                                                                                                       | Hard cut. Wordmark and address Arrive. Clappy blinks once at 52 s. The last 45 frames are still                                                             | The last chord rings out; silence by 53.6 s                                                   |

Shares: proof and real footage (shots 3, 6 from the push, 7) 18 s of 54 (33%, against 14% today at full size); slates and lockup 12 s (22%); the two UI shots 20 s. Speech about 27 s (50%).

Lines the VO must get right, for the brand's sake: the agent **writes the template**, LeClap **validates and renders**, the workflow **attaches**. MCP is named once, in shot 4, where it explains the calls. The one joke is in shot 1 (fact, then the flat fact that undoes it); nothing else in the script winks.

### FR on-screen copy (native, not word for word)

| Shot | EN                                                  | FR                                                         |
| ---- | --------------------------------------------------- | ---------------------------------------------------------- |
| 2    | DON'T DESCRIBE THE CHANGE. / SHOW IT.               | NE DÉCRIVEZ PAS LE CHANGEMENT. / MONTREZ-LE.               |
| 3    | BEFORE / AFTER                                      | AVANT / APRÈS                                              |
| 4, 5 | valid · 3 sections                                  | valide · 3 sections (tool names stay as they are)          |
| 7    | A link nobody sees / One obvious button             | Un lien que personne ne voit / Un vrai bouton              |
| 7    | Only the count moves / The cart opens               | Seul le compteur bouge / Le panier s'ouvre                 |
| 8    | LIGHTS, CAMERA, MERGE.                              | SILENCE, ON MERGE.                                         |
| 8    | LeClap renders the video. Your workflow attaches it. | LeClap monte la vidéo. Votre workflow la joint.            |

FR captions (VTT) for the new lines: "La description est soignée. À la rubrique Captures d'écran : un tiret." / "Puis il écrit un modèle via MCP : quoi montrer, et quoi regarder." / "Il n'y a plus rien à imaginer." The PR title and body stay English in both cuts (they are what the agent wrote); the shop page stays English.

### Cut-downs

- **9:16 (exists, served to phones held upright): reworked on the same clock.** Shots 1, 2, 8, 9 re-set on a 72 px margin column. Shot 3 stacks the two captures. Shots 4 and 5 show the calls only, the content panel below them. Shots 6 and 7: the evidence is 16:9; at column width it is 936 x 527. During the compare hold the film applies one Camera move of its own, to the after pane at 1.6x, the only place the film moves over the evidence. See open question 3.
- **1:1: does not exist for this film and is not added here.** If wanted later it follows the v3 film's `--square` path.

## 4. Production changes (brand-motion repo)

All work on a branch in its own git worktree of `leclap-brand-motion`, cut after the user's work in progress is committed: `src/Root.tsx` and `audio/synth.ts` are dirty on `main` today. This plan needs **no edit to either**: the composition ids stay (`LeClapAgentic`, `LeClapAgenticFr`, both portrait ids), the duration comes from `src/agentic/timeline.ts`, and the score uses instruments `synth.ts` already has.

### Picture

| File                                      | Action      | What                                                                                                                                                                                                                             |
| ----------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/film/slate.tsx`                      | **New**     | The shared editorial kit: `Grid`, `Arrive` (wraps `FadeReveal`, retuned to 15 frames, 18 px, blur 9), `Leave`, `Mark` (SVG path draw, `gradientUnits="userSpaceOnUse"` is moot: marks are solid), `CameraMove`, `Stick` (angle prop, 630 x 30, five stripes, hinge dot). Same numbers as section 2a of the evidence plan times 1.5. |
| `src/fonts.ts`                            | Edit        | Load Rubik and Roboto Mono next to Oswald (the creative kit's TTFs, copied to `public/`). Keep the single `delayRender`; one handle, all faces, or a recycled tab hangs on it.                                                    |
| `src/agentic/timeline.ts`                 | Rewrite     | `DURATION = 54`, scenes `description`, `title`, `capture`, `author`, `attach`, `evidence`, `closing`, `lockup`; `C = 36`; `EVIDENCE = { from: 0, clap: 2.8 }` read off the real render, not assumed.                              |
| `src/agentic/agentic-film.tsx`            | Rewrite     | Scenes in `Sequence`s, the `Soundtrack`, nothing else: no `ImpactCamera`, `Flash`, `Vignette`, `Grain`, `Letterbox`.                                                                                                              |
| `src/agentic/scenes/hook.tsx`             | Rework      | Becomes `description.tsx`: the flat PR, the Mark. Gauge, Clappy hop and the tilted card go.                                                                                                                                       |
| `src/agentic/scenes/title.tsx`            | Rework      | Two solid lines on the grid. Flare, beams, sparks, kicker, gradient go.                                                                                                                                                           |
| `src/agentic/scenes/loop.tsx`             | **Remove**  | Replaced by `capture.tsx` (reuses the two `OffthreadVideo` panes, re-laid to hug) and `author.tsx` (the session pane, shots 4 and 5).                                                                                             |
| `src/agentic/pr.tsx`                      | Rework      | One PR layout used by shots 1 and 6, at the type floor; pending and attached states collapse to "no video" and "poster".                                                                                                          |
| `src/agentic/scenes/review.tsx`           | Rework      | Becomes `attach.tsx` + `evidence.tsx`: cursor, click, Camera to full frame, then the video alone. Gauge, Clappy, the label line and the card border go.                                                                           |
| `src/agentic/scenes/outro.tsx`            | Rework      | Becomes `closing.tsx` + `lockup.tsx`. Proof pills, word pops, the drop and the closing letterbox go. `TIMING.outro*` cues disappear (lines arrive whole).                                                                         |
| `src/agentic/portrait.tsx`                | Edit        | `FadeText` defers to `Arrive`; new stacked layouts for shots 3, 4 and 7.                                                                                                                                                          |
| `src/agentic/copy.ts`                     | Rewrite     | New tree per section 3. Drop `squint`, `loop.*`, `outro.proofs`, the `…Gradient` and most `…Size` keys. `EVIDENCE_COPY` becomes the evidence content's per-language strings.                                                      |
| `src/agentic/storyboard.md`               | Rewrite     | This plan's sections 2 and 3, as the film's own reference.                                                                                                                                                                        |
| `src/film/squint-gauge.tsx`, `cinema.tsx` | Leave       | Still used by the showcase. The agentic film just stops importing them.                                                                                                                                                           |
| `src/film/clappy.tsx`, `acting.tsx`       | Leave       | No drawing change. The lockup uses the existing pose with the stick at rest and `useBlink`.                                                                                                                                       |

### Footage

| File                                 | Action  | What                                                                                                                                                                                                                                                                 |
| ------------------------------------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `media/render-pr-evidence.ts`        | Rewrite | Renders `leclap render evidence --content` with the reworked `evidence-house` template, one desktop viewport, per language: `public/captures/pr-evidence-house[.fr].mp4`, its `--poster`, and the audio extracted to a WAV for the mix. ffmpeg-static on PATH (Homebrew's has no drawtext). |
| `media/content/pr-482[.fr].json`     | **New** | The film's evidence content: the showcase's desktop viewport, ticket, summary, pane titles and callouts in each language. Same sections in both, so one set of cue times.                                                                                           |
| `public/captures/kiln-shop/*`        | Replace | The showcase's desktop before and after recordings and cursor tracks (evidence plan, PR 1). The old `before.mp4`, `after.mp4`, `tour.mp4` stay until the showcase film stops using them.                                                                             |
| Shot 4 and 5 content                 | Capture | The tool names, results and the content shown are transcribed from one real run of the MCP server against `pr-482.json`, kept as a fixture next to the scene. Nothing in the pane is invented.                                                                       |

### Voice

- Narrator stays Kokoro `af_heart`. Twelve lines, new ids (`ag2-01` to `ag2-12`) so no stale WAV is ever picked up. Reusable texts ("Don't describe the change. Show it!", "Lights, camera, merge.", "LeClap.") are regenerated anyway: one session, one level.
- Before generating: `ls ~/.cache/leclap-tts` (model, voices and venv are present today) and after: the log must read `Wrote 12 lines (kokoro: …)`, never `(say: …)`. The WAVs are untracked; a `say` fallback overwrites them.
- Check the final pitch of the short fragments with `librosa.pyin`: "a dash.", "Show it.", "Nothing left to imagine.", "merge." Kokoro lifts two-word endings into a question.
- Re-measure the one cue left (`showIt`) with `silencedetect`.
- French: `NARRATION.fr` stays `en` (the September decision). `ff_siwis` is not re-recorded unless open question 1 says so.

### Score

`audio/scores/agentic.ts` only, against the new timeline:

- **Remove** every `riser`, `whoosh`, `hit`, `boom`, `crash`, `clapRoll`, `heartbeat`, the synth `clap` at the old 5.8 s, and the bells on check marks.
- **Keep**, quieter: pad and sub under shot 1; the marimba from 6 s; the half-time pulse from 16 s; four-on-the-floor from 36.5 s; the music-box motif at 46.5 s; the last chord.
- **Add** one `tick` per tool result (17.0, 20.0, 22.5, 28.0 s) at the level of the evidence's clicks.
- **The clap and the clicks come from the evidence render**: one entry in `FILMS.agentic.stems` (`audio/films.ts`, the mechanism the v3 film already uses) with the evidence's WAV starting at 33.2 s, and a `duck` window from 35.0 to 36.5 s so the bed is silent into the contact. Verify with `astats` that the peak sits within one frame of 35.967 s.
- Target unchanged: -16 LUFS integrated. Check by RMS and `ebur128`, and a spectrogram of 34 to 37 s.

### Render and export

- `pnpm render:agentic -- --concurrency 2`, then `--lang fr`, then both with `--portrait`: four renders, six 10 s chunks each (54 s), one at a time. Never two renders at once. Delete `out/agentic*-chunks` before the first run: chunks resume, and old 50 s chunks would be picked up.
- Use `--no-audio-gen` on every run after the voice is approved.
- Stills first: `--frames` slices at the fixed moments of section 6 before any full render.
- Gradient-text and bbox-gradient traps disappear with the gradients; the remaining one is the font `delayRender`.
- `media/export-web-films.ts`: `POSTER_AT.agentic` moves from 9.2 to 32.5 (the PR with the slate in the player). Captions regenerate from the new manifest.
- Web: file names do not change, so `films.ts` and its test do not change. The four MP4s, four posters and two VTTs are replaced through the web media bundle procedure (manifest edit, bundle published before the push). Remove the `Dec 6` copies only after the new ones are verified in a real Chrome (the bt709 re-encode is already in `render-film.ts`).

Follow-ups outside this plan: the 78 s showcase film's agentic section and the v3 film's `evidence` beat both still play the old evidence look.

## 5. Dependencies and order

The film needs the reworked evidence render as footage. Its hard dependencies are the evidence plan's PR 1 (real captures and cursor tracks), PR 3 (editorial cards, the clap cut, the clap on the contact frame) and PR 4 (panes that hug their capture, the hold choreography). PR 2 is implied by 3. PR 5, 7 and 8 are not needed. PR 6 (the mix of bed, jingle and clap) is not needed either: the film's evidence render has no bed and no logo beat, only clicks and the clap.

| Phase | Work                                                                                                                                                                                             | Needs                                                  | Output to review                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| A     | Script and copy sign-off, EN and FR. Fixture of one real MCP run for shots 4 and 5                                                                                                               | Nothing                                                | The table of section 3, the fixture                                                           |
| B     | `slate.tsx`, fonts, timeline, shots 1, 2, 8, 9 (no footage in them). A stand-in card where the evidence goes                                                                                      | Nothing                                                | Stills at the fixed moments, EN and FR, landscape                                             |
| C     | Shot 3 (captures) and shots 4, 5 (session pane)                                                                                                                                                  | Evidence PR 1                                          | Stills; a 16 s silent slice of 10 to 26 s                                                     |
| D     | Voice, then score, mixed against the animatic. Cues locked                                                                                                                                       | A                                                      | Loudness trace, the 34 to 37 s spectrogram, the animatic with sound                           |
| E     | The evidence render (EN, FR), its poster and WAV; shots 6 and 7; `EVIDENCE.clap` read off the file; the stem                                                                                     | Evidence PR 3 and 4 merged                             | Frames `C-9` to `C`, the hold, the cut out. This is the review that matters                   |
| F     | Portrait layouts                                                                                                                                                                                 | E                                                      | Portrait stills, EN and FR                                                                    |
| G     | Four full renders, export, web bundle, a check in real Chrome on `/evidence` and `/fr/evidence`                                                                                                  | F, and the user's go for anything that ships            | The acceptance checklist                                                                      |

Phases A to D can run before any evidence PR merges. If the evidence PRs slip, the film does not ship with the old evidence look inside the new frame: it waits, and the current film stays on `/evidence`.

## 6. Acceptance criteria

Paused frames, checked on stills at: 0.0, 2.0, 4.6, 6.6, 8.5, 10.0, 13.0, 17.2, 20.6, 23.0, 28.2, 30.0, 32.5, 33.3, 34.3, `C-9`, `C-7`, `C-4`, `C-1`, `C`, 38.4, 41.0, 45.0, 46.0, 47.5, 48.4, 49.9, 50.0, 52.0, and the last frame. Each in EN and FR, landscape and portrait.

- [ ] Frame 0 and the last frame are complete compositions. No empty pane, no `IDLE`, no `PENDING`, no spinner anywhere in the film.
- [ ] No frame shows a half-typed string, a caret, a partly masked or dimmed line, or two layouts at once.
- [ ] No flash, flare, spark, glow, grain, vignette, letterbox or gradient before the lockup's logo mark.
- [ ] No text under 33 px at 1920 wide. Every word of the PR and of the session pane is readable in a still scaled to 850 px wide.
- [ ] Pink only on before, lavender only on after, yellow on one mark at a time. No red, green or teal.
- [ ] Every UI shot shows real content: the PR text, the transcribed MCP calls and results, the real file name, duration and size of the render.
- [ ] From 36.0 to 46.0 s the frame is the evidence render and nothing else: no film label, no mascot, no border.
- [ ] The clap: stick open in the PR's poster at 32.5 s; at 31° on `C-7`; one sharp stick on `C-4`; flush on `C-1` with the slate text unchanged; no stick on `C`. Audio peak within one frame of `C-1`. One closing and one opening in the whole film.
- [ ] 49.9 s and 50.0 s: the slate's stick and Clappy's stick overlap within 4 px and 1°.
- [ ] Clappy appears only from 50.0 s. One blink. No face on anything else.
- [ ] MCP is named in the VO once and on screen only in shots 4 and 5. Nothing says or implies that an AI makes the video.

Measurable:

| Rule               | Threshold                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| Length             | 54.0 s, every scene boundary on a 2 s bar line                                                    |
| Proof share        | Real footage at least 30% of the runtime; the evidence full frame for at least 10 s               |
| Reading hold       | 0.5 s + 0.35 s per word after settle on every on-screen line the VO does not speak                |
| Movers             | At most one primary and one secondary; nothing else moves while a capture plays                   |
| Camera             | Three moves in the film (20 s, 33.4 s, and the portrait cut's one over the evidence); none under 0.7 s |
| Sound              | No riser, whoosh or hit in the score script; -16 LUFS ± 0.5; the bed at least 12 dB down from 35.0 s to the clap |
| Delivery           | Web MP4s at or under 8 MB each; plays in real Chrome and Safari; posters show the PR with the slate |

EN and FR parity:

- [ ] Same frame count, same cue times, same cuts: a per-frame diff of the two cuts is zero outside text boxes.
- [ ] `copy.ts` compiles (`satisfies CopyTree`): no missing French string.
- [ ] No French line overflows its box or drops below the type floor to fit; a longer line gets a shorter wording, not a smaller size. `NE DÉCRIVEZ PAS LE CHANGEMENT.` fits one line at 108 px or breaks after `PAS`.
- [ ] The two evidence renders have identical section boundaries (same `EVIDENCE.clap` to the frame).
- [ ] French reads as French: "relecteur", "monte", "joint", no calque. Read once by the user, on the stills.
- [ ] Both VTTs have twelve cues with the same timings; the FR one is worded in French over the English voice.
- [ ] Tool names, file names, the PR title and body, and the shop page are identical in both cuts.

## Decisions (2026-12-06)

Settled on the recommended side when the user approved the plan; revisitable:

1. Voice: the English narrator (`af_heart`) under French on-screen text, as decided in September.
2. The agent is shown calling the MCP tools (`get_template_schema`, `validate_template`, `compose_video`) in a real run.
3. Portrait cut: the 16:9 evidence render at column width with one film-made push onto the after pane.
4. The squint gauge, Clappy's mid-film acting and the "still has to imagine it" line are retired; the callback is "Nothing left to imagine."

## 7. Open questions

1. **The French voice.** The French cuts keep the English narrator under French text, as decided in September when `ff_siwis` was rejected as robotic. Stay with that (recommended: the new film has no word-by-word pops, so the mismatch is far less visible), or audition `ff_siwis` once on the twelve new lines before deciding?
2. **What the agent is shown calling.** Shots 4 and 5 show the agent authoring through the MCP tools (`get_template_schema`, `validate_template`, `compose_video`). The documented evidence path is the CLI (`leclap render evidence --content`). The film will show only a real run: is the MCP route the one to feature for evidence, or should the pane show the agent writing `content.json` and the CLI command, with MCP named only as the way it learns the schema?
3. **The evidence in the portrait cut.** Play the 16:9 render at column width with one film-made push onto the after pane (recommended, no extra engine work), or render a second evidence from the showcase's phone viewport so the portrait cut shows portrait captures?
4. **The retired pieces.** The squint gauge, Clappy's mid-film acting and the "The reviewer still has to imagine it" line all go; the hook's joke becomes the `Screenshots: —` line and the callback "Nothing left to imagine." Agreed, or is one of them (the gauge, most likely) something you want kept in a quieter form?
