import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gitRootOf, runEvidenceInit, type EvidenceInitDeps } from '../src/commands/evidence-init';
import type { Prompter } from '../src/evidence-prompts';
import { CANCELLED } from '../src/prompts/clack';

const SKILL = '.agents/skills/leclap-evidence/SKILL.md';
const VERSION = '1.2.3';
let repo: string;
let sub: string;
let out: string[];
let errors: string[];

async function tree(dir: string, prefix = ''): Promise<string[]> {
  const entries = await fs.readdir(path.join(dir, prefix), { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const relative = path.join(prefix, entry.name);

      return entry.isDirectory() ? tree(dir, relative) : [relative];
    })
  );

  return nested.flat().sort();
}

function deps(overrides: Partial<EvidenceInitDeps> = {}): EvidenceInitDeps {
  return {
    cwd: repo,
    interactive: false,
    gitRoot: async () => repo,
    prompter: async () => {
      throw new Error('asked a question');
    },
    ...overrides,
  };
}

const run = (flags: Parameters<typeof runEvidenceInit>[0]['flags'] = {}, overrides: Partial<EvidenceInitDeps> = {}) =>
  runEvidenceInit({ flags, version: VERSION }, deps(overrides));

beforeEach(async () => {
  repo = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-init-')));
  sub = path.join(repo, 'apps/web');
  await fs.mkdir(sub, { recursive: true });
  out = [];
  errors = [];
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  vi.spyOn(console, 'log').mockImplementation((text: string) => {
    out.push(text);
  });
  vi.spyOn(console, 'error').mockImplementation((text: string) => {
    errors.push(text);
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(repo, { recursive: true, force: true });
});

const EXAMPLE = ['evidence/content.example.json', 'evidence/flow.mjs', 'leclap.config.json'];

describe('init --evidence without a terminal', () => {
  it('writes the skill and the example into the current folder by default', async () => {
    expect(await run()).toBe(0);
    expect(await tree(repo)).toEqual([...EXAMPLE, SKILL].sort());
    expect(await fs.readFile(path.join(repo, SKILL), 'utf8')).toContain(
      `@leclap/cli@${VERSION} render evidence --content`
    );
  });

  it('stays in the subfolder it runs from, without asking', async () => {
    expect(await run({}, { cwd: sub })).toBe(0);
    expect(await tree(sub)).toEqual([...EXAMPLE, SKILL].sort());
  });

  it('installs into [dir]', async () => {
    expect(await run({ dir: 'apps/web' })).toBe(0);
    expect(await fs.readFile(path.join(sub, SKILL), 'utf8')).toContain('leclap-evidence');
  });

  it('refuses a [dir] that does not exist', async () => {
    expect(await run({ dir: 'nope' })).toBe(1);
    expect(errors.join('\n')).toMatch(/nope.*not an existing directory/);
    expect(await tree(repo)).toEqual([]);
  });

  it('takes --skills-dir', async () => {
    expect(await run({ skillsDir: '.claude/skills' })).toBe(0);
    expect(await tree(repo)).toEqual([...EXAMPLE, '.claude/skills/leclap-evidence/SKILL.md'].sort());
  });

  it('takes --no-example', async () => {
    expect(await run({ example: false })).toBe(0);
    expect(await tree(repo)).toEqual([SKILL]);
    expect(await fs.readFile(path.join(repo, SKILL), 'utf8')).not.toContain('content.example.json');
  });

  it('takes --example', async () => {
    expect(await run({ example: true })).toBe(0);
    expect(await tree(repo)).toContain('leclap.config.json');
  });

  it('takes --template and names it in the skill', async () => {
    expect(await run({ template: 'evidence-house' })).toBe(0);
    expect(await fs.readFile(path.join(repo, SKILL), 'utf8')).toContain('render evidence-house --content');
  });

  it('exits 1 on an unknown template, writing nothing', async () => {
    expect(await run({ template: 'neon' })).toBe(1);
    expect(errors.join('\n')).toContain('--template neon');
    expect(await tree(repo)).toEqual([]);
  });

  it('exits 1 on a skills folder outside the repository, writing nothing', async () => {
    expect(await run({ skillsDir: '../elsewhere' })).toBe(1);
    expect(errors.join('\n')).toContain('--skills-dir');
    expect(await tree(repo)).toEqual([]);
  });

  it('exits 1 on a skills folder that is a file', async () => {
    await fs.writeFile(path.join(repo, 'skills'), 'a file');

    expect(await run({ skillsDir: 'skills' })).toBe(1);
    expect(errors.join('\n')).toMatch(/is a file/);
    expect(await tree(repo)).toEqual(['skills']);
  });

  it('keeps an existing example file and lists it as skipped', async () => {
    await fs.writeFile(path.join(repo, 'leclap.config.json'), '{"mine":true}');

    expect(await run()).toBe(0);
    expect(await fs.readFile(path.join(repo, 'leclap.config.json'), 'utf8')).toBe('{"mine":true}');
    expect(out.join('\n')).toMatch(/Skipped leclap\.config\.json/);
  });

  it('never asks, even from a subfolder of a git repository', async () => {
    const prompter = vi.fn<Prompter>();

    expect(await run({}, { cwd: sub, prompter })).toBe(0);
    expect(prompter).not.toHaveBeenCalled();
  });
});

describe('init --evidence on a terminal', () => {
  it('asks the questions no flag answered, and installs at the git root from a subfolder', async () => {
    const prompter = vi.fn<Prompter>(async () => ({
      repository: 'git-root',
      skillsDir: '.claude/skills',
      example: false,
      template: 'evidence-dark',
    }));

    expect(await run({}, { cwd: sub, interactive: true, prompter })).toBe(0);
    expect(prompter.mock.calls[0][0].questions).toEqual(['repository', 'skillsDir', 'example', 'template']);
    expect(prompter.mock.calls[0][0].gitRoot).toBe(repo);
    expect(await tree(repo)).toEqual(['.claude/skills/leclap-evidence/SKILL.md']);
    expect(await fs.readFile(path.join(repo, '.claude/skills/leclap-evidence/SKILL.md'), 'utf8')).toContain(
      'render evidence-dark --content'
    );
    expect(await tree(sub)).toEqual([]);
  });

  it('installs into the current folder when asked to', async () => {
    const prompter: Prompter = async () => ({
      repository: 'cwd',
      skillsDir: '.agents/skills',
      example: true,
      template: 'evidence',
    });

    expect(await run({}, { cwd: sub, interactive: true, prompter })).toBe(0);
    expect(await tree(sub)).toEqual([...EXAMPLE, SKILL].sort());
  });

  it('never asks what a flag answered', async () => {
    const prompter = vi.fn<Prompter>(async () => ({ skillsDir: '.agents/skills' }));

    await run({ example: true, template: 'evidence' }, { interactive: true, prompter });

    expect(prompter.mock.calls[0][0].questions).toEqual(['skillsDir']);
  });

  it('asks nothing when every question has a flag', async () => {
    const prompter = vi.fn<Prompter>();

    expect(
      await run({ skillsDir: '.agents/skills', example: false, template: 'evidence' }, { interactive: true, prompter })
    ).toBe(0);
    expect(prompter).not.toHaveBeenCalled();
  });

  it('writes nothing and exits 130 when the user cancels', async () => {
    expect(await run({}, { cwd: sub, interactive: true, prompter: async () => CANCELLED })).toBe(130);
    expect(out.join('\n')).toContain('Cancelled');
    expect(await tree(repo)).toEqual([]);
  });
});

describe('gitRootOf', () => {
  it('finds the root from a subfolder, and nothing outside a repository', async () => {
    execFileSync('git', ['init', '-q'], { cwd: repo });

    expect(await gitRootOf(sub)).toBe(repo);

    const bare = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-init-bare-')));

    try {
      expect(await gitRootOf(bare)).toBeUndefined();
    } finally {
      await fs.rm(bare, { recursive: true, force: true });
    }
  });
});
