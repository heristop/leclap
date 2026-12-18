---
name: pr-evidence
description: Use when opening or updating a pull request whose diff touches apps/leclap-web or apps/leclap-expo. Its description must carry before/after snapshots and a before/after evidence video rendered with LeClap itself. Covers what to capture, how to render the video, where the media live and how to embed them.
---

# PR evidence for app changes

## The rule

A pull request that touches **`apps/leclap-web/**` or `apps/leclap-expo/**`** ships with two kinds of evidence in its description:

1. **Snapshots**: before/after stills of every screen the change affects.
2. **A video made by LeClap**: a short before/after evidence clip, rendered by this repo's own engine. It is not a raw screen recording, and it is never a GIF.

Check the trigger against the base branch, not your memory of the diff:

```bash
git diff --name-only origin/main...HEAD | grep -E '^apps/leclap-(web|expo)/' && echo "evidence required"
```

The only exemption is a change with no visible effect, such as tests, types, lint or build config. Even then the description says so in one line (`No visible change: <why>`), so a reviewer knows the evidence was skipped on purpose rather than forgotten.

## 1. Decide what to prove

- **Before** is the branch's base, `git merge-base origin/main HEAD`, not the tip of `origin/main`, which may carry unrelated changes; **after** is the branch. Show the same screen, state, data and viewport on both sides, or the comparison proves nothing.
- Pick the moment that shows the change: the broken state, the fixed state, the new control in use. Avoid navigation or loading screens.
- Use real content, not lorem ipsum or empty states, unless the empty state is the change.

### Compare or walk through

- **Compare** (before/after, the default) when the screen existed before and the change is a difference you can see between two runs.
- **Walk through** (`"mode": "walkthrough"` on the viewport, one `sides` entry, up to twelve timed `steps` of `{ at, text }`, four reads best in a short clip) when there is nothing meaningful to compare: a brand-new screen or section, motion that a side-by-side cannot show, a change whose before is empty. A walkthrough ignores `freeze`, `slowmo` and `zoom`. A video may mix both modes.
- **The structure is yours to compose.** The video is the intro card, the viewports, any `sections` you add, and the outro. A `synthesis` (`{ title?, points }`, one to three review points, a card before the outro) is optional: add it only when a recap helps the reviewer, never by habit. `sections` inserts more, each at an anchor (`at`: `"intro"`, a viewport `name`, or `"end"`, the default): a house `card` (`{ title, points?, body?, duration? }`, drawn like the synthesis) for context, or any template `section` (a title card, a still, a clip, html inputs) as written. See [`docs/evidence-video.md`](../../../docs/evidence-video.md#sections).
- The before/after snapshots stay in the PR description either way; a walkthrough replaces the comparison in the video, not the stills. See [`docs/evidence-video.md`](../../../docs/evidence-video.md#walkthrough-viewports).

## 2. Capture

Work from two worktrees, one on the merge base and one on the branch, so both sides run the real code. A fresh worktree needs the engine `dist` and the staged assets before the apps run; see the **monorepo-dev-workflow** skill.

### Web (`apps/leclap-web`)

- Run **your own** Vite dev server on a free port in each worktree. Never stop, restart or `pkill` the user's servers or any `pnpm dev`/`vite` you didn't start: it kills their live preview.
- Drive the pages with a standalone Playwright script, not the Playwright MCP, which throttles to about 2 fps and can return stale frames. Models to copy: `.github/pr-media/{typed-fields,open-in-builder,webmcp}/record.mjs` and `camera-warmup/capture.mjs`. Their `make-media.sh` siblings also write an animated WebP (`-loop 0`): don't copy that step, the video replaces it.
- **Redact anything private** (an email, a token, a customer name, a card number) in a real capture before it is attached: list its regions as `viewports[].sides[].redact` (`EVIDENCE_REDACT='<selector>,…'` writes them from the page) and look at the rendered frames to check nothing shows. Snapshots get the same care.
- Viewports: **1440×900** and **390×844**, at device scale factor 2.
- Themes: light **and** dark where the surface supports both. The studio is dark-only (`StudioSurface.tsx`), so shoot it once.
- Record the flow with `recordVideo: { dir, size: { width: 1024, height: 768 } }` on the browser context. That gives the capture the video is built from: a 1024×768 capture fills each 4:3 pane exactly, any other shape is letterboxed, and Playwright's default 800×800 gets upscaled.
- **Record the pointer.** Playwright's screencast never paints the mouse, so record it: `leclap capture --cursor` hands your flow a `cursor` recorder, or, in a script of your own, create `recordCursor(page, { size })` (exported by `ffmpeg-video-composer`) right after `context.newPage()`, with `size` the capture's size (`{ width: 1024, height: 768 }`, scale 1 when the viewport is that size), and move and click only through it (`await cursor.move(x, y)`, `await cursor.click(locator)`, `await cursor.drag(from, to)`). Make the mouse go to what the frames show: glide over the element, hover what has a hover, click what reacts (a play button, a link, a toggle), never a dead spot. Use few, long moves (about 10 steps): the render smooths the path, and every logged step samples the page cursor, so many short ones across lines of text flicker between the I-beam and the arrow. Write `JSON.stringify(cursor.track())` beside the capture as `<name>.cursor.json` and name it as that side's `cursor` with `withCapturedCursor(content, { viewport, side, cursor })`. Both sides of a compare get a track, recorded through the same flow, so each pane draws its cursor; a walkthrough's one side gets one too. [`.github/pr-media/web-evidence-walkthrough/record.mjs`](../../../.github/pr-media/web-evidence-walkthrough/record.mjs) is the model.
- **Phone viewports get a touch dot.** The house template (`evidence-house`) sets `cursor.portraitSkin: "dot"`, so a viewport with `"orientation": "portrait"` draws a dot instead of a mouse arrow, and keeps it under `follow: "page"`, since a phone has no hover (its own `cursor.skin` or `cursor.follow` still wins).
- **Give each walkthrough step a `focus`** (`{ x, y, w, h }`, capture pixels, measured from the page like a highlight): it spotlights the region under the caption (in the house `rounded` look: the rest dimmed and drained of colour, a rounded soft-edged hole, a light settle; set `motion.spotlight.look` to `classic`, `soft`, `ring` or `lift` only when the change calls for it, see [Focus looks](../../../docs/evidence-video.md#focus-looks)), and with the house `cursor.synthesize` a capture recorded without a track still gets a cursor that glides to and clicks each region. A recorded track always wins. To film the walkthrough with a camera that follows the pointer instead (push in where it dwells or clicks, pull back when idle), set `motion.zoom.follow: "cursor"` (with `motion.zoom.easing: "spring"` for a settling move); the step regions then only lead a synthesized cursor. On a compared viewport with `beforeCursor`/`afterCursor` tracks the same key gives each pane a camera on its own pointer (`"before"` or `"after"` makes both follow one side); it stays on the whole capture through the hold, so highlights and callouts still land.

### Expo (`apps/leclap-expo`)

- Use a **Release** build on the iPhone simulator and on the Android emulator: `pnpm --filter @leclap/expo ios --configuration Release` and `pnpm --filter @leclap/expo android --variant release`. A dev build shows the dev menu and runs slower. The native engine must be built first; see the **ondevice-ffmpeg-engine** skill.
- Release builds need real media, not Git LFS pointers. The app's own media (`apps/leclap-expo/assets/sample.mp4` and `assets/musics/*.mp3`) are in no digest-pinned bundle, so hydrate just those: `git lfs pull --include "apps/leclap-expo/assets/**"`. A bundled template's music, fonts or video must also be registered in `mediaCatalog` `*_ASSETS`, or an on-device compile fails with "unknown".
- Drive the app with Maestro (flows in `apps/leclap-expo/.maestro/`) or its deep links (`leclap://…`), so a capture can be repeated.
- Stills: `xcrun simctl io booted screenshot after.png` and `adb exec-out screencap -p > after.png`.
- Video: `xcrun simctl io booted recordVideo --codec h264 capture.mov` and `adb shell screenrecord /sdcard/capture.mp4`, then `adb pull`.
- The simulator has no camera. A recording flow falls back to Upload there, so say so if the evidence uses an uploaded clip.

## 3. Snapshots

- **Format**: still WebP at quality 80–85, converted with `ffmpeg -i shot.png -c:v libwebp -quality 82 shot.webp`. Use mise's FFmpeg; Homebrew's has no `libwebp`. Snapshots are stills; the only animated WebP allowed is the evidence preview (below).
- **Curate**: about 15 images at most. Prefer before/after pairs of the same state, side by side, composed with `ffmpeg … hstack` or one row of a markdown table.
- **Look at every image yourself** before it goes in. A shot of the wrong state, a spinner or a cropped control is worse than none.

## 4. The video, made by LeClap

Render it with LeClap's own packaged evidence template: `leclap render evidence-house --content content.json`. The template ships with the engine and is rendered by id; the only file you write is the content file. Do not substitute a personal skill template, a TaskNest wrapper, a per-project build script or a separately recreated LeClap design. A personal evidence skill must delegate here, not override this workflow. Read [`docs/evidence-video.md`](../../../docs/evidence-video.md) before the first render: it lists every key and its default. The video is an intro card, the two runs side by side and in step per viewport (with a freeze, highlights and callouts), and a closing card.

```bash
pnpm --filter ffmpeg-video-composer build && pnpm --filter @leclap/cli build   # render with the working copy
node packages/leclap-cli/dist/index.js validate evidence-house --content <work>/content.json
node packages/leclap-cli/dist/index.js render evidence-house --content <work>/content.json \
  --assets apps/leclap-web/public --poster --manifest --qc -o <work>/leclap-pr-<n>-evidence.mp4
```

Add `--pr-block github` to also write `<work>/leclap-pr-<n>-evidence.pr.md`, the description block: replace `{{VIDEO_URL}}` in it with the `user-attachments` URL once attached (the URL stays alone on its line).

Run it from the repository root: the house style is the root [`leclap.config.json`](../../../leclap.config.json), found from the working directory up. It names LeClap (`project.name`, the wordmark on the cards) and its mark (`brand.icon`, on the cards and in the header), and sets the drawn cursor (`evidence.cursor`): `follow: "page"` (the I-beam over text, the hand over links), `synthesize: true` (a walkthrough without a track gets a cursor from its steps' `focus`), the click ripple and a click sound. There is no music bed. `evidence-house` brings the rest of the look (kinetic cards in the brand gradient, the clap, the label row, the player bar under the poster). The fonts (Oswald, Rubik, Roboto Mono) ship with LeClap. `--assets apps/leclap-web/public` is required: the mark (`favicon.svg`) is read from the assets directory only, and without it the render stops with `Refusing to read a file outside the staged media directories`. Don't restyle one video from its content file unless the change needs it.

- **`--content` is the only file you write.** It holds `ticket`, `summary` (the change in one line), optionally `intro.headline` and `outro{headline, subtitle}`, and `viewports[]`: one item per viewport with a `name`, an optional `orientation: "portrait"` for phone captures, `clipSeconds`, `freeze{at}`, and `sides[]` (`before`, then `after`), each with `capture`, `cursor` (its pointer track), `trim`, `pane{title, desc}`, and for the freeze its `highlight{x, y, w, h}` (capture pixels) and an optional `callout`. The badge and chip wording is `sides{before, after}{badge, chip}` at the top level. Keep each chip to about 15 characters: a 390 px phone capture is laid out in portrait panes, where the chip sits beside the pill above the pane and gets about 170 px at size 20 (`html_text_overflow` refuses a longer one; `label_overflow` with `labels.renderer: drawtext`, the older square pill). The pills default to the quiet `tint` pill; tune it from `labels` in `leclap.config.json` (or the content) with `badgeFill` (0 to 1), `badgeBorder` (px, 0 to 3), `badgeBorderOpacity`, `badgeDot`, `badgeText` (`$color.<name>` or `#rrggbb`, never `@alpha`), `badgePadding`, `badgeCase` (`upper` or `none`) and `badgeTracking` (em); `badgeStyle: "solid"` brings back the square block.
  - Capture paths are relative to the content file. Captures must sit inside the project root (the folder of `leclap.config.json`, else the working directory) and be real images or videos: run the CLI from the repository root and keep `<work>` in its git-ignored `build/`, not the session scratchpad. The CLI refuses anything else before rendering. The content file is trusted like a command-line argument, so never point it at files outside the evidence. The house style's images (`brand.logo`, `brand.icon`) must sit under the assets directory.
  - `trim` is a **start offset** into the capture, not a duration. Set each side's trim so both runs reach the change at the same second, and `freeze.at` to that second. How long the freeze lasts is `motion.hold`, for every viewport.
  - A validation error names the key by its path (`viewports[0].sides[1].pane.title`). A copy that is too long is refused: shorten it, never widen the box.
  - The cursor track follows the same rules as a capture (inside the project, in `build/`): `cursor_track_unreadable` is a missing or malformed track, `cursor_track_size_mismatch` one recorded at another size than its capture (record it at the capture's size). Fix every cursor error and warning `leclap validate` prints before rendering.
- **FFmpeg**: the cards need an FFmpeg with `drawtext`. Use mise's or `ffmpeg-static` on PATH; Homebrew's has none.
- **Output**: one `.mp4`, H.264 `yuv420p`, tagged bt709 (a bt470bg/yuvj420p tag freezes the video in Chrome), with faststart. Aim for 15–40 s and **under 10 MB**, GitHub's attachment cap on free plans.
- **Watch it** at full speed and on a frame sheet: `ffmpeg -i evidence.mp4 -vf fps=1,scale=480:-2,tile=6x4 sheet.png`.
  - Check both sides read clearly and the labels are right.
  - Check the after side really is the branch.
  - Check the cursor: it shows, glides (no jumps, no flicker), and clicks where the page reacts. On a compare pane's hold the pointer sits on the element the highlight frames: set `cursor.hold: "fade"` so it fades out over the hold and returns when the capture plays on (the frozen frame never carries a ripple either way).
- **Reconstructed before**: if the before can't be recorded (the base branch doesn't build any more), say so in the description. Never pass a reconstruction off as a recording.

## 5. Store and embed

- **Storage**: put everything under `.github/pr-media/<pr-slug>/`. That means the curated WebP snapshots, the `.mp4`, and the script that produced them (`record.mjs`, `make-media.sh`, `content.json`), so the evidence can be regenerated. Name the video `<project>-<ticket>-evidence.mp4` with `-o` (e.g. `leclap-pr-112-evidence.mp4`), so a downloaded file still says what it proves. Commit them with the PR. This overrides the example skill's "evidence is not committed": that rule is for its scratch renders, while this repo keeps the PR's curated evidence in git. Keep raw captures and scratch renders out of git, in a git-ignored `build/` inside the repository (the render refuses captures outside the project).
- **Images**: use `raw.githubusercontent.com` URLs **pinned to the full commit SHA** that contains them. Pushing new media, or rewriting the branch with a force-push, means updating the pins: a rewritten SHA stops resolving once it's garbage-collected.

  ```markdown
  ![Builder, 390 px: before and after](https://raw.githubusercontent.com/heristop/leclap/<full-sha>/.github/pr-media/<pr-slug>/builder-390.webp)
  ```

- **Video: the inline player is mandatory.** The PR is not done until the video plays in the description. A poster image linking to the `.mp4`, or any link to the file, is **not** an acceptable fallback: GitHub downloads it instead of playing it. Only a GitHub attachment URL, `https://github.com/user-attachments/assets/<id>` pasted on its own line, renders as an inline player; `<video>` tags and `raw.githubusercontent.com` or `github.com/<repo>/raw/…` links don't play.
  - There is no REST or `gh` API for these uploads: only a logged-in GitHub session can make one, and that session is the user's own browser. Drive it with the agent's browser tool (Claude in Chrome, or the equivalent in Codex). Never sign in for the user, and never use a headless or separate browser profile: it isn't logged in.
  - **Attach, automated** (`leclap attach github --script` prints the script; in this repo read [`packages/leclap-cli/assets/attach-github.js`](../../../packages/leclap-cli/assets/attach-github.js)):
    1. Commit and push the `.mp4` first, then build its raw URL pinned to the full SHA: `https://raw.githubusercontent.com/heristop/leclap/<full-sha>/.github/pr-media/<pr-slug>/evidence.mp4`.
    2. Open the PR's conversation page in the user's browser.
    3. With the browser tool's JavaScript execution, paste the script and run `await attachVideo('<raw-url>')`. The page fetches the file itself (no local file access needed), hands it to the comment box (the classic page's file input, or a paste on the new PR page, whose composer renders only once scrolled into view), waits for GitHub's `https://github.com/user-attachments/assets/<id>` link, and restores the box: no comment is posted. If the browser tool cuts a single call off before the upload ends (around 45 s), run `startAttachVideo('<raw-url>')` instead (it returns `busy` while a run is pending) and poll `attachVideoResult()` until it returns the URL, or stop on `error: …`. Only the "Leave a comment" box is used, and only the text the upload inserted is taken back out.
    4. Write that URL into the description with `gh pr edit <n> --body-file …`, on its own line right after the opening reason.
    5. Verify: `gh pr view <n> --json body` contains the URL, and the PR page shows a `<video>` element in the description.
  - **Fallback, when the script can't run** (no browser tool connected, or the user isn't logged in): embed the poster `--poster` writes beside the video (`<project>-<ticket>-evidence.webp`, the frozen comparison with a player bar), linked to the committed `.mp4`, so one click downloads it:

    ```markdown
    [![Evidence video, made with LeClap: click to download](https://raw.githubusercontent.com/heristop/leclap/<full-sha>/.github/pr-media/<pr-slug>/leclap-pr-<n>-evidence.webp)](https://raw.githubusercontent.com/heristop/leclap/<full-sha>/.github/pr-media/<pr-slug>/leclap-pr-<n>-evidence.mp4)
    ```

    Tell the user in chat that the inline player is waiting for their browser, and swap the capture for the `user-attachments` line as soon as it's connected. No "pending" note in the description: the capture is the fallback.

  - Never say the evidence is complete while only the fallback is in place.
  - The committed `.mp4` under `.github/pr-media/<pr-slug>/` stays the source of truth for regenerating the video; the attachment is what plays.
  - **Preview, optional**: an animated WebP of the comparison hold (`leclap render … --preview`, a few seconds, under 2 MB) may sit above the inline player, so the change reads before anyone presses play. It goes next to the video, never instead of it: the inline player stays mandatory.
  - **No GIF anywhere**, not even as a preview: use the animated WebP above.
- **Publishing needs consent**: uploading the video, committing, pushing and editing the PR are outward-facing. Do them only once the user has asked for the PR or approved it.

## 6. Description shape

- **Open with the reason**: the defect, or what was missing, in plain words. Never open with the change list.
- **Show the evidence right after**: the video first, as its `user-attachments` URL on its own line so it plays inline (or, until the browser is connected, the click-to-download capture), then the snapshot pairs with one-line captions (viewport, theme, state).
- **Then** the change, the tests, and anything a reviewer must know: what wasn't captured and why, follow-ups.
- No AI attribution in the description or the commits.

## Checklist

- [ ] `git diff --name-only origin/main...HEAD` touches `apps/leclap-web/` or `apps/leclap-expo/` → evidence required (or a one-line "No visible change" note).
- [ ] Before from `git merge-base origin/main HEAD`, after from the branch, same state and data.
- [ ] Web: 1440 and 390 px, light and dark where both exist. Expo: iOS simulator and Android emulator, Release builds.
- [ ] Every snapshot is a still WebP (an optional animated WebP preview of the video is the only exception), looked at, about 15 at most, and pinned to the full commit SHA.
- [ ] Each web capture has its pointer track (`recordCursor`, at the capture's size), named as its side's `cursor`; every walkthrough step has a `focus`. In the video the cursor shows, glides and clicks where the page reacts.
- [ ] The video is rendered by LeClap (`leclap render evidence-house --content …`), H.264 bt709 with faststart, under 10 MB, and watched end to end.
- [ ] The video plays inline in the saved description: a `user-attachments` URL on its own line, checked on the page or in `gh pr view --json body`. Without a connected browser, the click-to-download capture is in place and the user knows the player is waiting. No GIF.
- [ ] The video is named `<project>-<ticket>-evidence.mp4`.
- [ ] The media and the scripts that made them are in `.github/pr-media/<pr-slug>/`.
- [ ] The description opens with the reason.
