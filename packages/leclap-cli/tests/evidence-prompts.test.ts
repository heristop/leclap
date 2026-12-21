import { describe, expect, it } from 'vitest';
import { clackPrompter } from '../src/evidence-prompts';
import { CANCELLED, type Clack } from '../src/prompts/clack';
import type { FolderKind } from '../src/evidence-destination';

interface Call {
  kind: 'select' | 'text' | 'confirm';
  message: string;
  options?: { value: string; label: string; hint?: string }[];
  initialValue?: unknown;
  validate?: (value: string | undefined) => string | undefined;
}

const CANCEL = Symbol('cancel');

// A scripted terminal: each prompt takes the next answer; the calls it received are kept.
function terminal(answers: unknown[]): { clack: Clack; calls: Call[] } {
  const calls: Call[] = [];
  const next = async (call: Call) => {
    calls.push(call);

    return answers.shift();
  };

  return {
    calls,
    clack: {
      select: (options) => next({ kind: 'select', ...options }),
      text: (options) => next({ kind: 'text', ...options }),
      confirm: (options) => next({ kind: 'confirm', ...options }),
      isCancel: (value) => value === CANCEL,
    },
  };
}

const probe =
  (kinds: Record<string, FolderKind> = {}) =>
  (absolute: string) =>
    kinds[absolute] ?? 'none';

describe('clack prompter', () => {
  const context = { known: {}, cwd: '/repo/apps/web', gitRoot: '/repo', probe: probe() };

  it('asks only the questions it is given, in order, and returns the answers', async () => {
    const { clack, calls } = terminal(['git-root', '.claude/skills', false, 'evidence-dark']);
    const answers = await clackPrompter(async () => clack)({
      ...context,
      questions: ['repository', 'skillsDir', 'example', 'template'],
    });

    expect(answers).toEqual({
      repository: 'git-root',
      skillsDir: '.claude/skills',
      example: false,
      template: 'evidence-dark',
    });
    expect(calls.map((call) => call.kind)).toEqual(['select', 'select', 'confirm', 'select']);
  });

  it('defaults to the git root, .agents/skills, the example and the evidence template', async () => {
    const { clack, calls } = terminal(['git-root', '.agents/skills', true, 'evidence']);

    await clackPrompter(async () => clack)({
      ...context,
      questions: ['repository', 'skillsDir', 'example', 'template'],
    });

    expect(calls.map((call) => call.initialValue)).toEqual(['git-root', '.agents/skills', true, 'evidence']);
  });

  it('offers the three templates', async () => {
    const { clack, calls } = terminal(['evidence']);

    await clackPrompter(async () => clack)({ ...context, questions: ['template'] });

    expect(calls[0].options?.map((option) => option.value)).toEqual(['evidence', 'evidence-dark', 'evidence-house']);
  });

  it('flags the skills folders that already exist', async () => {
    const { clack, calls } = terminal(['.claude/skills']);

    await clackPrompter(async () => clack)({
      ...context,
      known: { root: '/repo' },
      probe: probe({ '/repo/.claude/skills': 'dir' }),
      questions: ['skillsDir'],
    });

    const hints = Object.fromEntries((calls[0].options ?? []).map((option) => [option.value, option.hint]));

    expect(hints['.claude/skills']).toMatch(/exists/);
    expect(hints['.agents/skills']).toBeUndefined();
  });

  it('asks for a path on "other" and refuses a bad one until it is fixed', async () => {
    const { clack, calls } = terminal(['other', 'tools/skills']);
    const answers = await clackPrompter(async () => clack)({
      ...context,
      known: { root: '/repo' },
      probe: probe({ '/repo/a-file': 'file' }),
      questions: ['skillsDir'],
    });
    const validate = calls[1].validate;

    expect(answers).toEqual({ skillsDir: 'tools/skills' });
    expect(validate?.('../out')).toMatch(/inside the repository/);
    expect(validate?.('a-file')).toMatch(/is a file/);
    expect(validate?.('tools/skills')).toBeUndefined();
  });

  it('checks the custom path against the repository that was just chosen', async () => {
    const { clack, calls } = terminal(['cwd', 'other', 'x']);

    await clackPrompter(async () => clack)({
      ...context,
      probe: probe({ '/repo/apps/web/x': 'file' }),
      questions: ['repository', 'skillsDir'],
    });

    expect(calls[2].validate?.('x')).toMatch(/is a file/);
  });

  it('reports a cancel at any question and asks nothing after it', async () => {
    const { clack, calls } = terminal(['git-root', CANCEL, true]);
    const answers = await clackPrompter(async () => clack)({
      ...context,
      questions: ['repository', 'skillsDir', 'example'],
    });

    expect(answers).toBe(CANCELLED);
    expect(calls).toHaveLength(2);
  });

  it('does not load the prompt library until a question is asked', async () => {
    let loaded = false;
    const prompter = clackPrompter(async () => {
      loaded = true;

      return terminal([]).clack;
    });

    expect(loaded).toBe(false);
    await prompter({ ...context, questions: [] });
    expect(loaded).toBe(false);
  });
});
