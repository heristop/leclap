import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ supported: [] as string[][], config: [] as unknown[] }));
vi.mock('@/platform/filesystem/FilesystemExpoAdapter', () => ({ default: class {} }));
vi.mock('@/platform/ffmpeg/FFmpegDeviceAdapter', () => ({ default: class {} }));
vi.mock('@/director/TemplateDirector', async () => {
  const { supportedResolutions } = await import('@/core/resolution');

  return {
    default: class {
      config = (_project: unknown, descriptor: unknown) => {
        seen.config.push(descriptor);
      };
      construct = async () => {
        seen.supported.push([...supportedResolutions()]);

        return '/device/out.mp4';
      };
    },
  };
});

import { compileReactNative, compileReactNativeForBench } from '@/reactnative';
import { assertResolutionSupported, supportedResolutions } from '@/core/resolution';
import { TemplateValidator } from '@/services/TemplateValidator';

const engine = { run: vi.fn(), probe: vi.fn() };
const descriptor = (resolution: string) => ({ global: { resolution }, sections: [] }) as never;
const sentResolution = () => (seen.config.at(-1) as { global: { resolution: string } }).global.resolution;

afterEach(() => {
  seen.supported.length = 0;
  seen.config.length = 0;
  vi.restoreAllMocks();
});

describe('device 4k bench entry', () => {
  it('renders the resolution it was given, without the downgrade, and without a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await compileReactNativeForBench({}, descriptor('4k'), engine);

    expect(sentResolution()).toBe('4k');
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('resolution_downgraded'));
  });

  it('lets 4k through the build gate only while the bench compile runs', async () => {
    await compileReactNativeForBench({}, descriptor('4k'), engine);

    expect(seen.supported[0]).toContain('4k');
    expect(supportedResolutions()).toEqual(['720p', '1080p']);
  });

  it('puts the device limits back when the bench compile throws', async () => {
    await expect(
      compileReactNativeForBench({}, { sections: [{ type: 'effect', name: 'x' }] } as never, engine)
    ).rejects.toThrow();

    expect(supportedResolutions()).toEqual(['720p', '1080p']);
  });
});

describe('normal device exports keep refusing 4k', () => {
  it('still downgrades a 4k template to 720p after a bench ran', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await compileReactNativeForBench({}, descriptor('4k'), engine);

    await compileReactNative({}, descriptor('4k'), engine);

    expect(sentResolution()).toBe('720p');
  });

  it('still refuses 4k at the build gate and in validation', async () => {
    await compileReactNativeForBench({}, descriptor('4k'), engine);

    expect(() => assertResolutionSupported('4k')).toThrow(/resolution_unsupported/);

    const errors =
      new TemplateValidator().validateTemplate({ global: { resolution: '4k' }, sections: [] }).errors ?? [];

    expect(errors.map((error) => error.code)).toContain('resolution_unsupported');
  });
});
