import { samplePage } from '@/config/sample-pages';

// What people build with LeClap. Each card shows a real render and opens it: a sample of
// examples/showcase/catalog.json, whose template can be downloaded, or the page of the site that tells the use case in
// full. The titles and lines live under `home.useCases.items.<id>`.
export interface UseCasePoster {
  src: string;
  /** The frame's shape, so the card reserves its space before the image arrives. */
  shape: 'landscape' | 'portrait' | 'square';
}

/** What a card opens: a showcase sample, or a page of the site. */
export type UseCaseTarget = { sample: string; page?: undefined } | { page: string; sample?: undefined };

export type UseCase = UseCaseTarget & {
  id: string;
  posters: readonly UseCasePoster[];
  /**
   * A short silent loop cut from the card's own render (public/images/use-cases/, about three seconds of the
   * sample's `/videos/showcase/<sample>.mp4`, or of the page's film, as an animated WebP). The card fetches it only once it plays
   * (use-case-previews.ts); the poster stays the image the page loads.
   */
  preview?: string;
  /**
   * The lead card plays a film instead of a preview: it is shown large enough that a preview's 416 px would go
   * soft. Fetched only once it plays.
   */
  film?: string;
};

const poster = (sample: string): UseCasePoster[] => [{ src: `/videos/showcase/${sample}.webp`, shape: 'landscape' }];

const preview = (sample: string): string => `/images/use-cases/${sample}-loop.webp`;

// The first is the lead: the hero sells the engine to agents, so the agent's own job is the one shown large.
export const USE_CASES: readonly UseCase[] = [
  {
    id: 'evidence',
    // Seven seconds of the demo shop's change, both sides then the freeze, looped: the `pr-evidence` sample's film spends
    // most of its length on title cards. Made by .github/pr-media/site-video-polish/make-media.sh.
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
  {
    id: 'autotrim',
    // The words and the waveform of /autotrim's film, without its speaker, so the card shows no one to credit. Made by
    // .github/pr-media/web-autotrim-page/use-case-loop.sh.
    posters: [{ src: '/images/use-cases/autotrim.webp', shape: 'landscape' }],
    preview: preview('autotrim'),
    page: '/autotrim',
  },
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
