import { Platform } from 'react-native';
import { CoreCompilationService } from './CoreCompilationService';
import * as Leclap from '@/modules/leclap-ffmpeg';
import * as FileSystem from 'expo-file-system/legacy';
import { compileReactNative, registerHtmlRasteriser } from 'ffmpeg-video-composer/reactnative';
import { htmlRasterHost } from './html-raster/html-raster-host';
import type { CompileInput } from './CompileService';

// The app's type program uses vitest globals (declarations.d.ts), but this colocated test
// executes under jest (ts-jest, transpile-only), so the jest runtime value is typed locally.
type MockFn = ((...args: never[]) => unknown) & {
  mock: { calls: unknown[][] };
  mockImplementation(impl: (...args: never[]) => unknown): MockFn;
  mockResolvedValue(value: unknown): MockFn;
};

declare const jest: {
  mock(moduleName: string, factory: () => unknown): void;
  fn(impl?: (...args: never[]) => unknown): MockFn;
  clearAllMocks(): void;
};

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

jest.mock('@/src/i18n', () => ({ __esModule: true, default: { t: (key: string) => `t:${key}` } }));

jest.mock('@/modules/leclap-ffmpeg', () => ({
  run: jest.fn(),
  probe: jest.fn(),
  cancel: jest.fn(),
}));

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn().mockResolvedValue(null),
  getInfoAsync: jest.fn().mockResolvedValue({ exists: true, size: 1024 }),
  copyAsync: jest.fn().mockResolvedValue(null),
  moveAsync: jest.fn().mockResolvedValue(null),
}));

// expo-asset and the media catalog pull in Metro-bundled `require('*.mp3')` assets that ts-jest
// can't resolve — mock both so the bundled-music staging path runs without real binaries.
jest.mock('expo-asset', () => ({
  Asset: {
    fromModule: jest.fn(() => ({
      downloadAsync: jest.fn().mockResolvedValue({
        localUri: 'file:///asset/point-being.mp3',
        uri: 'file:///asset/point-being.mp3',
      }),
    })),
  },
}));

jest.mock('@/src/data/mediaCatalog', () => ({
  MUSIC_ASSETS: { 'point-being.mp3': 42 },
  FONT_ASSETS: { 'BebasNeue.ttf': 7 },
  EMOJI_ASSETS: { '1f525.png': 11 },
  VIDEO_ASSETS: { 'leclap_bumper.mp4': 99 },
  BACKGROUND_ASSETS: { 'desk-flatlay.jpg': 55 },
  findBackground: (id: string) => (id === 'desk-flatlay' ? { id, file: 'desk-flatlay.jpg' } : undefined),
}));

jest.mock('ffmpeg-video-composer/reactnative', () => ({
  compileReactNative: jest.fn(),
  registerHtmlRasteriser: jest.fn(),
}));

jest.mock('./html-raster/html-raster-host', () => ({
  htmlRasterHost: { rasteriser: { version: 'test' }, release: jest.fn(), prepare: jest.fn() },
}));

const input = { descriptor: { sections: [] }, clips: {} } as unknown as CompileInput;

// Nothing staged in the assets dir yet; the bundled assets themselves are readable files (expo-asset's copy).
function notYetStaged(): void {
  (FileSystem.getInfoAsync as unknown as MockFn).mockImplementation(async (uri: string) => ({
    exists: uri.startsWith('file:///asset/'),
  }));
}

beforeEach(() => jest.clearAllMocks());

describe('CoreCompilationService abort wiring', () => {
  it('forwards an abort to the native cancel while compiling', async () => {
    const controller = new AbortController();

    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      controller.abort();
      return '/cache/out.mp4';
    });

    await new CoreCompilationService().compile(input, { signal: controller.signal });

    expect(Leclap.cancel).toHaveBeenCalledTimes(1);
  });

  it('does not cancel after the compile finished', async () => {
    const controller = new AbortController();

    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    await new CoreCompilationService().compile(input, { signal: controller.signal });
    controller.abort();

    expect(Leclap.cancel).not.toHaveBeenCalled();
  });
});

describe('CoreCompilationService HTML layers', () => {
  it('draws them with the WebView host and tears its page down after the compile', async () => {
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    await new CoreCompilationService().compile(input);

    expect(registerHtmlRasteriser).toHaveBeenCalledWith(htmlRasterHost.rasteriser);
    expect(htmlRasterHost.release).toHaveBeenCalledTimes(1);
  });

  it('loads the page while the assets stage when the template has an HTML layer', async () => {
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');
    const withHtml = {
      descriptor: { sections: [{ name: 's', inputs: [{ name: 'card', type: 'html' }] }] },
      clips: {},
    } as unknown as CompileInput;

    await new CoreCompilationService().compile(input);

    expect(htmlRasterHost.prepare).not.toHaveBeenCalled();

    await new CoreCompilationService().compile(withHtml);

    expect(htmlRasterHost.prepare).toHaveBeenCalledTimes(1);
  });

  it('tears the page down when the compile fails too', async () => {
    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      throw new Error('boom');
    });

    await new CoreCompilationService().compile(input);

    expect(htmlRasterHost.release).toHaveBeenCalledTimes(1);
  });
});

describe('CoreCompilationService progress while staging', () => {
  it('says it is preparing effects before the first render progress, so the bar is not a silent 0%', async () => {
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');
    const stages: string[] = [];

    await new CoreCompilationService().compile(input, {
      onProgress: ({ stage }: { stage: string }) => stages.push(stage),
    } as never);

    expect(stages[0]).toBe('t:compilePreparing');
  });
});

describe('CoreCompilationService quality-tier threading', () => {
  it('passes qualityTier through to the ProjectConfig verbatim when set', async () => {
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    await new CoreCompilationService().compile({ ...input, qualityTier: 'high' });

    const [projectConfig] = (compileReactNative as unknown as MockFn).mock.calls[0] as [{ qualityTier?: string }];
    expect(projectConfig.qualityTier).toBe('high');
  });

  it('omits qualityTier from the ProjectConfig when unset', async () => {
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    await new CoreCompilationService().compile(input);

    const [projectConfig] = (compileReactNative as unknown as MockFn).mock.calls[0] as [{ qualityTier?: string }];
    expect(projectConfig.qualityTier).toBeUndefined();
  });
});

describe('CoreCompilationService bundled-asset staging', () => {
  const withMusic = {
    descriptor: { sections: [], global: { music: { name: 'point-being.mp3' } } },
    clips: {},
  } as unknown as CompileInput;

  const copiedTo = (): string[] =>
    (FileSystem.copyAsync as unknown as MockFn).mock.calls.map((c) => (c[0] as { to: string }).to);

  it('stages the bundled fonts and default music into the assets dir when not present', async () => {
    // Not yet staged → the core would otherwise abort (missing font → drawtext rc=-22, or
    // "Music URL is not provided" for the track).
    notYetStaged();
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    await new CoreCompilationService().compile(withMusic);

    expect(copiedTo()).toContain('file:///cache/leclap-assets/fonts/BebasNeue.ttf');
    // Emoji in drawn text composite as these images; the engine resolves them under assetsDir/emoji.
    expect(copiedTo()).toContain('file:///cache/leclap-assets/emoji/1f525.png');
    expect(copiedTo()).toContain('file:///cache/leclap-assets/musics/point-being.mp3');
    // The brand bumper must be staged so the core resolves it locally instead of downloading its
    // canonical URL (which 404s on-device → AVERROR_INVALIDDATA).
    expect(copiedTo()).toContain('file:///cache/leclap-assets/videos/leclap_bumper.mp4');
  });

  it('skips copying when the assets are already staged', async () => {
    (FileSystem.getInfoAsync as unknown as MockFn).mockResolvedValue({ exists: true });
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    await new CoreCompilationService().compile(withMusic);

    expect((FileSystem.copyAsync as unknown as MockFn).mock.calls.length).toBe(0);
  });
});

describe('CoreCompilationService watermark staging', () => {
  const withLibraryWatermark = {
    descriptor: { sections: [], global: { watermark: { url: 'library://desk-flatlay', position: 'top-left' } } },
    clips: {},
  } as unknown as CompileInput;

  it('stages a library watermark into assetsDir/backgrounds and rewrites its url', async () => {
    notYetStaged();
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    await new CoreCompilationService().compile(withLibraryWatermark);

    const copiedTo = (FileSystem.copyAsync as unknown as MockFn).mock.calls.map((c) => (c[0] as { to: string }).to);
    expect(copiedTo).toContain('file:///cache/leclap-assets/backgrounds/desk-flatlay.jpg');

    // Same descriptor object is mutated then handed to the core — assert the canonical rewrite the
    // core's FilesystemExpoAdapter.resolveLocalAsset resolves offline, not the original library:// marker.
    const [, passedDescriptor] = (compileReactNative as unknown as MockFn).mock.calls[0] as [
      unknown,
      { global?: { watermark?: { url?: string; position?: string } } },
    ];
    expect(passedDescriptor.global?.watermark?.url).toBe('/assets/backgrounds/desk-flatlay.jpg');
    expect(passedDescriptor.global?.watermark?.position).toBe('top-left');
  });

  it('does not stage or rewrite a URL watermark (fetched remotely by the core)', async () => {
    notYetStaged();
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    const withUrlWatermark = {
      descriptor: { sections: [], global: { watermark: { url: 'https://example.com/logo.png' } } },
      clips: {},
    } as unknown as CompileInput;

    await new CoreCompilationService().compile(withUrlWatermark);

    const copiedTo = (FileSystem.copyAsync as unknown as MockFn).mock.calls.map((c) => (c[0] as { to: string }).to);
    expect(copiedTo.some((p) => p.includes('backgrounds'))).toBe(false);

    const [, passedDescriptor] = (compileReactNative as unknown as MockFn).mock.calls[0] as [
      unknown,
      { global?: { watermark?: { url?: string } } },
    ];
    expect(passedDescriptor.global?.watermark?.url).toBe('https://example.com/logo.png');
  });

  it('skips copying when the watermark background is already staged', async () => {
    (FileSystem.getInfoAsync as unknown as MockFn).mockResolvedValue({ exists: true });
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    await new CoreCompilationService().compile(withLibraryWatermark);

    expect((FileSystem.copyAsync as unknown as MockFn).mock.calls.length).toBe(0);
  });
});

describe('CoreCompilationService image_background staging', () => {
  it('stages a bundled image_background pictureUrl so the segment can render', async () => {
    notYetStaged();
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    const withImageBackground = {
      descriptor: {
        sections: [
          {
            type: 'image_background',
            name: 'backdrop',
            options: { pictureUrl: '/assets/backgrounds/desk-flatlay.jpg', duration: 4 },
          },
        ],
      },
      clips: {},
    } as unknown as CompileInput;

    await new CoreCompilationService().compile(withImageBackground);

    const copiedTo = (FileSystem.copyAsync as unknown as MockFn).mock.calls.map((c) => (c[0] as { to: string }).to);
    // Without this staging the background image never lands on device and the render fails ffprobe.
    expect(copiedTo).toContain('file:///cache/leclap-assets/backgrounds/desk-flatlay.jpg');
  });

  it('stages a bundled background an HTML layer draws as an image', async () => {
    notYetStaged();
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    const withHtmlImage = {
      descriptor: {
        sections: [
          {
            type: 'color_background',
            name: 'card',
            options: { duration: 4 },
            inputs: [
              {
                name: 'portrait',
                type: 'html',
                html: '<img class="face" src="/assets/backgrounds/desk-flatlay.jpg" />',
                css: '.face { width: 80px; height: 80px }',
                width: 100,
                height: 100,
              },
            ],
          },
        ],
      },
      clips: {},
    } as unknown as CompileInput;

    await new CoreCompilationService().compile(withHtmlImage);

    const copiedTo = (FileSystem.copyAsync as unknown as MockFn).mock.calls.map((c) => (c[0] as { to: string }).to);
    expect(copiedTo).toContain('file:///cache/leclap-assets/backgrounds/desk-flatlay.jpg');
  });
});

describe('CoreCompilationService output publishing', () => {
  it('moves each render off the shared engine output so later renders cannot overwrite it', async () => {
    (FileSystem.getInfoAsync as unknown as MockFn).mockResolvedValue({ exists: true, size: 1024 });
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/build/output.mp4');
    const service = new CoreCompilationService();

    const first = await service.compile(input);
    const second = await service.compile(input);

    expect(first.success && second.success).toBe(true);
    expect(first.success && second.success && first.outputUri).not.toBe(second.success && second.outputUri);
    expect((FileSystem.moveAsync as unknown as MockFn).mock.calls[0][0]).toEqual({
      from: 'file:///cache/build/output.mp4',
      to: expect.stringMatching(/^file:\/\/\/cache\/leclap-outputs\/.+\.mp4$/),
    });
  });
});

// What compileReactNative throws for a failed render: typed, so the service never reads the message.
const engineError = (message: string): Error => Object.assign(new Error(message), { kind: 'engine' });
const validationError = (message: string): Error => Object.assign(new Error(message), { kind: 'validation' });

describe('CoreCompilationService 4K on Android', () => {
  const asked4k = (): CompileInput =>
    ({ descriptor: { global: { resolution: '4k' }, sections: [] }, clips: {} }) as unknown as CompileInput;
  const compiles = () => (compileReactNative as unknown as MockFn).mock.calls as unknown[][];
  const setOs = (os: string) => {
    (Platform as unknown as { OS: string }).OS = os;
  };

  afterEach(() => setOs('ios'));

  it('declares 4K support for the compile when the user chose it on Android', async () => {
    setOs('android');
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    const result = await new CoreCompilationService().compile(asked4k());

    const [config, descriptor] = compiles()[0] as [
      { supportedResolutions?: string[] },
      { global: { resolution: string } },
    ];

    expect(config.supportedResolutions).toEqual(['720p', '1080p', '4k']);
    expect(descriptor.global.resolution).toBe('4k');
    expect(result).toMatchObject({ success: true });
    expect(result.resolutionFallback).toBeUndefined();
  });

  it('does not declare it for a frame OpenH264 refuses at 4K (cinema, a 4:1 aspect): 1080p without a doomed attempt', async () => {
    setOs('android');
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    for (const global of [{ orientation: 'cinema' }, { aspect: '4:1' }]) {
      await new CoreCompilationService().compile({
        descriptor: { global: { resolution: '4k', ...global }, sections: [] },
        clips: {},
      } as unknown as CompileInput);
    }

    expect(compiles()).toHaveLength(2);

    for (const [config] of compiles() as [{ supportedResolutions?: string[] }][]) {
      expect(config.supportedResolutions).toBeUndefined();
    }
  });

  it('does not declare it for a 1080p template, nor on iOS', async () => {
    (compileReactNative as unknown as MockFn).mockResolvedValue('/cache/out.mp4');

    setOs('android');
    await new CoreCompilationService().compile({
      descriptor: { global: { resolution: '1080p' }, sections: [] },
      clips: {},
    } as unknown as CompileInput);
    setOs('ios');
    await new CoreCompilationService().compile(asked4k());

    for (const [config] of compiles() as [{ supportedResolutions?: string[] }][]) {
      expect(config.supportedResolutions).toBeUndefined();
    }
  });

  it('retries a failed 4K render once at 1080p, and says so', async () => {
    setOs('android');
    let calls = 0;

    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      calls += 1;

      if (calls === 1) throw engineError('encoder failed');

      return '/cache/out.mp4';
    });

    const result = await new CoreCompilationService().compile(asked4k());

    const [config, descriptor] = compiles()[1] as [
      { supportedResolutions?: string[] },
      { global: { resolution: string } },
    ];

    expect(compiles()).toHaveLength(2);
    expect(config.supportedResolutions).toBeUndefined();
    expect(descriptor.global.resolution).toBe('1080p');
    expect(result).toMatchObject({ success: true, resolutionFallback: '1080p' });
  });

  it("reports the retry's error when the 1080p retry fails too (the 4K one goes to the log), without a third attempt", async () => {
    setOs('android');
    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      throw engineError('out of memory');
    });

    const result = await new CoreCompilationService().compile(asked4k());

    expect(compiles()).toHaveLength(2);
    expect(result).toMatchObject({ success: false, error: 'out of memory' });
  });

  it('says it is retrying at 1080p, in the progress stage', async () => {
    setOs('android');
    const stages: string[] = [];
    let calls = 0;

    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      calls += 1;

      if (calls === 1) throw engineError('encoder failed');

      return '/cache/out.mp4';
    });

    await new CoreCompilationService().compile(asked4k(), {
      onProgress: ({ stage }: { stage: string }) => stages.push(stage),
    } as never);

    expect(stages).toContain('t:compileRetry');
  });

  it('retries a real encoder-init error whatever its wording ("not found", "missing")', async () => {
    setOs('android');
    let calls = 0;

    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      calls += 1;

      if (calls === 1) {
        throw engineError('[OpenH264] Error:WelsInitEncoderExt() failed: encoder not found, missing parameter set');
      }

      return '/cache/out.mp4';
    });

    const result = await new CoreCompilationService().compile(asked4k());

    expect(compiles()).toHaveLength(2);
    expect(result).toMatchObject({ success: true, resolutionFallback: '1080p' });
  });

  it('does not retry a refused template (typed validation), whatever its message says', async () => {
    setOs('android');
    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      throw validationError('Template validation failed: encoder init failed');
    });

    const result = await new CoreCompilationService().compile(asked4k());

    expect(compiles()).toHaveLength(1);
    expect(result).toMatchObject({ success: false, error: 'Template validation failed: encoder init failed' });
  });

  it('does not retry an error that is not from a render (staging, an untyped throw)', async () => {
    setOs('android');
    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      throw new Error('encoder failed');
    });

    await new CoreCompilationService().compile(asked4k());

    expect(compiles()).toHaveLength(1);
  });

  it('keeps the progress bar from going back when it retries', async () => {
    setOs('android');
    const ratios: number[] = [];
    let calls = 0;

    (compileReactNative as unknown as MockFn).mockImplementation(async (...args: unknown[]) => {
      calls += 1;
      const report = args[3] as (fraction: number) => void;

      report(calls === 1 ? 0.6 : 0.5);

      if (calls === 1) throw engineError('encoder failed');

      return '/cache/out.mp4';
    });

    await new CoreCompilationService().compile(asked4k(), {
      onProgress: ({ ratio }: { ratio: number }) => ratios.push(ratio),
    } as never);

    expect(ratios.slice(0, 5)).toEqual([0, 0.6, 0.6, 0.6, 0.8]);
    expect(ratios).toEqual([...ratios].sort((a, b) => a - b));
  });

  it('cancels a 4K render that makes no progress and renders at 1080p instead (stall watchdog)', async () => {
    setOs('android');
    let calls = 0;

    (compileReactNative as unknown as MockFn).mockImplementation(async (...args: unknown[]) => {
      calls += 1;

      // The first (4K) run reports a tick, then hangs until the watchdog cancels it, like an ffmpeg thrashing
      // the phone's memory.
      if (calls === 1) {
        (args[3] as (fraction: number) => void)(0.1);
        await new Promise<void>((resolve) => {
          (Leclap.cancel as unknown as MockFn).mockImplementation(() => resolve());
        });

        throw engineError('ffmpeg cancelled');
      }

      return '/cache/out.mp4';
    });

    const result = await new CoreCompilationService({ stallMs: 30 }).compile(asked4k());

    expect(Leclap.cancel).toHaveBeenCalledTimes(1);
    expect(compiles()).toHaveLength(2);
    expect(result).toMatchObject({ success: true, resolutionFallback: '1080p' });
    (Leclap.cancel as unknown as MockFn).mockImplementation(() => undefined);
  });

  it('never cancels a render that reports no progress at all (no signal is no evidence of a stall)', async () => {
    setOs('android');
    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));

      return '/cache/out.mp4';
    });

    const result = await new CoreCompilationService({ stallMs: 20 }).compile(asked4k());

    expect(Leclap.cancel).not.toHaveBeenCalled();
    expect(compiles()).toHaveLength(1);
    expect(result).toMatchObject({ success: true });
    expect(result.resolutionFallback).toBeUndefined();
  });

  it('does not trip the watchdog while the render keeps advancing', async () => {
    setOs('android');
    (compileReactNative as unknown as MockFn).mockImplementation(async (...args: unknown[]) => {
      const report = args[3] as (fraction: number) => void;

      for (const fraction of [0.1, 0.3, 0.6, 0.9]) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        report(fraction);
      }

      return '/cache/out.mp4';
    });

    const result = await new CoreCompilationService({ stallMs: 60 }).compile(asked4k());

    expect(Leclap.cancel).not.toHaveBeenCalled();
    expect(compiles()).toHaveLength(1);
    expect(result).toMatchObject({ success: true });
    expect(result.resolutionFallback).toBeUndefined();
  });

  it('does not watch a 1080p render: it is the fallback, nothing is left to fall back to', async () => {
    setOs('android');
    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));

      return '/cache/out.mp4';
    });

    const result = await new CoreCompilationService({ stallMs: 20 }).compile({
      descriptor: { global: { resolution: '1080p' }, sections: [] },
      clips: {},
    } as unknown as CompileInput);

    expect(Leclap.cancel).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: true });
  });

  it('cancels when the abort comes while the retry stages its assets: no render runs', async () => {
    setOs('android');
    const controller = new AbortController();
    let calls = 0;

    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      calls += 1;
      throw engineError('encoder failed');
    });
    // Once the 4K attempt has failed, the retry's staging is where the abort lands.
    (FileSystem.makeDirectoryAsync as unknown as MockFn).mockImplementation(async () => {
      if (calls === 1) controller.abort();

      return null;
    });

    const result = await new CoreCompilationService().compile(asked4k(), { signal: controller.signal });

    expect(calls).toBe(1);
    expect(Leclap.cancel).toHaveBeenCalled();
    expect(result).toMatchObject({ success: false, error: 'Compilation cancelled.' });
    (FileSystem.makeDirectoryAsync as unknown as MockFn).mockResolvedValue(null);
  });

  it('does not retry a cancelled render', async () => {
    setOs('android');
    const controller = new AbortController();

    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      controller.abort();
      throw new Error('cancelled');
    });

    const result = await new CoreCompilationService().compile(asked4k(), { signal: controller.signal });

    expect(compiles()).toHaveLength(1);
    expect(result.success).toBe(false);
  });

  it('does not retry a failed 1080p render', async () => {
    setOs('android');
    (compileReactNative as unknown as MockFn).mockImplementation(async () => {
      throw new Error('boom');
    });

    await new CoreCompilationService().compile({
      descriptor: { global: { resolution: '1080p' }, sections: [] },
      clips: {},
    } as unknown as CompileInput);

    expect(compiles()).toHaveLength(1);
  });
});
