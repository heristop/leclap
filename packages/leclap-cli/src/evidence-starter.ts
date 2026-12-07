// `leclap init --evidence`: one agent skill for a repository that wants a before/after evidence video on its pull
// requests. It writes no config, README or example content: the quick start of the guide needs none.
import fs from 'node:fs/promises';
import path from 'node:path';

export type EvidenceHost = 'github' | 'gitlab' | 'both';

export interface RepositoryTraits {
  runner: string;
  host: EvidenceHost;
}

const SKILL_PATH = '.agents/skills/leclap-evidence/SKILL.md';
const RAW = 'https://raw.githubusercontent.com/heristop/leclap/main';
const RECIPES = `${RAW}/examples/evidence-ci`;
const GUIDE = `${RAW}/docs/evidence-video.md`;

const LOCKFILES: [string[], string][] = [
  [['pnpm-lock.yaml'], 'pnpm exec leclap'],
  [['yarn.lock'], 'yarn leclap'],
  [['bun.lock', 'bun.lockb'], 'bunx leclap'],
];

async function exists(file: string): Promise<boolean> {
  return fs.access(file).then(
    () => true,
    () => false
  );
}

async function anyExists(dir: string, names: string[]): Promise<boolean> {
  const found = await Promise.all(names.map((name) => exists(path.join(dir, name))));

  return found.some(Boolean);
}

/** The package runner from the lockfile and the host from the CI files of `dir`. */
export async function repositoryTraits(dir: string): Promise<RepositoryTraits> {
  const locks = await Promise.all(LOCKFILES.map(async ([names]) => anyExists(dir, names)));
  const runner = LOCKFILES.find((_, index) => locks[index])?.[1] ?? 'npx leclap';
  const [gitlab, github] = await Promise.all([
    exists(path.join(dir, '.gitlab-ci.yml')),
    exists(path.join(dir, '.github')),
  ]);

  if (gitlab && !github) return { runner, host: 'gitlab' };

  if (github && !gitlab) return { runner, host: 'github' };

  return { runner, host: 'both' };
}

const CAPTURE_FILES = [
  'capture.spec.ts',
  'capture.sh',
  'capture-rects.mjs',
  'capture-rects.d.mts',
  'playwright.config.ts',
];
const GITLAB_FILES = ['attach-gitlab.mjs', 'attach-gitlab.d.mts'];

/** The recipe files the skill runs later, per host (attach-github.js is pasted into a page, not copied). */
function recipeFiles(host: EvidenceHost): string[] {
  return host === 'github' ? CAPTURE_FILES : [...CAPTURE_FILES, ...GITLAB_FILES];
}

/** Installs `@leclap/cli` as a dev dependency so the runner resolves it (`npx leclap` alone means another package). */
function installCommand(runner: string): string {
  const tools = '@leclap/cli @playwright/test';

  if (runner.startsWith('pnpm')) return `pnpm add -D ${tools} && pnpm exec playwright install chromium`;

  if (runner.startsWith('yarn')) return `yarn add -D ${tools} && yarn playwright install chromium`;

  if (runner.startsWith('bunx')) return `bun add -D ${tools} && bunx playwright install chromium`;

  return `npm i -D ${tools} && npx playwright install chromium`;
}

const GITLAB_ATTACH = [
  '```bash',
  'url=$(node evidence/attach-gitlab.mjs --url pr/out/evidence.mp4)',
  'sed -i.bak "s#{{VIDEO_URL}}#$url#" pr/out/evidence.pr.md',
  '# with --preview only: the looping WebP goes up the same way',
  'preview=$(node evidence/attach-gitlab.mjs --url pr/out/evidence.preview.webp)',
  'sed -i.bak "s#{{PREVIEW_URL}}#$preview#" pr/out/evidence.pr.md',
  '```',
  '',
];

function attachSection(host: EvidenceHost): string[] {
  const github = [
    `- GitHub: open the pull request page in a logged-in browser and run \`await attachVideo('<raw URL of the mp4>')\``,
    `  from [attach-github.js](${RECIPES}/attach-github.js) there. It returns a \`user-attachments\` URL.`,
  ];
  const gitlab = [
    `- GitLab: [attach-gitlab.mjs](${RECIPES}/attach-gitlab.mjs) uploads a file to the project; \`--url\` prints its path`,
    '  alone. It reads `GITLAB_TOKEN` (a project access token with the `api` scope), `CI_API_V4_URL` and `CI_PROJECT_ID`.',
    '  A GitLab CI job sets the last two; on a laptop export them: `https://<gitlab host>/api/v4` and the project id',
    '  (or its `group/project` path). Then fill the block:',
  ];
  const lines = { github, gitlab, both: [...github, ...gitlab] }[host];

  return [
    '## Attach',
    '',
    ...lines,
    '',
    ...(host === 'github' ? [] : GITLAB_ATTACH),
    'Put the bare URL, not Markdown, in `pr/out/evidence.pr.md` in place of `{{VIDEO_URL}}`: the block already wraps it.',
    'With `--preview` the block also holds `{{PREVIEW_URL}}`: upload `pr/out/evidence.preview.webp` like the video and',
    'put its URL there, or delete that line. Then paste the block into the description.',
    'The inline video is mandatory: a link to a file is not evidence. The animated WebP preview may sit above it, never',
    'instead of it. No GIF.',
  ];
}

function renderSection(runner: string, host: EvidenceHost): string[] {
  const block = host === 'both' ? 'github' : host;
  const note =
    host === 'both'
      ? [
          'This repository has both hosts: the block is the GitHub one; for a GitLab merge request pass `gitlab` to `--pr-block`.',
          '',
        ]
      : [];

  return [
    '## Render',
    '',
    '```bash',
    `${runner} render evidence --content pr/content.json --poster --qc --pr-block ${block} -o pr/out/evidence.mp4`,
    '```',
    '',
    ...note,
    'Add `--preview` for a looping WebP of the first hold. A render over 10 MB (the attachment limit on a free plan)',
    'advises you; `--max-size 10` turns it into a failure. Lower `viewports[].clipSeconds` or the viewports.',
    '',
  ];
}

/** The skill text: pure, no IO. */
export function evidenceSkill(traits: RepositoryTraits): string {
  const { runner, host } = traits;

  return [
    '---',
    'name: leclap-evidence',
    'description: Use when a pull request changes what a user sees. Records the page before and after, renders a before/after evidence video with LeClap and attaches it to the pull request description.',
    '---',
    '',
    '# Evidence video for a pull request',
    '',
    `Every key and its default: [evidence-video.md](${GUIDE}). Run the commands from the repository root.`,
    '',
    '## Record',
    '',
    `Install the tools once: \`${installCommand(runner)}\` (an FFmpeg with \`libwebp\`, for the poster and preview, must be on PATH).`,
    '',
    `Copy these files of [the recipes](${RECIPES}) into \`evidence/\`: ${recipeFiles(host)
      .map((file) => `\`${file}\``)
      .join(', ')}.`,
    'List the `viewports` (`{ name, width, height }`) in `leclap.config.json`, point the spec at the',
    'change, then record both sides, the same flow, state and data on each:',
    '',
    '```bash',
    'git worktree add ../base "$(git merge-base origin/main HEAD)"',
    'bash evidence/capture.sh before ../base',
    "EVIDENCE_HIGHLIGHT='<css selector>' bash evidence/capture.sh after .",
    '```',
    '',
    'The rects of the changed element come from the DOM (`EVIDENCE_HIGHLIGHT`), never from a guess at pixels.',
    '',
    '## Write the content',
    '',
    'Write `pr/content.json` (merge into it: recording already wrote the rects): `ticket`, `summary` (the change in one line) and one `viewports[]` item per recorded',
    'viewport, with a `capture` and a `pane.title` per side. Start it with the schema for autocompletion:',
    '`"$schema": "../node_modules/@leclap/cli/schemas/evidence.content.schema.json"`.',
    '',
    '## Validate',
    '',
    '```bash',
    `${runner} validate evidence --content pr/content.json`,
    '```',
    '',
    'A finding names the key by its path. Shorten a copy that is too long, never widen the box.',
    '',
    '## Check the hold',
    '',
    '```bash',
    `${runner} snapshot evidence --content pr/content.json --per-section`,
    '```',
    '',
    'Look at the stills: both sides read clearly, the highlight frames the change, the after side is the branch.',
    '',
    ...renderSection(runner, host),
    ...attachSection(host),
    '',
  ].join('\n');
}

/** Write the skill into `dir`, never over an existing file; a skipped file is listed. */
export async function writeEvidenceStarter(dir: string): Promise<{ written: string[]; skipped: string[] }> {
  const target = path.join(dir, SKILL_PATH);

  if (await exists(target)) return { written: [], skipped: [SKILL_PATH] };

  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, evidenceSkill(await repositoryTraits(dir)), { flag: 'wx' });

  return { written: [SKILL_PATH], skipped: [] };
}
