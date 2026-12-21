// What `leclap init` creates, and which questions it still has to ask. Pure: the terminal and the file system come
// in as arguments, so every branch is a plain function call. The questions themselves live in
// `prompts/init-prompts.ts`, the writing in `commands/init-run.ts`.
import { builtinModules } from 'node:module';
import path from 'node:path';
import type { PackageManager } from './starter-project.js';

export type InitMode = 'video' | 'evidence' | 'studio';

export const DEFAULT_NAME = 'my-leclap-video';

/** The package managers a project can be set up for, in the order the question lists them; pnpm comes first. */
export const PACKAGE_MANAGERS: readonly PackageManager[] = ['pnpm', 'npm', 'yarn', 'bun'];

/** The answer the package manager question starts on. */
export const DEFAULT_PACKAGE_MANAGER: PackageManager = 'pnpm';

function isPackageManager(value: string): value is PackageManager {
  return (PACKAGE_MANAGERS as readonly string[]).includes(value);
}

/** The bound `meta.creativeDirection` has in the template schema. */
export const CREATIVE_DIRECTION_MAX = 4000;

/** What sits at an absolute path. Injected, so the resolver never touches the disk. */
export type FolderState = 'none' | 'file' | 'empty' | 'full';

export type InitProbe = (absolute: string) => FolderState;

export interface InitFlags {
  /** The `[name]` positional: the project folder (the repository with --evidence, the folder with --studio). */
  name?: string;
  evidence?: boolean;
  /** `--studio <dir>`; an empty value or a bare flag means the folder is still to ask. */
  studio?: string | boolean;
  mcp?: boolean;
  creativeDirection?: string;
  /** `--package-manager` / `--pm`: checked against `PACKAGE_MANAGERS`. */
  packageManager?: string;
  install?: boolean;
}

export type InitQuestion = 'mode' | 'name' | 'mcp' | 'creativeDirection' | 'packageManager' | 'install';

export interface InitAnswers {
  mode?: InitMode;
  name?: string;
  mcp?: boolean;
  /** An empty or blank answer means "skip". */
  creativeDirection?: string;
  packageManager?: PackageManager;
  install?: boolean;
}

export type InitChoices =
  | { mode: 'evidence' }
  | { mode: 'studio'; dir: string }
  | {
      mode: 'video';
      name: string;
      mcp: boolean;
      creativeDirection: string | undefined;
      packageManager: PackageManager;
      install: boolean;
    };

export type InitSettled =
  | { kind: 'invalid'; message: string }
  | { kind: 'ready'; choices: InitChoices; notes: string[] };

export type InitResolution = InitSettled | { kind: 'ask'; known: InitAnswers; questions: InitQuestion[] };

/** Where a project folder is checked: the folder `leclap init` runs in, and the disk. */
export interface FolderContext {
  cwd: string;
  probe: InitProbe;
}

export interface InitContext extends FolderContext {
  /** The package manager that ran the CLI: the choice when nothing is asked and no flag gives one. */
  detected: PackageManager;
}

const RESERVED = new Set([...builtinModules, 'node_modules', 'favicon.ico']);

/**
 * Why `name` cannot be the `name` of an npm package, or `undefined` when it can. These are npm's rules for a new
 * unscoped package (the ones `validate-npm-package-name` applies): 1 to 214 characters, lowercase, URL-safe, not
 * starting with `.` or `_`, and not a Node core module or a reserved name.
 */
export function packageNameProblem(name: string): string | undefined {
  if (name === '') return 'The name cannot be empty';

  if (name.length > 214) return 'The name must be 214 characters or fewer';

  if (/\s/.test(name)) return 'The name cannot contain a space';

  if (name !== name.toLowerCase()) return 'The name must be lowercase';

  if (name.startsWith('.') || name.startsWith('_')) return 'The name cannot start with a dot or an underscore';

  if (RESERVED.has(name)) return `${name} is a reserved name`;

  if (!/^[a-z0-9-~][a-z0-9-._~]*$/.test(name)) {
    return 'The name can only use lowercase letters, digits and - . _ ~ characters';
  }

  return undefined;
}

/** Why the folder at `name` cannot receive a new project, or `undefined` when it can. */
export function folderProblem(name: string, { cwd, probe }: FolderContext): string | undefined {
  const state = probe(path.resolve(cwd, name));

  if (state === 'file') return `${name} is a file, not a folder`;

  if (state === 'full') return `${name} already exists and is not empty`;

  return undefined;
}

/** Why `name` cannot be the project: its folder name must be a package name, and its folder free. */
export function projectNameProblem(name: string, context: FolderContext): string | undefined {
  return packageNameProblem(path.basename(path.resolve(context.cwd, name))) ?? folderProblem(name, context);
}

export function creativeDirectionProblem(text: string): string | undefined {
  const value = text.trim();

  if (value === '') return 'The creative direction cannot be blank';

  return value.length > CREATIVE_DIRECTION_MAX
    ? `The creative direction is limited to ${CREATIVE_DIRECTION_MAX} characters`
    : undefined;
}

function invalid(message: string): InitSettled {
  return { kind: 'invalid', message };
}

function studioDir({ studio, name }: InitFlags): string | undefined {
  if (typeof studio === 'string' && studio !== '') return studio;

  return name === undefined || name === '' ? undefined : name;
}

// A flag only a video project has an answer for already says which mode this is.
function impliesVideo({ mcp, creativeDirection, packageManager, install }: InitFlags): boolean {
  return mcp !== undefined || creativeDirection !== undefined || packageManager !== undefined || install !== undefined;
}

function flagMode(flags: InitFlags): InitMode | undefined {
  if (flags.evidence === true) return 'evidence';

  if (flags.studio !== undefined && flags.studio !== false) return 'studio';

  return impliesVideo(flags) ? 'video' : undefined;
}

// What the video-only flags already answer. Undefined values are dropped, so an unanswered question stays asked.
function videoAnswers(flags: InitFlags): InitAnswers {
  const answers: InitAnswers = {
    name: flags.name === '' ? undefined : flags.name,
    mcp: flags.mcp,
    creativeDirection: flags.creativeDirection,
    packageManager:
      flags.packageManager !== undefined && isPackageManager(flags.packageManager) ? flags.packageManager : undefined,
    install: flags.install,
  };

  return Object.fromEntries(Object.entries(answers).filter(([, value]) => value !== undefined)) as InitAnswers;
}

function knownAnswers(flags: InitFlags, mode: InitMode | undefined): InitAnswers {
  const known: InitAnswers = mode === undefined ? {} : { mode };

  if (mode !== 'studio') return { ...known, ...videoAnswers(flags) };

  const dir = studioDir(flags);

  return dir === undefined ? known : { ...known, name: dir };
}

/** The questions that still apply once the mode is known. The evidence flow asks its own. */
export function narrowQuestions(questions: InitQuestion[], mode: InitMode, known: InitAnswers): InitQuestion[] {
  if (mode === 'evidence') return [];

  if (mode === 'studio') return known.name === undefined ? ['name'] : [];

  return questions.filter((question) => question !== 'mode');
}

export interface ResolveInitInput {
  flags: InitFlags;
  interactive: boolean;
  cwd: string;
  probe: InitProbe;
  detected: PackageManager;
}

function allQuestions(known: InitAnswers): InitQuestion[] {
  const order: InitQuestion[] = ['mode', 'name', 'mcp', 'creativeDirection', 'packageManager', 'install'];

  return order.filter((question) => known[question] === undefined);
}

// The questions a terminal still has to answer for a mode the flags already settled (or not).
function questionsFor(mode: InitMode | undefined, known: InitAnswers): InitQuestion[] {
  if (mode === 'evidence') return [];

  if (mode === 'studio') return known.name === undefined ? ['name'] : [];

  return allQuestions(known);
}

function noteFor(known: InitAnswers, detected: PackageManager): string[] {
  const notes: string[] = [];

  if (known.mode === undefined) notes.push('mode: video (use --evidence or --studio)');

  if (known.name === undefined) notes.push(`name: ${DEFAULT_NAME} (pass a folder name)`);

  if (known.mcp === undefined) notes.push('mcp: on (use --no-mcp)');

  if (known.creativeDirection === undefined) {
    notes.push('creative direction: the starter default (use --creative-direction)');
  }

  if (known.packageManager === undefined) {
    notes.push(`package manager: ${detected}, the one that ran leclap (use --package-manager)`);
  }

  if (known.install === undefined) notes.push('install: off (use --install)');

  return notes;
}

/** The choices the flags settle, or the questions a terminal still has to answer. */
export function resolveInit({ flags, interactive, cwd, probe, detected }: ResolveInitInput): InitResolution {
  if (flags.evidence === true && flagMode({ studio: flags.studio }) === 'studio') {
    return invalid('--evidence and --studio cannot be used together');
  }

  if (flags.packageManager !== undefined && !isPackageManager(flags.packageManager)) {
    return invalid(`--package-manager must be one of ${PACKAGE_MANAGERS.join(', ')}, not ${flags.packageManager}`);
  }

  const mode = flagMode(flags);
  const known = knownAnswers(flags, mode);
  const questions = interactive ? questionsFor(mode, known) : [];

  if (questions.length > 0) return { kind: 'ask', known, questions };

  const settled = completeInit(known, {}, { cwd, probe, detected });

  // A run that asks nothing says what it defaulted, so it can be repeated with the right flags.
  if (settled.kind !== 'ready' || settled.choices.mode !== 'video') return settled;

  return { ...settled, notes: noteFor(known, detected) };
}

function completeStudio(name: string | undefined, context: InitContext): InitSettled {
  if (name === undefined || name === '') return invalid('--studio needs a folder: leclap init --studio <dir>');

  const problem = folderProblem(name, context);

  if (problem) return invalid(problem);

  return { kind: 'ready', choices: { mode: 'studio', dir: name }, notes: [] };
}

// A creative direction typed at the prompt was checked there; one from the flag is checked here.
function directionOf(answer: string | undefined, fromFlag: boolean): { text?: string; problem?: string } {
  if (answer === undefined) return {};

  const problem = fromFlag ? creativeDirectionProblem(answer) : undefined;
  const text = answer.trim();

  return { text: text === '' ? undefined : text, problem };
}

function completeVideo(merged: InitAnswers, known: InitAnswers, context: InitContext): InitSettled {
  const name = merged.name ?? DEFAULT_NAME;
  const problem = projectNameProblem(name, context);

  if (problem) return invalid(problem);

  const direction = directionOf(merged.creativeDirection, known.creativeDirection !== undefined);

  if (direction.problem) return invalid(`--creative-direction: ${direction.problem}`);

  return {
    kind: 'ready',
    choices: {
      mode: 'video',
      name,
      mcp: merged.mcp ?? true,
      creativeDirection: direction.text,
      packageManager: merged.packageManager ?? context.detected,
      install: merged.install ?? false,
    },
    notes: [],
  };
}

/** The final choices from what the flags settled and what the terminal answered. */
export function completeInit(known: InitAnswers, answers: InitAnswers, context: InitContext): InitSettled {
  const merged: InitAnswers = { ...known, ...answers };

  if (merged.mode === 'evidence') return { kind: 'ready', choices: { mode: 'evidence' }, notes: [] };

  if (merged.mode === 'studio') return completeStudio(merged.name, context);

  return completeVideo(merged, known, context);
}
