# Evidence in CI

Recipes for a repository that records its own before/after captures, places the highlight from the page, renders the
evidence video in CI and attaches it to the pull request. The guide is [`docs/evidence-video.md`](../../docs/evidence-video.md);
these are the files it points to. Capturing stays out of the `leclap` CLI: the spec runs in your repository.

| File                 | What it is                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `capture.spec.ts`    | Playwright test: one flow per `viewports[]` entry, `pr/raw/<viewport>-<side>.webm`         |
| `capture-rects.mjs`  | `captureRect`, `withCapturedRect`: a bounding box as the rect `pr/content.json` takes      |
| `github-actions.yml` | Render on `pull_request`, upload the artifact, one sticky comment with the link and digest |
| `gitlab-ci.yml`      | Render on `merge_request_event`, upload the video, post the Markdown that plays it inline  |
| `attach-github.js`   | The inline player on GitHub: run in a logged-in browser on the pull request page           |
| `attach-gitlab.mjs`  | `uploadToGitlab` and a command line that prints the Markdown                               |

## Record both sides

Commit `pr/content.json` (the copy: ticket, summary, titles) with the viewport names of `leclap.config.json`, then record
the same flow on the merge base and on the branch, with the same viewport list:

```bash
git worktree add ../base "$(git merge-base origin/main HEAD)"
(cd ../base && npm ci && npm run build && npx vite preview --port 4173 &)   # serve the base
EVIDENCE_SIDE=before npx playwright test examples/evidence-ci/capture.spec.ts
npm run build && npx vite preview --port 4173 &                             # serve the branch
EVIDENCE_SIDE=after EVIDENCE_HIGHLIGHT='#add' EVIDENCE_FOCUS=spotlight \
  npx playwright test examples/evidence-ci/capture.spec.ts
```

`recordVideo.size` is the viewport, so the capture is the size `leclap validate` expects. `EVIDENCE_HIGHLIGHT` writes the
element's rect into `pr/content.json` for the viewport and side being recorded; it is exact, no heuristic.

## Render

```bash
npx leclap validate evidence --content pr/content.json
npx leclap render evidence --content pr/content.json --poster --manifest --qc -o out/evidence.mp4
npx leclap snapshot evidence --content pr/content.json --per-section   # look before you attach
```

## Attach

- **GitHub** has no API for an attachment, so a CI job cannot embed the video. Commit and push `out/evidence.mp4`, open
  the pull request in your logged-in browser, paste `attach-github.js` into the page with the browser tool's JavaScript
  execution and run `await attachVideo('<raw.githubusercontent.com URL of the mp4, pinned to the full SHA>')`. It returns
  the `https://github.com/user-attachments/assets/<id>` URL: put it on its own line in the description. On the new pull
  request page the script pastes into the "Leave a comment" box, and takes back out only what GitHub inserted: nothing is
  posted. Only a `user-attachments` URL plays inline.
- **GitLab** can do it in the job: `node attach-gitlab.mjs out/evidence.mp4` uploads to `POST /projects/:id/uploads` and
  prints the Markdown; a merge request note with it plays the video inline. The job renders with `--pr-block gitlab`,
  uploads with `--url` and posts `out/evidence.pr.md` with `{{VIDEO_URL}}` replaced by that URL, as the note body.

## Tokens

The GitHub job uses the job token with `pull-requests: write` only. The GitLab job uses a masked `GITLAB_TOKEN`, a
project access token with the `api` scope (the job token cannot call the uploads endpoint). Neither is printed;
`uploadToGitlab` errors name the HTTP status, never the token.
