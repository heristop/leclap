import { describe, expect, it } from 'vitest';
import { CANCELLED, type Clack } from '../../src/prompts/clack';
import { clackInitPrompter } from '../../src/prompts/init-prompts';
import type { InitProbe, InitQuestion } from '../../src/init-choices';

interface Call {
  kind: 'select' | 'text' | 'confirm';
  message: string;
  options?: { value: string; label: string; hint?: string }[];
  initialValue?: unknown;
  defaultValue?: string;
  validate?: (value: string | undefined) => string | undefined;
}

const CANCEL = Symbol('cancel');

function terminal(answers: unknown[]): { clack: Clack & { spinner: () => never }; calls: Call[] } {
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
      spinner: () => {
        throw new Error('no spinner in a prompt');
      },
    },
  };
}

const probe: InitProbe = (absolute) => (absolute === '/work/taken' ? 'full' : 'none');
const base = { known: {}, cwd: '/work', probe, packageManager: 'npm' as const };
const ALL: InitQuestion[] = ['mode', 'name', 'mcp', 'creativeDirection', 'packageManager', 'install'];

describe('init prompter', () => {
  it('asks the video questions in order and returns the answers', async () => {
    const { clack, calls } = terminal(['video', 'demo', false, 'Quiet editorial.', 'bun', false]);
    const answers = await clackInitPrompter(async () => clack)({ ...base, questions: ALL });

    expect(answers).toEqual({
      mode: 'video',
      name: 'demo',
      mcp: false,
      creativeDirection: 'Quiet editorial.',
      packageManager: 'bun',
      install: false,
    });
    expect(calls.map((call) => call.kind)).toEqual(['select', 'text', 'confirm', 'text', 'select', 'confirm']);
  });

  it('offers video first and by default, then evidence and studio', async () => {
    const { clack, calls } = terminal(['video', 'demo', true, '', 'pnpm', true]);
    await clackInitPrompter(async () => clack)({ ...base, questions: ALL });

    expect(calls[0].options?.map((option) => option.value)).toEqual(['video', 'evidence', 'studio']);
    expect(calls[0].initialValue).toBe('video');
  });

  it('defaults MCP and the install to yes, names the package manager, and says the MCP only writes .mcp.json', async () => {
    const { clack, calls } = terminal(['video', 'demo', true, '', 'pnpm', true]);
    await clackInitPrompter(async () => clack)({ ...base, questions: ALL });

    expect(calls[2].initialValue).toBe(true);
    expect(calls[2].message).toContain('.mcp.json');
    expect(calls[5].initialValue).toBe(true);
    expect(calls[5].message).toContain('pnpm');
  });

  it('offers pnpm, npm, yarn and bun with pnpm first, and flags the one that ran leclap', async () => {
    const { clack, calls } = terminal(['video', 'demo', true, '', 'pnpm', true]);
    await clackInitPrompter(async () => clack)({ ...base, questions: ALL });

    expect(calls[4].message).toMatch(/package manager/i);
    expect(calls[4].options?.map((option) => option.value)).toEqual(['pnpm', 'npm', 'yarn', 'bun']);
    expect(calls[4].initialValue).toBe('pnpm');
    expect(calls[4].options?.find((option) => option.value === 'npm')?.hint).toMatch(/ran/);
  });

  it('names the package manager the user picked in the install question', async () => {
    const { clack, calls } = terminal(['video', 'demo', true, '', 'bun', true]);
    await clackInitPrompter(async () => clack)({ ...base, questions: ALL });

    expect(calls[5].message).toContain('bun');
  });

  it('names the package manager a flag gave in the install question', async () => {
    const { clack, calls } = terminal([true]);
    await clackInitPrompter(async () => clack)({ ...base, known: { packageManager: 'yarn' }, questions: ['install'] });

    expect(calls[0].message).toContain('yarn');
  });

  it('defaults the name to my-leclap-video', async () => {
    const { clack, calls } = terminal(['video', undefined, true, '', 'pnpm', true]);
    const answers = await clackInitPrompter(async () => clack)({ ...base, questions: ALL });

    expect(calls[1].defaultValue).toBe('my-leclap-video');
    expect(answers).toMatchObject({ name: 'my-leclap-video' });
  });

  it('shows an error for an invalid name and for a non-empty folder, so the prompt asks again in place', async () => {
    const { clack, calls } = terminal(['video', 'demo', true, '', 'pnpm', true]);
    await clackInitPrompter(async () => clack)({ ...base, questions: ALL });
    const validate = calls[1].validate!;

    expect(validate('My Video')).toMatch(/space/i);
    expect(validate('taken')).toMatch(/not empty/);
    expect(validate('demo')).toBeUndefined();
    expect(validate('')).toBeUndefined();
    expect(validate(undefined)).toBeUndefined();
  });

  it('lets an empty creative direction through and bounds a long one', async () => {
    const { clack, calls } = terminal(['video', 'demo', true, '', 'pnpm', true]);
    await clackInitPrompter(async () => clack)({ ...base, questions: ALL });
    const validate = calls[3].validate!;

    expect(validate('')).toBeUndefined();
    expect(validate('x'.repeat(4001))).toMatch(/4000/);
  });

  it('stops after the mode for evidence: the evidence flow asks its own questions', async () => {
    const { clack, calls } = terminal(['evidence']);
    const answers = await clackInitPrompter(async () => clack)({ ...base, questions: ALL });

    expect(answers).toEqual({ mode: 'evidence' });
    expect(calls).toHaveLength(1);
  });

  it('asks only the folder name for studio, and refuses a non-empty one', async () => {
    const { clack, calls } = terminal(['studio', 'prod']);
    const answers = await clackInitPrompter(async () => clack)({ ...base, questions: ALL });

    expect(answers).toEqual({ mode: 'studio', name: 'prod' });
    expect(calls).toHaveLength(2);
    expect(calls[1].validate!('taken')).toMatch(/not empty/);
    expect(calls[1].validate!('')).toMatch(/folder/i);
  });

  it('asks the folder name alone for --studio without one', async () => {
    const { clack, calls } = terminal(['prod']);
    const answers = await clackInitPrompter(async () => clack)({
      ...base,
      known: { mode: 'studio' },
      questions: ['name'],
    });

    expect(answers).toEqual({ name: 'prod' });
    expect(calls).toHaveLength(1);
  });

  it.each([0, 1, 2, 3, 4, 5])('returns CANCELLED when question %i is cancelled', async (index) => {
    const answers: unknown[] = ['video', 'demo', true, 'x', 'pnpm', true];
    answers[index] = CANCEL;
    const { clack } = terminal(answers);

    expect(await clackInitPrompter(async () => clack)({ ...base, questions: ALL })).toBe(CANCELLED);
  });

  it('never loads the library when there is nothing to ask', async () => {
    const answers = await clackInitPrompter(async () => {
      throw new Error('loaded');
    })({ ...base, questions: [] });

    expect(answers).toEqual({});
  });
});
