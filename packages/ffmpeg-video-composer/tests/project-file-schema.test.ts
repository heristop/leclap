import { describe, it, expect } from 'vitest';
import { ProjectFileSchema } from '@/schemas/project-file.schemas';

describe('ProjectFileSchema', () => {
  it('accepts a full project file', () => {
    const parsed = ProjectFileSchema.safeParse({
      fonts: { package: '@fontsource/ubuntu' },
      brand: { logo: 'brand/logo.png', icon: 'brand/icon.png', theme: 'brand/theme.json' },
      viewports: [{ name: 'desktop', width: 1280, height: 720, device: 'chrome' }],
      ffmpeg: '/usr/local/bin/ffmpeg',
      locale: 'fr',
      assets: 'assets',
      build: 'build',
      project: { name: 'acme-monitoring' },
    });

    expect(parsed.success).toBe(true);
  });

  it.each([
    ['an unknown top-level key', { fontz: 'x' }, /fontz/],
    ['an unknown brand key', { brand: { colour: 'red' } }, /colour/],
    ['a viewport name that is not kebab-case', { viewports: [{ name: 'Desk Top', width: 1, height: 1 }] }, /name/],
    ['a zero-width viewport', { viewports: [{ name: 'a', width: 0, height: 1 }] }, /width/],
    [
      'more than 8 viewports',
      { viewports: Array.from({ length: 9 }, (_, i) => ({ name: `v${i}`, width: 1, height: 1 })) },
      /viewports/,
    ],
    ['fonts as an object without package', { fonts: { dir: 'x' } }, /fonts/],
  ])('rejects %s', (_label, input, message) => {
    const parsed = ProjectFileSchema.safeParse(input);

    expect(parsed.success).toBe(false);
    expect(JSON.stringify(parsed.error?.issues)).toMatch(message);
  });
});
