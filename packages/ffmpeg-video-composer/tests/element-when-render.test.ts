import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

// A graphic gated on a field, through a real render: letterbox bars over a light card are drawn when `price` has a
// value and absent when it is empty. The top row reads black with the bars and the card's light grey without.

const execFileAsync = promisify(execFile);
const buildDir = testBuildDir('element-when-render');

const descriptor = {
  global: { orientation: 'landscape', musicEnabled: false, fields: { price: { type: 'text' } } },
  sections: [
    {
      type: 'color_background',
      name: 'card',
      options: { backgroundColor: '#e0e0e0', duration: 1.5 },
      graphics: [{ type: 'bars', aspect: 2.39, $when: 'price' }],
    },
  ],
} as unknown as TemplateDescriptor;

function configFor(price: string): ProjectConfig {
  return {
    buildDir,
    assetsDir: buildDir,
    currentLocale: 'en',
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig: { orientation: 'landscape', scale: '640:360' },
    fields: { price },
  } as unknown as ProjectConfig;
}

// The luma of the pixel at (x, y) of the frame at `at` seconds.
async function lumaAt(file: string, at: number, x: number, y: number): Promise<number> {
  const { stdout } = await execFileAsync(
    'ffmpeg',
    ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
    { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 }
  );

  return (stdout as unknown as Buffer)[y * 640 + x];
}

describe('element $when render', () => {
  it('draws the gated bars only when the field has a value', async () => {
    const withPrice = await compile(configFor('9 €'), descriptor);

    expect(withPrice).not.toBeNull();
    expect(await lumaAt(withPrice as string, 1.2, 320, 4)).toBeLessThan(40);

    const without = await compile(configFor(''), descriptor);

    expect(without).not.toBeNull();
    expect(await lumaAt(without as string, 1.2, 320, 4)).toBeGreaterThan(180);
  }, 240000);

  it('renders a gated graphic inside an inline partial with variables', async () => {
    const [card] = (descriptor as unknown as { sections: Array<Record<string, unknown>> }).sections;
    const inline = {
      ...descriptor,
      sections: [{ type: 'partial', name: 'offer', variables: { tone: 'x' }, sections: [card] }],
    } as unknown as TemplateDescriptor;
    const withPrice = await compile(configFor('9 €'), inline);

    expect(withPrice).not.toBeNull();
    expect(await lumaAt(withPrice as string, 1.2, 320, 4)).toBeLessThan(40);
  }, 240000);
});
