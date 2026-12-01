import { defineCommand } from 'citty';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { starterMeta } from '../starter-direction.js';
import { success, fail, step, hint } from '../ui.js';
import { wordmark } from '../theme.js';
import { runStudioInit } from './studio-init.js';
import { runEvidenceInit } from './evidence-init.js';
import { agentsMd, claudeMd, starterSkill } from './starter-skill.js';

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

// Detect the package manager the user invoked us with. Every PM sets `npm_config_user_agent`
// (`<pm>/<version> …`) when it runs a binary — including `npx` / `pnpm dlx` / `yarn dlx` / `bunx` —
// so its first token is a reliable preference signal. Defaults to npm.
export function detectPackageManager(ua = process.env.npm_config_user_agent): PackageManager {
  const id = (ua ?? '').split('/')[0];

  return id === 'pnpm' || id === 'yarn' || id === 'bun' ? id : 'npm';
}

const INSTALL_CMD: Record<PackageManager, string> = {
  npm: 'npm install',
  pnpm: 'pnpm install',
  yarn: 'yarn',
  bun: 'bun install',
};

const RUN_CMD: Record<PackageManager, string> = {
  npm: 'npm run render',
  pnpm: 'pnpm render',
  yarn: 'yarn render',
  bun: 'bun run render',
};

// This cli's own version, read from the package.json next to the bundled entry (same pattern as
// src/index.ts). Used to pin `@leclap/cli` in the scaffold so a starter tracks the cli that made it.
function resolveCliVersion(): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: string };

    return pkg.version;
  } catch {
    return undefined;
  }
}

export interface StarterOptions {
  /** Authoring brief embedded in template metadata; does not change rendering automatically. */
  creativeDirection?: string;
  /** Add a `.mcp.json` wiring `@leclap/mcp` so an agent can author + render in this project. */
  mcp?: boolean;
  /** Absolute project dir — baked into `.mcp.json` env paths. Defaults to the project name. */
  projectDir?: string;
  /** This cli's own version, pinned as `^<version>` for `@leclap/cli`. Defaults to `latest`. */
  cliVersion?: string;
  /** Package manager to render install/run hints for. Defaults to npm. */
  packageManager?: PackageManager;
}

// A title card that renders with no external media — `BebasNeue.ttf` resolves from the engine's
// bundled fonts.
function starterTemplate(creativeDirection?: string) {
  const meta = starterMeta(creativeDirection);
  const titleCard = {
    name: 'title',
    type: 'color_background',
    options: { backgroundColor: '#0d1b2a', duration: 3 },
    filters: [
      {
        type: 'drawtext',
        values: {
          text: { en: 'Hello, LeClap' },
          fontcolor: '#ffffff',
          fontsize: 96,
          x: '(w-text_w)/2',
          y: '(h-text_h)/2',
          fontfile: 'BebasNeue.ttf',
        },
      },
    ],
  };

  return { meta, global: { orientation: 'landscape', musicEnabled: false }, sections: [titleCard] };
}

function packageJson(projectName: string, opts: StarterOptions) {
  // Pin `@leclap/cli` to the scaffolding cli's own version. A caret on a known semver is required —
  // a bare `^0.1.0` excludes 0.2.0 (0.x carets only allow patch bumps), which left starters stuck on
  // the first release. `latest` is the fallback when the version isn't known (direct helper calls).
  const cliRange = opts.cliVersion ? `^${opts.cliVersion}` : 'latest';
  const devDependencies: Record<string, string> = { '@leclap/cli': cliRange };

  return {
    name: projectName,
    private: true,
    type: 'module',
    scripts: { render: 'leclap render template.json', validate: 'leclap validate template.json' },
    devDependencies,
  };
}

// pnpm skips dependency build scripts unless approved, and since pnpm 11 it reads approvals only from
// `allowBuilds` in pnpm-workspace.yaml (the package.json `pnpm` field is ignored) and fails the install
// on any unapproved one. Without `ffmpeg-static` the binary never downloads and renders fail. npm / yarn /
// bun ignore this file and run the scripts anyway.
const PNPM_WORKSPACE = 'allowBuilds:\n  ffmpeg-static: true\n';

// The project-scoped MCP server config (Claude Code / generic `.mcp.json` shape). Absolute env paths so
// it resolves regardless of the client's working directory.
function mcpConfig(projectDir: string) {
  const env: Record<string, string> = {
    LECLAP_MCP_MEDIA_DIR: projectDir,
    LECLAP_MCP_OUTPUT_DIR: path.join(projectDir, 'build'),
  };

  // The MCP has no local install, so fetch it zero-install via `npx -y`.
  return { mcpServers: { leclap: { command: 'npx', args: ['-y', '@leclap/mcp'], env } } };
}

function readme(projectName: string, opts: StarterOptions): string {
  const pm = opts.packageManager ?? 'npm';
  const install = INSTALL_CMD[pm];
  const run = RUN_CMD[pm];

  const mcpRunNote = ` The MCP runs zero-install via \`npx\` — no \`${install}\` needed for it.`;

  const mcpSection = opts.mcp
    ? `

## Author with an AI agent (MCP)

This project ships an \`.mcp.json\` wiring [\`@leclap/mcp\`](https://github.com/heristop/leclap).
Point your agent client (Claude Code, Cursor, …) at it, then ask the agent to author and \`compose_video\`.${mcpRunNote}

> The \`.mcp.json\` env paths are absolute (this machine). Regenerate or edit them if you move the project.`
    : '';

  return `# ${projectName}

A LeClap video project. Edit \`template.json\`, drop any media into \`assets/\`, then render:

\`\`\`bash
${install}
${run}
\`\`\`

Needs an FFmpeg with drawtext (libfreetype). Run \`npx leclap diagnose\` if \`leclap render\` stops on drawtext.

## Creative direction

Edit \`meta.creativeDirection\` in \`template.json\` before changing the composition. Record the audience,
visual hierarchy, typography, palette, motion, pacing, things to avoid and frames to review. This is
an authoring brief, not a render command: implement it explicitly in JSON settings.
Keep the rendered copy separate. Validate text bounds and inspect the entrance, settled hold and ending.
${mcpSection}

See the descriptor reference: https://github.com/heristop/leclap
`;
}

// Pure: the file set for a new project, keyed by project-relative path. No IO.
export function starterFiles(projectName: string, opts: StarterOptions = {}): Record<string, string> {
  const projectDir = opts.projectDir ?? projectName;

  const files: Record<string, string> = {
    'template.json': `${JSON.stringify(starterTemplate(opts.creativeDirection), null, 2)}\n`,
    'package.json': `${JSON.stringify(packageJson(projectName, opts), null, 2)}\n`,
    'pnpm-workspace.yaml': PNPM_WORKSPACE,
    'README.md': readme(projectName, opts),
    'assets/.gitkeep': '',
    // Unconditional: an agent opening this project has no monorepo, no docs/ and — without the MCP —
    // no get_template_schema, so the skill is the only LeClap context it gets.
    'AGENTS.md': agentsMd(projectName, { packageManager: opts.packageManager }),
    'CLAUDE.md': claudeMd(),
    '.agents/skills/authoring-leclap-videos/SKILL.md': starterSkill(projectName, {
      mcp: opts.mcp,
      packageManager: opts.packageManager,
    }),
  };

  if (opts.mcp) {
    files['.mcp.json'] = `${JSON.stringify(mcpConfig(projectDir), null, 2)}\n`;
  }

  return files;
}

export interface InitChoiceArgs {
  mcp?: boolean;
  remotion?: boolean;
  yes?: boolean;
}

// init never asks: the default is a light project (MCP wiring on, it is only a `.mcp.json` fetched by
// `npx -y`). `--yes` is kept as a no-op synonym for the defaults, and `--no-remotion` is accepted and
// ignored, so existing scripts keep working.
export function resolveInitChoices(args: InitChoiceArgs): { mcp: boolean } {
  return { mcp: args.mcp !== false };
}

export const REMOTION_REMOVED =
  'The Remotion starter was removed. Animated intros are HTML layers now: see the "Animated cards (motion)" section at https://leclap.dev/doc/sections.';

function rejectRemoved(args: InitChoiceArgs): void {
  if (args.remotion !== true) return;

  console.error(fail(REMOTION_REMOVED));
  process.exit(1);
}

// Print the post-scaffold "Next steps" using the detected package manager's install + run commands.
function printNextSteps(name: string, pm: PackageManager, mcp: boolean): void {
  const created = success(`Created ${pc.bold(name)}`);
  console.log(`\n${created}\n`);
  console.log(hint('Next steps'));
  console.log(step(`cd ${name}`));
  console.log(step(INSTALL_CMD[pm]));
  console.log(step(RUN_CMD[pm]));

  if (mcp) {
    console.log(step('point your agent client at .mcp.json, then ask it to compose a video'));
  }

  console.log('');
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
    yes: {
      type: 'boolean',
      alias: 'y',
      description: 'Accept the defaults (MCP wiring on); init never prompts',
    },
    studio: { type: 'string', description: 'Scaffold a production folder (brief, shot list, gates) instead' },
    evidence: {
      type: 'boolean',
      description: 'Write an evidence-video agent skill into an existing repository instead',
    },
  },
  async run({ args }) {
    rejectRemoved(args);

    if (args.studio) return runStudioInit(args.studio);

    if (args.evidence) return runEvidenceInit(args.name);

    const name = args.name?.length ? args.name : 'my-leclap-video';
    const dir = path.resolve(process.cwd(), name);

    process.stdout.write(wordmark());

    try {
      const entries = await fs.readdir(dir);

      if (entries.length > 0) {
        console.error(fail(`${pc.bold(name)} already exists and is not empty`));
        process.exit(1);
      }
    } catch (error) {
      // ENOENT is the happy path (dir doesn't exist yet). Anything else — most importantly ENOTDIR,
      // when the target name already exists as a regular file — is a real error; surface it cleanly
      // instead of letting the later writes throw a raw stack.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error(fail(`Cannot create ${pc.bold(name)}: ${(error as Error).message}`));
        process.exit(1);
      }
    }

    const { mcp } = resolveInitChoices(args);

    const packageManager = detectPackageManager();
    const files = starterFiles(path.basename(dir), {
      mcp,
      projectDir: dir,
      cliVersion: resolveCliVersion(),
      packageManager,
      creativeDirection: args['creative-direction'],
    });

    await Promise.all(
      Object.entries(files).map(async ([relative, contents]) => {
        const target = path.join(dir, relative);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, contents);
      })
    );

    printNextSteps(name, packageManager, mcp);
  },
});
