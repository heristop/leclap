---
name: release
description: Use when preparing or shipping a release of ffmpeg-video-composer, @leclap/cli or @leclap/mcp. Covers picking the versions, every file a bump touches, the checks that catch a missed one, the npm publish order, tags, GitHub releases, the MCP registry and the final check that the README badges moved.
---

# Releasing the engine, the CLI and the MCP server

## The rule

A release ships the **engine first**, then the CLI and the MCP server that depend on it. A bump is not done until the check in step 3 comes back empty; the release is not done until the README badges show the new versions.

Merging, publishing and pushing to `main` need the user's OK each time. Preparing the bump on a PR does not.

## 1. Pick the versions

Read each package's `## [Unreleased]` section in its `CHANGELOG.md`:

- **Engine** (`packages/ffmpeg-video-composer`): semver. A new export or option is a minor, a fix a patch.
- **CLI and MCP** (`0.x`): a removal or a breaking flag change is a minor, a new command or tool a minor, a fix a patch.
- If the CLI or MCP calls something new in the engine, it needs a release too, even with no visible change: its engine range moves up. Give it a `### Changed` entry naming the engine version.

## 2. The files a bump touches

| File                                                 | What changes                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------ |
| `packages/ffmpeg-video-composer/package.json`        | `version`                                                          |
| `packages/ffmpeg-video-composer/src/core/version.ts` | `ENGINE_VERSION`                                                   |
| `packages/leclap-cli/package.json`                   | `version`, and `ffmpeg-video-composer` range when the engine moved |
| `packages/leclap-mcp/package.json`                   | `version`, and `ffmpeg-video-composer` range when the engine moved |
| `packages/leclap-mcp/server.json`                    | both `version` fields (server and package)                         |
| `pnpm-lock.yaml`                                     | the `specifier:` of each moved engine range                        |
| each `CHANGELOG.md`                                  | `## [Unreleased]` becomes `## [X.Y.Z] - YYYY-MM-DD` (today)        |

Also read the CLI and MCP changelogs and READMEs for promises about the version you are shipping ("removed in the next minor", "since 0.9"): make them true or reword them.

The release commit is `chore(release): ffmpeg-video-composer X, cli Y, mcp Z`, naming only the packages that move.

## 3. The check: nothing still names the old versions

Run it after the bump, with the versions being replaced:

```bash
OLD='3\.5\.0|0\.9\.0|0\.10\.0'   # engine, cli, mcp versions being replaced
git grep -n -w -E "$OLD" -- ':!**/CHANGELOG.md' ':!pnpm-lock.yaml' ':!docs/superpowers' ':!**/tests/**'
```

Every hit is either a file from step 2 you missed, or a third-party version that happens to match (say why in the PR). Then:

- the lockfile's moved `specifier:` lines match the new ranges (`git diff pnpm-lock.yaml`), and the PR's CI (a frozen install) accepts it;
- `pnpm --filter ffmpeg-video-composer exec vitest run tests/determinism-core.test.ts` passes (it reads `ENGINE_VERSION`);
- `vp fmt --check` on the changed files.

## 4. Publish (user's OK)

From the main checkout on `main`, after the PR merged and the build ran: engine, then CLI, then MCP. Check each one landed on the registry itself, not through `npm view` (its cache lags):

```bash
for p in ffmpeg-video-composer @leclap/cli @leclap/mcp; do
  curl -s https://registry.npmjs.org/$p/latest | node -pe "'$p ' + JSON.parse(require('fs').readFileSync(0)).version"
done
```

A fresh install of the CLI must resolve the new engine (`npm i @leclap/cli@<new>` in a scratch folder, then `npm ls ffmpeg-video-composer`).

## 5. Tags and GitHub releases

On the release commit (the squash commit on `main`), one annotated tag per package, then one release each with the changelog section as notes. The engine release is **Latest**; the others are not.

```bash
git tag -a ffmpeg-video-composer@X -m "ffmpeg-video-composer X" <sha>
git tag -a @leclap/cli@Y -m "@leclap/cli Y" <sha>
git tag -a @leclap/mcp@Z -m "@leclap/mcp Z" <sha>
git push origin ffmpeg-video-composer@X @leclap/cli@Y @leclap/mcp@Z
gh release create ffmpeg-video-composer@X --title "ffmpeg-video-composer X" --notes-file notes-engine.md --latest
gh release create @leclap/cli@Y --title "@leclap/cli Y" --notes-file notes-cli.md --latest=false
gh release create @leclap/mcp@Z --title "@leclap/mcp Z" --notes-file notes-mcp.md --latest=false
```

Extract a section's notes with `awk -v h="## [X]" 'index($0,h)==1{f=1;next} /^## \[/{if(f)exit} f' CHANGELOG.md`.

## 6. MCP registry (when the MCP moved)

`dev.leclap/video` is published with DNS auth on `leclap.dev`. From `packages/leclap-mcp`, after the npm publish (the registry checks the package exists): `mcp-publisher login dns --domain=leclap.dev --private-key=<hex from the key file>`, then `mcp-publisher publish`. Never print the private key. Expect `Server dev.leclap/video version Z`.

## 7. The badges

The README's three npm badges read npm when the page loads: they move only after step 4, and the badge service can lag up to a few hours. Open the README on GitHub and check all three show the new versions; if one is stale after a few hours, the package did not publish.
