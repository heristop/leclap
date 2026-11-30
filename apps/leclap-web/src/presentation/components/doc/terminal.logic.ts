import type { PackageManager } from './quick-start.logic';

// A terminal's commands are written for npm. A row that runs a package (`npx …`) follows the reader's package
// manager; a row that is a bare command (`leclap render …`) never changes, and a row that differs by more than
// the runner (install, run a script) states each form itself. Commands are what you type: never translated.

export type TerminalCommand = string | ((pm: PackageManager) => string);

const RUNNER: Record<PackageManager, string> = { npm: 'npx', pnpm: 'pnpm dlx', yarn: 'yarn dlx', bun: 'bunx' };

// `-y` only silences npx's install prompt; the other runners never ask, so it goes with the runner.
const NPX_PREFIX = /^npx (?:(?:-y|--yes) )?/;

export const terminalCommand = (command: TerminalCommand, pm: PackageManager): string => {
  if (typeof command === 'function') return command(pm);

  if (pm === 'npm' || !NPX_PREFIX.test(command)) return command;

  return command.replace(NPX_PREFIX, `${RUNNER[pm]} `);
};

/** True when a row's command depends on the package manager, so the terminal shows the switch. */
export const runsPackage = (commands: readonly TerminalCommand[]): boolean =>
  commands.some((command) => typeof command === 'function' || NPX_PREFIX.test(command));

/** The whole terminal as one script, a line each, for Copy all. */
export const terminalScript = (commands: readonly TerminalCommand[], pm: PackageManager): string =>
  commands.map((command) => terminalCommand(command, pm)).join('\n');
