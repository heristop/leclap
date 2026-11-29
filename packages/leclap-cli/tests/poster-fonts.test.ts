import { describe, expect, it, vi } from 'vitest';

// The poster bar is set in the faces the project brings (global.fonts), read from the same font directories and
// assets directory as the render reads them.
const renderPoster = vi.fn(async (_video: string, _descriptor: unknown, options: { out: string }) => ({
  path: options.out,
  at: 1,
}));

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  renderPoster,
}));
vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readFileSync: () => Buffer.from('webp'),
}));

const { writePoster } = await import('../src/poster');

describe('writePoster', () => {
  it('hands the font directories and the assets directory to the poster', async () => {
    const template = { global: {}, sections: [] };

    await writePoster(
      'out/a.mp4',
      template as never,
      { enabled: true },
      {
        assetsDir: '/p/assets',
        fontDirs: ['/p/node_modules/@fontsource/ubuntu'],
      }
    );

    expect(renderPoster.mock.calls[0][2]).toMatchObject({
      out: 'out/a.webp',
      assetsDir: '/p/assets',
      fontDirs: ['/p/node_modules/@fontsource/ubuntu'],
    });
  });
});
