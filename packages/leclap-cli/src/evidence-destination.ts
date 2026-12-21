// Where `leclap init --evidence` installs, and which questions it still has to ask. Pure: the terminal, the git
// root and the file system come in as arguments, so every branch is a plain function call.
import path from 'node:path';

export const EVIDENCE_TEMPLATES = ['evidence', 'evidence-dark', 'evidence-house'] as const;

export type EvidenceTemplate = (typeof EVIDENCE_TEMPLATES)[number];

export const DEFAULT_SKILLS_DIR = '.agents/skills';

export type FolderKind = 'file' | 'dir' | 'none';

/** What sits at an absolute path. Injected, so the resolver never touches the disk. */
export type FolderProbe = (absolute: string) => FolderKind;

/** The entries of a folder, empty when it does not exist. Injected, like the probe. */
export type FolderList = (absolute: string) => string[];

/**
 * The skills folders to offer: `.agents/skills` first, then every `.<tool>/skills` the repository already has,
 * whatever the tool. No agent is named here: a folder is offered because it exists.
 */
export function skillsDirOptions(root: string, list: FolderList, probe: FolderProbe): string[] {
  const existing = list(root)
    .filter((entry) => entry.startsWith('.') && entry !== '.git')
    .map((entry) => `${entry}/skills`)
    .filter((dir) => dir !== DEFAULT_SKILLS_DIR && probe(path.join(root, dir)) === 'dir')
    .sort();

  return [DEFAULT_SKILLS_DIR, ...existing];
}

export interface EvidenceFlags {
  /** The `[dir]` positional: the repository, relative to the current folder. */
  dir?: string;
  skillsDir?: string;
  example?: boolean;
  template?: string;
  /** `--save-dev` / `--no-save-dev`: keep @leclap/cli in the project's devDependencies. */
  saveDev?: boolean;
}

export interface EvidenceChoices {
  /** Absolute repository folder. */
  root: string;
  /** Skills folder, relative to the root. */
  skillsDir: string;
  /** @leclap/cli goes into the `package.json` of the root: true only when the root has one. */
  saveDev: boolean;
  example: boolean;
  template: EvidenceTemplate;
}

export type EvidenceQuestion = 'repository' | 'skillsDir' | 'saveDev' | 'example' | 'template';

export interface EvidenceAnswers {
  repository?: 'git-root' | 'cwd';
  skillsDir?: string;
  saveDev?: boolean;
  example?: boolean;
  template?: EvidenceTemplate;
}

/** Whether the repository at `root` has a `package.json` to add the dependency to. */
export function hasPackageJson(root: string, probe: FolderProbe): boolean {
  return probe(path.join(root, 'package.json')) === 'file';
}

export type Settled = { kind: 'invalid'; message: string } | { kind: 'ready'; choices: EvidenceChoices };

export type Resolution = Settled | { kind: 'ask'; known: Partial<EvidenceChoices>; questions: EvidenceQuestion[] };

/** Why `input` cannot be the skills folder of the repository at `root`, or `undefined` when it can. */
export function skillsDirProblem(input: string, root: string, probe: FolderProbe): string | undefined {
  const value = input.trim();

  if (value === '') return 'The folder cannot be empty';

  if (path.isAbsolute(value)) return 'Give a path relative to the repository';

  const absolute = path.resolve(root, value);
  const relative = path.relative(root, absolute);

  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    return 'The folder must be inside the repository';
  }

  if (probe(absolute) === 'file') return `${value} is a file, not a folder`;

  return undefined;
}

function isTemplate(value: string): value is EvidenceTemplate {
  return (EVIDENCE_TEMPLATES as readonly string[]).includes(value);
}

export interface ResolveInput {
  flags: EvidenceFlags;
  interactive: boolean;
  cwd: string;
  /** The git repository root of `cwd`, when there is one. */
  gitRoot?: string;
  probe: FolderProbe;
}

function invalid(message: string): Settled {
  return { kind: 'invalid', message };
}

// What is wrong with the flags, when the repository folder they refer to is already known.
function flagProblem(flags: EvidenceFlags, root: string | undefined, probe: FolderProbe): string | undefined {
  if (flags.template !== undefined && !isTemplate(flags.template)) {
    return `--template ${flags.template} is not a template: use ${EVIDENCE_TEMPLATES.join(', ')}`;
  }

  if (flags.skillsDir === undefined || root === undefined) return undefined;

  const problem = skillsDirProblem(flags.skillsDir, root, probe);

  return problem ? `--skills-dir ${flags.skillsDir}: ${problem}` : undefined;
}

/** The choices the flags and the defaults settle, and the questions left for a terminal. */
export function resolveEvidenceDestination({ flags, interactive, cwd, gitRoot, probe }: ResolveInput): Resolution {
  const root = path.resolve(cwd, flags.dir ?? '.');
  const rootKnown = flags.dir !== undefined || gitRoot === undefined || gitRoot === cwd;
  const problem = flagProblem(flags, rootKnown ? root : undefined, probe);

  if (problem) return invalid(problem);

  const known = knownChoices(flags, rootKnown ? root : undefined);
  const questions = interactive ? questionsLeft(flags, rootKnown ? root : undefined, probe) : [];

  if (questions.length === 0) return completeChoices(known, {}, { cwd, gitRoot, probe });

  return { kind: 'ask', known, questions };
}

function knownChoices(flags: EvidenceFlags, root?: string): Partial<EvidenceChoices> {
  const known: Partial<EvidenceChoices> = {};

  if (root !== undefined) known.root = root;

  if (flags.skillsDir !== undefined) known.skillsDir = flags.skillsDir;

  if (flags.saveDev !== undefined) known.saveDev = flags.saveDev;

  if (flags.example !== undefined) known.example = flags.example;

  if (flags.template !== undefined && isTemplate(flags.template)) known.template = flags.template;

  return known;
}

// The repository is still to ask when `root` is unknown: whether it has a package.json is then settled at the
// question, which skips itself when there is none.
function questionsLeft(flags: EvidenceFlags, root: string | undefined, probe: FolderProbe): EvidenceQuestion[] {
  const questions: EvidenceQuestion[] = [];

  if (root === undefined) questions.push('repository');

  if (flags.skillsDir === undefined) questions.push('skillsDir');

  if (flags.saveDev === undefined && (root === undefined || hasPackageJson(root, probe))) questions.push('saveDev');

  if (flags.example === undefined) questions.push('example');

  if (flags.template === undefined) questions.push('template');

  return questions;
}

export interface CompleteContext {
  cwd: string;
  gitRoot?: string;
  probe: FolderProbe;
}

function chosenRoot(known: Partial<EvidenceChoices>, answers: EvidenceAnswers, { cwd, gitRoot }: CompleteContext) {
  if (known.root !== undefined) return known.root;

  return answers.repository === 'git-root' && gitRoot ? gitRoot : cwd;
}

// Saved only into a package.json that exists; a flag that insists on one that does not is a mistake to report.
function saveDevChoice(
  known: Partial<EvidenceChoices>,
  answers: EvidenceAnswers,
  root: string,
  probe: FolderProbe
): boolean | 'missing' {
  if (!hasPackageJson(root, probe)) return known.saveDev === true ? 'missing' : false;

  return known.saveDev ?? answers.saveDev ?? true;
}

/** The final choices from what the flags settled and what the terminal answered. */
export function completeChoices(
  known: Partial<EvidenceChoices>,
  answers: EvidenceAnswers,
  context: CompleteContext
): Settled {
  const root = chosenRoot(known, answers, context);
  const skillsDir = known.skillsDir ?? answers.skillsDir ?? DEFAULT_SKILLS_DIR;
  const problem = skillsDirProblem(skillsDir, root, context.probe);

  if (problem) return invalid(`--skills-dir ${skillsDir}: ${problem}`);

  const saveDev = saveDevChoice(known, answers, root, context.probe);

  if (saveDev === 'missing') return invalid(`--save-dev needs a package.json in ${root}`);

  return {
    kind: 'ready',
    choices: {
      root,
      skillsDir,
      saveDev,
      example: known.example ?? answers.example ?? true,
      template: known.template ?? answers.template ?? 'evidence',
    },
  };
}
