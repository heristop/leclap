---
name: evidence-video
description: Create the before/after evidence video for a PR or MR with LeClap's packaged evidence template, from a leclap.config.json and one content.json. Use when preparing this artifact, capturing its evidence, or debugging its render.
---

# Evidence video

When a task calls for a before/after evidence video, prepare it for the pull or merge request beside
any stills. This skill covers that one workflow: capture the two runs, write one content file, render
LeClap's packaged template.

The video is three parts, joined by 0.5 s fades:

1. **The intro card.** The ticket, the change in one headline, one line of summary, and the BEFORE and
   AFTER rows.
2. **The comparison.** BEFORE and AFTER play at the same time, side by side, each trimmed so the change
   lands on the same second. Both panes then hold on that frame, a frame in each side's colour rings
   the changed area and a short callout names what each side does.
3. **The outro card.** What to review, where to look first, and the signature.

It is an example from the LeClap repo, written to be dropped into `.agents/skills/evidence-video/` of
the app under review: copy `SKILL.md` and `content.example.json` only (plus `measure-focus.mjs`, `apply-focus.mjs` and `verify-focus.mjs` to measure step focus). The template is packaged with
LeClap, so the render needs no script and no template file.

The published artifact is the final `.mp4`, played inline in the description. **No GIF anywhere**, not
even as a preview or fallback: it is not the deterministic artifact, and it makes the real video easy
to miss.

**Compare or walk through.** Compare before and after by default. When there is nothing meaningful to
compare (a brand-new screen or section, motion a side-by-side cannot show, a change whose before is
empty), set `"mode": "walkthrough"` on the viewport with one `sides` entry and up to twelve timed
`steps` (four reads best in a short clip) (`{ "at": <seconds>, "text": "<what to look at>" }`); a walkthrough ignores `freeze`, `slowmo` and
`zoom`. The rest of the structure is yours: a `synthesis` (`{ "title"?, "points": [one to three review
points] }`, a card before the outro) is optional, for when a recap helps the reviewer, and `sections`
inserts more where you choose (`at`: `"intro"`, a viewport name or `"end"`), each a house `card`
(`{ "title", "points"?, "body"? }`) or any template `section`. Keep the before/after stills in the
description either way.

---

## 0. The three steps

```bash
# 1. capture the two runs (section 3), e.g. into <work>/raw/before.webm and <work>/raw/after.webm
# 2. write <work>/content.json (shape: content.example.json beside this file)
# 3. render
npx @leclap/cli validate evidence-house --content <work>/content.json
npx @leclap/cli render evidence-house --content <work>/content.json --poster --manifest --qc \
  -o <work>/<project>-<ticket>-evidence.mp4
```

`evidence-house` is LeClap's own look (kinetic cards, a clap, a label row over each pane, a player bar
under the poster); `evidence-dark` and `evidence` are the plain dark and light looks. All three read the
same two files:

- **`leclap.config.json`**, at the repository root, written once: the house style (brand, fonts,
  colours, wording, timings). See [the project file](#1-the-project-file).
- **`content.json`**, one per pull request: the ticket, the copy and the captures. Copy
  [`content.example.json`](./content.example.json); `validate` refuses an unknown key or a value out of
  range with its path (keys starting with `_` are notes).

| Key                             | What it is                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| `ticket`                        | The PR or MR (`PR #109`), on the intro, the outro and the comparison header.                |
| `summary`                       | The change in one line, under the intro headline.                                           |
| `intro.headline`                | The change, in capitals, on one line.                                                       |
| `outro.headline`, `.subtitle`   | What to review, in capitals, and where to look first.                                       |
| `sides.before`, `sides.after`   | `badge` (`BEFORE` / `AFTER`, 8 characters) and `chip`, a few words beside it.               |
| `viewports[]`                   | One comparison per item: `name` (shown in the header), `clipSeconds`, `freeze.at`, `sides`. |
| `viewports[].clipSeconds`       | Seconds of each capture shown (default 6).                                                  |
| `viewports[].freeze.at`         | Where both panes hold, in seconds from the start of the clip (after `trim`).                |
| `viewports[].sides[]`           | Before, then after: `capture`, `trim`, `highlight`, `callout`, `pane.title`, `pane.desc`.   |
| `viewports[].sides[].capture`   | The recording, relative to the content file and inside the project. Both of the same size.  |
| `viewports[].sides[].trim`      | **Start offset** into the capture, in seconds. Pick it so both runs line up.                |
| `viewports[].sides[].highlight` | `{ x, y, w, h }` of the changed area, in capture pixels, framed during the hold.            |
| `viewports[].sides[].callout`   | What this side does, in plain words, shown during the hold only (44 characters).            |
| `viewports[].sides[].pane`      | `title` (one line) and `desc` (three lines at most) under the pane.                         |

The full reference, with every key of the house style and its default, is
[`docs/evidence-video.md`](../../../docs/evidence-video.md) in the LeClap repo. The hold lasts
`motion.hold` seconds (default 2.4), the same for every viewport; `freeze.hold` is refused with a
pointer to it.

> **`trim` is a START OFFSET, not a duration.** The length is `clipSeconds`. Taking it as a length puts
> the clip at the top of the capture, which on a Playwright walk is the page load, not the change. Set
> each side's trim so both runs reach the change at the same second, then set `freeze.at` to that
> second. The render refuses a capture shorter than `trim + clipSeconds`, and two captures of different
> sizes in one viewport, rather than freezing one pane on its last frame or distorting it.

> **A refusal is the guard working, not an obstacle.** A string longer than its box (`maxLength`, or
> `html_overflow` once laid out) stops `validate`. Shorten the copy. Never widen the box or bypass the
> check.

### Try it on the LeClap demo shop

From `examples/agentic-pr-video/` in the LeClap repo, with Playwright and an FFmpeg with `drawtext`
set up as its README says:

```bash
node demo-shop/record.mjs --out build/evidence/raw
cp evidence-skill/content.example.json build/evidence/content.json
node ../../packages/leclap-cli/dist/index.js render evidence-house --content build/evidence/content.json \
  --assets ../../apps/leclap-web/public --poster --manifest --qc -o build/evidence/leclap-shop-123-evidence.mp4
```

The LeClap repo's root [`leclap.config.json`](../../../leclap.config.json), found by walking up, is the project file: it
names the LeClap mark as the header icon and the 4.4 s intro of the LeClap house style. It names no
fonts: Oswald, Rubik and Roboto Mono ship with LeClap. `--assets` points at the folder the mark sits in, because an image of the house style is
read from the assets directory only. `build/` is git-ignored there. The demo shop records 1280×720, so
its panes are letterboxed: that is the 16:9 case working as intended.

---

## 1. The project file

`leclap.config.json` sits at the repository root and is found from any subfolder. A minimal one:

```json
{
  "fonts": "brand/fonts",
  "brand": { "icon": "assets/brand/icon.png" },
  "project": { "name": "Shop" },
  "viewports": [{ "name": "desktop", "width": 1280, "height": 720 }],
  "evidence": {
    "motion": { "hold": 2.4 }
  }
}
```

- `brand.icon` is the mark in the comparison header; `brand.logo` adds a watermark over the whole
  video. Both must sit under the assets directory (`assets/` where the command runs, `--assets`, or
  `assets` in the project file), otherwise the render stops with `Refusing to read a file outside the
  staged media directories`.
- `viewports` is the list the capture scripts read (name and size); the render reads the list of the
  content file.
- The `evidence` block is the house style: every key of the
  [customization reference](../../../docs/evidence-video.md#customization-reference). The same keys at
  the top level of `content.json` override it for one video.

Add `"$schema": "./node_modules/@leclap/cli/schemas/evidence.config.schema.json"` (and
`evidence.content.schema.json` in the content file, relative to it) for editor completion.

---

## 2. The tool

**The CLI** renders the packaged template by id. `npx @leclap/cli` is fine for a CLI invoked a few times
per video; pin a version in `package.json` for a team. Inside the LeClap repo,
`node packages/leclap-cli/dist/index.js` renders with the working copy.

```bash
npx @leclap/cli diagnose      # which FFmpeg the render will use; worth running first
```

The render needs an FFmpeg with `drawtext` (the libfreetype build) and `libwebp` for `--poster`. Some
builds ship without libfreetype (the Homebrew bottle, at the time of writing): `diagnose` says so. Use
the FFmpeg pinned through the repo's `mise.toml`, or another verified binary on `PATH`.

`--manifest` writes the digests of the inputs and the output for `leclap verify`; `--qc` fails the
render on a malformed output instead of letting it reach the PR. Its `silence` judgement says the
track is silent; that is expected.

**Which FFmpeg runs the render is not cosmetic.** Two builds render the same picture but not the same
bytes. Pin one FFmpeg for a batch of changes so their videos match each other.

Before rendering, look at it:

```bash
npx @leclap/cli snapshot evidence-house --content <work>/content.json --per-section --sheet 3x2
npx @leclap/cli snapshot evidence-house --content <work>/content.json --at compare_desktop.start+3
```

---

## 3. Capturing the two runs

Prefer a **hermetic** capture: stub the backend in the browser context (Playwright `page.route`, or a
recorded HAR), so nothing another session does can disturb it and no customer data reaches the frame.

Record with Playwright `recordVideo`, both runs at the **same size**. The LeClap demo shop's
[`record.mjs`](../demo-shop/record.mjs) shows the choreography: eased, curved pointer glides logged by the
pointer-track recorder (`leclap capture --cursor`, or `recordCursor` of `ffmpeg-video-composer`; headless recordings show no cursor, so LeClap
draws it from `<side>.cursor.json`), the page load trimmed off, H.264 out.

Keep the captures **inside the project** (the folder of `leclap.config.json`), under a git-ignored path:
the CLI refuses a capture outside it, or one that is not an image or a video by its content.

**The "before" must be a real build.** Check out `git merge-base origin/main HEAD` in a separate
worktree, build it, and replay the same spec. If you ever reconstruct it instead, by reverting the
change locally, **say so in the description**.

**Playwright's video timeline is not wall-clock aligned.** A 15.3 s test produced a 13.9 s file. Anchor
each trim on the event: sample frames around it, or profile frame differences cropped to where the
change shows, then set the two trims so the event lands on the same section second:

```bash
ffmpeg -i raw/after.webm -vf "crop=240:60:1040:0,select='gt(scene,0.002)',metadata=print:file=-" \
  -an -f null - 2>/dev/null | grep -o 'pts_time:[0-9.]*'
```

Measure `highlight` on a full-resolution frame of the capture at the freeze second
(`ffmpeg -ss <trim+at> -i raw/before.webm -frames:v 1 f.png`), and check it by drawing it
(`-vf drawbox=x=…:y=…:w=…:h=…:c=red`) before you render.

**Redact what is private.** An email, a token, a customer name or a card number in a real capture is listed
as `viewports[].sides[].redact` (up to 8 `{ x, y, w, h }` in capture pixels, integers, fully inside the capture);
the video shows them pixelated, in every frame, whatever the zoom. Look at the rendered frames before you attach it.

**Trim hard.** Every second that is not the change or its immediate aftermath is a second the reviewer
spends not seeing the point.

---

## Measure step focus

A walkthrough step's `focus` is a rect in capture pixels. Estimated bounds drift: after a loading state and a
transition they cross the wrong row, and the `role="dialog"` wrapper measures as the whole screen. For a Playwright
flow, measure the visible panel once it has settled, per viewport and step, with [`measure-focus.mjs`](./measure-focus.mjs):

```js
const log = createFocusLog('pr/focus.json');
await page.getByText('Order 6').waitFor(); // the real content first
await log.measure(viewport.name, 0, page.getByRole('region', { name: 'History' }), page);
log.clear(viewport.name, 1); // an unframed transition: this step points at nothing
log.save();
```

`measure` waits for fonts and for animations to end, requires exactly one visible match, and returns once the box
holds still. It pads by 8 CSS px, rounds outwards, scales to the recording (`{ scale: 2 }` for a 2x recording) and
clips to its edges. It refuses a missing, ambiguous, off-screen or moving target, and a box that fills the viewport
(point at the panel, not the backdrop). Run order, after the capture has finished writing the content file:

```bash
leclap capture before --flow evidence-skill/focus-flow.mjs --content pr/content.json  # 1. capture and measure
node evidence-skill/apply-focus.mjs --content pr/content.json --focus pr/focus.json   # 2. write steps[i].focus
node evidence-skill/verify-focus.mjs --content pr/content.json --out pr/focus-frames  # 3. frames with the rect drawn
```

`apply-focus` sets a `focus` from a rect and deletes it on `null` (clear it when the target disappears); timing,
text, cursor tracks and other viewports are untouched, so re-running it changes nothing. `verify-focus` writes two
frames per step, at source time `trim + step.at` plus the ramp and just before the next step: look at both. The
[`focus-fixture`](./focus-fixture/index.html) and [`focus-flow.mjs`](./focus-flow.mjs) show a delayed dialog, a mobile
bottom sheet and a full-screen wrapper. Native recordings (no Playwright locator) keep the manual measuring above.

---

## 4. Before you publish

**Watch it.** End to end at full speed, and on a frame sheet (`snapshot --per-section --sheet 3x2`, or
`ffmpeg -i <video> -vf "fps=1,scale=426:-2,tile=4x4" -frames:v 1 sheet.png`). Then check full-resolution
frames of the intro, the comparison, the hold with its highlights and callouts, and the outro. This has
caught bad takes before: one fired while a toast was still up, another was polluted by leftover cart
state from a debug run.

**The video must play inline in the description.** A poster or a link to the file is not acceptable:
GitHub downloads a linked `.mp4` instead of playing it. Uploading and editing the description are
outward-facing, so do them only once the user has approved publishing:

- **GitHub:** only an attachment URL (`https://github.com/user-attachments/assets/<id>`, pasted on its
  own line) renders as a player. `<video>` tags and `raw.githubusercontent.com` or `github.com/…/raw`
  links do not play. There is no REST or `gh` API for these uploads: it takes the web editor of a
  logged-in browser: the user's own, driven by the agent's browser tool (Claude in Chrome, or the
  equivalent in Codex). Keep the file under 10 MB (the attachment cap on free plans). Automate it
  with LeClap's attach script (`leclap attach github --script`, or `packages/leclap-cli/assets/attach-github.js` in the LeClap repo): run in the
  PR page, it fetches the pushed `.mp4` from its raw URL, drops it into the comment box like a
  drag-and-drop, returns the `user-attachments` link and posts nothing. Then write the link into the
  description with `gh pr edit` and check the page shows a `<video>` player. With no browser tool
  connected, embed the poster `--poster` writes beside the video (`<output>.webp`: the first hold with
  a player bar), linked to the `.mp4` so one click downloads it, and ask the user to connect their
  browser so the poster can be swapped for the player.
- **GitLab:** use the [Markdown uploads API](https://docs.gitlab.com/api/project_markdown_uploads/)
  and embed the `markdown` it returns.

Never present a download link as the video, and never call the evidence complete while the upload is
pending. Preserve the rest of the description byte for byte, except GIF embeds, which you remove.

**Language is a content choice.** Write the copy in the language your reviewers read. When the
description is read in one language and the tracker in another, render once per language with a
content file each.

---

## 5. Machine etiquette

Several agents may share the machine. Use the ports you were given, and address servers as
`127.0.0.1:<port>` rather than by name. **Never kill a process you did not start.** Stop your own
servers before you finish.
