import { afterEach, describe, expect, it, vi } from 'vitest';

const compileMock = vi.fn();
const renderPosterMock = vi.fn();

class PosterError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
  }
}

vi.mock('ffmpeg-video-composer', () => ({
  compile: (...args: unknown[]) => compileMock(...args),
  container: { resolve: vi.fn() },
  expandSectionsSafe: (template: unknown) => ({ ok: true, data: { expanded: template } }),
  resolveFormat: (descriptor: unknown) => ({ descriptor }),
  renderPoster: (...args: unknown[]) => renderPosterMock(...args),
  PosterError,
}));

// The poster is written by the render worker, after a good compile, from the template as drawn. The worker
// answers over IPC only, so the test stands in for the channel.
describe('render worker poster', () => {
  const originalSend = process.send;
  const originalListeners = new Set(process.listeners('message'));
  const originalTerm = new Set(process.listeners('SIGTERM'));

  afterEach(() => {
    process.send = originalSend;
    for (const listener of process.listeners('SIGTERM')) {
      if (!originalTerm.has(listener)) process.removeListener('SIGTERM', listener);
    }
    for (const listener of process.listeners('message')) {
      if (!originalListeners.has(listener)) process.removeListener('message', listener);
    }
    renderPosterMock.mockReset();
    vi.restoreAllMocks();
  });

  async function run(
    job: Record<string, unknown>,
    options: { infosFail?: boolean } = {}
  ): Promise<Record<string, unknown>> {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const output = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-worker-')), 'output.mp4');

    fs.writeFileSync(output, 'mp4');
    vi.resetModules();
    const { container } = await import('ffmpeg-video-composer');

    vi.mocked(container.resolve).mockReturnValue({
      getInfos: async () => {
        if (options.infosFail) throw new Error('unreadable');

        return { duration: 1 };
      },
    } as never);
    compileMock.mockImplementation(async () => output);
    vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const sent = new Promise<Record<string, unknown>>((resolve) => {
      process.send = ((message: Record<string, unknown>, _h: unknown, _o: unknown, callback?: () => void) => {
        callback?.();
        resolve(message);

        return true;
      }) as typeof process.send;
    });

    await import('../src/worker/renderWorker');
    process.emit('message', job as never, undefined);

    return sent;
  }

  it('keeps the render ok and reports a PosterError as a warning', async () => {
    renderPosterMock.mockRejectedValue(new PosterError('no libwebp', 'poster_webp_unavailable'));

    const result = await run({ projectConfig: {}, template: {}, poster: {} });

    expect(result).toMatchObject({ ok: true, posterWarnings: ['poster_webp_unavailable: no libwebp'] });
    expect(result).not.toHaveProperty('posterPath');
  });

  it('writes the poster beside the video after a good compile', async () => {
    renderPosterMock.mockResolvedValue({ path: '/x/output.webp', at: 0.5, warnings: ['clamped'] });

    const result = await run({ projectConfig: { assetsDir: '/a', fontDirs: ['/f'] }, template: {}, poster: { at: 9 } });

    expect(result).toMatchObject({
      ok: true,
      posterPath: '/x/output.webp',
      posterAt: 0.5,
      posterWarnings: ['clamped'],
    });
    expect(renderPosterMock).toHaveBeenCalledWith(
      expect.stringMatching(/output\.mp4$/),
      expect.anything(),
      expect.objectContaining({ at: 9, out: expect.stringMatching(/output\.webp$/), assetsDir: '/a', fontDirs: ['/f'] })
    );
  });

  it('does not write a poster for an output it could not describe', async () => {
    const result = await run({ projectConfig: {}, template: {}, poster: {} }, { infosFail: true });

    expect(result).toMatchObject({ ok: false });
    expect(renderPosterMock).not.toHaveBeenCalled();
  });

  it('writes no poster unless the job asks for one', async () => {
    const result = await run({ projectConfig: {}, template: {} });

    expect(result).toMatchObject({ ok: true });
    expect(result).not.toHaveProperty('posterPath');
    expect(renderPosterMock).not.toHaveBeenCalled();
  });
});

describe('writePoster', () => {
  afterEach(() => renderPosterMock.mockReset());

  it('reads the moment from the expanded template, not the authored one', async () => {
    const { writePoster } = await import('../src/worker/poster-job');

    renderPosterMock.mockResolvedValue({ path: '/x/output.webp', at: 1 });

    await writePoster('/x/output.mp4', { sections: [] } as never, { fields: { a: 1 } } as never, {});

    expect(renderPosterMock.mock.calls[0][1]).toEqual({ expanded: { sections: [] } });
  });

  it('reports a failure that is not a PosterError as poster_failed', async () => {
    const { writePoster } = await import('../src/worker/poster-job');

    renderPosterMock.mockRejectedValue(new Error('boom'));

    await expect(writePoster('/x/output.mp4', {} as never, {} as never, {})).resolves.toEqual({
      posterWarnings: ['poster_failed: boom'],
    });
  });
});
