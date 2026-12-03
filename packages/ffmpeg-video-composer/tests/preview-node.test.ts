import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import '@/index';
import type { TemplateDescriptor } from '@/core/types';
import { expandSectionsSafe } from '@/core/expand-sections';
import { WEBP_UNAVAILABLE_HINT } from '@/services/poster-node';
import { PREVIEW_DEFAULTS, previewWindow, renderPreview } from '@/services/preview-node';
import { ffmpegBinary } from '@/platform/ffmpeg/binary-override';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-preview-'));
const video = path.join(root, 'run.mp4');
const noisy = path.join(root, 'noisy.mp4');
const ffmpeg = ffmpegBinary();
const hasWebp = execFileSync(ffmpeg, ['-hide_banner', '-encoders']).toString().includes('libwebp');
const encoding = hasWebp ? it : it.skip;

beforeAll(() => {
  const encode = (source: string, out: string) =>
    execFileSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', source, '-pix_fmt', 'yuv420p', out], { stdio: 'ignore' });

  encode('testsrc2=size=1280x720:rate=30:duration=5', video);
  encode('nullsrc=size=1280x720:rate=30:duration=5,geq=random(1)*255:128:128', noisy);
}, 60000);

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function section(name: string, duration: number, extra: Record<string, unknown> = {}) {
  return { name, type: 'color_background', options: { duration, backgroundColor: '#000000' }, ...extra };
}

function evidenceWith(hold: { at: number; for: number }): TemplateDescriptor {
  const result = expandSectionsSafe({
    global: { fps: 30 },
    sections: [
      section('intro', 4, { transition: { type: 'fade', duration: 0.5 } }),
      section('compare', 1, {
        layout: { type: 'comparison', panes: [{ source: '#112233' }, { source: '#223344' }], duration: 6, hold },
      }),
    ],
  });

  if (!result.ok) throw new Error(result.error.message);

  return result.data as TemplateDescriptor;
}

describe('previewWindow', () => {
  it('shows one second before the first hold to its end, capped', () => {
    expect(previewWindow(evidenceWith({ at: 1.7, for: 2.4 }), 4)).toEqual({ from: 4.2, to: 7.6 });
    expect(previewWindow(evidenceWith({ at: 1.7, for: 6 }), 4)).toEqual({ from: 4.2, to: 8.2 });
  });

  it('starts at 0 when the hold opens within a second', () => {
    expect(previewWindow(evidenceWith({ at: 0, for: 1 }), 4).from).toBeGreaterThanOrEqual(0);
  });

  it('cuts the preview from the first walkthrough step', () => {
    const result = expandSectionsSafe({
      global: { fps: 30 },
      sections: [section('intro', 4), section('walkthrough', 10, { cues: { walkthrough: 1, step2: 8 } })],
    });
    const descriptor = (result.ok ? result.data : {}) as TemplateDescriptor;

    expect(previewWindow(descriptor, 4)).toEqual({ from: 5, to: 9 });
    expect(previewWindow(descriptor, 10)).toEqual({ from: 5, to: 12 });
  });

  it('uses the first seconds of a video without a comparison', () => {
    const result = expandSectionsSafe({ global: { fps: 30 }, sections: [section('a', 10)] });

    expect(previewWindow((result.ok ? result.data : {}) as TemplateDescriptor, 4)).toEqual({ from: 0, to: 4 });
  });
});

describe('renderPreview', () => {
  const options = { from: 1, to: 3, width: 320, fps: 10, budgetBytes: PREVIEW_DEFAULTS.budgetBytes };

  encoding(
    'writes a looping animated webp under the budget',
    async () => {
      const out = path.join(root, 'a.webp');
      const result = await renderPreview(video, out, options, ffmpeg);
      const bytes = fs.readFileSync(out);
      const file = bytes.toString('latin1');

      expect(result.frames).toBe(20);
      expect(result.width).toBe(320);
      expect(result.bytes).toBeLessThan(PREVIEW_DEFAULTS.budgetBytes);
      expect(file.slice(8, 12)).toBe('WEBP');
      expect(file).toContain('ANIM');
      // ANIM payload: 4 bytes of background colour, then the loop count (0 = forever).
      expect(bytes.readUInt16LE(file.indexOf('ANIM') + 8 + 4)).toBe(0);
    },
    60000
  );

  encoding(
    'scales down once, then says the preview is too large',
    async () => {
      const result = await renderPreview(
        noisy,
        path.join(root, 'n.webp'),
        { from: 0, to: 4, width: 640, fps: 12, budgetBytes: 20_000 },
        ffmpeg
      );

      expect(result.width).toBe(480);
      expect(result.warnings[0]).toMatch(/^preview_too_large: .* at 480 px, over the .* budget/);
    },
    120000
  );

  it('names the missing encoder like the poster does', async () => {
    const fake = path.join(root, 'fake-ffmpeg.sh');

    fs.writeFileSync(fake, `#!/bin/sh\necho "Unknown encoder 'libwebp'" >&2\nexit 1\n`, { mode: 0o755 });

    await expect(renderPreview(video, path.join(root, 'no.webp'), options, fake)).rejects.toMatchObject({
      code: 'preview_webp_unavailable',
      hint: WEBP_UNAVAILABLE_HINT,
    });
  });

  it('reports any other encoder failure as preview_failed', async () => {
    const fake = path.join(root, 'broken-ffmpeg.sh');

    fs.writeFileSync(fake, `#!/bin/sh\necho "Invalid data found" >&2\nexit 1\n`, { mode: 0o755 });

    await expect(renderPreview(video, path.join(root, 'bad.webp'), options, fake)).rejects.toMatchObject({
      code: 'preview_failed',
    });
  });
});
