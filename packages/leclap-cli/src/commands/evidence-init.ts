import { execFile } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import pc from 'picocolors';
import {
  completeChoices,
  type CompleteContext,
  type Resolution,
  type Settled,
  resolveEvidenceDestination,
  type EvidenceChoices,
  type EvidenceFlags,
  type FolderKind,
  type FolderList,
} from '../evidence-destination.js';
import type { Prompter } from '../evidence-prompts.js';
import { CANCELLED } from '../prompts/clack.js';
import { writeEvidenceStarter, type WriteResult } from '../evidence-starter.js';
import { PackageJsonError } from '../package-dependency.js';
import { PnpmWorkspaceError } from '../pnpm-workspace.js';
import { repositoryPackageManager } from '../repository-package-manager.js';
import { INSTALL_CMD, type PackageManager } from '../starter-project.js';
import { fail, hint, step, success } from '../ui.js';
import { wordmark } from '../theme.js';

export interface EvidenceInitDeps {
  cwd: string;
  /** A terminal is attached, we are not in CI and `--yes` is not set: questions may be asked. */
  interactive: boolean;
  gitRoot: (cwd: string) => Promise<string | undefined>;
  prompter: Prompter;
  /** Print the wordmark first (default). Off when the caller already printed it. */
  banner?: boolean;
}

export interface EvidenceInitInput {
  flags: EvidenceFlags;
  version?: string;
}

const execFileAsync = promisify(execFile);

/** The git repository root of `cwd`, or `undefined` when it is not inside one (or git is not installed). */
export async function gitRootOf(cwd: string): Promise<string | undefined> {
  const root = await execFileAsync('git', ['rev-parse', '--show-toplevel'], { cwd }).then(
    ({ stdout }) => stdout.trim(),
    // `git rev-parse` exits 128 outside a repository: that is the answer, not a failure to report.
    () => ''
  );

  if (root === '') return undefined;

  return fs.realpath(root);
}

function folderKind(absolute: string): FolderKind {
  try {
    return statSync(absolute).isDirectory() ? 'dir' : 'file';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') {
      return 'none';
    }

    throw error;
  }
}

function folderEntries(absolute: string): string[] {
  try {
    return readdirSync(absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];

    throw error;
  }
}

async function ask(
  { known, questions }: Extract<Resolution, { kind: 'ask' }>,
  context: CompleteContext,
  prompter: Prompter,
  list: FolderList
): Promise<Settled | typeof CANCELLED> {
  const answers = await prompter({ questions, known, ...context, list });

  if (answers === CANCELLED) return CANCELLED;

  return completeChoices(known, answers, context);
}

function reportDependencies(dependencies: WriteResult['dependencies'], packageManager: PackageManager): void {
  const { added = [], kept = [] } = dependencies ?? {};

  for (const name of added) console.log(success(`Added ${pc.bold(name)} to devDependencies`));

  for (const name of kept) console.log(hint(`Skipped ${name}: it is already a dependency`));

  console.log('');
  console.log(hint('Next steps'));

  if (added.length > 0) console.log(step(`install it: ${INSTALL_CMD[packageManager]}`));
}

function reportWorkspace(workspace: WriteResult['workspace']): void {
  if (!workspace) return;

  if (workspace.status === 'kept') {
    console.log(hint('Skipped ffmpeg-static: pnpm-workspace.yaml already lists it under allowBuilds'));

    return;
  }

  const done = workspace.created
    ? `Wrote ${pc.bold('pnpm-workspace.yaml')} with ffmpeg-static: false`
    : `Added ${pc.bold('ffmpeg-static')}: false to allowBuilds in pnpm-workspace.yaml`;

  console.log(success(done));
}

function report({ written, skipped, dependencies, workspace }: WriteResult, packageManager: PackageManager): void {
  for (const file of written) console.log(success(`Wrote ${pc.bold(file)}`));

  for (const file of skipped) console.log(hint(`Skipped ${file}: it already exists`));

  reportWorkspace(workspace);
  reportDependencies(dependencies, packageManager);

  if (workspace?.status === 'added') {
    console.log(
      step(
        'ffmpeg-static stays unbuilt: the skill needs an FFmpeg with libwebp on PATH; set it to true to use the bundled one'
      )
    );
  }

  console.log(step('ask your agent to record the change with the leclap-evidence skill'));
  console.log('');
}

// A package.json or a pnpm-workspace.yaml that cannot be edited is the user's to fix: report it and exit 1, with nothing written.
async function install(
  { root, skillsDir, saveDev, example, template }: EvidenceChoices,
  version?: string
): Promise<number> {
  const packageManager = repositoryPackageManager(root, folderKind);

  try {
    report(
      await writeEvidenceStarter(root, version, { packageManager, skillsDir, saveDev, example, template }),
      packageManager
    );
  } catch (error) {
    if (!(error instanceof PackageJsonError || error instanceof PnpmWorkspaceError)) throw error;

    console.error(fail(error.message));

    return 1;
  }

  return 0;
}

/**
 * `leclap init --evidence [dir]`: write the evidence skill, and an example to start from, into a repository.
 * Returns the exit code: 0, 1 for a bad flag or folder, 130 when the user cancels a question.
 */
export async function runEvidenceInit(input: EvidenceInitInput, deps: EvidenceInitDeps): Promise<number> {
  const { flags, version } = input;
  const { cwd, interactive } = deps;

  if (deps.banner !== false) process.stdout.write(wordmark());

  if (flags.dir !== undefined && folderKind(path.resolve(cwd, flags.dir)) !== 'dir') {
    console.error(fail(`${pc.bold(flags.dir)} is not an existing directory`));

    return 1;
  }

  const gitRoot = flags.dir === undefined && interactive ? await deps.gitRoot(cwd) : undefined;
  const resolution = resolveEvidenceDestination({ flags, interactive, cwd, gitRoot, probe: folderKind });
  const context = { cwd, gitRoot, probe: folderKind };
  const final = resolution.kind === 'ask' ? await ask(resolution, context, deps.prompter, folderEntries) : resolution;

  if (final === CANCELLED) {
    console.log(hint('Cancelled'));

    return 130;
  }

  if (final.kind === 'invalid') {
    console.error(fail(final.message));

    return 1;
  }

  return install(final.choices, version);
}
