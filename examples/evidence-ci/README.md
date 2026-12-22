# Evidence in CI

Record the before/after captures of a pull request, render the evidence video and attach it. The guide is
[`docs/evidence-video.md`](../../docs/evidence-video.md). Recording and attaching are `leclap` commands; this folder holds
the two CI jobs that run them.

## Record and attach with leclap

`@leclap/cli` is a devDependency of the project: `leclap init --evidence` adds it at the exact running version, so the
version lives in `package.json` only, where Renovate or Dependabot bumps it, and no command, schema URL or CI file repeats it.
Install the project's dependencies, then run `npx @leclap/cli <command>`. Capture uses the project's Playwright; when it has none,
`init` adds `playwright-core` too, and `npx playwright install chromium` installs the browser once. An FFmpeg with `libwebp`
must be on `PATH` (`npx @leclap/cli diagnose` says what yours can do). Without a `package.json` (or with `--no-save-dev`) the skill
keeps the zero-install form, pinned to one version: `npx -y @leclap/cli@<version> <command>` and
`npx -y -p @leclap/cli@<version> -p playwright-core leclap capture …`. List the `viewports` in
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
npx @leclap/cli capture before --flow evidence/flow.mjs --app ../base --build 'npm ci && npm run build' --serve 'npx vite preview --port $PORT --strictPort' --cursor
npx @leclap/cli capture after --flow evidence/flow.mjs --build 'npm run build' --serve 'npx vite preview --port $PORT --strictPort' --cursor --highlight '#add' --focus spotlight
git worktree remove ../base
```

`leclap capture` builds and serves the app with `--serve` / `--build` / `--port` (or records an app that already runs with
`--base-url`), writes `pr/raw/<viewport>-<side>.webm` and updates `pr/content.json`: the highlight (`--highlight`, per side),
the zoom or spotlight (`--focus`), the redact rects (`--redact '<selector>[,<selector>…]'`, at most 8) and the pointer track
(`--cursor`). `--allow-host` (repeatable) restricts the page to the app host plus the hosts you name; without it nothing is
restricted. Render as usual, then attach:

```bash
npx @leclap/cli render evidence --content pr/content.json --poster --manifest --qc -o out/evidence.mp4
npx @leclap/cli attach gitlab --url out/evidence.mp4     # GITLAB_TOKEN, CI_API_V4_URL, CI_PROJECT_ID (or --api, --project)
npx @leclap/cli attach github --script                   # prints the script to run on the pull request page
```

## CI jobs

| File                 | What it does                                                                                                          | Where it goes in your repository |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `github-actions.yml` | Render on `pull_request`, upload the artifact, one sticky comment with the link and digest                            | `.github/workflows/evidence.yml` |
| `gitlab-ci.yml`      | Render on `merge_request_event`, upload the video with `leclap attach gitlab`, post the Markdown that plays it inline | merge into `.gitlab-ci.yml`      |

GitHub has no API for an attachment, so its job cannot embed the video: commit and push `out/evidence.mp4`, open the pull
request in your logged-in browser, paste the output of `leclap attach github --script` into the page with the browser
tool's JavaScript execution and run `await attachVideo('<raw.githubusercontent.com URL of the mp4, pinned to the full SHA>')`.
It returns the `https://github.com/user-attachments/assets/<id>` URL: put it on its own line in the description.

The GitHub job uses the job token with `pull-requests: write` only. The GitLab job uses a masked `GITLAB_TOKEN`, a project
access token with the `api` scope (the job token cannot call the uploads endpoint). Neither is printed.

## Migrating from copied helpers

Earlier versions of this folder held copy-and-own recipes (a Playwright spec, `capture.sh`, rect and cursor helpers and
two attach scripts). They are gone:

1. Delete the copies from your `evidence/` folder.
2. Move the flow of your `walkThrough` into `evidence/flow.mjs`: its default export takes `{ page, cursor, viewport, baseUrl }`.
3. Record with `leclap capture before --flow evidence/flow.mjs --app ../base`. `EVIDENCE_HIGHLIGHT`, `EVIDENCE_FOCUS`,
   `EVIDENCE_REDACT` and `EVIDENCE_CURSOR=1` become `--highlight`, `--focus`, `--redact` and `--cursor`; `PORT`,
   `BUILD_CMD` and `SERVE_CMD` become `--port`, `--build` and `--serve`.
4. Attach with `leclap attach gitlab --url <file>`, and paste the output of `leclap attach github --script` on GitHub.
