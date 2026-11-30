import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type * as Engine from 'ffmpeg-video-composer';
import type * as ProjectTemplate from '../src/project-template';
import type * as TemplateRef from '../src/template-ref';

// resolve and every compile of render (one format, each of --formats, each watch pass) read the template
// through the one shared path (project-template.ts), and render reads the template file once per pass.
const spies = vi.hoisted(() => ({ load: vi.fn(), resolveRef: vi.fn(), compile: vi.fn() }));

vi.mock('../src/project-template', async (importOriginal) => {
  const actual = await importOriginal<typeof ProjectTemplate>();

  spies.load.mockImplementation(actual.loadProjectTemplate);

  return { ...actual, loadProjectTemplate: spies.load };
});

vi.mock('../src/template-ref', async (importOriginal) => {
  const actual = await importOriginal<typeof TemplateRef>();

  spies.resolveRef.mockImplementation(actual.resolveTemplateRef);

  return { ...actual, resolveTemplateRef: spies.resolveRef };
});

// These tests replace the compile, so there is no FFmpeg whose capabilities the render gate should probe.
vi.stubEnv('FVC_CAPABILITY_PROBE', '0');

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  compile: spies.compile,
}));

const { resolve } = await import('../src/commands/resolve');
const { render } = await import('../src/commands/render');

const BRAND = { primary: '#123456' };

class Exit extends Error {}

describe('the shared project path', () => {
  let tmp: string;
  let previousCwd: string;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'project-path-')));
    await fs.writeFile(path.join(tmp, 'brand.theme.json'), JSON.stringify({ theme: BRAND }));
    await fs.writeFile(path.join(tmp, 'leclap.config.json'), JSON.stringify({ brand: { theme: 'brand.theme.json' } }));
    await fs.writeFile(
      path.join(tmp, 'story.json'),
      JSON.stringify({
        global: { orientation: 'landscape', musicEnabled: false },
        sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
      })
    );
    previousCwd = process.cwd();
    process.chdir(tmp);
    spies.load.mockClear();
    spies.resolveRef.mockClear();
    spies.compile.mockReset().mockResolvedValue(null);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Exit();
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    process.exitCode = undefined;
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('resolve reads the template and the project through it', async () => {
    await resolve.run?.({ args: { template: 'story.json' }, rawArgs: [] } as never);

    expect(spies.load).toHaveBeenCalledTimes(1);
    expect(spies.load.mock.calls[0][0]).toBe('story.json');
  });

  it('render --formats reads the template once and compiles each format from it, the brand theme merged', async () => {
    const args = { template: 'story.json', formats: 'landscape,portrait', json: true, output: 'film.mp4' };

    await expect(render.run?.({ args, rawArgs: [] } as never)).rejects.toBeInstanceOf(Exit);

    expect(spies.resolveRef).toHaveBeenCalledTimes(1);
    expect(spies.compile).toHaveBeenCalledTimes(1);
    expect(spies.compile.mock.calls[0][1].global.theme).toMatchObject(BRAND);
  });

  it('render reads the template once for a single render', async () => {
    const args = { template: 'story.json', json: true, output: 'film.mp4' };

    await expect(render.run?.({ args, rawArgs: [] } as never)).rejects.toBeInstanceOf(Exit);

    expect(spies.resolveRef).toHaveBeenCalledTimes(1);
    expect(spies.compile).toHaveBeenCalledTimes(1);
    expect(spies.compile.mock.calls[0][1].global.theme).toMatchObject(BRAND);
  });
});
