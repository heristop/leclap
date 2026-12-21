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
  const context = { known: {}, cwd: '/repo/apps/web', gitRoot: '/repo', probe: probe(), list: () => [] };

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

  it('offers only .agents/skills when the repository has no other skills folder', async () => {
    const { clack, calls } = terminal(['.agents/skills']);

    await clackPrompter(async () => clack)({ ...context, known: { root: '/repo' }, questions: ['skillsDir'] });

    expect(calls[0].options?.map((option) => option.value)).toEqual(['.agents/skills', 'other']);
  });

  it('offers every dot-folder skills folder the repository already has, flagged, whatever the tool', async () => {
    const { clack, calls } = terminal(['.some-agent/skills']);

    await clackPrompter(async () => clack)({
      ...context,
      known: { root: '/repo' },
      list: () => ['.git', '.some-agent', '.other-tool', '.vscode', 'src'],
      probe: probe({
        '/repo/.some-agent/skills': 'dir',
        '/repo/.other-tool/skills': 'dir',
        '/repo/.git/skills': 'dir',
      }),
      questions: ['skillsDir'],
    });

    const options = calls[0].options ?? [];
    const hints = Object.fromEntries(options.map((option) => [option.value, option.hint]));

    expect(options.map((option) => option.value)).toEqual([
      '.agents/skills',
      '.other-tool/skills',
      '.some-agent/skills',
      'other',
    ]);
    expect(hints['.some-agent/skills']).toMatch(/exists/);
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

  describe('the saveDev question', () => {
    const withPackage = probe({ '/repo/package.json': 'file' });

    it('asks a confirm, yes by default, when the repository has a package.json', async () => {
      const { clack, calls } = terminal([false]);
      const answers = await clackPrompter(async () => clack)({
        ...context,
        known: { root: '/repo' },
        probe: withPackage,
        questions: ['saveDev'],
      });

      expect(answers).toEqual({ saveDev: false });
      expect(calls[0]).toMatchObject({
        kind: 'confirm',
        message: 'Add @leclap/cli to devDependencies?',
        initialValue: true,
      });
    });

    it('asks nothing when the chosen repository has no package.json', async () => {
      const { clack, calls } = terminal(['cwd']);
      const answers = await clackPrompter(async () => clack)({
        ...context,
        questions: ['repository', 'saveDev'],
      });

      expect(calls.map((call) => call.kind)).toEqual(['select']);
      expect(answers).toEqual({ repository: 'cwd' });
    });

    it('cancels', async () => {
      const { clack } = terminal([CANCEL]);

      expect(
        await clackPrompter(async () => clack)({
          ...context,
          known: { root: '/repo' },
          probe: withPackage,
          questions: ['saveDev'],
        })
      ).toBe(CANCELLED);
    });
  });
});
