import { defineCommand } from 'citty';
import { clackPrompter } from '../evidence-prompts.js';
import { loadClack } from '../prompts/clack.js';
import { clackInitPrompter } from '../prompts/init-prompts.js';
import { isInteractive } from '../prompts/interactive.js';
import { detectPackageManager, resolveCliVersion } from '../starter-project.js';
import { fail } from '../ui.js';
import { gitRootOf, runEvidenceInit } from './evidence-init.js';
import { folderState, runInit, spawnProgram } from './init-run.js';
import { runStudioInit } from './studio-init.js';

// Kept importable from here: the scaffold moved to `starter-project.ts`, the flow to `init-run.ts`.
export { detectPackageManager, starterFiles, type PackageManager, type StarterOptions } from '../starter-project.js';

export const REMOTION_REMOVED =
  'The Remotion starter was removed. Animated intros are HTML layers now: see the "Animated cards (motion)" section at https://leclap.dev/doc/sections.';

function rejectRemoved(args: { remotion?: boolean }): void {
  if (args.remotion !== true) return;

  console.error(fail(REMOTION_REMOVED));
  process.exit(1);
}

interface InitArgs {
  name?: string;
  mcp?: boolean;
  remotion?: boolean;
  'creative-direction'?: string;
  'package-manager'?: string;
  install?: boolean;
  yes?: boolean;
  studio?: string | boolean;
  evidence?: boolean;
  'skills-dir'?: string;
  'save-dev'?: boolean;
  example?: boolean;
  template?: string;
}

// `init --evidence`: the flags answer the questions, and a terminal answers the rest.
async function runEvidence(args: InitArgs, interactive: boolean, banner: boolean): Promise<number> {
  return runEvidenceInit(
    {
      flags: {
        dir: args.name,
        skillsDir: args['skills-dir'],
        saveDev: args['save-dev'],
        example: args.example,
        template: args.template,
      },
      version: resolveCliVersion(),
    },
    { cwd: process.cwd(), interactive, gitRoot: gitRootOf, prompter: clackPrompter(), banner }
  );
}

export const init = defineCommand({
  meta: { name: 'init', description: 'Scaffold a starter LeClap project' },
  args: {
    name: {
      type: 'positional',
      description:
        'Project directory to create (default: my-leclap-video); with --evidence, the repository (default: .)',
      required: false,
    },
    mcp: { type: 'boolean', description: 'Add @leclap/mcp wiring (.mcp.json); on by default, --no-mcp to skip' },
    remotion: {
      type: 'boolean',
      description: 'Removed: fails with a pointer to HTML layers; --no-remotion is ignored',
    },
    'creative-direction': {
      type: 'string',
      description: 'Authoring brief stored in template metadata (1..4000 characters; does not change render settings)',
    },
    'package-manager': {
      type: 'string',
      alias: 'pm',
      description:
        'pnpm, npm, yarn or bun: used in the scripts and next steps, and to install. Asked on a terminal (pnpm first); otherwise the one that ran leclap',
    },
    install: {
      type: 'boolean',
      description:
        'Install the dependencies with the chosen package manager once the project is written; --no-install to skip. Asked on a terminal, off otherwise',
    },
    yes: {
      type: 'boolean',
      alias: 'y',
      description:
        'Ask nothing: use the flags and the defaults (a video project, MCP wiring on, no install; with --evidence, the current folder, .agents/skills, the example and the evidence style). Also the behaviour without a terminal on both streams and in CI',
    },
    'skills-dir': {
      type: 'string',
      description: 'With --evidence: the skills folder, relative to the repository (default: .agents/skills)',
    },
    'save-dev': {
      type: 'boolean',
      description:
        "With --evidence: add @leclap/cli (and playwright-core, when the project has no Playwright) to the project's devDependencies, so the skill runs `npx --no leclap` with no version (default when there is a package.json); --no-save-dev keeps the zero-install, pinned commands",
    },
    example: {
      type: 'boolean',
      description: 'With --evidence: write the example config, content file and flow (default); --no-example to skip',
    },
    template: {
      type: 'string',
      description:
        'With --evidence: the style every command in the skill names: evidence (default), evidence-dark or evidence-house',
    },
    studio: { type: 'string', description: 'Scaffold a production folder (brief, shot list, gates) instead' },
    evidence: {
      type: 'boolean',
      description:
        'Write an evidence-video agent skill, and an example to start from, into an existing repository instead (asks where on a terminal)',
    },
  },
  async run({ args }) {
    rejectRemoved(args);

    const interactive = isInteractive({
      stdinTTY: process.stdin.isTTY,
      stdoutTTY: process.stdout.isTTY,
      env: process.env,
      yes: args.yes === true,
    });

    const code = await runInit(
      {
        name: args.name,
        evidence: args.evidence,
        studio: args.studio,
        mcp: args.mcp,
        creativeDirection: args['creative-direction'],
        packageManager: args['package-manager'],
        install: args.install,
      },
      {
        cwd: process.cwd(),
        interactive,
        probe: folderState,
        prompter: clackInitPrompter(),
        spawner: spawnProgram,
        spinner: async () => (await loadClack()).spinner(),
        packageManager: detectPackageManager(),
        version: resolveCliVersion(),
        evidence: ({ banner }) => runEvidence(args, interactive, banner),
        studio: (dir, { banner }) => runStudioInit(dir, { banner }),
      }
    );

    if (code !== 0) process.exit(code);
  },
});
