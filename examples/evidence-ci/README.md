# Evidence in CI

Record the before/after captures of a pull request, render the evidence video and attach it. The guide is
[`docs/evidence-video.md`](../../docs/evidence-video.md). Recording and attaching are `leclap` commands now; the files in
this folder are the **deprecated** copy-and-own recipes they replace. Each carries the notice "Deprecated since
@leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor". They stay
self-contained until then, so a project that links to them keeps working.

## Record and attach with leclap

Install `@leclap/cli` and Playwright once (`npm i -D @leclap/cli @playwright/test`, then `npx playwright install chromium`;
an FFmpeg with `libwebp` on `PATH`, `npx leclap diagnose` says what yours can do). List the `viewports` in
`leclap.config.json`, write the steps that reach the change in `evidence/flow.mjs`, then record both sides:

```js
// evidence/flow.mjs
export default async function flow({ page, cursor }) {
  await page.goto('/');
  await cursor.click(page.locator('#add'));
  await page.getByText('Your cart').waitFor();
}
```

```bash
git worktree add ../base "$(git merge-base origin/main HEAD)"
npx leclap capture before --flow evidence/flow.mjs --app ../base --build 'npm ci && npm run build' --serve 'npx vite preview --port $PORT --strictPort' --cursor
npx leclap capture after --flow evidence/flow.mjs --build 'npm run build' --serve 'npx vite preview --port $PORT --strictPort' --cursor --highlight '#add' --focus spotlight
git worktree remove ../base
```

`leclap capture` builds and serves the app with `--serve` / `--build` / `--port` (or records an app that already runs with
`--base-url`), writes `pr/raw/<viewport>-<side>.webm` and updates `pr/content.json`: the highlight (`--highlight`, per side),
the zoom or spotlight (`--focus`), the redact rects (`--redact '<selector>[,<selector>…]'`, at most 8) and the pointer track
(`--cursor`). `--allow-host` (repeatable) restricts the page to the app host plus the hosts you name; without it nothing is
restricted. Render as usual, then attach:

```bash
npx leclap render evidence --content pr/content.json --poster --manifest --qc -o out/evidence.mp4
npx leclap attach gitlab --url out/evidence.mp4     # GITLAB_TOKEN, CI_API_V4_URL, CI_PROJECT_ID (or --api, --project)
npx leclap attach github --script                   # prints the script to run on the pull request page
```

`github-actions.yml` and `gitlab-ci.yml` are the CI jobs; the GitLab one runs `node evidence/attach-gitlab.mjs` today and will use `leclap attach gitlab` (the recommended replacement, shown above) once `@leclap/cli` 0.9.0 is published.

## Migrating from copied helpers

1. Delete the copied files from your `evidence/` folder: `capture.spec.ts`, `capture.sh`, `playwright.config.ts`,
   `capture-rects.mjs` and `capture-rects.d.mts`, `capture-cursor.mjs` and `capture-cursor.d.mts`, `attach-gitlab.mjs`
   and `attach-gitlab.d.mts`, and `attach-github.js`.
2. Move the flow of your `walkThrough` into `evidence/flow.mjs`: its default export takes `{ page, cursor, viewport, baseUrl }`.
3. Replace the recording steps (`bash evidence/capture.sh before ../base`) with `leclap capture before --flow evidence/flow.mjs --app ../base`.
   `EVIDENCE_HIGHLIGHT`, `EVIDENCE_FOCUS`, `EVIDENCE_REDACT` and `EVIDENCE_CURSOR=1` become `--highlight`, `--focus`, `--redact`
   and `--cursor`; `PORT`, `BUILD_CMD` and `SERVE_CMD` become `--port`, `--build` and `--serve`.
4. Replace `node evidence/attach-gitlab.mjs --url <file>` with `leclap attach gitlab --url <file>`, and paste the output of
   `leclap attach github --script` instead of `attach-github.js`.

## Deprecated: the copied recipe

Everything below describes the files of this folder. Use the commands above instead.

| File                   | What it is                                                                                                  | Where it goes in your repository           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `capture.spec.ts`      | Playwright test: one flow per `viewports[]` entry, `pr/raw/<viewport>-<side>.webm`                          | `evidence/capture.spec.ts`                 |
| `capture-rects.mjs`    | `captureRect`, `withCapturedRect`: a bounding box as the rect `pr/content.json` takes                       | beside the spec (+ `capture-rects.d.mts`)  |
| `capture-cursor.mjs`   | `recordCursor`, `withCapturedCursor`: the pointer track a walkthrough or compare pane draws its cursor from | beside the spec (+ `capture-cursor.d.mts`) |
| `capture.sh`           | Builds, serves and records one side, then stops the server                                                  | beside the spec                            |
| `playwright.config.ts` | Used by `capture.sh`: `testDir` is this folder                                                              | beside the spec                            |
| `github-actions.yml`   | Render on `pull_request`, upload the artifact, one sticky comment with the link and digest                  | `.github/workflows/evidence.yml`           |
| `gitlab-ci.yml`        | Render on `merge_request_event`, upload the video, post the Markdown that plays it inline                   | merge into `.gitlab-ci.yml`                |
| `attach-github.js`     | The inline player on GitHub: run in a logged-in browser on the pull request page                            | anywhere (it is pasted into a page)        |
| `attach-gitlab.mjs`    | `uploadToGitlab` and a command line that prints the Markdown (+ `attach-gitlab.d.mts`)                      | `evidence/attach-gitlab.mjs`               |

### Adopt it

1. Copy this folder into the repository (for example as `evidence/`). The paths below assume that; the spec and the
   scripts are plain files you own and edit.
2. Install the tools: `npm i -D @leclap/cli @playwright/test` and `npx playwright install chromium`, with an FFmpeg that
   has `drawtext` and `libwebp` on `PATH` (`npx leclap diagnose` says what yours can do).
3. Write `leclap.config.json` with the `viewports` to record (`{ name, width, height }`) and `pr/content.json` with the same
   viewport names, the two `sides` of each and their copy (see the Quick start of the guide). Edit `walkThrough` in the
   spec so it drives the page to your change.
4. In the CI file, point the `leclap` steps at your paths. The GitHub job needs nothing else; the GitLab job needs a masked
   `GITLAB_TOKEN` (see Tokens).

### Record both sides

`capture.sh <side> [app-dir]` builds the app in `app-dir`, starts its server, waits until it answers, records, and stops the
server on the way out, even when the recording fails. It refuses a port that already answers, so a stale server is never
recorded. Run it twice, from the repository that holds `leclap.config.json` and `pr/`:

```bash
git worktree add ../base "$(git merge-base origin/main HEAD)"
(cd ../base && npm ci)
bash evidence/capture.sh before ../base
EVIDENCE_HIGHLIGHT='#add' EVIDENCE_FOCUS=spotlight bash evidence/capture.sh after .
git worktree remove ../base
```

Defaults: `PORT=4173`, `BUILD_CMD='npm run build'`, `SERVE_CMD='npx vite preview --port $PORT --strictPort'`,
`RECORD_CMD='npx playwright test --config <this folder>/playwright.config.ts'`. The default records with the spec and config next to the script, so it works wherever the folder is copied, and your own Playwright config and `testDir` do not matter. Both runs read the same
viewport list, and `recordVideo.size` is the viewport, so the capture is the size `leclap validate` expects.

#### The highlight, per side

`EVIDENCE_HIGHLIGHT=<css selector>` writes that element's bounding box into `pr/content.json` as the highlight of the side
being recorded, for each viewport. Each run names its own selector, so the before side may frame a different element than
the after side, and a side recorded without `EVIDENCE_HIGHLIGHT` has its rect cleared, so an earlier run leaves no frame behind:

```bash
EVIDENCE_HIGHLIGHT='#tinyAdd' bash evidence/capture.sh before ../base                      # the old link
EVIDENCE_HIGHLIGHT='#add' EVIDENCE_FOCUS=spotlight bash evidence/capture.sh after .        # the new button
bash evidence/capture.sh before ../base                                                    # before, no frame
```

`EVIDENCE_FOCUS=zoom|spotlight` also writes the after rect as the viewport's `zoom` or `spotlight`.

#### Redact what is private

`EVIDENCE_REDACT='<selector>[,<selector>…]'` writes the bounding box of every node each selector matches (all of them, not
the first) into `pr/content.json` as the `redact` list of the side being recorded, in capture pixels, clamped to the capture,
at most 8. The video shows those regions pixelated (`evidence.redact.block` in `leclap.config.json`, 16 by default). A
box off the capture is dropped with a warning; more than 8 regions, or any selector that matches no visible node in the capture (each one is checked, and the error names it), fail the run (narrow the selector or split the rects across runs). The rects are read once, at the end of the flow, so a node that moves during the clip is covered only where it was then. A side
recorded without the variable has its list cleared:

```bash
EVIDENCE_REDACT='#email,.card-number' bash evidence/capture.sh after .
```

`leclap validate` refuses a redact rect that is not fully inside the capture (`evidence_redact_outside_capture`).

#### Draw the cursor

Playwright's screencast never paints the mouse pointer. With `EVIDENCE_CURSOR=1`, the spec records it: drive the mouse
through the `cursor` recorder that `walkThrough` receives (`await cursor.click(page.locator('#add'))`,
`await cursor.move(x, y)`), and the spec writes `pr/raw/<viewport>-<side>.cursor.json` and names it as the side's
`cursor` in `pr/content.json`. A walkthrough viewport, or each pane of a compare viewport, draws it as a styled
cursor that glides between positions,
presses and ripples on each click, and fades out when idle (`evidence.cursor` in `leclap.config.json`). A side
recorded without the variable has its cursor cleared. The track is in capture pixels and must be recorded at the
capture's size; `leclap validate` refuses one that is not (`cursor_track_size_mismatch`) or cannot be read
(`cursor_track_unreadable`).

```bash
EVIDENCE_CURSOR=1 bash evidence/capture.sh after .
```

#### Caveats

- **`clipSeconds` must match the flow.** A viewport shows `clipSeconds` (default 6) of each capture, and a capture shorter
  than that is refused (`comparison_source_too_short`). Playwright records an idle page sparsely, so a short flow can come
  out near 1 s: lengthen the flow, or lower `clipSeconds` and `freeze.at` in `pr/content.json`.
- **A phone viewport needs a responsive page.** On a page that does not fit the narrow width, the element sits past the
  right edge of the capture and the render refuses the rect (`comparison_rect_outside_source`). Fix the page, or record that
  viewport at a width the page supports.
- **A spotlight is per viewport.** It brightens the same region on the before pane too, where that region may hold something
  else. Use `highlight` alone when the two panes differ.

### Render

```bash
npx leclap validate evidence --content pr/content.json
npx leclap render evidence --content pr/content.json --poster --manifest --qc -o out/evidence.mp4
npx leclap snapshot evidence --content pr/content.json --per-section   # look before you attach
```

### Attach

- **GitHub** has no API for an attachment, so a CI job cannot embed the video. Commit and push `out/evidence.mp4`, open
  the pull request in your logged-in browser, paste `attach-github.js` into the page with the browser tool's JavaScript
  execution and run `await attachVideo('<raw.githubusercontent.com URL of the mp4, pinned to the full SHA>')`. It returns
  the `https://github.com/user-attachments/assets/<id>` URL: put it on its own line in the description. On the new pull
  request page the script pastes into the "Leave a comment" box, and takes back out only what GitHub inserted: nothing is
  posted. Only a `user-attachments` URL plays inline.
- **GitLab** can do it in the job: `node attach-gitlab.mjs out/evidence.mp4` uploads to `POST /projects/:id/uploads` and
  prints the Markdown; a merge request note with it plays the video inline.

### Tokens

The GitHub job uses the job token with `pull-requests: write` only. The GitLab job uses a masked `GITLAB_TOKEN`, a
project access token with the `api` scope (the job token cannot call the uploads endpoint). Neither is printed;
`uploadToGitlab` errors name the HTTP status, never the token.
