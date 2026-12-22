import { samplePage } from '@/config/sample-pages';

// What people build with LeClap, as the samples in examples/showcase/catalog.json already render it. Each card
// shows one of those renders and links to it, so every claim on the card can be watched and its template
// downloaded. The titles and lines live under `home.useCases.items.<id>`.
export interface UseCasePoster {
  src: string;
  /** The frame's shape, so the card reserves its space before the image arrives. */
  shape: 'landscape' | 'portrait' | 'square';
}

export interface UseCase {
  id: string;
  /** The showcase sample the card shows and opens. */
  sample: string;
  posters: readonly UseCasePoster[];
  /**
   * A short silent loop cut from the sample's own render (public/images/use-cases/, about three seconds of
   * `/videos/showcase/<sample>.mp4` as an animated WebP). The card fetches it only once it plays
   * (use-case-previews.ts); the poster stays the image the page loads.
   */
  preview?: string;
  /**
   * The lead card plays a film instead of a preview: it is shown large enough that a preview's 416 px would go
   * soft. Fetched only once it plays.
   */
  film?: string;
  /** A page of the site that tells this use case in full; the card opens it instead of the sample. */
  page?: string;
}

const poster = (sample: string): UseCasePoster[] => [{ src: `/videos/showcase/${sample}.webp`, shape: 'landscape' }];

const preview = (sample: string): string => `/images/use-cases/${sample}-loop.webp`;

// The first is the lead: the hero sells the engine to agents, so the agent's own job is the one shown large.
export const USE_CASES: readonly UseCase[] = [
  {
    id: 'evidence',
    sample: 'pr-evidence',
    // Seven seconds of the demo shop's change, both sides then the freeze, looped: the sample's own film spends most of
    // its length on title cards. Made by .github/pr-media/site-video-polish/make-media.sh.
    posters: [{ src: '/videos/home/evidence/shop-123-loop.webp', shape: 'landscape' }],
    film: '/videos/home/evidence/shop-123-loop.mp4',
    page: '/evidence',
  },
  { id: 'promo', sample: 'web-app-promo', posters: poster('web-app-promo'), preview: preview('web-app-promo') },
  {
    id: 'formats',
    sample: 'formats',
    // The same frame of examples/motion-design/formats.json in its three compositions, as the sample
    // renders them: the card shows the claim instead of one of the three cuts. It has no animated preview: the
    // sample's 16:9 render shows one cut, and would replace the three shapes the card is there to show.
    posters: [
      { src: '/images/concept/formats-landscape.webp', shape: 'landscape' },
      { src: '/images/concept/formats-portrait.webp', shape: 'portrait' },
      { src: '/images/concept/formats-square.webp', shape: 'square' },
    ],
  },
  { id: 'listing', sample: 'html-card', posters: poster('html-card'), preview: preview('html-card') },
  { id: 'speaker', sample: 'html-speaker', posters: poster('html-speaker'), preview: preview('html-speaker') },
  { id: 'captions', sample: 'word-captions', posters: poster('word-captions'), preview: preview('word-captions') },
  { id: 'data', sample: 'html-stats', posters: poster('html-stats'), preview: preview('html-stats') },
  {
    id: 'device',
    sample: 'present-yourself',
    posters: poster('present-yourself'),
    preview: preview('present-yourself'),
  },
];

/** A sample with its own watch page opens there; the others open in the showcase's dialog. */
export const sampleHref = (sample: string): string => samplePage(sample)?.path ?? `/showcase?sample=${sample}`;
