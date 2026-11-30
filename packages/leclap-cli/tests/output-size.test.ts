import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type * as Engine from 'ffmpeg-video-composer';
import { ATTACHMENT_LIMIT_BYTES, maxSizeFailure, outputSizeAdvisory, parseMaxSize } from '../src/output-size';
import { declaresViewports } from '../src/evidence-template';

const compiled = vi.hoisted(() => ({ file: '' }));

// These tests replace the compile, so there is no FFmpeg whose capabilities the render gate should probe.
vi.stubEnv('FVC_CAPABILITY_PROBE', '0');

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  compile: async () => compiled.file,
}));

const minimal = {
  ticket: 'SHOP-482',
  summary: 'Add to cart is now a button that opens the cart',
  viewports: [
    {
      name: 'desktop',
      sides: [
        { capture: 'raw/before.webm', pane: { title: 'A link nobody sees' } },
        { capture: 'raw/after.webm', pane: { title: 'One obvious button' } },
      ],
    },
  ],
};

describe('output size', () => {
  it('advises past the attachment limit, naming the size, the limit and the keys to lower', () => {
    const warning = outputSizeAdvisory({ bytes: 13_002_342, output: 'out/evidence.mp4', evidence: true });

    expect(warning).toMatchObject({ code: 'output_over_attachment_limit', path: 'output' });
    expect(warning?.message).toBe(
      'out/evidence.mp4 is 12.4 MB, over the 10 MB attachment limit of a pull request on a free plan'
    );
    expect(warning?.hint).toBe('Lower viewports[].clipSeconds, fps or the number of viewports.');
  });

  it('says nothing at the limit, under it, or after a render that is not evidence', () => {
    expect(outputSizeAdvisory({ bytes: ATTACHMENT_LIMIT_BYTES, output: 'a.mp4', evidence: true })).toBeNull();
    expect(outputSizeAdvisory({ bytes: 50_000_000, output: 'a.mp4', evidence: false })).toBeNull();
  });

  it('tells an evidence template by its viewports field', () => {
    expect(declaresViewports({ global: { fields: { viewports: {} } } })).toBe(true);
    expect(declaresViewports({ global: { fields: { title: {} } } })).toBe(false);
    expect(declaresViewports(null)).toBe(false);
  });

  it('parses --max-size in megabytes and refuses a value that is not one', () => {
    expect(parseMaxSize('8')).toBe(8 * 1024 * 1024);
    expect(parseMaxSize(undefined)).toBeUndefined();
    expect(() => parseMaxSize('0')).toThrow('--max-size takes a size in MB above 0');
    expect(() => parseMaxSize('big')).toThrow('--max-size takes a size in MB above 0, got "big"');
  });

  it('accepts only a plain decimal number with an optional MB unit', () => {
    expect(parseMaxSize('1.5')).toBe(1.5 * 1024 * 1024);
    expect(parseMaxSize('8MB')).toBe(8 * 1024 * 1024);
    expect(parseMaxSize(' 8 mb ')).toBe(8 * 1024 * 1024);

    for (const bad of ['0x10', '1e1', 'Infinity', '-3', '.', '1_0', '8GB']) {
      expect(() => parseMaxSize(bad)).toThrow(`got "${bad}"`);
    }
  });

  it('names the output, its size and the limit when it is over --max-size', () => {
    expect(maxSizeFailure(13_002_342, 'out/evidence.mp4', 8 * 1024 * 1024)).toBe(
      '--max-size: out/evidence.mp4 is 12.4 MB, over 8 MB'
    );
    expect(maxSizeFailure(1_000, 'out/evidence.mp4', 8 * 1024 * 1024)).toBeNull();
  });
});

describe('render output size', () => {
  let tmp: string;
  let stdout: string[];
  let stderr: string[];
  let previousCwd: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'output-size-'));
    await fs.mkdir(path.join(tmp, 'raw'));
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    await Promise.all(['before', 'after'].map((side) => fs.writeFile(path.join(tmp, 'raw', `${side}.webm`), webm)));
    compiled.file = path.join(tmp, 'compiled.mp4');
    await fs.writeFile(compiled.file, 'video');
    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify(minimal));
    previousCwd = process.cwd();
    process.chdir(tmp);
    stdout = [];
    stderr = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      stdout.push(String(chunk));

      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr.push(String(chunk));

      return true;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    await fs.rm(tmp, { recursive: true, force: true });
  });

  async function renderJson(extra: Record<string, unknown> = {}) {
    const { render } = await import('../src/commands/render');
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const output = path.join(tmp, 'out.mp4');
    let code = 0;
    await render
      .run?.({
        args: { template: 'evidence', json: true, content: 'content.json', output, ...extra },
        rawArgs: [],
      } as never)
      .catch(() => {
        code = Number(exit.mock.calls.at(-1)?.[0] ?? 0);
      });

    return { code, stdout: stdout.join(''), stderr: stderr.join(''), output };
  }

  it('fails a render over --max-size and keeps the video', async () => {
    await fs.truncate(compiled.file, 20_000);
    const { code, stdout: out, output } = await renderJson({ 'max-size': '0.01' });

    expect(code).toBe(1);
    expect(JSON.parse(out)).toMatchObject({
      ok: false,
      error: expect.stringContaining('over 0.01 MB'),
      bytes: expect.any(Number),
    });
    await expect(fs.stat(output)).resolves.toBeTruthy();
  });

  it('advises on stderr and in the --json warnings when an evidence video is over the limit', async () => {
    await fs.truncate(compiled.file, ATTACHMENT_LIMIT_BYTES + 1024 * 1024);
    const result = await renderJson();
    const json = JSON.parse(result.stdout);

    expect(result.code).toBe(0);
    expect(json.warnings.map((w: { code: string }) => w.code)).toContain('output_over_attachment_limit');
    expect(result.stderr).toContain('attachment limit');
  });

  it('refuses a --max-size that is not a size before rendering', async () => {
    const result = await renderJson({ 'max-size': 'big' });

    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      error: '--max-size takes a size in MB above 0, got "big"',
    });
  });

  it('checks every format of --formats against --max-size', async () => {
    await fs.truncate(compiled.file, 20_000);
    const result = await renderJson({ 'max-size': '0.01', formats: 'landscape,portrait' });

    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/out-landscape\.mp4 is .* MB, over 0\.01 MB/),
      bytes: expect.any(Number),
    });
    await expect(fs.stat(path.join(tmp, 'out-landscape.mp4'))).resolves.toBeTruthy();
  });

  it('lets every format through --formats under --max-size', async () => {
    const result = await renderJson({ 'max-size': '1', formats: 'landscape,portrait' });

    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout).outputs).toHaveLength(2);
  });
});
