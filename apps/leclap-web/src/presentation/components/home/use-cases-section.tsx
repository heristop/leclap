import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { samplePage } from '@/config/sample-pages';
import { ArrowRight } from '@/presentation/components/icons';
import { PillarSection } from './pillar-section';
import { USE_CASES, sampleHref, type UseCase, type UseCasePoster } from './use-cases';
import { useUseCasePreviews } from './use-case-previews';
import './use-cases.css';

/** The one command a card quotes stays on one line: a break after `--` would read as a different flag. */
const COMMAND = 'leclap render --set';

const withCommand = (text: string): ReactNode => {
  const at = text.indexOf(COMMAND);

  if (at === -1) return text;

  return (
    <>
      {text.slice(0, at)}
      <code className="font-mono text-[0.8125rem] whitespace-nowrap text-foreground/80">{COMMAND}</code>
      {text.slice(at + COMMAND.length)}
    </>
  );
};

const ASPECT: Record<UseCasePoster['shape'], string> = {
  landscape: 'aspect-video',
  portrait: 'aspect-[9/16]',
  square: 'aspect-square',
};

/**
 * A use case with a page of its own opens it in the visitor's language; a sample with a watch page is a plain
 * document link (the pages are English); the others open the dialog.
 */
const CardLink = ({
  sample,
  page,
  className,
  children,
}: {
  sample: string;
  page?: string;
  className: string;
  children: ReactNode;
}) => {
  if (page) {
    return (
      <Link to={page} className={className}>
        {children}
      </Link>
    );
  }

  if (samplePage(sample)) {
    return (
      <a href={sampleHref(sample)} className={className}>
        {children}
      </a>
    );
  }

  return (
    <Link to={sampleHref(sample)} className={className}>
      {children}
    </Link>
  );
};

/** The cards with an animated preview, in the grid's order (use-case-previews.ts). */
const PREVIEW_IDS = USE_CASES.filter(({ preview }) => preview).map(({ id }) => id);

/** The preview fades over the poster once it has loaded, and fades back out before it leaves the page. */
const FADE_MS = 280;

/**
 * A card's animated preview, laid over its poster only while the card plays. It is not in the page until then,
 * so nothing is fetched or decoded for a card at rest, and it leaves the page again a fade after the card stops:
 * an animated image that is merely transparent would keep decoding.
 */
const Preview = ({ src, playing }: { src: string; playing: boolean }) => {
  const [present, setPresent] = useState(false);
  const [loaded, setLoaded] = useState(false);

  if (playing && !present) setPresent(true);

  useEffect(() => {
    if (playing || !present) return () => {};

    const timer = setTimeout(() => {
      setPresent(false);
      setLoaded(false);
    }, FADE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [playing, present]);

  if (!present) return null;

  return (
    <img
      src={src}
      alt=""
      width={416}
      height={234}
      decoding="async"
      fetchPriority="low"
      onLoad={() => {
        setLoaded(true);
      }}
      className={cn(
        'use-case-poster use-case-preview absolute inset-0 size-full object-cover',
        loaded && playing && 'is-playing'
      )}
    />
  );
};

/** One poster fills the screen; the formats card sets its three cuts side by side at one height instead. */
const Media = ({ posters, preview, playing }: Pick<UseCase, 'posters' | 'preview'> & { playing: boolean }) => {
  if (posters.length === 1) {
    const [{ src }] = posters;

    return (
      <>
        <img
          src={src}
          alt=""
          width={720}
          height={405}
          loading="lazy"
          decoding="async"
          className="use-case-poster absolute inset-0 size-full object-cover"
        />
        {preview && <Preview src={preview} playing={playing} />}
      </>
    );
  }

  return (
    <div className="use-case-poster absolute inset-0 flex items-center justify-center gap-[3%] px-[6%]">
      {posters.map(({ src, shape }) => (
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          className={cn('h-[46%] w-auto rounded-[3px] object-cover ring-1 ring-player-fg/20', ASPECT[shape])}
        />
      ))}
    </div>
  );
};

// What people build with it: one card per job the showcase already renders, each showing that render and
// opening it. The whole card is the link, so it carries no "open" line of its own: eight identical calls to action
// in a grid read as noise, and the title taking the brand colour on hover already says it opens.
// The cards settle as they cross into view (use-cases.css), a quieter echo of the concept moment above, and stand
// finished at rest. Each shows its still poster; the one under the pointer, or in turn on a touch screen, plays a
// short loop of the same render (use-case-previews.ts).
export const UseCasesSection = () => {
  const { t } = useTranslation('home');
  const { t: links } = useTranslation('showcase');
  const { listRef, active, rest, leave } = useUseCasePreviews(PREVIEW_IDS);

  return (
    <PillarSection
      id="use-cases"
      title={t('useCases.title')}
      subtitle={t('useCases.subtitle')}
      intro={
        <>
          <ul ref={listRef} className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 lg:grid-cols-4">
            {USE_CASES.map(({ id, sample, posters, preview, page }, index) => (
              <li
                key={id}
                className="use-case"
                style={{ '--column': index % 4 } as CSSProperties}
                data-preview-id={preview ? id : undefined}
                onPointerEnter={() => {
                  rest(id);
                }}
                onPointerLeave={leave}
                onFocus={() => {
                  rest(id);
                }}
                onBlur={leave}
              >
                <CardLink
                  sample={sample}
                  page={page}
                  className="group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
                >
                  <div className="relative isolate aspect-video overflow-hidden rounded-xl bg-player-ink shadow-lg shadow-brand-900/10 ring-1 ring-foreground/10">
                    <Media posters={posters} preview={preview} playing={active === id} />
                  </div>
                  {/* Two lines are held for every title, so a row's descriptions start on one line
                      whether its titles wrap or not. */}
                  <h3 className="mt-3 font-display text-base font-bold uppercase leading-tight tracking-[0.02em] text-balance transition-colors group-hover:text-brand-700 sm:mt-4 sm:text-lg min-h-[2lh] dark:group-hover:text-brand-300">
                    {t(`useCases.items.${id}.title`)}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-gray-400 text-pretty sm:text-[0.9375rem]">
                    {withCommand(t(`useCases.items.${id}.body`))}
                  </p>
                </CardLink>
              </li>
            ))}
          </ul>
          <p className="mt-12 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-center">
            <Link
              to="/evidence"
              className="group inline-flex min-h-11 items-center gap-1.5 rounded px-2 font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-4 transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:text-brand-300 dark:decoration-brand-300/30 [&_svg]:size-4"
            >
              {links('evidenceLinks.home')}
              <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              to="/showcase"
              className="group inline-flex min-h-11 items-center gap-1.5 rounded px-2 font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-4 transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:text-brand-300 dark:decoration-brand-300/30 [&_svg]:size-4"
            >
              {t('useCases.showcaseLink')}
              <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
            </Link>
          </p>
        </>
      }
    />
  );
};
