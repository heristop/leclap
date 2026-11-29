// The optional AbortSignal of compileVideo: what it can stop and how the render reports it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  compile: vi.fn(),
  emit: vi.fn(),
  clear: vi.fn(),
  keepAwake: vi.fn(),
  releaseWakeLock: vi.fn(),
}));

vi.mock('@/lib/screen-wake-lock', () => ({ keepScreenAwake: mocks.keepAwake }));

vi.mock('reflect-metadata', () => ({}));
vi.mock('ffmpeg-video-composer/src/browser.ts', () => ({
  compileBrowser: mocks.compile,
  container: { resolve: () => ({ connect: () => ({ emit: mocks.emit }) }) },
}));
vi.mock('ffmpeg-video-composer/src/platform/filesystem/BrowserFilesystemAdapter.ts', () => ({
  default: class {
    clear = mocks.clear;
    ensureDir = vi.fn();
    storeFile = vi.fn();
    writeFile = vi.fn();
    readFile = vi.fn(() => Promise.resolve(new Uint8Array([1, 2, 3])));
    remove = vi.fn();
  },
}));
vi.mock('@leclap/creative-kit/fonts', () => ({ FONTS: [] }));
vi.mock('@leclap/creative-kit/render-quips', () => ({ renderQuip: () => '' }));
vi.mock('@/services/templateService', () => ({}));
vi.mock('@/lib/logger', () => ({
  compilationLogger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), success: vi.fn() },
}));
vi.mock('@/domain/valueObjects/videoEdits', () => ({ applyVideoEdits: vi.fn() }));
vi.mock('@/infrastructure/ffmpeg-core', () => ({ loadSelfHostedCore: vi.fn() }));
vi.mock('@/infrastructure/html-engine', () => ({ loadSelfHostedHtmlWasm: vi.fn() }));
vi.mock('@/services/browserMediaService', () => ({ browserMediaService: {} }));
vi.mock('@/application/usecases/materializeTemplateMedia', () => ({ materializeTemplateMedia: vi.fn() }));
vi.mock('@/application/usecases/applyMediaChoices', () => ({ applyMediaChoices: vi.fn() }));
vi.mock('@/application/usecases/musicBeats', () => ({ analyzeMusicInBrowser: vi.fn() }));
// The kit's real expansion, with no catalog partials: the compile must hand it the parsed answers.
vi.mock('@/services/templatePartialService', async () => {
  const kit = await import('@leclap/creative-kit/partials');

  return {
    materializeTemplatePartials: (descriptor: never, _local: unknown, values?: Record<string, unknown>) =>
      kit.expandPartialsWithRegistry(descriptor, [], values),
  };
});

const { coreCompilationService } = await import('./coreCompilationService');

const config = {
  template: { id: 't', descriptor: { global: {}, sections: [] } },
  formData: {},
  files: [],
} as unknown as Parameters<typeof coreCompilationService.compileVideo>[0];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.keepAwake.mockReturnValue(mocks.releaseWakeLock);
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:out');
});

describe('compileVideo abort signal', () => {
  it('renders normally without a signal', async () => {
    mocks.compile.mockResolvedValue('/tmp/build/out.mp4');

    await expect(coreCompilationService.compileVideo(config, vi.fn())).resolves.toMatchObject({ url: 'blob:out' });
    expect(mocks.keepAwake).toHaveBeenCalledTimes(1);
    expect(mocks.releaseWakeLock).toHaveBeenCalledTimes(1);
  });

  it('hands the engine the self-hosted ffmpeg core and html rasteriser', async () => {
    const { loadSelfHostedCore } = await import('@/infrastructure/ffmpeg-core');
    const { loadSelfHostedHtmlWasm } = await import('@/infrastructure/html-engine');
    mocks.compile.mockResolvedValue('/tmp/build/out.mp4');

    await coreCompilationService.compileVideo(config, vi.fn());

    expect(mocks.compile.mock.calls[0][3]).toEqual({
      loadFFmpegCore: loadSelfHostedCore,
      loadHtmlWasm: loadSelfHostedHtmlWasm,
    });
  });

  it('stops before touching the filesystem when aborted up front', async () => {
    const abort = new AbortController();
    abort.abort();

    await expect(coreCompilationService.compileVideo(config, vi.fn(), abort.signal)).rejects.toMatchObject({
      failure: { kind: 'stopped' },
    });
    expect(mocks.clear).not.toHaveBeenCalled();
    expect(mocks.compile).not.toHaveBeenCalled();
  });

  it('tells the engine to stop when aborted mid-compile, and reports stopped', async () => {
    const abort = new AbortController();
    mocks.compile.mockImplementation(() => {
      abort.abort();

      // The director halts at its next segment boundary and hands back no output.
      return Promise.resolve(undefined);
    });

    await expect(coreCompilationService.compileVideo(config, vi.fn(), abort.signal)).rejects.toMatchObject({
      failure: { kind: 'stopped' },
    });
    expect(mocks.emit).toHaveBeenCalledWith('task-cancelled');
    expect(mocks.releaseWakeLock).toHaveBeenCalledTimes(1);
  });

  it('ignores an abort after the render finished', async () => {
    const abort = new AbortController();
    mocks.compile.mockResolvedValue('/tmp/build/out.mp4');

    await expect(coreCompilationService.compileVideo(config, vi.fn(), abort.signal)).resolves.toMatchObject({
      url: 'blob:out',
    });
    abort.abort();
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});

it('releases the screen lock when compilation fails', async () => {
  mocks.compile.mockRejectedValue(new Error('Render failed'));
  await expect(coreCompilationService.compileVideo(config, vi.fn())).rejects.toThrow();
  expect(mocks.releaseWakeLock).toHaveBeenCalledTimes(1);
});

describe('compileVideo answers', () => {
  it('expands a repeat over a list field the viewer filled', async () => {
    mocks.compile.mockResolvedValue('/tmp/build/out.mp4');
    const listed = {
      ...config,
      template: {
        id: 't',
        descriptor: {
          global: { fields: { rows: { type: 'list', items: { type: 'text' } } } },
          sections: [
            {
              name: 'row',
              type: 'color_background',
              repeat: { over: 'rows' },
              caption: { text: { en: '{{ item }}' } },
              options: { duration: 1, backgroundColor: '#000000' },
            },
          ],
        },
      },
      formData: { rows: '["x","y"]' },
    } as unknown as typeof config;

    await coreCompilationService.compileVideo(listed, vi.fn());

    const sections = (JSON.stringify(mocks.compile.mock.calls[0]).match(/"caption":\{"text":\{"en":"[xy]"/g) ?? [])
      .length;

    expect(sections).toBe(2);
  });
});
