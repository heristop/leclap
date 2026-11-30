import type { PackageManager } from './quick-start.logic';

// A terminal's commands are written for npm. A row that runs a package (`npx …`), installs or runs a package script
// follows the reader's package manager; a bare command (`leclap render …`) never changes. A row that differs by
// more than that states each form itself, as a function. Commands are what you type: never translated.

export type TerminalCommand = string | ((pm: PackageManager) => string);

/** A shell line and the comment written above it, if any. */
export interface ShellRow {
  command: string;
  label?: string;
}

const RUNNER: Record<PackageManager, string> = { npm: 'npx', pnpm: 'pnpm dlx', yarn: 'yarn dlx', bun: 'bunx' };

// A project's own bins (what `leclap init` installs) run through the manager's exec: `pnpm dlx leclap` would fetch
// a package by that name instead of running the one in node_modules.
const LOCAL_BINS = ['leclap', 'leclap-mcp'];
const EXEC: Record<PackageManager, string> = { npm: 'npx', pnpm: 'pnpm exec', yarn: 'yarn', bun: 'bunx' };

const INSTALL: Record<PackageManager, string> = {
  npm: 'npm install',
  pnpm: 'pnpm install',
  yarn: 'yarn',
  bun: 'bun install',
};
const RUN: Record<PackageManager, string> = { npm: 'npm run', pnpm: 'pnpm', yarn: 'yarn', bun: 'bun run' };

// `-y` only silences npx's install prompt; the other runners never ask, so it goes with the runner.
const NPX_PREFIX = /^npx (?:(?:-y|--yes) )?/;
const INSTALL_LINE = /^npm (?:install|i)$/;
const RUN_PREFIX = /^npm run /;

const isLocalBin = (command: string): boolean => {
  const bin = command.replace(NPX_PREFIX, '').split(' ')[0];

  return LOCAL_BINS.includes(bin);
};

export const terminalCommand = (command: TerminalCommand, pm: PackageManager): string => {
  if (typeof command === 'function') return command(pm);

  if (pm === 'npm') return command;

  if (INSTALL_LINE.test(command)) return INSTALL[pm];

  if (RUN_PREFIX.test(command)) return command.replace(RUN_PREFIX, `${RUN[pm]} `);

  if (!NPX_PREFIX.test(command)) return command;

  if (isLocalBin(command)) return command.replace(NPX_PREFIX, `${EXEC[pm]} `);

  return command.replace(NPX_PREFIX, `${RUNNER[pm]} `);
};

/** True when a row's command depends on the package manager, so the terminal shows the switch. */
export const runsPackage = (commands: readonly TerminalCommand[]): boolean =>
  commands.some(
    (command) =>
      typeof command === 'function' ||
      NPX_PREFIX.test(command) ||
      INSTALL_LINE.test(command) ||
      RUN_PREFIX.test(command)
  );

/** The whole terminal as one script, a line each, for Copy all. */
export const terminalScript = (commands: readonly TerminalCommand[], pm: PackageManager): string =>
  commands.map((command) => terminalCommand(command, pm)).join('\n');

/**
 * A fenced shell block from the docs as terminal rows: one row per command, a `# comment` line becomes the label of
 * the command under it, a `$ ` prompt is dropped and a backslash continuation joins into one command.
 */
export const shellRows = (code: string): ShellRow[] => {
  const joined = code.replace(/\\\n\s*/g, '');
  const rows: ShellRow[] = [];
  let label: string | undefined;

  for (const raw of joined.split('\n')) {
    const line = raw.trim();

    if (!line) continue;

    if (line.startsWith('#')) {
      label = line.replace(/^#+\s*/, '');
      continue;
    }

    const command = line.replace(/^\$\s+/, '');
    rows.push(label ? { command, label } : { command });
    label = undefined;
  }

  return rows;
};
