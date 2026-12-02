import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { FilmPlayer } from './film-player';
import { filmAsset, filmLang } from './films';
import { SectionHeading } from './section-heading';
import { usePromoOrientation } from './use-promo-orientation';
import './film.css';

// The film, closing the tour: the 62-second showcase (its short cut, films.ts) in a cinema frame — one idea for this viewport,
// the product proving itself with real renders and real captures. Localized cut and captions.
export const FilmSection = () => {
  const { t, i18n } = useTranslation('home');
  // A phone held upright gets the 9:16 cut in a portrait frame.
  const orientation = usePromoOrientation();
  const film = filmAsset('showcase', i18n.resolvedLanguage, orientation);
  const lang = filmLang(i18n.resolvedLanguage);

  return (
    // The frame's glow breathes past the frame (film-frame.tsx) and the section clips its overflow: the mask fades
    // the section's foot, so on a phone the glow dies away before the edge instead of being cut there into a hard
    // line above the FAQ. The page's own background shows through the fade, the same colour. The fade is the
    // section's bottom padding (the page's `scene` step, pillar-section.tsx) less 0.75rem, so it starts clear of
    // the controls' foot whatever the step resolves to.
    <section
      id="film"
      className="relative overflow-hidden bg-background py-scene text-foreground [mask-image:linear-gradient(to_bottom,black_calc(100%-var(--spacing-scene)+0.75rem),transparent)]"
    >
      {/* In the dark, the light falls on the headline from above; the mask fades it in below the section's top
          edge, so the hero's dark foot flows into it instead of meeting a lit band. A lit page needs no
          projector, and a faint pool of lavender on it only shows its gradient bands, so light mode goes
          without. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 hidden h-2/3 bg-[radial-gradient(55%_60%_at_50%_0%,rgba(124,131,253,0.16),transparent_70%)] [mask-image:linear-gradient(to_bottom,transparent,black_14rem)] dark:block"
      />
      <SectionHeading as="h3" title={t('film.title')} subtitle={t('film.subtitle')} />
      <div className="film-house relative mx-auto w-full max-w-6xl px-4 sm:px-6">
        {/* The house lights: they go down around the frame as it takes the middle of the viewport (film.css). */}
        <div aria-hidden="true" className="film-lights" />
        {/* Keyed by the cut, so a language switch or a turned phone starts the new one fresh (muted, from the top). */}
        <FilmPlayer
          key={film.mp4}
          className={cn('mt-heading-gap', orientation === 'portrait' && 'film-stage-portrait')}
          film={film}
          shape={orientation}
          title={t('film.name')}
          badge={t('film.badge')}
          captionsLabel={t('film.captions')}
          captionsLang={lang}
          labels={{
            play: t('film.play'),
            pause: t('film.pause'),
            captions: t('film.captionsToggle'),
          }}
        />
      </div>
    </section>
  );
};
