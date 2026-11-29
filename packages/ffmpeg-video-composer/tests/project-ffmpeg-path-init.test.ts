import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { FFmpegAvailability } from '@/platform/ffmpeg/FFmpegDetector';
import { testBuildDir } from './fixtures/build-dir';

// A host with no ffmpeg on PATH relies on ProjectConfig.ffmpegPath, or on the static fallback. Each test loads
// the entry afresh (its platform initialises once per process): the first compile must detect through the
// configured binary, a failed one must not poison later ones nor leave its path set, and a path one render
// names must not stand in for the detected FFmpeg of the renders after it.
const realFfmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
const none = { availability: FFmpegAvailability.NONE, error: 'not installed' };

const card = {
  global: { orientation: 'landscape', musicEnabled: false },
  sections: [{ type: 'color_background', name: 'card', options: { duration: 1, backgroundColor: '#204060' } }],
} as unknown as TemplateDescriptor;

// A fresh entry with no ffmpeg on PATH; the static fallback stays when `keepStatic` is set.
async function freshEntry(keepStatic = false) {
  vi.resetModules();
  const entry = await import('@/index');
  const override = await import('@/platform/ffmpeg/binary-override');
  const { FFmpegDetector } = await import('@/platform/ffmpeg/FFmpegDetector');
  const detectSystem = FFmpegDetector.detectSystemFFmpeg.bind(FFmpegDetector);

  if (!keepStatic) vi.spyOn(FFmpegDetector, 'detectStaticFFmpeg').mockResolvedValue(none);
  vi.spyOn(FFmpegDetector, 'detectWasmFFmpeg').mockResolvedValue(none);
  vi.spyOn(FFmpegDetector, 'detectSystemFFmpeg').mockImplementation(async (binary = override.ffmpegBinary()) =>
    binary === 'ffmpeg' ? none : detectSystem(binary)
  );

  return { ...entry, ...override };
}

afterEach(async () => {
  vi.restoreAllMocks();
  // The container outlives the module reset: an adapter one test registered must not answer for the next.
  (await import('tsyringe')).container.clearInstances();
});

const messages = (errors: Error[]) => errors.map((error) => error.message);

describe('ProjectConfig.ffmpegPath on a host with no ffmpeg on PATH', () => {
  it('retries a failed initialisation and detects through the configured binary', async () => {
    const { compile } = await freshEntry();
    const errors: Error[] = [];
    const buildDir = testBuildDir('project-ffmpeg-path-init');

    expect(await compile({ buildDir } as unknown as ProjectConfig, card, { onError: (e) => errors.push(e) })).toBe(
      null
    );
    expect(messages(errors).join('\n')).toContain('No FFmpeg implementation available');

    errors.length = 0;
    const config = { buildDir, ffmpegPath: realFfmpeg } as unknown as ProjectConfig;
    const output = await compile(config, card, { onError: (e) => errors.push(e) });

    expect(messages(errors)).toEqual([]);
    expect(output).toEqual(expect.any(String));
  }, 120000);

  it('never leaves a bad ffmpegPath set for other spawns when the compile fails', async () => {
    const { compile, ffmpegBinary } = await freshEntry();
    const missing = '/nowhere/ffmpeg';
    const config = {
      buildDir: testBuildDir('project-ffmpeg-path-bad'),
      ffmpegPath: missing,
    } as unknown as ProjectConfig;

    expect(await compile(config, card)).toBeNull();
    expect(ffmpegBinary()).not.toBe(missing);
  }, 120000);

  it('keeps the static fallback for a compile without ffmpegPath after one with it', async () => {
    const { compile, container } = await freshEntry(true);
    const buildDir = testBuildDir('project-ffmpeg-path-then-static');

    expect(await compile({ buildDir, ffmpegPath: realFfmpeg } as unknown as ProjectConfig, card)).toEqual(
      expect.any(String)
    );

    await compile({ buildDir } as unknown as ProjectConfig, card);

    expect(container.resolve<object>('ffmpegAdapter').constructor.name).toBe('FFmpegStaticAdapter');
  }, 120000);

  it('says no FFmpeg is found on every compile without ffmpegPath after one with it', async () => {
    const { compile } = await freshEntry();
    const buildDir = testBuildDir('project-ffmpeg-path-then-none');

    expect(await compile({ buildDir, ffmpegPath: realFfmpeg } as unknown as ProjectConfig, card)).toEqual(
      expect.any(String)
    );

    for (const attempt of [1, 2]) {
      const errors: Error[] = [];
      const output = await compile({ buildDir } as unknown as ProjectConfig, card, { onError: (e) => errors.push(e) });

      expect(`${attempt}: ${output}`).toBe(`${attempt}: null`);
      expect(`${attempt}: ${messages(errors).join('\n')}`).toContain('No FFmpeg implementation available');
    }
  }, 120000);
});
