// The two opening steps of the evidence skill that depend on where LeClap lives: updating it, and installing what
// capture needs. Pure text, no IO.
import { DEFAULT_PACKAGE_MANAGER } from './init-choices.js';
import type { PackageManager } from './starter-project.js';

export interface InstallTraits {
  /** The CLI version the zero-install skill pins. */
  version?: string;
  /** The project already has Playwright. */
  playwright: boolean;
  /** @leclap/cli is a devDependency of the project. */
  saved?: boolean;
  packageManager?: PackageManager;
}

// Each adds `@leclap/cli` to devDependencies at the exact version it resolves, so the bump is a diff of package.json.
const UPDATE_COMMANDS: Record<PackageManager, string> = {
  pnpm: 'pnpm add -D -E @leclap/cli@latest',
  npm: 'npm install -D -E @leclap/cli@latest',
  yarn: 'yarn add -D -E @leclap/cli@latest',
  bun: 'bun add -d --exact @leclap/cli@latest',
};

/** The command that moves the project's `@leclap/cli` to the latest release, as an exact version. */
export function updateCommand(packageManager: PackageManager): string {
  return UPDATE_COMMANDS[packageManager];
}

export function updateSection({ saved, version, packageManager }: InstallTraits): string[] {
  if (saved) {
    return [
      '## Update LeClap',
      '',
      'Take the latest LeClap CLI before recording. The project keeps an exact version in `package.json`, so a render',
      'can be repeated and the bump shows in the diff of the pull request:',
      '',
      '```bash',
      updateCommand(packageManager ?? DEFAULT_PACKAGE_MANAGER),
      '```',
      '',
      'Then run every command below with `npx leclap`: none repeats the version.',
      '',
    ];
  }

  const pinned = version ?? 'latest';

  return [
    '## Update LeClap',
    '',
    `The commands below pin \`@leclap/cli@${pinned}\`, the version that wrote this skill. Read the latest release first:`,
    '',
    '```bash',
    'npm view @leclap/cli version',
    '```',
    '',
    `When it differs from \`${pinned}\`, use it in place of \`${pinned}\` in every command below. Keep the number in the`,
    'commands, never `@latest`, so a render can be repeated.',
    '',
  ];
}

export function installIntro(browsers: string, { saved, playwright }: InstallTraits): string[] {
  const chromium = `\`${browsers}\` (an FFmpeg with \`libwebp\`, for the poster and preview, must be on PATH).`;

  if (!saved) {
    return [
      'LeClap runs with `npx`, pinned to one version: nothing is added to the project. Install Chromium once:',
      chromium,
    ];
  }

  const capture = playwright
    ? 'Capture uses the Playwright of the project.'
    : 'Capture needs Playwright: `playwright-core` is a devDependency too.';

  return [
    "`@leclap/cli` is a devDependency of this project: its version lives in `package.json`, where a dependency bot bumps it, and no command repeats it. Install the project's dependencies first, then run LeClap with `npx leclap`.",
    capture,
    `Install Chromium once: ${chromium}`,
  ];
}
