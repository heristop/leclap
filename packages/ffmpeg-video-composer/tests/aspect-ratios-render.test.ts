import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile } from '@/index';
import { resolvePlatform } from '@/core/platforms';
import { measureTemplate } from '@/services/geometry';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

// A render and a geometry pass per new format: the frame is the size the format names, and the type the
// engine places by itself (a caption, a title card, a lower third) lands inside it, clear of the platform UI.

const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../../leclap-creative-kit/src/library');
const buildDir = testBuildDir('aspect-ratios-render');

const loadFont = async (file: string): Promise<Uint8Array | null> => {
  try {
    return fs.readFileSync(path.join(libDir, 'fonts', file));
  } catch {
    return null;
  }
};

const CASES: Array<{ name: string; global: Record<string, unknown>; size: [number, number]; platform?: string }> = [
  {
    name: 'feed',
    global: { orientation: 'feed', platform: 'instagram-feed' },
    size: [720, 900],
    platform: 'instagram-feed',
  },
  { name: 'tall', global: { orientation: 'tall', platform: 'pinterest' }, size: [720, 1080], platform: 'pinterest' },
  { name: 'classic', global: { orientation: 'classic' }, size: [960, 720] },
  { name: 'cinema', global: { orientation: 'cinema' }, size: [1680, 720] },
  { name: 'cinema 1080p', global: { orientation: 'cinema', resolution: '1080p' }, size: [2520, 1080] },
  { name: 'custom 5:4', global: { aspect: '5:4' }, size: [900, 720] },
  { name: 'custom 3:1', global: { aspect: '3:1' }, size: [2160, 720] },
  { name: 'platform default', global: { platform: 'instagram-feed' }, size: [720, 900], platform: 'instagram-feed' },
];

const template = (global: Record<string, unknown>): TemplateDescriptor =>
  ({
    global: { musicEnabled: false, transition: { type: 'cut' }, ...global },
    sections: [
      {
        name: 'card',
        type: 'color_background',
        options: { backgroundColor: '#14142b', duration: 1 },
        titleCard: {
          kicker: { en: 'ASPECT' },
          headline: { en: 'Any ratio' },
          subtitle: { en: 'inside the frame' },
        },
        caption: { text: { en: 'A caption the engine places' } },
      },
      {
        name: 'who',
        type: 'color_background',
        options: { backgroundColor: '#1b3a2b', duration: 1 },
        lowerThird: { title: { en: 'Ada Lovelace' }, subtitle: { en: 'First programmer' } },
      },
    ],
  }) as unknown as TemplateDescriptor;

function size(file: string): [number, number] {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], {
    encoding: 'utf8',
  });
  const [width, height] = out.trim().split(',').map(Number);

  return [width, height];
}

describe('new formats: boxes the engine places stay inside the frame', () => {
  // The geometry pass measures the 720p frame (it does not read global.resolution); 1080p is rendered below.
  it.each(CASES.filter((entry) => !entry.name.includes('1080p')))(
    '$name',
    async ({ global, size: [width, height], platform }) => {
      const measured = await measureTemplate(template(global) as never, loadFont);

      expect(measured.canvas).toEqual({ width, height });
      expect(measured.boxes.length).toBeGreaterThan(0);

      for (const box of measured.boxes) {
        expect(box.x, `${box.path} left`).toBeGreaterThanOrEqual(0);
        expect(box.y, `${box.path} top`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${box.path} right`).toBeLessThanOrEqual(width);
        expect(box.y + box.height, `${box.path} bottom`).toBeLessThanOrEqual(height);
      }

      const safe = resolvePlatform(platform)?.safe;

      if (!safe) return;

      for (const box of measured.boxes.filter((entry) => entry.path.includes('caption'))) {
        expect(box.y + box.height, 'caption clears the bottom UI').toBeLessThanOrEqual(height * (1 - safe.bottom));
      }
    }
  );
});

describe('new formats render the frame they name', () => {
  it('writes every format at its size', async () => {
    const config = {
      buildDir,
      assetsDir: libDir,
      currentLocale: 'en',
      audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
      videoConfig: {},
    } as unknown as ProjectConfig;

    for (const { name, global, size: expected } of CASES.filter((entry) => !entry.name.includes('1080p'))) {
      const captured: { error?: Error } = {};
      const output = await compile(config, template(global), { onError: (error) => (captured.error = error) });

      expect(captured.error?.message, name).toBeUndefined();
      expect(output, name).not.toBeNull();
      expect(size(output as string), name).toEqual(expected);
    }
  }, 900000);
});

describe('geometry measures the pixels as they will render', () => {
  const placed = (global: Record<string, unknown>) =>
    ({
      global: { musicEnabled: false, orientation: 'landscape', ...global },
      sections: [
        {
          name: 'a',
          type: 'color_background',
          options: { duration: 2 },
          filters: [
            {
              type: 'drawtext',
              values: { text: { en: 'Right side' }, fontsize: 48, fontcolor: '#FFFFFF', x: 900, y: 300 },
            },
          ],
        },
      ],
    }) as never;

  it('does not flag landscape text at x:900 when the frame is 4:5', async () => {
    const { collectGeometryWarnings } = await import('@/services/geometry');
    const warnings = await collectGeometryWarnings(placed({ aspect: '4:5' }), loadFont);

    expect(warnings.map((warning) => warning.code)).not.toContain('text_out_of_frame');
  });

  it('still flags it in a landscape frame it genuinely leaves', async () => {
    const { collectGeometryWarnings } = await import('@/services/geometry');
    const wide = placed({});

    (wide as any).sections[0].filters[0].values.x = 1250;

    expect((await collectGeometryWarnings(wide, loadFont)).map((warning) => warning.code)).toContain(
      'text_out_of_frame'
    );
  });
});
