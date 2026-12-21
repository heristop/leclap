// `leclap init --evidence`: one agent skill for a repository that wants a before/after evidence video on its pull
// requests, and on request the example files to start from (a config, a content skeleton and a flow).
import fs from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_SKILLS_DIR, type EvidenceTemplate } from './evidence-destination.js';
import { evidenceExampleFiles } from './evidence-example.js';
import { addDevDependencies } from './package-dependency.js';
import { installIntro, updateSection } from './evidence-skill-install.js';
import type { PackageManager } from './starter-project.js';

export type EvidenceHost = 'github' | 'gitlab' | 'both';

export interface RepositoryTraits {
  /** The CLI version the skill pins (the running CLI's own); `latest` when unknown. */
  version?: string;
  /** The project already has Playwright, which `leclap capture` loads first. */
  playwright: boolean;
  host: EvidenceHost;
  /** The packaged template every command names; `evidence` when unset. */
  template?: EvidenceTemplate;
  /** The example files are written: the skill says to start from them. */
  example?: boolean;
  /** @leclap/cli is a devDependency of the project: every command is `npx leclap`, with no version. */
  saved?: boolean;
  /** The package manager of the repository: the one the update step runs. */
  packageManager?: PackageManager;
}

const SKILL_FILE = 'leclap-evidence/SKILL.md';
const RAW = 'https://raw.githubusercontent.com/heristop/leclap/main';
const GUIDE = `${RAW}/docs/evidence-video.md`;
/**
 * The `playwright-core` added next to the CLI when the project has no Playwright. It is the version `ffmpeg-video-composer`
 * (the engine behind `leclap capture`) develops and tests its capture code against, inside the `>=1.49` peer range;
 * a test keeps it equal to that devDependency.
 */
export const PLAYWRIGHT_CORE_VERSION = '1.65.1';
const INSTALLED_SCHEMA = 'node_modules/@leclap/cli/schemas/evidence.content.schema.json';
const PLAYWRIGHTS = ['playwright', '@playwright/test', 'playwright-core'];

async function exists(file: string): Promise<boolean> {
  return fs.access(file).then(
    () => true,
    () => false
  );
}

async function hasPlaywright(dir: string): Promise<boolean> {
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };

    return PLAYWRIGHTS.some((name) => name in deps);
  } catch {
    return false;
  }
}

/** Whether `dir` already has Playwright, and its host from the CI files. */
export async function repositoryTraits(dir: string, version?: string): Promise<RepositoryTraits> {
  const [playwright, gitlab, github] = await Promise.all([
    hasPlaywright(dir),
    exists(path.join(dir, '.gitlab-ci.yml')),
    exists(path.join(dir, '.github')),
  ]);

  if (gitlab && !github) return { version, playwright, host: 'gitlab' };

  if (github && !gitlab) return { version, playwright, host: 'github' };

  return { version, playwright, host: 'both' };
}

interface Commands {
  /** Runs any leclap command: the project's install (`npx leclap`), or zero-install pinned to one version. */
  cli: string;
  /** Runs `capture`: the project's Playwright when it has one, else playwright-core in the same npx install. */
  capture: string;
  /** Installs Chromium for the Playwright the capture uses. */
  browsers: string;
  schema: string;
}

function commandsFor({ version, playwright, saved }: RepositoryTraits): Commands {
  if (saved) {
    return {
      cli: 'npx leclap',
      capture: 'npx leclap capture',
      // playwright-core ships a `playwright-core` bin only: `npx playwright` would not find the install.
      browsers: playwright ? 'npx playwright install chromium' : 'npx playwright-core install chromium',
      schema: `../${INSTALLED_SCHEMA}`,
    };
  }

  const pinned = `@leclap/cli@${version ?? 'latest'}`;
  const cli = `npx -y ${pinned}`;

  return {
    cli,
    capture: playwright ? `${cli} capture` : `npx -y -p ${pinned} -p playwright-core leclap capture`,
    browsers: playwright ? 'npx playwright install chromium' : 'npx -y playwright-core install chromium',
    schema: `https://unpkg.com/${pinned}/schemas/evidence.content.schema.json`,
  };
}

function gitlabAttach(runner: string): string[] {
  return [
    '```bash',
    `url=$(${runner} attach gitlab --url pr/out/evidence.mp4)`,
    'sed -i.bak "s#{{VIDEO_URL}}#$url#" pr/out/evidence.pr.md',
    '# with --preview only: the looping WebP goes up the same way',
    `preview=$(${runner} attach gitlab --url pr/out/evidence.preview.webp)`,
    'sed -i.bak "s#{{PREVIEW_URL}}#$preview#" pr/out/evidence.pr.md',
    '```',
    '',
  ];
}

function attachSection(runner: string, host: EvidenceHost): string[] {
  const github = [
    `- GitHub: \`${runner} attach github --script\` prints a browser script (GitHub has no upload API). Open the pull`,
    "  request page in a logged-in browser, run the script there, then `await attachVideo('<raw URL of the mp4>')`. It",
    '  returns a `user-attachments` URL. For a private repository, the script takes the file itself (its file-input mode).',
  ];
  const gitlab = [
    `- GitLab: \`${runner} attach gitlab <file>\` uploads a file to the project; \`--url\` prints its path alone.`,
    '  It reads `GITLAB_TOKEN` (a project access token with the `api` scope, never a flag), `CI_API_V4_URL` and',
    '  `CI_PROJECT_ID`. A GitLab CI job sets the last two; on a laptop export them (`https://<gitlab host>/api/v4` and',
    '  the project id or its `group/project` path) or pass `--api` and `--project`. Then fill the block:',
  ];
  const lines = { github, gitlab, both: [...github, ...gitlab] }[host];

  return [
    '## Attach',
    '',
    ...lines,
    '',
    ...(host === 'github' ? [] : gitlabAttach(runner)),
    'Put the bare URL, not Markdown, in `pr/out/evidence.pr.md` in place of `{{VIDEO_URL}}`: the block already wraps it.',
    'With `--preview` the block also holds `{{PREVIEW_URL}}`: upload `pr/out/evidence.preview.webp` like the video and',
    'put its URL there, or delete that line. Then paste the block into the description.',
    'The inline video is mandatory: a link to a file is not evidence. The animated WebP preview may sit above it, never',
    'instead of it. No GIF.',
  ];
}

const startFromScratch = [
  'List the `viewports` (`{ name, width, height }`) in `leclap.config.json`. `leclap capture` updates `pr/content.json`',
  'and does not create it, so start it with one item per viewport name and two `sides` objects (before first):',
  '',
  '```json',
  '{ "ticket": "T-1", "summary": "<the change>", "viewports": [{ "name": "desktop", "sides": [{}, {}] }] }',
  '```',
  '',
];

const startFromExample = [
  '`leclap.config.json` lists the `viewports` (`{ name, width, height }`). `leclap capture` updates `pr/content.json`',
  'and does not create it: copy the example first, then replace its texts.',
  '',
  '```bash',
  'mkdir -p pr && cp evidence/content.example.json pr/content.json',
  '```',
  '',
];

const flowFromScratch = [
  'Write',
  '`evidence/flow.mjs`: the steps that reach the change, the same on each side. `page` is a Playwright page, `cursor`',
  'records the pointer.',
  '',
  '```js',
  'export default async function flow({ page, cursor }) {',
  "  await page.goto('/');",
  "  await cursor.click(page.getByRole('button', { name: 'Add to cart' }));",
  "  await page.getByText('Your cart').waitFor();",
  '}',
  '```',
  '',
];

const flowFromExample = [
  'Fill in `evidence/flow.mjs`: the steps that reach the change, the same on each side. `page` is a Playwright page,',
  '`cursor` records the pointer.',
  '',
];

function recordSection(commands: Commands, traits: RepositoryTraits): string[] {
  const { capture } = commands;
  const example = traits.example === true;
  const serve = `--serve 'npx vite preview --port $PORT --strictPort'`;

  return [
    '## Record',
    '',
    ...installIntro(commands.browsers, traits),
    ...(example ? startFromExample : startFromScratch),
    "Each run then sets the side's `capture` to `raw/<viewport>-<side>.webm` (relative to the content file) unless it",
    'is already set.',
    ...(example ? flowFromExample : flowFromScratch),
    'Record both sides, the same flow, state and data on each. `--build` builds the app first, `--serve` starts it and',
    'stops it afterwards; the serve command must stay in the foreground and read `$PORT` (single quotes, so your shell',
    'leaves `$PORT` to the CLI). Replace both commands with your own:',
    '',
    '```bash',
    'git worktree add ../base "$(git merge-base origin/main HEAD)"',
    `${capture} before --flow evidence/flow.mjs --app ../base --build 'npm ci && npm run build' ${serve} --cursor`,
    `${capture} after --flow evidence/flow.mjs --build 'npm run build' ${serve} --cursor --highlight '<css selector>'`,
    '```',
    '',
    'The rects of the changed element come from the DOM (`--highlight`), never from a guess at pixels. `--redact',
    "'<selectors>'` pixelates what must not be seen. Pass `--base-url` instead of `--serve` for an app that already runs;",
    '`--allow-host` (repeatable) restricts the page to the app host plus those hosts.',
    '',
  ];
}

function renderSection(runner: string, host: EvidenceHost, template: EvidenceTemplate): string[] {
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
    `${runner} render ${template} --content pr/content.json --poster --qc --pr-block ${block} -o pr/out/evidence.mp4`,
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
  const { host } = traits;
  const template = traits.template ?? 'evidence';
  const commands = commandsFor(traits);
  const runner = commands.cli;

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
    ...updateSection(traits),
    ...recordSection(commands, traits),
    '## Write the content',
    '',
    'Complete `pr/content.json` (merge into it: recording already wrote the rects): `ticket`, `summary` (the change in one line) and one `viewports[]` item per recorded',
    'viewport, with a `capture` and a `pane.title` per side. Start it with the schema for autocompletion:',
    `\`"$schema": "${commands.schema}"\`.`,
    '',
    'The rest of the video is yours to compose. A `synthesis` (a recap card before the outro) is optional:',
    'add it only when a recap helps the reviewer. `sections` inserts a house `card` or any template `section`',
    'where context helps, each at an anchor (`at`: `"intro"`, a viewport name or `"end"`).',
    '',
    '## Validate',
    '',
    '```bash',
    `${runner} validate ${template} --content pr/content.json`,
    '```',
    '',
    'A finding names the key by its path. Shorten a copy that is too long, never widen the box.',
    '',
    '## Check the hold',
    '',
    '```bash',
    `${runner} snapshot ${template} --content pr/content.json --per-section`,
    '```',
    '',
    'Look at the stills: both sides read clearly, the highlight frames the change, the after side is the branch.',
    '',
    ...renderSection(runner, host, template),
    ...attachSection(runner, host),
    '',
  ].join('\n');
}

export interface StarterOptions {
  /** Skills folder relative to `dir`; `.agents/skills` when unset. */
  skillsDir?: string;
  template?: EvidenceTemplate;
  /** Also write the example config, content skeleton and flow. */
  example?: boolean;
  /** Add @leclap/cli (and playwright-core, when the project has no Playwright) to the project's devDependencies. */
  saveDev?: boolean;
  /** The repository's package manager, for the update step of the skill (pnpm when unset). */
  packageManager?: PackageManager;
}

/** Write `contents` unless the file exists; whether it was written. */
async function writeNew(dir: string, relative: string, contents: string): Promise<boolean> {
  const target = path.join(dir, relative);

  if (await exists(target)) return false;

  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, contents, { flag: 'wx' });

  return true;
}

export interface WriteResult {
  written: string[];
  skipped: string[];
  /** Dependencies written to, and kept in, `package.json`; absent when none was asked for. */
  dependencies?: { added: string[]; kept: string[] };
}

// The package.json with the dependencies added; read before anything is written, so one that cannot be parsed stops
// the run with nothing on disk.
async function planDependencies(dir: string, version: string, playwright: boolean) {
  const manifest = await fs.readFile(path.join(dir, 'package.json'), 'utf8');

  return addDevDependencies(manifest, {
    '@leclap/cli': version,
    ...(playwright ? {} : { 'playwright-core': PLAYWRIGHT_CORE_VERSION }),
  });
}

/** Write the skill, and the example files on request, into `dir`: never over an existing file; a skipped file is listed. */
export async function writeEvidenceStarter(
  dir: string,
  version?: string,
  { skillsDir = DEFAULT_SKILLS_DIR, template, example, saveDev, packageManager }: StarterOptions = {}
): Promise<WriteResult> {
  const traits = await repositoryTraits(dir, version);
  // Without the running version there is nothing to pin in `package.json`: keep the zero-install commands.
  const edit =
    saveDev === true && version !== undefined ? await planDependencies(dir, version, traits.playwright) : undefined;
  const saved = edit !== undefined;
  const skill = evidenceSkill({ ...traits, template, example, saved, packageManager });
  const files: Record<string, string> = {
    [path.posix.join(skillsDir.split(path.sep).join('/'), SKILL_FILE)]: skill,
    ...(example ? evidenceExampleFiles(version, saved) : {}),
  };
  const entries = Object.entries(files);
  const created = await Promise.all(entries.map(([relative, contents]) => writeNew(dir, relative, contents)));

  if (edit && edit.added.length > 0) await fs.writeFile(path.join(dir, 'package.json'), edit.text);

  return {
    written: entries.filter((_entry, index) => created[index]).map(([relative]) => relative),
    skipped: entries.filter((_entry, index) => !created[index]).map(([relative]) => relative),
    ...(edit ? { dependencies: { added: edit.added, kept: edit.kept } } : {}),
  };
}
