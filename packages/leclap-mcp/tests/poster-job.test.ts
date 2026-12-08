import { describe, expect, it, vi } from 'vitest';

const renderPosterMock = vi.fn();

vi.mock('ffmpeg-video-composer', async (importActual) => ({
  ...(await importActual<Record<string, unknown>>()),
  renderPoster: (...args: unknown[]) => renderPosterMock(...args),
}));

// The poster moment is read from the expansion the render itself made: same template, same values.
describe('writePoster expansion', () => {
  it('expands a repeat over a declared list field with the values the render gets', async () => {
    const { writePoster } = await import('../src/worker/poster-job');
    const template = {
      global: { fields: { rows: { type: 'list', items: { type: 'object', properties: { t: { type: 'text' } } } } } },
      sections: [
        {
          name: 'row',
          type: 'color_background',
          repeat: { over: 'rows' },
          options: { backgroundColor: '#000000', duration: 1 },
        },
      ],
    };

    renderPosterMock.mockResolvedValue({ path: '/x/output.webp', at: 1 });
    await writePoster(
      '/x/output.mp4',
      template as never,
      { fields: { rows: [{ t: 'a' }, { t: 'b' }, { t: 'c' }] } } as never,
      {}
    );

    const drawn = renderPosterMock.mock.calls[0][1] as { sections: unknown[] };

    expect(drawn.sections).toHaveLength(3);
  });
});
