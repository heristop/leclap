import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/hooks/use-media-query';
import { samplePage } from '@/config/sample-pages';
import { ArrowRight } from '@/presentation/components/icons';
import { PillarSection } from './pillar-section';
import { USE_CASES, sampleHref, type UseCase, type UseCasePoster, type UseCaseTarget } from './use-cases';
import { useLeadFilm, useUseCasePreviews } from './use-case-previews';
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
  target,
  className,
  children,
}: {
  target: UseCaseTarget;
  className: string;
  children: ReactNode;
}) => {
  if (target.page !== undefined) {
    return (
      <Link to={target.page} className={className}>
        {children}
      </Link>
    );
  }

  if (samplePage(target.sample)) {
    return (
      <a href={sampleHref(target.sample)} className={className}>
        {children}
      </a>
    );
  }

  return (
    <Link to={sampleHref(target.sample)} className={className}>
      {children}
    </Link>
  );
};

/** The lead use case, shown large with its film, and the supporting cards around it (use-cases.ts). */
const [LEAD, ...SUPPORTING] = USE_CASES;

/** The supporting cards with an animated preview, in the grid's order (use-case-previews.ts). */
const PREVIEW_IDS = SUPPORTING.filter(({ preview }) => preview).map(({ id }) => id);

/** The strip's last frame is the way on to every other sample, not a use case. */
const SHOWCASE_CARD = 'showcase';

/** One position mark per frame of the strip. */
const STRIP_CARDS = [...USE_CASES.map(({ id }) => id), SHOWCASE_CARD];

/** Under 640 px the cards run as one swipeable strip (use-cases.css); from there up they are a grid. */
const STRIP_QUERY = '(max-width: 639.98px)';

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

/** The lead's film over its poster: fetched and played only while the screen is in view (use-case-previews.ts). */
const LeadFilm = ({ src }: { src: string }) => {
  const video = useRef<HTMLVideoElement>(null);
  const playing = useLeadFilm(video);

  return (
    <video
      ref={video}
      src={src}
      width={960}
      height={540}
      preload="none"
      muted
      loop
      playsInline
      disablePictureInPicture
      aria-hidden="true"
      tabIndex={-1}
      className={cn(
        'use-case-poster use-case-preview pointer-events-none absolute inset-0 size-full object-cover',
        playing && 'is-playing'
      )}
    />
  );
};

/** A card's screen. It gives slightly under a press, so a touch is answered before the page changes. */
const SCREEN =
  'use-case-screen relative isolate aspect-video overflow-hidden rounded-xl bg-player-ink shadow-lg shadow-brand-900/10 ring-1 ring-foreground/10';

const CARD_LINK =
  'group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary';

/** One frame of the strip on a phone (84% wide, so the next one shows), a grid cell from 640 px. */
const CARD = 'use-case w-[84%] shrink-0 snap-center sm:w-auto';

// What people build with it: one card per job, each showing a real render and opening it. One leads: the agent's own job, set large with its film and the section's one written call to
// action. The others support it at one size, and the whole card is their link: eight identical calls to
// action in a grid read as noise, and the title taking the brand colour on hover already says it opens. The way on to
// the showcase is the strip's last frame, and a line of its own under the grid, whose rows the cards fill.
// On a phone the cards are one strip of film to swipe, the next frame always showing at the edge and the position
// marked underneath, so each render is seen at nearly the screen's width. From 640 px they are a grid, and settle
// as they cross into view (use-cases.css). Each supporting card shows its still poster; the one under the pointer,
// at the strip's centre, or in turn in the grid, plays a short loop of the same render (use-case-previews.ts).
export const UseCasesSection = () => {
  const { t } = useTranslation('home');
  const { t: links } = useTranslation('showcase');
  const strip = useMediaQuery(STRIP_QUERY);
  const { listRef, active, centred, rest, leave } = useUseCasePreviews(PREVIEW_IDS, { strip });
  const current = centred ?? LEAD.id;

  return (
    <PillarSection
      id="use-cases"
      title={t('useCases.title')}
      subtitle={t('useCases.subtitle')}
      intro={
        <>
          <ul
            ref={listRef}
            className="use-case-strip -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 py-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-x-5 sm:gap-y-10 sm:overflow-visible sm:p-0 lg:grid-cols-4 lg:gap-y-12"
          >
            <li className={cn(CARD, 'sm:col-span-2 lg:col-span-4')} data-card-id={LEAD.id}>
              <CardLink target={LEAD} className={cn(CARD_LINK, 'lg:grid lg:grid-cols-12 lg:items-center lg:gap-x-12')}>
                <div className={cn(SCREEN, 'lg:col-span-7')}>
                  <Media posters={LEAD.posters} playing={false} />
                  {LEAD.film && <LeadFilm src={LEAD.film} />}
                </div>
                <div className="lg:col-span-5">
                  <h3 className="mt-3 font-display text-base font-bold uppercase leading-tight tracking-[0.02em] text-balance transition-colors group-hover:text-brand-700 sm:mt-5 sm:text-2xl lg:mt-0 lg:text-4xl lg:leading-[1.05] lg:tracking-normal dark:group-hover:text-brand-300">
                    {t(`useCases.items.${LEAD.id}.title`)}
                  </h3>
                  <p className="mt-1.5 max-w-[46ch] text-sm leading-relaxed text-gray-400 text-pretty sm:mt-2 sm:text-base lg:mt-4 lg:text-lg">
                    {withCommand(t(`useCases.items.${LEAD.id}.body`))}
                  </p>
                  <span className="mt-1 inline-flex min-h-11 items-center gap-1.5 font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-4 transition-colors group-hover:decoration-current sm:mt-2 lg:mt-4 dark:text-brand-300 dark:decoration-brand-300/30 [&_svg]:size-4">
                    {links('evidenceLinks.home')}
                    <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </CardLink>
            </li>
            {SUPPORTING.map((useCase, index) => {
              const { id, posters, preview } = useCase;

              return (
                <li
                  key={id}
                  className={CARD}
                  style={{ '--column': index % 4 } as CSSProperties}
                  data-card-id={id}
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
                  <CardLink target={useCase} className={CARD_LINK}>
                    <div className={SCREEN}>
                      <Media posters={posters} preview={preview} playing={active === id} />
                    </div>
                    {/* Two lines are held for every title, so a row's descriptions start on one line
                      whether its titles wrap or not. */}
                    <h3 className="mt-3 font-display text-base font-bold uppercase leading-tight tracking-[0.02em] text-balance transition-colors group-hover:text-brand-700 sm:mt-4 sm:min-h-[2lh] sm:text-lg dark:group-hover:text-brand-300">
                      {t(`useCases.items.${id}.title`)}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-gray-400 text-pretty sm:text-[0.9375rem]">
                      {withCommand(t(`useCases.items.${id}.body`))}
                    </p>
                  </CardLink>
                </li>
              );
            })}
            <li className={cn(CARD, 'sm:col-span-full sm:justify-self-center')} data-card-id={SHOWCASE_CARD}>
              <Link to="/showcase" className={CARD_LINK}>
                <span className="use-case-screen flex aspect-video items-center justify-center rounded-xl bg-surface px-4 text-center font-display text-base font-bold uppercase leading-tight tracking-[0.02em] text-brand-700 ring-1 ring-foreground/10 transition-colors group-hover:ring-brand-500/60 sm:aspect-auto sm:min-h-14 sm:rounded-full sm:px-8 sm:text-lg dark:text-brand-300">
                  {/* The arrow is set in the line, so a wrapped label carries it on its last word. */}
                  <span className="text-balance [&_svg]:ml-2 [&_svg]:inline-block [&_svg]:size-5 [&_svg]:align-[-0.15em]">
                    {t('useCases.showcaseLink')}
                    <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
                  </span>
                </span>
              </Link>
            </li>
          </ul>
          {/* Where the strip stands, for the eye only: the links themselves are the way through it. */}
          <div aria-hidden="true" className="mt-2 flex justify-center gap-1.5 sm:hidden">
            {STRIP_CARDS.map((id) => (
              <span key={id} className={cn('use-case-mark', id === current && 'is-current')} />
            ))}
          </div>
        </>
      }
    />
  );
};
