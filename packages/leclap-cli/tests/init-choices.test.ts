import { describe, expect, it } from 'vitest';
import {
  completeInit,
  narrowQuestions,
  packageNameProblem,
  resolveInit,
  type InitFlags,
  type InitProbe,
} from '../src/init-choices';

const CWD = '/work';
const none: InitProbe = () => 'none';
const probeOf =
  (kinds: Record<string, ReturnType<InitProbe>>): InitProbe =>
  (absolute) =>
    kinds[absolute] ?? 'none';

const resolve = (flags: InitFlags = {}, interactive = false, probe: InitProbe = none) =>
  resolveInit({ flags, interactive, cwd: CWD, probe });

describe('packageNameProblem', () => {
  it.each(['demo', 'my-leclap-video', 'a.b_c', 'v2', '~tilde'])('accepts %s', (name) => {
    expect(packageNameProblem(name)).toBeUndefined();
  });

  it.each([
    ['', /empty/i],
    ['My Video', /space/i],
    ['Demo', /lowercase/i],
    ['has space', /space/i],
    ['.hidden', /start/i],
    ['_private', /start/i],
    ['node_modules', /reserved/i],
    ['fs', /reserved/i],
    ['bad!name', /characters/i],
    ['x'.repeat(215), /214/],
  ])('refuses %j', (name, message) => {
    expect(packageNameProblem(name)).toMatch(message);
  });
});

describe('resolveInit without a terminal', () => {
  it('keeps today: a video project, MCP on, no install, and says what it defaulted', () => {
    expect(resolve()).toEqual({
      kind: 'ready',
      choices: { mode: 'video', name: 'my-leclap-video', mcp: true, creativeDirection: undefined, install: false },
      notes: [
        'mode: video (use --evidence or --studio)',
        'name: my-leclap-video (pass a folder name)',
        'mcp: on (use --no-mcp)',
        'creative direction: the starter default (use --creative-direction)',
        'install: off (use --install)',
      ],
    });
  });

  it('prints no note for a choice a flag made', () => {
    const result = resolve({ name: 'demo', mcp: false, creativeDirection: ' Quiet. ', install: true });

    expect(result).toEqual({
      kind: 'ready',
      choices: { mode: 'video', name: 'demo', mcp: false, creativeDirection: 'Quiet.', install: true },
      notes: [],
    });
  });

  it('keeps the mode note when only the name is given', () => {
    const result = resolve({ name: 'demo', mcp: true, creativeDirection: 'x', install: false });

    expect(result.kind === 'ready' && result.notes).toEqual([]);
    expect(resolve({ name: 'demo' })).toMatchObject({
      notes: expect.arrayContaining(['mode: video (use --evidence or --studio)']),
    });
  });

  it('routes --evidence to the evidence flow, with no note', () => {
    expect(resolve({ evidence: true })).toEqual({ kind: 'ready', choices: { mode: 'evidence' }, notes: [] });
  });

  it('routes --studio <dir> to the studio flow', () => {
    expect(resolve({ studio: 'prod' })).toEqual({
      kind: 'ready',
      choices: { mode: 'studio', dir: 'prod' },
      notes: [],
    });
  });

  it('uses the positional as the studio folder when --studio has no value', () => {
    expect(resolve({ studio: '', name: 'prod' })).toMatchObject({ choices: { mode: 'studio', dir: 'prod' } });
    expect(resolve({ studio: true, name: 'prod' })).toMatchObject({ choices: { mode: 'studio', dir: 'prod' } });
  });

  it('refuses --studio with no folder at all', () => {
    expect(resolve({ studio: true })).toMatchObject({ kind: 'invalid', message: expect.stringContaining('--studio') });
  });

  it('refuses --evidence together with --studio', () => {
    expect(resolve({ evidence: true, studio: 'prod' })).toMatchObject({ kind: 'invalid' });
  });

  it('refuses an invalid name and a non-empty folder', () => {
    expect(resolve({ name: 'Demo' })).toMatchObject({ kind: 'invalid', message: expect.stringMatching(/lowercase/) });
    expect(resolve({ name: 'demo' }, false, probeOf({ '/work/demo': 'full' }))).toMatchObject({
      kind: 'invalid',
      message: 'demo already exists and is not empty',
    });
    expect(resolve({ name: 'demo' }, false, probeOf({ '/work/demo': 'file' }))).toMatchObject({
      kind: 'invalid',
      message: expect.stringContaining('is a file'),
    });
  });

  it('accepts an existing empty folder', () => {
    expect(resolve({ name: 'demo' }, false, probeOf({ '/work/demo': 'empty' })).kind).toBe('ready');
  });

  it('validates the folder base name, so a path or . works', () => {
    expect(resolve({ name: 'sub/demo' }).kind).toBe('ready');
    expect(resolve({ name: 'sub/My Demo' }).kind).toBe('invalid');
  });

  it('refuses a creative direction that cannot validate', () => {
    expect(resolve({ creativeDirection: '   ' })).toMatchObject({ kind: 'invalid' });
    expect(resolve({ creativeDirection: 'x'.repeat(4001) })).toMatchObject({ kind: 'invalid' });
  });
});

describe('resolveInit on a terminal', () => {
  it('asks every question, in order, when nothing is given', () => {
    expect(resolve({}, true)).toEqual({
      kind: 'ask',
      known: {},
      questions: ['mode', 'name', 'mcp', 'creativeDirection', 'install'],
    });
  });

  it('skips the questions a flag answered', () => {
    const result = resolve({ name: 'demo', mcp: false, install: true }, true);

    expect(result).toMatchObject({ kind: 'ask', questions: ['creativeDirection'] });
  });

  it('does not ask the mode when a video-only flag already says video', () => {
    expect(resolve({ install: false }, true)).toMatchObject({ questions: ['name', 'mcp', 'creativeDirection'] });
  });

  it('asks the mode when only the name is given', () => {
    expect(resolve({ name: 'demo' }, true)).toMatchObject({
      questions: ['mode', 'mcp', 'creativeDirection', 'install'],
    });
  });

  it('goes straight to the evidence flow with --evidence', () => {
    expect(resolve({ evidence: true }, true)).toEqual({ kind: 'ready', choices: { mode: 'evidence' }, notes: [] });
  });

  it('asks only the folder name for --studio without one', () => {
    expect(resolve({ studio: true }, true)).toEqual({ kind: 'ask', known: { mode: 'studio' }, questions: ['name'] });
  });

  it('asks nothing more for --studio <dir>', () => {
    expect(resolve({ studio: 'prod' }, true)).toMatchObject({
      kind: 'ready',
      choices: { mode: 'studio', dir: 'prod' },
    });
  });
});

describe('narrowQuestions', () => {
  const all = ['mode', 'name', 'mcp', 'creativeDirection', 'install'] as const;

  it('keeps every question for a video', () => {
    expect(narrowQuestions([...all].slice(1), 'video', {})).toEqual(['name', 'mcp', 'creativeDirection', 'install']);
  });

  it('stops at the evidence flow, which asks its own questions', () => {
    expect(narrowQuestions([...all].slice(1), 'evidence', {})).toEqual([]);
  });

  it('keeps only the folder name for a studio, and nothing when it is known', () => {
    expect(narrowQuestions([...all].slice(1), 'studio', {})).toEqual(['name']);
    expect(narrowQuestions([...all].slice(1), 'studio', { name: 'prod' })).toEqual([]);
  });
});

describe('completeInit', () => {
  const ctx = { cwd: CWD, probe: none };

  it('builds the video choices from the answers', () => {
    expect(
      completeInit({}, { mode: 'video', name: 'demo', mcp: false, creativeDirection: ' Warm. ', install: true }, ctx)
    ).toEqual({
      kind: 'ready',
      choices: { mode: 'video', name: 'demo', mcp: false, creativeDirection: 'Warm.', install: true },
      notes: [],
    });
  });

  it('treats an empty creative direction answer as skipped', () => {
    expect(completeInit({}, { mode: 'video', name: 'demo', creativeDirection: '  ' }, ctx)).toMatchObject({
      choices: { creativeDirection: undefined },
    });
  });

  it('routes the studio and evidence answers', () => {
    expect(completeInit({}, { mode: 'studio', name: 'prod' }, ctx)).toMatchObject({
      choices: { mode: 'studio', dir: 'prod' },
    });
    expect(completeInit({}, { mode: 'evidence' }, ctx)).toMatchObject({ choices: { mode: 'evidence' } });
  });

  it('refuses a name that became invalid or taken since the question', () => {
    expect(completeInit({}, { mode: 'video', name: 'Bad Name' }, ctx).kind).toBe('invalid');
    expect(
      completeInit({}, { mode: 'video', name: 'demo' }, { cwd: CWD, probe: probeOf({ '/work/demo': 'full' }) }).kind
    ).toBe('invalid');
  });
});
