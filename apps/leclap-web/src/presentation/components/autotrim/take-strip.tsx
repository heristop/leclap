import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { subscribe } from '@/lib/ticker';
import { useScrollDriver } from '@/presentation/components/home/use-scroll-driver';
import { SegmentedControl } from '@/presentation/components/ui';
import { AUTOTRIM_DEMO } from './autotrim-demo';
import { AUTOTRIM_TAKE } from './autotrim-take';
import { ClipCredits } from './clip-credits';
import { JoinBench } from './join-bench';
import { FOLD_RANGE, foldProgress } from './take-strip.logic';
import { keptParts, levelPath, spokenWords } from './take.logic';
import './take-strip.css';

const { cuts, duration, levels, rate, words } = AUTOTRIM_TAKE;
/** The whole take shows one bar for this many levels, the loudest of them. */
const POOL = 3;
const OVERVIEW = Array.from({ length: Math.ceil(levels.before.length / POOL) }, (_, index) =>
  Math.max(...levels.before.slice(index * POOL, (index + 1) * POOL))
);
const PARTS = keptParts(cuts, duration);
const SPOKEN = spokenWords(words, cuts);

const heard = (trimmed: boolean): string =>
  SPOKEN.filter(({ cut }) => !trimmed || cut === undefined)
    .map(({ text }) => text)
    .join(' ');

/** Until the visitor picks a side, the scroll folds the take; after, their choice holds. */
type Mode = 'scroll' | 'chosen';

/**
 * A real interview and the cuts autotrim made in it, to scale, over a bench where each join can be heard.
 * `--fold` (0 as filmed, 1 autotrimmed) draws the whole strip, driven by the scroll until the visitor picks a side.
 * The frame loop reads the same window even where a CSS timeline drives the fold: React needs it for the toggle and
 * the spoken line, and a CSS timeline cannot tell it.
 */
export const TakeStrip = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.strip' });
  const driver = useScrollDriver();
  const ref = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<Mode>('scroll');
  const [trimmed, setTrimmed] = useState(false);
  const [selected, setSelected] = useState(0);
  const scrubbing = driver !== null && mode === 'scroll';

  useEffect(() => {
    const element = ref.current;

    if (!element || !scrubbing) return () => {};

    const unsubscribe = subscribe(() => {
      const fold = foldProgress(element.getBoundingClientRect(), globalThis.innerHeight);

      if (driver === 'js') element.style.setProperty('--fold-scroll', fold.toFixed(4));

      setTrimmed(fold >= 0.5);
    });

    return () => {
      unsubscribe();
      element.style.removeProperty('--fold-scroll');
    };
  }, [driver, scrubbing]);

  const choose = (value: string) => {
    setMode('chosen');
    setTrimmed(value === 'after');
  };

  const scrubStyle = driver === 'css' ? { animationRange: FOLD_RANGE } : {};
  const style = (scrubbing ? scrubStyle : { '--fold': trimmed ? 1 : 0 }) as CSSProperties;

  return (
    <figure
      ref={ref}
      data-cut={trimmed}
      data-scrub={scrubbing ? driver : undefined}
      style={style}
      className="take-strip relative mx-auto w-full max-w-4xl overflow-hidden rounded-3xl bg-player-ink p-4 text-player-fg shadow-lg shadow-brand-900/15 ring-1 ring-foreground/10 sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-display text-sm font-semibold uppercase tracking-[0.18em] text-player-fg/70">
          {t(trimmed ? 'statusAfter' : 'statusBefore', { count: cuts.length })}
        </p>
        <SegmentedControl
          ariaLabel={t('toggle')}
          value={trimmed ? 'after' : 'before'}
          onChange={choose}
          options={[
            { value: 'before', label: t('before') },
            { value: 'after', label: t('after') },
          ]}
          classNames={{
            track: 'bg-player-fg/10 ring-player-fg/15',
            thumb: 'bg-player-fg',
            active: 'text-player-ink',
            inactive: 'text-player-fg/75 hover:text-player-fg',
            button:
              'min-h-11 px-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300',
          }}
        />
      </div>

      <div aria-hidden="true" className="mt-6 flex h-24 sm:h-28">
        {PARTS.map(({ from, to, cut }, index) => (
          <div
            key={from}
            data-filler={cut !== undefined}
            data-selected={cut === selected}
            data-join={PARTS[index - 1]?.cut !== undefined}
            className="take-strip-segment relative min-w-0 basis-0 overflow-hidden"
            style={{ '--weight': (to - from).toFixed(2) } as CSSProperties}
          >
            <svg
              viewBox={`${from} 0 ${(to - from).toFixed(2)} 100`}
              preserveAspectRatio="none"
              className={cn('size-full', cut === undefined ? 'text-player-fg/60' : 'text-secondary-400')}
            >
              <path d={levelPath(OVERVIEW, rate / POOL, from, to)} fill="currentColor" />
            </svg>
          </div>
        ))}
      </div>

      <p
        aria-hidden="true"
        lang="en"
        className="mt-5 text-base leading-relaxed text-player-fg/90 text-pretty sm:text-lg"
      >
        {SPOKEN.map(({ text, cut }) =>
          cut === undefined ? (
            `${text} `
          ) : (
            <Fragment key={cut}>
              <span className="take-strip-word text-secondary-300">{text}</span>{' '}
            </Fragment>
          )
        )}
      </p>
      <p aria-live={mode === 'chosen' ? 'polite' : 'off'} className="sr-only">
        {t(trimmed ? 'after' : 'before')}: <span lang="en">{heard(trimmed)}</span>
      </p>

      <JoinBench selected={selected} onSelect={setSelected} />

      <figcaption className="mt-6 border-t border-player-fg/10 pt-4 text-sm leading-relaxed text-player-fg/70">
        <p>{t('source')}</p>
        <ClipCredits credits={AUTOTRIM_DEMO.credits} />
      </figcaption>
    </figure>
  );
};
