// The command a generated project runs to take the latest LeClap CLI. Each adds `@leclap/cli` to devDependencies at
// the exact version it resolves, so `package.json` stays the only place the project names it and the bump is a diff.
import type { PackageManager } from './starter-project.js';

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
