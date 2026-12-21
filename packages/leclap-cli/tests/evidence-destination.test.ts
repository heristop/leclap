import { describe, expect, it } from 'vitest';
import {
  completeChoices,
  isInteractive,
  resolveEvidenceDestination,
  skillsDirProblem,
  type FolderKind,
} from '../src/evidence-destination';

const ROOT = '/repo';
const SUB = '/repo/apps/web';
const none = (): FolderKind => 'none';

describe('isInteractive', () => {
  const tty = { stdin: { isTTY: true }, stdout: { isTTY: true }, env: {}, yes: false };

  it('asks with both streams on a terminal, outside CI, without --yes', () => {
    expect(isInteractive(tty)).toBe(true);
  });

  it.each([
    ['stdin is piped', { stdin: { isTTY: false } }],
    ['stdout is piped', { stdout: { isTTY: false } }],
    ['stdin has no tty flag', { stdin: {} }],
    ['--yes is set', { yes: true }],
    ['CI is set', { env: { CI: 'true' } }],
    ['CI is 1', { env: { CI: '1' } }],
  ])('never asks when %s', (_name, override) => {
    expect(isInteractive({ ...tty, ...override })).toBe(false);
  });

  it('treats CI=false and an empty CI as not CI', () => {
    expect(isInteractive({ ...tty, env: { CI: 'false' } })).toBe(true);
    expect(isInteractive({ ...tty, env: { CI: '' } })).toBe(true);
  });
});

describe('skillsDirProblem', () => {
  it('accepts a relative folder inside the repository', () => {
    expect(skillsDirProblem('tools/skills', ROOT, none)).toBeUndefined();
    expect(skillsDirProblem('./tools/../skills', ROOT, none)).toBeUndefined();
  });

  it('refuses an empty value, an absolute path and a path that leaves the repository', () => {
    expect(skillsDirProblem('  ', ROOT, none)).toMatch(/empty/i);
    expect(skillsDirProblem('/etc/skills', ROOT, none)).toMatch(/relative/i);
    expect(skillsDirProblem('../skills', ROOT, none)).toMatch(/inside the repository/i);
    expect(skillsDirProblem('a/../../skills', ROOT, none)).toMatch(/inside the repository/i);
    expect(skillsDirProblem('.', ROOT, none)).toMatch(/inside the repository/i);
  });

  it('refuses a path that is a file', () => {
    expect(skillsDirProblem('skills', ROOT, () => 'file')).toMatch(/is a file/i);
  });

  it('asks the probe about the absolute folder', () => {
    const asked: string[] = [];

    skillsDirProblem('tools/skills', ROOT, (abs) => {
      asked.push(abs);

      return 'none';
    });
    expect(asked).toEqual(['/repo/tools/skills']);
  });
});

describe('resolveEvidenceDestination', () => {
  const base = { flags: {}, cwd: ROOT, gitRoot: ROOT, probe: none };

  it('uses the defaults without asking when not interactive', () => {
    expect(resolveEvidenceDestination({ ...base, interactive: false })).toEqual({
      kind: 'ready',
      choices: { root: ROOT, skillsDir: '.agents/skills', example: true, template: 'evidence' },
    });
  });

  it('stays in the current folder when not interactive, even from a subfolder', () => {
    const result = resolveEvidenceDestination({ ...base, interactive: false, cwd: SUB });

    expect(result).toMatchObject({ kind: 'ready', choices: { root: SUB } });
  });

  it('uses [dir] as the root', () => {
    const result = resolveEvidenceDestination({ ...base, interactive: false, flags: { dir: 'other' } });

    expect(result).toMatchObject({ kind: 'ready', choices: { root: '/repo/other' } });
  });

  it('takes every flag and asks nothing', () => {
    const result = resolveEvidenceDestination({
      ...base,
      interactive: true,
      flags: { skillsDir: '.claude/skills', example: false, template: 'evidence-dark' },
    });

    expect(result).toEqual({
      kind: 'ready',
      choices: { root: ROOT, skillsDir: '.claude/skills', example: false, template: 'evidence-dark' },
    });
  });

  it('asks the three questions, in order, from the repository root', () => {
    const result = resolveEvidenceDestination({ ...base, interactive: true });

    expect(result).toEqual({ kind: 'ask', known: { root: ROOT }, questions: ['skillsDir', 'example', 'template'] });
  });

  it('asks the repository first from a subfolder', () => {
    const result = resolveEvidenceDestination({ ...base, interactive: true, cwd: SUB });

    expect(result).toEqual({ kind: 'ask', known: {}, questions: ['repository', 'skillsDir', 'example', 'template'] });
  });

  it('never asks the repository when [dir] is given or there is no git repository', () => {
    const withDir = resolveEvidenceDestination({ ...base, interactive: true, cwd: SUB, flags: { dir: '.' } });
    const noGit = resolveEvidenceDestination({ ...base, interactive: true, cwd: SUB, gitRoot: undefined });

    expect(withDir).toMatchObject({ kind: 'ask', known: { root: SUB } });
    expect(noGit).toMatchObject({ kind: 'ask', known: { root: SUB } });
  });

  it('never asks a question a flag answered', () => {
    const result = resolveEvidenceDestination({
      ...base,
      interactive: true,
      cwd: SUB,
      flags: { example: true, template: 'evidence-house' },
    });

    expect(result).toMatchObject({ kind: 'ask', questions: ['repository', 'skillsDir'] });
    expect(result).toMatchObject({ known: { example: true, template: 'evidence-house' } });
  });

  it('refuses an unknown template, naming the choices', () => {
    const result = resolveEvidenceDestination({ ...base, interactive: false, flags: { template: 'neon' } });

    expect(result).toMatchObject({ kind: 'invalid' });
    expect(result.kind === 'invalid' && result.message).toMatch(
      /--template.*neon.*evidence, evidence-dark, evidence-house/
    );
  });

  it('refuses a skills folder outside the repository or that is a file', () => {
    const outside = resolveEvidenceDestination({ ...base, interactive: false, flags: { skillsDir: '../x' } });
    const file = resolveEvidenceDestination({
      ...base,
      interactive: false,
      flags: { skillsDir: 'x' },
      probe: () => 'file',
    });

    expect(outside).toMatchObject({ kind: 'invalid' });
    expect(file).toMatchObject({ kind: 'invalid' });
    expect(outside.kind === 'invalid' && outside.message).toContain('--skills-dir');
  });
});

describe('completeChoices', () => {
  it('turns the answers into the final choices, the git root on request', () => {
    const result = completeChoices(
      {},
      { repository: 'git-root', skillsDir: '.claude/skills', example: false, template: 'evidence-dark' },
      { cwd: SUB, gitRoot: ROOT, probe: none }
    );

    expect(result).toEqual({
      kind: 'ready',
      choices: { root: ROOT, skillsDir: '.claude/skills', example: false, template: 'evidence-dark' },
    });
  });

  it('keeps the current folder when asked to', () => {
    const result = completeChoices(
      {},
      { repository: 'cwd', skillsDir: '.agents/skills', example: true, template: 'evidence' },
      { cwd: SUB, gitRoot: ROOT, probe: none }
    );

    expect(result).toMatchObject({ kind: 'ready', choices: { root: SUB } });
  });

  it('checks a skills folder given as a flag against the root that was chosen', () => {
    const result = completeChoices(
      { skillsDir: 'skills' },
      { repository: 'git-root', example: true, template: 'evidence' },
      { cwd: SUB, gitRoot: ROOT, probe: (abs) => (abs === '/repo/skills' ? 'file' : 'none') }
    );

    expect(result).toMatchObject({ kind: 'invalid' });
  });
});
