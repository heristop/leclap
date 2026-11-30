import 'reflect-metadata';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type * as Engine from 'ffmpeg-video-composer';
import { selectedFfmpeg } from 'ffmpeg-video-composer';
import { previewFlagFromArgs } from '../src/render-args';
import { parsePreviewFlag, previewPathFor } from '../src/preview';

const compiled = vi.hoisted(() => ({ file: '' }));
const previews = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>> }));

vi.mock('ffmpeg-video-composer', async (importOriginal) => {
  const engine = await importOriginal<typeof Engine>();

  return {
    ...engine,
    compile: async () => compiled.file,
    // The window the CLI computed, recorded; the encode itself is the real one.
    renderPreview: (video: string, out: string, options: Record<string, unknown>, ffmpeg: string) => {
      previews.calls.push(options);

      return engine.renderPreview(video, out, options as never, ffmpeg);
    },
  };
});

vi.mock('../src/watch.js', () => ({ watchPaths: () => () => {} }));

describe('parsePreviewFlag', () => {
  it('parses --preview and refuses a format value', () => {
    expect(parsePreviewFlag(true)).toEqual({ enabled: true });
    expect(parsePreviewFlag(undefined)).toEqual({ enabled: false });
    expect(parsePreviewFlag(false)).toEqual({ enabled: false });
    expect(() => parsePreviewFlag('gif')).toThrow('--preview takes no value: the preview is always an animated WebP');
  });

  it('sees a value glued to the flag in argv', () => {
    expect(previewFlagFromArgs(['render', 't.json', '--preview=gif'], true)).toBe('gif');
    expect(previewFlagFromArgs(['render', 't.json', '--preview'], true)).toBe(true);
    expect(previewFlagFromArgs(['render', 't.json'], false)).toBeUndefined();
  });
});

describe('previewPathFor', () => {
  it('names the file beside the video', () => {
    expect(previewPathFor('out/evidence.mp4')).toBe(path.join('out', 'evidence.preview.webp'));
  });
});

const content = {
  ticket: 'SHOP-482',
  viewports: [
    {
      name: 'desktop',
      clipSeconds: 2,
      freeze: { at: 1 },
      sides: [
        { capture: 'raw/before.webm', pane: { title: 'A link nobody sees' } },
        { capture: 'raw/after.webm', pane: { title: 'One obvious button' } },
      ],
    },
  ],
};

const hasWebp = execFileSync(selectedFfmpeg(), ['-hide_banner', '-encoders']).toString().includes('libwebp');
const withWebp = hasWebp ? describe : describe.skip;

withWebp('render --preview', () => {
  let tmp: string;
  let stdout: string[];
  let previousCwd: string;
  let baseDir: string;
  let baseVideo: string;

  // The 30 s source is encoded once: encoding it in every beforeEach outran the 10 s hook timeout on a loaded CI
  // runner, and the timed-out hook then changed into a folder the afterEach had already removed.
  beforeAll(async () => {
    baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'preview-base-'));
    baseVideo = path.join(baseDir, 'compiled.mp4');
    encode('testsrc2=size=640x360:rate=10:duration=30', baseVideo);
  }, 120000);

  afterAll(async () => {
    await fs.rm(baseDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'preview-'));
    await fs.mkdir(path.join(tmp, 'raw'));
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    await Promise.all(['before', 'after'].map((side) => fs.writeFile(path.join(tmp, 'raw', `${side}.webm`), webm)));
    compiled.file = path.join(tmp, 'compiled.mp4');
    previews.calls = [];
    await fs.copyFile(baseVideo, compiled.file);
    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify(content));
    previousCwd = process.cwd();
    process.chdir(tmp);
    stdout = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      stdout.push(String(chunk));

      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  function encode(source: string, out: string): void {
    execFileSync(selectedFfmpeg(), ['-y', '-f', 'lavfi', '-i', source, '-pix_fmt', 'yuv420p', out], {
      stdio: 'ignore',
    });
  }

  function makeVideo(source: string): void {
    encode(source, compiled.file);
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    await fs.rm(tmp, { recursive: true, force: true });
  });

  async function renderJson(extra: Record<string, unknown>, rawArgs: string[] = []) {
    const { render } = await import('../src/commands/render');
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const output = path.join(tmp, 'out', 'evidence.mp4');
    let code = 0;

    await render
      .run?.({
        args: { template: 'evidence', json: true, content: 'content.json', output, ...extra },
        rawArgs,
      } as never)
      .catch(() => {
        code = Number(exit.mock.calls.at(-1)?.[0] ?? 0);
      });

    return { code, json: JSON.parse(stdout.join('') || '{}'), output };
  }

  it('shows one second before the first hold to its end, at 12 fps', async () => {
    const { code, json, output } = await renderJson({ preview: true }, ['--preview']);
    const file = previewPathFor(output);

    expect(code).toBe(0);
    // The first hold of this content runs 4.5 s to 6.9 s of the finished video (see the engine's previewWindow tests).
    expect(previews.calls).toEqual([{ from: 3.5, to: 6.9, width: 640, fps: 12, budgetBytes: 2 * 1024 * 1024 }]);
    expect(json.preview).toMatchObject({ path: file, width: 640, frames: 41 });
    expect(json).not.toHaveProperty('previewWarnings');
    expect((await fs.readFile(file)).subarray(8, 12).toString()).toBe('WEBP');
  }, 60000);

  it('scales down once, then reports preview_too_large in --json', async () => {
    makeVideo('nullsrc=size=640x360:rate=10:duration=8,geq=random(1)*255:128:128');
    const { code, json } = await renderJson({ preview: true, 'pr-block': 'github' }, ['--preview']);

    expect(code).toBe(0);
    expect(json.preview.width).toBe(480);
    expect(json.preview.bytes).toBeGreaterThan(2 * 1024 * 1024);
    expect(json.previewWarnings).toHaveLength(1);
    expect(json.previewWarnings[0]).toMatch(/^preview_too_large: .* at 480 px, over the 2\.0 MB budget/);
  }, 120000);

  it('writes one preview per format with --formats', async () => {
    const { code, output } = await renderJson({ preview: true, formats: 'landscape,portrait' }, ['--preview']);

    expect(code).toBe(0);
    expect(previews.calls).toHaveLength(2);
    await Promise.all(
      ['landscape', 'portrait'].map(async (format) => {
        const file = path.join(path.dirname(output), `evidence-${format}.preview.webp`);

        expect((await fs.readFile(file)).subarray(8, 12).toString()).toBe('WEBP');
      })
    );
  }, 120000);

  it.each([
    ['github', '\n{{VIDEO_URL}}\n'],
    ['gitlab', '![Evidence video: SHOP-482]({{VIDEO_URL}})'],
  ])(
    'puts the preview line above the video in the %s block',
    async (host, video) => {
      const { output } = await renderJson({ preview: true, 'pr-block': host }, ['--preview']);
      const block = await fs.readFile(path.join(path.dirname(output), 'evidence.pr.md'), 'utf8');
      const preview = block.indexOf('![Before and after, looping]({{PREVIEW_URL}})');

      expect(preview).toBeGreaterThan(-1);
      expect(block.indexOf(video)).toBeGreaterThan(preview);
    },
    60000
  );

  it('leaves the preview line out without the flag', async () => {
    const { json, output } = await renderJson({ 'pr-block': 'github' });

    expect(json).not.toHaveProperty('preview');
    expect(await fs.readFile(path.join(path.dirname(output), 'evidence.pr.md'), 'utf8')).not.toContain('PREVIEW_URL');
  }, 60000);

  it('refuses a format value before rendering', async () => {
    const { code, json } = await renderJson({ preview: 'gif' }, ['--preview=gif']);

    expect(code).toBe(1);
    expect(json.error).toBe('--preview takes no value: the preview is always an animated WebP');
  });

  it('keeps the video and exits non-zero when the preview fails', async () => {
    const fake = path.join(tmp, 'broken-ffmpeg.sh');

    await fs.writeFile(fake, `#!/bin/sh\necho "Unknown encoder 'libwebp'" >&2\nexit 1\n`, { mode: 0o755 });
    vi.stubEnv('LECLAP_FFMPEG_PATH', fake);

    const { code, json, output } = await renderJson({ preview: true }, ['--preview']);

    expect(code).toBe(1);
    expect(json).toMatchObject({ ok: false, code: 'preview_webp_unavailable', output });
    await expect(fs.stat(compiled.file)).resolves.toBeTruthy();
  }, 60000);
});

describe('render --watch', () => {
  it('prints the preview line after a pass and keeps it in the block', async () => {
    const { renderWatch } = await import('../src/render-watch');
    const lines: string[] = [];

    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      lines.push(line);
    });
    const preview = {
      path: path.join(process.cwd(), 'out', 'a.preview.webp'),
      bytes: 1,
      frames: 2,
      width: 640,
      warnings: [],
    };
    const opts = {
      templatePath: 't.json',
      projectConfig: { buildDir: os.tmpdir() },
      quiet: false,
      posterOutcome: {},
      previewOutcome: { current: preview },
      prBlockOutcome: {},
    };

    await renderWatch(opts, async () => path.join(os.tmpdir(), 'output.mp4'));
    process.removeAllListeners('SIGINT');

    expect(lines.some((line) => line.includes('Preview') && line.includes('a.preview.webp'))).toBe(true);
  });
});
