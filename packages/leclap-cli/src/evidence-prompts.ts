// The questions of `leclap init --evidence`, asked with @clack/prompts. The library is loaded on the first question
// only, so a run that asks nothing (a flag for each, --yes, CI, no terminal) never pays for it.
import path from 'node:path';
import {
  DEFAULT_SKILLS_DIR,
  EVIDENCE_TEMPLATES,
  skillsDirProblem,
  type EvidenceAnswers,
  type EvidenceChoices,
  type EvidenceQuestion,
  type FolderProbe,
} from './evidence-destination.js';

/** The answer of a prompt the user cancelled (Ctrl+C or Escape). */
export const CANCELLED = Symbol('cancelled');

export interface PromptContext {
  questions: EvidenceQuestion[];
  known: Partial<EvidenceChoices>;
  cwd: string;
  gitRoot?: string;
  probe: FolderProbe;
}

export type Prompter = (context: PromptContext) => Promise<EvidenceAnswers | typeof CANCELLED>;

interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

/** The part of @clack/prompts this command uses. */
export interface Clack {
  select(options: { message: string; options: SelectOption[]; initialValue?: string }): Promise<unknown>;
  text(options: {
    message: string;
    placeholder?: string;
    validate: (value: string | undefined) => string | undefined;
  }): Promise<unknown>;
  confirm(options: { message: string; initialValue?: boolean }): Promise<unknown>;
  isCancel(value: unknown): boolean;
}

const OTHER = 'other';
const PRESETS = [DEFAULT_SKILLS_DIR, '.claude/skills'];
const TEMPLATE_HINTS: Record<(typeof EVIDENCE_TEMPLATES)[number], string> = {
  evidence: 'light, the default',
  'evidence-dark': 'dark',
  'evidence-house': 'the LeClap house style',
};

async function askRepository(clack: Clack, { cwd, gitRoot }: PromptContext) {
  return clack.select({
    message: 'Which folder is the repository?',
    options: [
      { value: 'git-root', label: 'The git root', hint: gitRoot },
      { value: 'cwd', label: 'This folder', hint: cwd },
    ],
    initialValue: 'git-root',
  });
}

async function askSkillsDir(clack: Clack, root: string, probe: FolderProbe) {
  function exists(relative: string): string | undefined {
    return probe(path.join(root, relative)) === 'dir' ? 'exists' : undefined;
  }

  const choice = await clack.select({
    message: 'Where do the agent skills go?',
    options: [
      ...PRESETS.map((value) => ({ value, label: value, hint: exists(value) })),
      { value: OTHER, label: 'Another folder' },
    ],
    initialValue: DEFAULT_SKILLS_DIR,
  });

  if (choice !== OTHER) return choice;

  return clack.text({
    message: 'Skills folder, relative to the repository',
    placeholder: 'docs/skills',
    validate: (value) => skillsDirProblem(value ?? '', root, probe),
  });
}

async function askTemplate(clack: Clack) {
  return clack.select({
    message: 'Which style should the video use?',
    options: EVIDENCE_TEMPLATES.map((value) => ({ value, label: value, hint: TEMPLATE_HINTS[value] })),
    initialValue: 'evidence',
  });
}

interface Step {
  answers: EvidenceAnswers;
  /** The repository folder, once the question settles it. */
  root?: string;
}

type Ask = (clack: Clack, context: PromptContext, root: string) => Promise<Step | typeof CANCELLED>;

const ASKS: Record<EvidenceQuestion, Ask> = {
  async repository(clack, context) {
    const value = await askRepository(clack, context);

    if (clack.isCancel(value)) return CANCELLED;

    const repository = value as 'git-root' | 'cwd';

    return {
      answers: { repository },
      root: repository === 'git-root' && context.gitRoot ? context.gitRoot : context.cwd,
    };
  },
  async skillsDir(clack, context, root) {
    const value = await askSkillsDir(clack, root, context.probe);

    if (clack.isCancel(value)) return CANCELLED;

    return { answers: { skillsDir: (value as string).trim() } };
  },
  async example(clack) {
    const value = await clack.confirm({ message: 'Add an example config, content file and flow?', initialValue: true });

    if (clack.isCancel(value)) return CANCELLED;

    return { answers: { example: value as boolean } };
  },
  async template(clack) {
    const value = await askTemplate(clack);

    if (clack.isCancel(value)) return CANCELLED;

    return { answers: { template: value as EvidenceAnswers['template'] } };
  },
};

// Each answer can change what the next question needs (the repository sets the folder the skills folder is
// checked against), so the questions run one after the other.
async function askFrom(
  clack: Clack,
  context: PromptContext,
  questions: EvidenceQuestion[],
  answers: EvidenceAnswers,
  root: string
): Promise<EvidenceAnswers | typeof CANCELLED> {
  if (questions.length === 0) return answers;

  const [question, ...rest] = questions;

  const step = await ASKS[question](clack, context, root);

  if (step === CANCELLED) return CANCELLED;

  return askFrom(clack, context, rest, { ...answers, ...step.answers }, step.root ?? root);
}

/** The prompter backed by @clack/prompts; `load` is injectable so the questions can run against a scripted terminal. */
export function clackPrompter(load: () => Promise<Clack> = () => import('@clack/prompts')): Prompter {
  return async (context) => {
    if (context.questions.length === 0) return {};

    return askFrom(await load(), context, context.questions, {}, context.known.root ?? context.cwd);
  };
}
