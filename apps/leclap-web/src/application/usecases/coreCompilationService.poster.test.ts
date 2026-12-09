// The poster of an export: the video is written back for the engine, the bytes come out as image/webp.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  compile: vi.fn(),
  renderPoster: vi.fn(),
  posterDescriptor: vi.fn(async (descriptor: unknown) => ({ ...(descriptor as object), drawn: true })),
  writeFile: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve()),
  emit: vi.fn(),
  clear: vi.fn(),
  keepAwake: vi.fn(),
  releaseWakeLock: vi.fn(),
}));

vi.mock('@/lib/screen-wake-lock', () => ({ keepScreenAwake: mocks.keepAwake }));

vi.mock('reflect-metadata', () => ({}));
vi.mock('ffmpeg-video-composer/src/browser.ts', () => ({
  compileBrowser: mocks.compile,
  renderPosterBrowser: mocks.renderPoster,
  posterDescriptorBrowser: mocks.posterDescriptor,
  container: { resolve: () => ({ connect: () => ({ emit: mocks.emit }) }) },
}));
vi.mock('ffmpeg-video-composer/src/platform/filesystem/BrowserFilesystemAdapter.ts', () => ({
  default: class {
    clear = mocks.clear;
    ensureDir = vi.fn();
    storeFile = vi.fn();
    writeFile = mocks.writeFile;
    readFile = vi.fn(() => Promise.resolve(new Uint8Array([1, 2, 3])));
    remove = mocks.remove;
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

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
const descriptor = { global: {}, sections: [] };

const result = (poster = { outputPath: '/tmp/build/out.mp4', descriptor, fields: {} }) =>
  ({ blob: new Blob([new Uint8Array([1, 2, 3])]), url: 'blob:out', size: 3, poster }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.keepAwake.mockReturnValue(mocks.releaseWakeLock);
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:out');
});

describe('renderPoster', () => {
  it('carries the output path and the drawn template out of a render', async () => {
    mocks.compile.mockResolvedValue('/tmp/build/out.mp4');

    const rendered = await coreCompilationService.compileVideo(config, vi.fn());

    expect(rendered.poster?.outputPath).toBe('/tmp/build/out.mp4');
    expect(rendered.poster?.descriptor).toMatchObject({ sections: [] });
    expect(rendered.poster?.fields).toEqual({});
  });

  it('writes the video back, renders with the size, and removes the video again', async () => {
    mocks.renderPoster.mockResolvedValue({ bytes: WEBP, at: 1 });

    const poster = await coreCompilationService.renderPoster(result(), 'clip.mp4');

    expect(mocks.writeFile).toHaveBeenCalledWith('/tmp/build/out.mp4', new Uint8Array([1, 2, 3]));
    expect(mocks.posterDescriptor).toHaveBeenCalledWith(descriptor, { fields: {} });
    expect(mocks.renderPoster).toHaveBeenCalledWith(
      '/tmp/build/out.mp4',
      expect.objectContaining({ sections: [], drawn: true }),
      expect.objectContaining({ name: 'clip.mp4', sizeBytes: 3, loadHtmlWasm: expect.any(Function) })
    );
    expect(mocks.remove).toHaveBeenCalledWith('/tmp/build/out.mp4');
    expect(poster.blob.type).toBe('image/webp');
    expect(poster.blob.size).toBe(4);
    expect(poster.warnings).toEqual([]);
  });

  it('hands the engine warnings on', async () => {
    mocks.renderPoster.mockResolvedValue({ bytes: WEBP, at: 1, warnings: ['no footer'] });

    await expect(coreCompilationService.renderPoster(result(), 'clip.mp4')).resolves.toMatchObject({
      warnings: ['no footer'],
    });
  });

  it('rethrows the engine failure and still removes the video', async () => {
    const failure = Object.assign(new Error('no encoder'), { name: 'PosterError', code: 'poster_webp_unavailable' });
    mocks.renderPoster.mockRejectedValue(failure);

    await expect(coreCompilationService.renderPoster(result(), 'clip.mp4')).rejects.toBe(failure);
    expect(mocks.remove).toHaveBeenCalledWith('/tmp/build/out.mp4');
  });

  it('refuses an export with no poster source', async () => {
    await expect(
      coreCompilationService.renderPoster({ ...(result() as object), poster: undefined } as never, 'a')
    ).rejects.toThrow('no poster source');
  });

  it('makes a render started after it wait for it', async () => {
    let finish!: (value: unknown) => void;
    mocks.renderPoster.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    mocks.compile.mockResolvedValue('/tmp/build/out.mp4');

    const poster = coreCompilationService.renderPoster(result(), 'clip.mp4');
    await vi.waitFor(() => expect(mocks.renderPoster).toHaveBeenCalled());
    const render = coreCompilationService.compileVideo(config, vi.fn());
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(mocks.clear).not.toHaveBeenCalled();
    expect(mocks.compile).not.toHaveBeenCalled();

    finish({ bytes: WEBP, at: 1 });
    await Promise.all([poster, render]);
    expect(mocks.compile).toHaveBeenCalledTimes(1);
  });
});
