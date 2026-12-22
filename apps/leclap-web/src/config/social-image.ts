import { filmAsset } from '../presentation/components/home/films.ts';
import { SAMPLE_PAGES } from './sample-pages.ts';
import { SITE_URL } from './site.ts';

const SHARED_CARD = {
  url: `${SITE_URL}/og-image.jpg`,
  alt: 'Clappy, the LeClap mascot, beside the LeClap wordmark: deterministic video engine for AI agents',
  type: 'image/jpeg',
  width: '1200',
  height: '630',
};

/**
 * The preview card of a route, shared by prerendering and SPA navigation so a previous page's preview cannot leak.
 * A sample page shows its own thumbnail; /evidence the poster of the film it opens on, in the cut its language
 * plays, with the localized `alt` its page passes; every other route the shared card.
 */
export function socialImage(route: string, lang = 'en', alt?: string) {
  const sample = SAMPLE_PAGES.find(({ path }) => path === route);

  if (sample) {
    return {
      url: `${SITE_URL}/videos/showcase/${sample.id}.webp`,
      alt: sample.title,
      type: 'image/webp',
      width: '720',
      height: '405',
    };
  }

  if (route !== '/evidence') return SHARED_CARD;

  return {
    url: `${SITE_URL}${filmAsset('agentic', lang).poster}`,
    alt: alt ?? SHARED_CARD.alt,
    type: 'image/webp',
    width: '1600',
    height: '900',
  };
}
