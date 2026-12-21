// `leclap init`, once the flags are read: ask what is left, write the project after the last answer, install.
// Every effect (terminal, folders, programs, the other init flows) comes in through `InitDeps`.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import {
  completeInit,
  resolveInit,
  type InitChoices,
  type InitFlags,
  type InitProbe,
  type InitResolution,
  type InitSettled,
} from '../init-choices.js';
import { CANCELLED, type Spinner } from '../prompts/clack.js';
import type { InitPrompter } from '../prompts/init-prompts.js';
import { INSTALL_CMD, RUN_CMD, starterFiles, type PackageManager } from '../starter-project.js';
import { wordmark } from '../theme.js';
import { fail, hint, step, success } from '../ui.js';

// The command each package manager installs with: no shell, so the program and its arguments are kept apart.
const INSTALL_ARGV: Record<PackageManager, [string, ...string[]]> = {
  npm: ['npm', 'install'],
  pnpm: ['pnpm', 'install'],
  yarn: ['yarn'],
  bun: ['bun', 'install'],
};

export interface SpawnResult {
  /** The exit code, or `null` when the program could not start or was killed. */
  code: number | null;
  /** What the program printed, kept only when `quiet`; otherwise it went to the terminal. */
  output: string;
}

export type Spawner = (
  command: string,
  args: string[],
  options: { cwd: string; quiet: boolean }
) => Promise<SpawnResult>;

/** Runs a program without a shell, with no input. `quiet` keeps its output instead of showing it. */
export function spawnProgram(command: string, args: string[], { cwd, quiet }: { cwd: string; quiet: boolean }) {
  return new Promise<SpawnResult>((resolve) => {
    const child = spawn(command, args, {
      cwd,
      stdio: quiet ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
    });
    const chunks: Buffer[] = [];

    child.stdout?.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    // A missing program emits `error` and never `close`: that is the failure to report, not an exception.
    child.on('error', (error) => {
      resolve({ code: null, output: error.message });
    });
    child.on('close', (code) => {
      resolve({ code, output: Buffer.concat(chunks).toString('utf8') });
    });
  });
}

export interface InitDeps {
  cwd: string;
  /** A terminal is attached on both streams, we are not in CI, and `--yes` is not set: questions may be asked. */
  interactive: boolean;
  probe: InitProbe;
  prompter: InitPrompter;
  spawner: Spawner;
  spinner: () => Promise<Spinner>;
  /** The package manager that ran the CLI: used when nothing is asked and no flag names one. */
  packageManager: PackageManager;
  version?: string;
  /** `init --evidence`; `banner` is true when it has to print the wordmark itself. */
  evidence: (options: { banner: boolean }) => Promise<number>;
  studio: (dir: string, options: { banner: boolean }) => Promise<void>;
}

/** What sits at `absolute`: nothing, a file, an empty folder or a folder with something in it. */
export function folderState(absolute: string): ReturnType<InitProbe> {
  try {
    if (!statSync(absolute).isDirectory()) return 'file';

    return readdirSync(absolute).length === 0 ? 'empty' : 'full';
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;

    if (code === 'ENOENT' || code === 'ENOTDIR') return 'none';

    throw error;
  }
}

type VideoChoices = Extract<InitChoices, { mode: 'video' }>;

function printCreated(name: string, files: string[], listFiles: boolean): void {
  console.log(`\n${success(`Created ${pc.bold(name)}`)}\n`);

  if (!listFiles) return;

  for (const file of files.sort()) console.log(step(file));

  console.log('');
}

// The next steps still to do: no install line when the install already ran.
function printNextSteps(name: string, pm: PackageManager, mcp: boolean, installed: boolean): void {
  // The spinner's last line sits right above: leave a blank line.
  if (installed) console.log('');

  console.log(hint('Next steps'));
  console.log(step(`cd ${name}`));

  if (!installed) console.log(step(INSTALL_CMD[pm]));

  console.log(step(RUN_CMD[pm]));

  if (mcp) console.log(step('point your agent client at .mcp.json, then ask it to compose a video'));

  console.log('');
}

// The last lines a failed install printed: enough to see why, not a flood.
function tail(output: string): string {
  return output.trim().split('\n').slice(-12).join('\n');
}

async function install(name: string, dir: string, pm: PackageManager, deps: InitDeps): Promise<boolean> {
  const [command, ...args] = INSTALL_ARGV[pm];
  // The spinner redraws the line, so it is for a terminal only; a script gets the program's own output.
  const spinner = deps.interactive ? await deps.spinner() : undefined;

  if (spinner) spinner.start(`Installing with ${pm}`);

  if (!spinner) console.log(hint(`Installing with ${INSTALL_CMD[pm]}`));

  const result = await deps.spawner(command, args, { cwd: dir, quiet: spinner !== undefined });

  if (result.code === 0) {
    spinner?.stop('Installed the dependencies');

    return true;
  }

  spinner?.error('The install failed');

  if (result.output.trim() !== '') console.error(tail(result.output));

  console.error(fail(`The install failed. The project is kept: run ${pc.bold(`cd ${name} && ${INSTALL_CMD[pm]}`)}`));

  return false;
}

async function writeFiles(dir: string, files: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([relative, contents]) => {
      const target = path.join(dir, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, contents);
    })
  );
}

async function createVideo(choices: VideoChoices, notes: string[], deps: InitDeps): Promise<number> {
  const dir = path.resolve(deps.cwd, choices.name);

  for (const note of notes) console.log(hint(`defaulted ${note}`));

  const files = starterFiles(path.basename(dir), {
    mcp: choices.mcp,
    projectDir: dir,
    cliVersion: deps.version,
    packageManager: choices.packageManager,
    creativeDirection: choices.creativeDirection,
  });

  await writeFiles(dir, files);
  printCreated(choices.name, Object.keys(files), deps.interactive);

  const installed = choices.install && (await install(choices.name, dir, choices.packageManager, deps));

  if (choices.install && !installed) return 1;

  printNextSteps(choices.name, choices.packageManager, choices.mcp, installed);

  return 0;
}

async function askInit(
  { known, questions }: Extract<InitResolution, { kind: 'ask' }>,
  deps: InitDeps
): Promise<InitSettled | typeof CANCELLED> {
  const { cwd, probe, packageManager } = deps;
  const answers = await deps.prompter({ questions, known, cwd, probe, packageManager });

  if (answers === CANCELLED) return CANCELLED;

  return completeInit(known, answers, { cwd, probe, detected: packageManager });
}

/**
 * `leclap init`: the flags answer the questions and a terminal answers the rest. Nothing is written before the last
 * answer, so a cancel leaves no file behind. Returns the exit code: 0, 1 for a bad choice or a failed install, 130
 * when the user cancels.
 */
export async function runInit(flags: InitFlags, deps: InitDeps): Promise<number> {
  const { cwd, interactive, probe } = deps;
  const resolution = resolveInit({ flags, interactive, cwd, probe, detected: deps.packageManager });
  // The evidence and studio flows print the wordmark themselves when nothing was asked before them.
  const printed = !(resolution.kind === 'ready' && resolution.choices.mode !== 'video');

  if (printed) process.stdout.write(wordmark());

  const final = resolution.kind === 'ask' ? await askInit(resolution, deps) : resolution;

  if (final === CANCELLED) {
    console.log(hint('Cancelled'));

    return 130;
  }

  if (final.kind === 'invalid') {
    console.error(fail(final.message));

    return 1;
  }

  const { choices } = final;

  if (choices.mode === 'evidence') return deps.evidence({ banner: !printed });

  if (choices.mode === 'studio') {
    await deps.studio(choices.dir, { banner: !printed });

    return 0;
  }

  return createVideo(choices, final.notes, deps);
}
