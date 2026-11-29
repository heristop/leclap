import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type * as Engine from 'ffmpeg-video-composer';
import { selectedFfmpeg } from 'ffmpeg-video-composer';
import { previewFlagFromArgs } from '../src/render-args';
import { parsePreviewFlag, previewPathFor } from '../src/preview';

const compiled = vi.hoisted(() => ({ file: '' }));

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  compile: async () => compiled.file,
}));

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

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'preview-'));
    await fs.mkdir(path.join(tmp, 'raw'));
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    await Promise.all(['before', 'after'].map((side) => fs.writeFile(path.join(tmp, 'raw', `${side}.webm`), webm)));
    compiled.file = path.join(tmp, 'compiled.mp4');
    execFileSync(
      selectedFfmpeg(),
      ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=10:duration=30', '-pix_fmt', 'yuv420p', compiled.file],
      { stdio: 'ignore' }
    );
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

  it('writes the preview beside the video and reports it in --json', async () => {
    const { code, json, output } = await renderJson({ preview: true }, ['--preview']);
    const file = previewPathFor(output);

    expect(code).toBe(0);
    expect(json.preview).toMatchObject({ path: file, width: 640 });
    expect(json.preview.frames).toBeGreaterThan(0);
    expect((await fs.readFile(file)).subarray(8, 12).toString()).toBe('WEBP');
  }, 60000);

  it('puts the preview line in the description block when it wrote one', async () => {
    const { output } = await renderJson({ preview: true, 'pr-block': 'github' }, ['--preview']);

    expect(await fs.readFile(path.join(path.dirname(output), 'evidence.pr.md'), 'utf8')).toContain(
      '![Before and after, looping]({{PREVIEW_URL}})'
    );
  }, 60000);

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
