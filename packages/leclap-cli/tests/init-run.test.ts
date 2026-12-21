import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { folderState, runInit, type InitDeps, type SpawnResult, type Spawner } from '../src/commands/init-run';
import type { InitFlags } from '../src/init-choices';
import { CANCELLED } from '../src/prompts/clack';
import type { InitPrompter } from '../src/prompts/init-prompts';

let cwd: string;
let out: string[];
let errors: string[];
let spawned: { command: string; args: string[]; cwd: string; quiet: boolean }[];
let spinnerEvents: string[];
let asked: Parameters<InitPrompter>[0][];
let routed: string[];

const failIfAsked: InitPrompter = async () => {
  throw new Error('asked a question');
};

function deps(overrides: Partial<InitDeps> = {}, install: SpawnResult = { code: 0, output: '' }): InitDeps {
  const spawner: Spawner = async (command, args, options) => {
    spawned.push({ command, args, ...options });

    return install;
  };

  return {
    cwd,
    interactive: false,
    probe: folderState,
    prompter: failIfAsked,
    spawner,
    spinner: async () => ({
      start: (message) => spinnerEvents.push(`start ${message}`),
      stop: (message) => spinnerEvents.push(`stop ${message}`),
      error: (message) => spinnerEvents.push(`error ${message}`),
    }),
    packageManager: 'npm',
    version: '1.2.3',
    evidence: async ({ banner }) => {
      routed.push(`evidence banner=${banner}`);

      return 0;
    },
    studio: async (dir, { banner }) => {
      routed.push(`studio ${dir} banner=${banner}`);
    },
    ...overrides,
  };
}

const run = (flags: InitFlags = {}, overrides: Partial<InitDeps> = {}, install?: SpawnResult) =>
  runInit(flags, deps(overrides, install));

const exists = (relative: string) =>
  fs.access(path.join(cwd, relative)).then(
    () => true,
    () => false
  );

const prompterOf =
  (answers: Awaited<ReturnType<InitPrompter>>): InitPrompter =>
  async (context) => {
    asked.push(context);

    return answers;
  };

beforeEach(async () => {
  cwd = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'init-run-')));
  out = [];
  errors = [];
  spawned = [];
  spinnerEvents = [];
  asked = [];
  routed = [];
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
  await fs.rm(cwd, { recursive: true, force: true });
});

describe('init without a prompt (a script, CI, an agent, no terminal, --yes)', () => {
  it('keeps today: my-leclap-video with the MCP wiring, nothing installed, nothing asked', async () => {
    expect(await run()).toBe(0);
    expect(await exists('my-leclap-video/template.json')).toBe(true);
    expect(await exists('my-leclap-video/.mcp.json')).toBe(true);
    expect(spawned).toEqual([]);
  });

  it('says what it defaulted, with the flag that changes it', async () => {
    await run();
    const text = out.join('\n');

    expect(text).toContain('mode: video (use --evidence or --studio)');
    expect(text).toContain('name: my-leclap-video (pass a folder name)');
    expect(text).toContain('mcp: on (use --no-mcp)');
    expect(text).toContain('install: off (use --install)');
  });

  it('still lists the install in the next steps', async () => {
    await run({ name: 'demo' });
    const text = out.join('\n');

    expect(text).toContain('cd demo');
    expect(text).toContain('npm install');
    expect(text).toContain('npm run render');
    expect(text).toContain('.mcp.json');
  });

  it('prints no defaulted line when every flag is given', async () => {
    await run({ name: 'demo', mcp: true, creativeDirection: 'Quiet.', packageManager: 'npm', install: false });

    expect(out.join('\n')).not.toContain('defaulted');
  });

  it('defaults the package manager to the one that ran leclap, and takes --package-manager over it', async () => {
    await run({ name: 'demo' }, { packageManager: 'yarn' });

    expect(out.join('\n')).toContain('package manager: yarn, the one that ran leclap (use --package-manager)');
    expect(out.join('\n')).toContain('yarn render');

    out.length = 0;
    await run({ name: 'other', packageManager: 'pnpm' }, { packageManager: 'yarn' });

    expect(out.join('\n')).toContain('pnpm install');
    expect(out.join('\n')).toContain('pnpm render');
  });

  it('refuses a package manager it does not know, and writes nothing', async () => {
    expect(await run({ name: 'demo', packageManager: 'deno' })).toBe(1);
    expect(await fs.readdir(cwd)).toEqual([]);
  });

  it('turns the MCP wiring off with --no-mcp', async () => {
    await run({ name: 'demo', mcp: false });

    expect(await exists('demo/.mcp.json')).toBe(false);
    expect(out.join('\n')).not.toContain('point your agent client');
  });

  it('writes --creative-direction into the template', async () => {
    await run({ name: 'demo', creativeDirection: ' Warm and slow. ' });
    const template = JSON.parse(await fs.readFile(path.join(cwd, 'demo/template.json'), 'utf8'));

    expect(template.meta.creativeDirection).toBe('Warm and slow.');
  });

  it('installs only with --install, with the detected package manager, in the project, with no shell', async () => {
    await run({ name: 'demo', install: true }, { packageManager: 'pnpm' });

    expect(spawned).toEqual([{ command: 'pnpm', args: ['install'], cwd: path.join(cwd, 'demo'), quiet: false }]);
    expect(spinnerEvents).toEqual([]);
    expect(out.join('\n')).toContain('pnpm render');
  });

  it('leaves out the install step from the next steps once installed', async () => {
    await run({ name: 'demo', install: true });
    const steps = out.filter((line) => line.includes('›'));

    expect(steps.some((line) => line.includes('npm install'))).toBe(false);
    expect(steps.some((line) => line.includes('npm run render'))).toBe(true);
  });

  it('does not install with --no-install', async () => {
    await run({ name: 'demo', install: false });

    expect(spawned).toEqual([]);
  });

  it('refuses an invalid name before writing anything', async () => {
    expect(await run({ name: 'My Video' })).toBe(1);
    expect(errors.join('\n')).toMatch(/space/);
    expect(await fs.readdir(cwd)).toEqual([]);
  });

  it('refuses a non-empty folder and leaves it untouched', async () => {
    await fs.mkdir(path.join(cwd, 'demo'));
    await fs.writeFile(path.join(cwd, 'demo/keep.txt'), 'keep');

    expect(await run({ name: 'demo' })).toBe(1);
    expect(errors.join('\n')).toContain('demo already exists and is not empty');
    expect(await fs.readdir(path.join(cwd, 'demo'))).toEqual(['keep.txt']);
  });

  it('accepts an existing empty folder', async () => {
    await fs.mkdir(path.join(cwd, 'demo'));

    expect(await run({ name: 'demo' })).toBe(0);
    expect(await exists('demo/template.json')).toBe(true);
  });

  it('reports a file in the way', async () => {
    await fs.writeFile(path.join(cwd, 'demo'), 'x');

    expect(await run({ name: 'demo' })).toBe(1);
    expect(errors.join('\n')).toContain('is a file');
  });

  it('routes --evidence to the evidence flow, which prints the wordmark itself (nothing was asked before it)', async () => {
    expect(await run({ evidence: true })).toBe(0);
    expect(routed).toEqual(['evidence banner=true']);
    expect(await fs.readdir(cwd)).toEqual([]);
  });

  it('routes --studio <dir> to the studio flow', async () => {
    expect(await run({ studio: 'prod' })).toBe(0);
    expect(routed).toEqual(['studio prod banner=true']);
  });

  it('returns the exit code of the evidence flow', async () => {
    expect(await run({ evidence: true }, { evidence: async () => 1 })).toBe(1);
  });
});

describe('init on a terminal', () => {
  const terminal = { interactive: true };

  it('asks the questions, writes after the last answer, installs under a spinner and skips the install step', async () => {
    const prompter = prompterOf({
      mode: 'video',
      name: 'demo',
      mcp: true,
      creativeDirection: '',
      packageManager: 'yarn',
      install: true,
    });

    expect(await run({}, { ...terminal, prompter, packageManager: 'npm' })).toBe(0);
    expect(asked[0].questions).toEqual(['mode', 'name', 'mcp', 'creativeDirection', 'packageManager', 'install']);
    expect(asked[0].packageManager).toBe('npm');
    expect(await exists('demo/template.json')).toBe(true);
    expect(spawned).toEqual([{ command: 'yarn', args: [], cwd: path.join(cwd, 'demo'), quiet: true }]);
    expect(spinnerEvents).toEqual(['start Installing with yarn', 'stop Installed the dependencies']);

    const text = out.join('\n');

    expect(text).toContain('template.json');
    expect(text).not.toContain('defaulted');
    expect(out.filter((line) => line.includes('›')).some((line) => line.trim() === '› yarn')).toBe(false);
  });

  it('keeps the install step when the user declines it', async () => {
    const prompter = prompterOf({
      mode: 'video',
      name: 'demo',
      mcp: false,
      creativeDirection: 'Calm.',
      install: false,
    });
    await run({}, { ...terminal, prompter });

    expect(spawned).toEqual([]);
    expect(await exists('demo/.mcp.json')).toBe(false);
    expect(out.join('\n')).toContain('npm install');
    expect(JSON.parse(await fs.readFile(path.join(cwd, 'demo/template.json'), 'utf8')).meta.creativeDirection).toBe(
      'Calm.'
    );
  });

  it('asks only what the flags left', async () => {
    await run(
      { name: 'demo', mcp: true, install: false },
      { ...terminal, prompter: prompterOf({ creativeDirection: '' }) }
    );

    expect(asked[0].questions).toEqual(['creativeDirection', 'packageManager']);
  });

  it('writes nothing and exits 130 when the user cancels', async () => {
    expect(await run({}, { ...terminal, prompter: prompterOf(CANCELLED) })).toBe(130);
    expect(await fs.readdir(cwd)).toEqual([]);
    expect(spawned).toEqual([]);
    expect(out.join('\n')).toContain('Cancelled');
  });

  it('routes the menu to the evidence flow, after the wordmark, which is already printed', async () => {
    expect(await run({}, { ...terminal, prompter: prompterOf({ mode: 'evidence' }) })).toBe(0);
    expect(routed).toEqual(['evidence banner=false']);
    expect(await fs.readdir(cwd)).toEqual([]);
  });

  it('routes the menu to the studio flow with the folder it asked', async () => {
    expect(await run({}, { ...terminal, prompter: prompterOf({ mode: 'studio', name: 'prod' }) })).toBe(0);
    expect(routed).toEqual(['studio prod banner=false']);
  });

  it('asks only the folder name for --studio without one', async () => {
    await run({ studio: true }, { ...terminal, prompter: prompterOf({ name: 'prod' }) });

    expect(asked[0].questions).toEqual(['name']);
    expect(routed).toEqual(['studio prod banner=false']);
  });

  it('goes straight to the evidence flow with --evidence, without a menu', async () => {
    await run({ evidence: true }, terminal);

    expect(asked).toEqual([]);
    expect(routed).toEqual(['evidence banner=true']);
  });
});

describe('a failed install', () => {
  it('keeps the project, prints the command to rerun and exits 1 (terminal)', async () => {
    const prompter = prompterOf({ mode: 'video', name: 'demo', mcp: true, creativeDirection: '', install: true });
    const code = await run(
      {},
      { interactive: true, prompter, packageManager: 'pnpm' },
      { code: 1, output: 'boom\nERR_PNPM' }
    );

    expect(code).toBe(1);
    expect(await exists('demo/template.json')).toBe(true);
    expect(spinnerEvents).toEqual(['start Installing with pnpm', 'error The install failed']);
    expect(errors.join('\n')).toContain('ERR_PNPM');
    expect(errors.join('\n')).toContain('cd demo && pnpm install');
  });

  it('does the same with --install and no terminal', async () => {
    const code = await run({ name: 'demo', install: true }, {}, { code: 1, output: '' });

    expect(code).toBe(1);
    expect(await exists('demo/package.json')).toBe(true);
    expect(errors.join('\n')).toContain('cd demo && npm install');
    expect(out.join('\n')).not.toContain('Next steps');
  });

  it('treats a program that cannot start as a failed install', async () => {
    const code = await run({ name: 'demo', install: true }, {}, { code: null, output: 'spawn npm ENOENT' });

    expect(code).toBe(1);
    expect(errors.join('\n')).toContain('spawn npm ENOENT');
  });
});

describe('folderState', () => {
  it('tells nothing, a file, an empty folder and a full folder apart', async () => {
    await fs.mkdir(path.join(cwd, 'empty'));
    await fs.mkdir(path.join(cwd, 'full'));
    await fs.writeFile(path.join(cwd, 'full/a'), '');
    await fs.writeFile(path.join(cwd, 'file'), '');

    expect(
      ['missing', 'file', 'empty', 'full', 'file/inside'].map((name) => folderState(path.join(cwd, name)))
    ).toEqual(['none', 'file', 'empty', 'full', 'none']);
  });
});
