import { describe, expect, it, vi } from 'vitest';
import type * as Engine from 'ffmpeg-video-composer';
import type * as NodeFs from 'node:fs';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';

const renderPoster = vi.fn(async (_video: string, _descriptor: unknown, options: { out: string }) => ({
  path: options.out,
  at: 1,
}));

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  renderPoster: (...args: Parameters<typeof renderPoster>) => renderPoster(...args),
}));

vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof NodeFs>()),
  readFileSync: () => Buffer.from('webp'),
}));

const { writePoster } = await import('../src/poster');

// A poster moment that differs per format: the poster must read the composition the render drew.
const template = {
  global: { orientation: 'landscape', poster: { at: { $format: { landscape: 1, portrait: 3 } } } },
  sections: [{ name: 'a', type: 'color_background', options: { duration: 4 } }],
} as unknown as TemplateDescriptor;

describe('writePoster', () => {
  it('reads the template in the format the render selected', async () => {
    await writePoster('/tmp/out-portrait.mp4', template, { enabled: true }, { format: 'portrait' });

    const descriptor = renderPoster.mock.calls[0][1] as { global: { orientation: string; poster: { at: unknown } } };

    expect(descriptor.global.orientation).toBe('portrait');
    expect(descriptor.global.poster.at).toBe(3);
  });

  it('refuses to write the poster over a file the render reads', async () => {
    renderPoster.mockClear();

    await expect(
      writePoster('/work/raw/after.mp4', template, { enabled: true }, { trustedFiles: ['/work/raw/after.webp'] })
    ).rejects.toThrow(/--poster .*after\.webp is also an input of this render/);
    expect(renderPoster).not.toHaveBeenCalled();
  });
});
