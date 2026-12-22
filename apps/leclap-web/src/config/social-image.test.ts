import { describe, expect, it } from 'vitest';
import { socialImage } from './social-image.ts';

describe('socialImage', () => {
  it('previews /evidence with the poster of the film it opens on, in the visitor’s cut', () => {
    expect(socialImage('/evidence', 'fr', 'Le film')).toEqual({
      url: 'https://leclap.dev/videos/films/leclap-agentic.fr.webp',
      alt: 'Le film',
      type: 'image/webp',
      width: '1600',
      height: '900',
    });
    expect(socialImage('/evidence', 'de', 'Der Film').url).toBe(
      'https://leclap.dev/videos/films/leclap-agentic.en.webp'
    );
  });

  it('keeps the shared card everywhere else, whatever alt the page passes', () => {
    expect(socialImage('/about', 'fr', 'ignored')).toMatchObject({
      url: 'https://leclap.dev/og-image.jpg',
      width: '1200',
      height: '630',
    });
  });

  it('previews a sample page with its own thumbnail', () => {
    expect(socialImage('/showcase/type-impact').url).toBe('https://leclap.dev/videos/showcase/type-impact.webp');
  });
});
