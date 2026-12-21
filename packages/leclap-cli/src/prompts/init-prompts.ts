// The questions of `leclap init`, asked with @clack/prompts (see `init-choices.ts` for which ones apply).
import {
  CREATIVE_DIRECTION_MAX,
  DEFAULT_NAME,
  DEFAULT_PACKAGE_MANAGER,
  PACKAGE_MANAGERS,
  creativeDirectionProblem,
  folderProblem,
  narrowQuestions,
  projectNameProblem,
  type InitAnswers,
  type InitMode,
  type InitProbe,
  type InitQuestion,
} from '../init-choices.js';
import { CANCELLED, loadClack, type Clack, type LoadClack } from './clack.js';

export interface InitPromptContext {
  questions: InitQuestion[];
  known: InitAnswers;
  cwd: string;
  probe: InitProbe;
  /** The package manager that ran the CLI, flagged in the package manager question. */
  packageManager: string;
}

export type InitPrompter = (context: InitPromptContext) => Promise<InitAnswers | typeof CANCELLED>;

const MODES: { value: InitMode; label: string; hint: string }[] = [
  { value: 'video', label: 'A video project', hint: 'a template to edit and render' },
  { value: 'evidence', label: 'Evidence videos', hint: "for this repository's pull requests" },
  { value: 'studio', label: 'A production folder', hint: 'brief, shot list and gates' },
];

type Ask = (clack: Clack, context: InitPromptContext, answers: InitAnswers) => Promise<InitAnswers | typeof CANCELLED>;

const ASKS: Record<InitQuestion, Ask> = {
  async mode(clack) {
    const value = await clack.select({
      message: 'What do you want to create?',
      options: MODES.map(({ value, label, hint }) => ({ value, label, hint })),
      initialValue: 'video',
    });

    return clack.isCancel(value) ? CANCELLED : { mode: value as InitMode };
  },
  async name(clack, context, answers) {
    const studio = (answers.mode ?? context.known.mode) === 'studio';
    const value = await clack.text({
      message: studio ? 'Folder name' : 'Project name',
      placeholder: studio ? 'my-production' : DEFAULT_NAME,
      defaultValue: studio ? undefined : DEFAULT_NAME,
      validate(input) {
        const name = (input ?? '').trim() || (studio ? '' : DEFAULT_NAME);

        if (name === '') return 'Give the folder a name';

        return studio ? folderProblem(name, context) : projectNameProblem(name, context);
      },
    });

    if (clack.isCancel(value)) return CANCELLED;

    return { name: ((value as string | undefined) ?? '').trim() || (studio ? '' : DEFAULT_NAME) };
  },
  async mcp(clack) {
    const value = await clack.confirm({
      message: 'Wire an agent (MCP)? It only writes a .mcp.json',
      initialValue: true,
    });

    return clack.isCancel(value) ? CANCELLED : { mcp: value as boolean };
  },
  async creativeDirection(clack) {
    const value = await clack.text({
      message: `Creative direction (optional, up to ${CREATIVE_DIRECTION_MAX} characters)`,
      placeholder: 'Press Enter to skip',
      validate: (input) => (input?.trim() ? creativeDirectionProblem(input) : undefined),
    });

    return clack.isCancel(value) ? CANCELLED : { creativeDirection: ((value as string | undefined) ?? '').trim() };
  },
  async packageManager(clack, context) {
    const value = await clack.select({
      message: 'Which package manager?',
      options: PACKAGE_MANAGERS.map((value) => ({
        value,
        label: value,
        hint: value === context.packageManager ? 'ran this command' : undefined,
      })),
      initialValue: DEFAULT_PACKAGE_MANAGER,
    });

    return clack.isCancel(value) ? CANCELLED : { packageManager: value as InitAnswers['packageManager'] };
  },
  async install(clack, context, answers) {
    const pm = answers.packageManager ?? context.known.packageManager ?? context.packageManager;
    const value = await clack.confirm({
      message: `Install dependencies now with ${pm}?`,
      initialValue: true,
    });

    return clack.isCancel(value) ? CANCELLED : { install: value as boolean };
  },
};

// The mode decides which questions follow, so they run one after the other.
async function askFrom(
  clack: Clack,
  context: InitPromptContext,
  questions: InitQuestion[],
  answers: InitAnswers
): Promise<InitAnswers | typeof CANCELLED> {
  if (questions.length === 0) return answers;

  const [question, ...rest] = questions;
  const step = await ASKS[question](clack, context, answers);

  if (step === CANCELLED) return CANCELLED;

  const next = { ...answers, ...step };
  const remaining = step.mode === undefined ? rest : narrowQuestions(rest, step.mode, { ...context.known, ...next });

  return askFrom(clack, context, remaining, next);
}

/** The prompter backed by @clack/prompts; `load` is injectable so the questions can run against a scripted terminal. */
export function clackInitPrompter(load: LoadClack = loadClack): InitPrompter {
  return async (context) => {
    if (context.questions.length === 0) return {};

    return askFrom(await load(), context, context.questions, {});
  };
}
