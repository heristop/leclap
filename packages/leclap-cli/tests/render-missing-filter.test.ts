import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drawtextFfmpeg, fakeFfmpegDir, runCli } from './helpers/ffmpeg-without-drawtext';

const real = drawtextFfmpeg();
const available = real !== null || !process.env.CI;
const suite = real === null ? describe.skip : describe;

const titled = {
  global: { orientation: 'landscape', musicEnabled: false },
  sections: [
    {
      name: 'title',
      type: 'color_background',
      options: { backgroundColor: '#0d1b2a', duration: 1 },
      filters: [{ type: 'drawtext', values: { text: { en: 'Hello' }, fontcolor: '#ffffff', fontsize: 48 } }],
    },
  ],
};
const plain = {
  global: { orientation: 'landscape', musicEnabled: false },
  sections: [{ name: 'bg', type: 'color_background', options: { backgroundColor: '#1e293b', duration: 1 } }],
};

function project(template: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-missing-filter-'));
  fs.writeFileSync(path.join(dir, 'template.json'), JSON.stringify(template));

  return dir;
}

it('has a drawtext-capable FFmpeg to build the fake from', () => {
  expect(available, 'no FFmpeg with drawtext on PATH (required in CI)').toBe(true);
});

suite('leclap render with an FFmpeg that lacks a filter the template needs', () => {
  let fake = '';

  beforeAll(() => {
    fake = fakeFfmpegDir(real as string);
  });

  it('fails before rendering when the template needs drawtext and FFmpeg lacks it', async () => {
    const cwd = project(titled);
    const { code, stderr } = await runCli(['render', 'template.json', '-o', 'out.mp4'], { cwd, pathPrefix: fake });

    expect(code).toBe(1);
    expect(stderr).toContain('drawtext');
    expect(stderr).toContain('sections[0]');
    expect(stderr).toContain('libfreetype');
    expect(stderr).toContain(path.join(fake, 'ffmpeg'));
    expect(stderr).toContain('--allow-degraded');
    expect(fs.existsSync(path.join(cwd, 'out.mp4'))).toBe(false);
    expect(fs.existsSync(path.join(cwd, 'build', 'output.mp4'))).toBe(false);
  }, 120_000);

  it('--allow-degraded renders and warns', async () => {
    const cwd = project(titled);
    const { code, stdout, stderr } = await runCli(['render', 'template.json', '-o', 'out.mp4', '--allow-degraded'], {
      cwd,
      pathPrefix: fake,
    });

    expect(code).toBe(0);
    expect(stderr).toContain('drawtext');
    expect(stderr).toContain('libfreetype');
    expect(stdout).toContain('Rendered (degraded: drawtext dropped)');
    expect(stdout).toContain('no drawtext');
    expect(fs.existsSync(path.join(cwd, 'out.mp4'))).toBe(true);
  }, 120_000);

  it('a template with no text renders normally on the same FFmpeg', async () => {
    const cwd = project(plain);
    const { code, stdout, stderr } = await runCli(['render', 'template.json', '-o', 'out.mp4'], {
      cwd,
      pathPrefix: fake,
    });

    expect(code).toBe(0);
    expect(stderr).not.toContain('drawtext');
    expect(stdout).not.toContain('degraded');
    expect(stdout).toContain('Rendered');
  }, 120_000);
});
