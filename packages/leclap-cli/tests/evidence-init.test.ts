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
    expect(prompter.mock.calls[0][0].questions).toEqual(['repository', 'skillsDir', 'saveDev', 'example', 'template']);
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

describe('init --evidence with a package.json', () => {
  const manifest = `${JSON.stringify({ name: 'app', scripts: { build: 'x' } }, null, 2)}\n`;
  const read = (file: string) => fs.readFile(path.join(repo, file), 'utf8');

  beforeEach(async () => {
    await fs.writeFile(path.join(repo, 'package.json'), manifest);
  });

  it('keeps the CLI in devDependencies by default, and names the install command of the lockfile', async () => {
    await fs.writeFile(path.join(repo, 'pnpm-lock.yaml'), '');

    expect(await run()).toBe(0);
    expect(JSON.parse(await read('package.json')).devDependencies['@leclap/cli']).toBe(VERSION);
    expect(await read(SKILL)).toContain('npx @leclap/cli render evidence --content');
    expect(out.join('\n')).toMatch(/Added .*@leclap\/cli.* to devDependencies/);
    expect(out.join('\n')).toContain('install it: pnpm install');
  });

  it.each([
    ['yarn.lock', 'yarn'],
    ['bun.lock', 'bun install'],
    ['package-lock.json', 'npm install'],
  ])('names the install command for %s', async (lockfile, command) => {
    await fs.writeFile(path.join(repo, lockfile), '');
    await run();

    expect(out.join('\n')).toContain(`install it: ${command}`);
  });

  it('never installs: only package.json, the skill and the example change', async () => {
    await fs.writeFile(path.join(repo, 'package-lock.json'), '');
    await run();

    expect(await tree(repo)).toEqual(['package-lock.json', 'package.json', ...EXAMPLE, SKILL].sort());
  });

  it('takes --no-save-dev: package.json untouched, pinned commands and unpkg schemas', async () => {
    expect(await run({ saveDev: false })).toBe(0);
    expect(await read('package.json')).toBe(manifest);
    expect(await read(SKILL)).toContain(`npx -y @leclap/cli@${VERSION} render`);
    expect(JSON.parse(await read('leclap.config.json')).$schema).toContain(`unpkg.com/@leclap/cli@${VERSION}`);
    expect(out.join('\n')).not.toContain('install it');
  });

  it('lists an existing entry as skipped and leaves package.json alone', async () => {
    const text = `${JSON.stringify({ name: 'app', dependencies: { '@leclap/cli': '^0.9.0', playwright: '1.50.0' } }, null, 2)}\n`;

    await fs.writeFile(path.join(repo, 'package.json'), text);

    expect(await run()).toBe(0);
    expect(await read('package.json')).toBe(text);
    expect(out.join('\n')).toMatch(/Skipped @leclap\/cli: it is already a dependency/);
    expect(out.join('\n')).not.toContain('install it');
  });

  it('exits 1 on a package.json that is not JSON, writing nothing else', async () => {
    await fs.writeFile(path.join(repo, 'package.json'), '{ nope');

    expect(await run()).toBe(1);
    expect(errors.join('\n')).toMatch(/package\.json is not valid JSON/);
    expect(await tree(repo)).toEqual(['package.json']);
  });

  it('asks the saveDev question on a terminal and honours a no', async () => {
    const prompter = vi.fn<Prompter>(async () => ({ saveDev: false }));

    expect(
      await run({ skillsDir: '.agents/skills', example: false, template: 'evidence' }, { interactive: true, prompter })
    ).toBe(0);
    expect(prompter.mock.calls[0][0].questions).toEqual(['saveDev']);
    expect(await read('package.json')).toBe(manifest);
  });

  it('writes nothing, package.json included, when the user cancels', async () => {
    expect(await run({}, { interactive: true, prompter: async () => CANCELLED })).toBe(130);
    expect(await read('package.json')).toBe(manifest);
    expect(await tree(repo)).toEqual(['package.json']);
  });

  describe('the pnpm build approval', () => {
    const WORKSPACE = 'pnpm-workspace.yaml';

    it('creates pnpm-workspace.yaml denying the ffmpeg-static build on pnpm, and says so', async () => {
      await fs.writeFile(path.join(repo, 'pnpm-lock.yaml'), '');

      expect(await run()).toBe(0);
      expect(await read(WORKSPACE)).toBe('allowBuilds:\n  ffmpeg-static: false\n');
      expect(out.join('\n')).toMatch(/Wrote .*pnpm-workspace\.yaml/);
      expect(out.join('\n')).toContain('ffmpeg-static: false');
    });

    it('edits an existing pnpm-workspace.yaml in place', async () => {
      await fs.writeFile(path.join(repo, 'pnpm-lock.yaml'), '');
      await fs.writeFile(path.join(repo, WORKSPACE), '# mine\nallowBuilds:\n  esbuild: true\n');

      expect(await run()).toBe(0);
      expect(await read(WORKSPACE)).toBe('# mine\nallowBuilds:\n  ffmpeg-static: false\n  esbuild: true\n');
      expect(out.join('\n')).toMatch(/Added .*ffmpeg-static.* to allowBuilds/);
    });

    it('keeps an existing ffmpeg-static entry and lists it as skipped', async () => {
      const text = 'allowBuilds:\n  ffmpeg-static: true\n';

      await fs.writeFile(path.join(repo, 'pnpm-lock.yaml'), '');
      await fs.writeFile(path.join(repo, WORKSPACE), text);

      expect(await run()).toBe(0);
      expect(await read(WORKSPACE)).toBe(text);
      expect(out.join('\n')).toMatch(/Skipped ffmpeg-static: .*allowBuilds/);
    });

    it.each([['yarn.lock'], ['bun.lock'], ['package-lock.json']])(
      'writes no workspace file on %s',
      async (lockfile) => {
        await fs.writeFile(path.join(repo, lockfile), '');
        await run();

        expect(await tree(repo)).not.toContain(WORKSPACE);
      }
    );

    it('writes none with --no-save-dev', async () => {
      await fs.writeFile(path.join(repo, 'pnpm-lock.yaml'), '');
      await run({ saveDev: false });

      expect(await tree(repo)).not.toContain(WORKSPACE);
    });

    it('writes none when the user cancels', async () => {
      await fs.writeFile(path.join(repo, 'pnpm-lock.yaml'), '');

      expect(await run({}, { interactive: true, prompter: async () => CANCELLED })).toBe(130);
      expect(await tree(repo)).not.toContain(WORKSPACE);
    });

    it('exits 1 and writes nothing on an allowBuilds it cannot edit', async () => {
      await fs.writeFile(path.join(repo, 'pnpm-lock.yaml'), '');
      await fs.writeFile(path.join(repo, WORKSPACE), 'allowBuilds: { esbuild: true }\n');

      expect(await run()).toBe(1);
      expect(errors.join('\n')).toMatch(/allowBuilds/);
      expect(await read('package.json')).toBe(manifest);
      expect(await tree(repo)).toEqual(['package.json', 'pnpm-lock.yaml', WORKSPACE]);
    });
  });
});

describe('init --evidence without a package.json', () => {
  it('writes the pinned zero-install skill, adds no file and asks no saveDev question', async () => {
    const prompter = vi.fn<Prompter>(async () => ({}));

    expect(await run({}, { interactive: true, prompter })).toBe(0);
    expect(prompter.mock.calls[0][0].questions).not.toContain('saveDev');
    expect(await tree(repo)).toEqual([...EXAMPLE, SKILL].sort());
    expect(out.join('\n')).not.toContain('install it');
  });

  it('refuses --save-dev', async () => {
    expect(await run({ saveDev: true })).toBe(1);
    expect(errors.join('\n')).toContain('--save-dev needs a package.json');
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
