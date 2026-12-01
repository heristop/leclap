import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { aspectPatch, buildDescriptor, toEditorState } from '../../leclap-creative-kit/src/editor/templateEditorModel';
import { testBuildDir } from './fixtures/build-dir';

// What the builders export for a custom aspect is what they drew: the engine authors the template in the
// aspect's own frame, so a box the builder placed at x=2000 on a 3:1 frame lands at x=2000 in the render.

const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../../leclap-creative-kit/src/library');
const buildDir = testBuildDir('custom-aspect-builder-render');

function pixel(file: string, x: number, y: number): [number, number, number] {
  const out = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      `crop=2:2:${x}:${y}`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { encoding: 'buffer' }
  );

  return [out[0], out[1], out[2]];
}

describe('a custom aspect exported by the builder renders where the builder drew', () => {
  it('3:1: a box at x=2000 is at x=2000 in the 2160x720 render', async () => {
    const state = { ...toEditorState(null), ...aspectPatch('3', '1') };
    const global = { musicEnabled: false, transition: { type: 'cut' }, ...buildDescriptor(state).global };
    const descriptor = {
      global,
      sections: [
        {
          name: 'a',
          type: 'color_background',
          options: { backgroundColor: '#000000', duration: 1 },
          filters: [{ type: 'drawbox', values: { x: 2000, y: 100, w: 100, h: 100, color: '#FF0000', t: 'fill' } }],
        },
      ],
    } as unknown as TemplateDescriptor;
    const config = {
      buildDir,
      assetsDir: libDir,
      currentLocale: 'en',
      audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
      videoConfig: {},
    } as unknown as ProjectConfig;
    const captured: { error?: Error } = {};
    const output = await compile(config, descriptor, { onError: (error) => (captured.error = error) });

    expect(captured.error?.message).toBeUndefined();

    const dims = execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', output as string],
      {
        encoding: 'utf8',
      }
    );

    expect(dims.trim()).toBe('2160,720');

    const [r, g, b] = pixel(output as string, 2050, 150);

    expect(r).toBeGreaterThan(200);
    expect(g + b).toBeLessThan(60);
    expect(pixel(output as string, 1000, 150)[0]).toBeLessThan(30);
  }, 300000);
});
