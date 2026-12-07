import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeFfmpegDir, runCli } from './helpers/ffmpeg-without-drawtext';

function anyFfmpeg(): string | null {
  try {
    return execFileSync('which', ['ffmpeg'], { encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

const real = anyFfmpeg();

it('has an FFmpeg to render the starter with (required in CI)', () => {
  expect(real !== null || !process.env.CI).toBe(true);
});

// The starter's "Hello, LeClap" title is an html layer, so it must be in the rendered video even on an FFmpeg
// without drawtext (no libfreetype): the fake below hides drawtext and fails any command that uses it.
describe.skipIf(real === null)('the init starter render', () => {
  it('draws its title in the centre of the frame at 1.5 s with no drawtext', async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-init-render-'));
    const init = await runCli(['init', 'demo', '--yes', '--no-mcp'], { cwd });
    expect(init.code, init.stderr).toBe(0);

    const project = path.join(cwd, 'demo');
    const rendered = await runCli(['render', 'template.json', '-o', 'out.mp4'], {
      cwd: project,
      pathPrefix: fakeFfmpegDir(real as string),
    });
    expect(rendered.code, rendered.stderr).toBe(0);

    const raw = execFileSync(
      real as string,
      [
        '-v',
        'error',
        '-ss',
        '1.5',
        '-i',
        path.join(project, 'out.mp4'),
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'gray',
        '-',
      ],
      { maxBuffer: 64 * 1024 * 1024 }
    );
    const probe = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height',
        '-of',
        'csv=p=0',
        path.join(project, 'out.mp4'),
      ],
      { encoding: 'utf8' }
    );
    const [width, height] = probe.trim().split(',').map(Number);

    const region = (x0: number, y0: number, w: number, h: number): number[] => {
      const values: number[] = [];

      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) values.push(raw[y * width + x]);

      return values;
    };
    const centre = region((width - 600) / 2, (height - 200) / 2, 600, 200);
    const corner = region(0, 0, 100, 100);
    const bright = centre.filter((luma) => luma >= 200).length / centre.length;

    expect(bright).toBeGreaterThan(0.005);
    expect(Math.max(...corner)).toBeLessThan(60);
  }, 180_000);
});
