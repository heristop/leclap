import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { subscribe } from '@/lib/ticker';
import { useScrollDriver } from '@/presentation/components/home/use-scroll-driver';
import { SegmentedControl } from '@/presentation/components/ui';
import { FOLD_RANGE, foldProgress, parseTake, spokenText, waveform } from './take-strip.logic';
import './take-strip.css';

const barCount = (weight: number): number => Math.max(6, Math.round(weight * 2.5));

/** Until the visitor picks a side, the scroll folds the take; after, their choice holds. */
type Mode = 'scroll' | 'chosen';

/**
 * The page's one authored moment: a spoken line over its waveform, hesitations in rose. Scrolling down folds them
 * away, picture and sound together, the words on either side closing up and a lavender seam rising at each join;
 * scrolling back up unfolds them. One number, `--fold` (0 as filmed, 1 autotrimmed), drives it all: the landing's
 * scroll drivers write it, a view timeline where the browser has one and the shared frame loop elsewhere, as the
 * evidence page does. The loop also reads the same window to keep the toggle and the spoken line in step, which a
 * CSS timeline cannot tell React. Picking a side stops the scrub. With no driver (the prerender, reduced motion) the
 * take stands as filmed and the toggle switches it without motion.
 */
export const TakeStrip = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.strip' });
  const driver = useScrollDriver();
  const ref = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<Mode>('scroll');
  const [cut, setCut] = useState(false);
  const segments = parseTake(t('line'));
  const cuts = segments.filter((segment) => segment.filler).length;
  const scrubbing = driver !== null && mode === 'scroll';

  useEffect(() => {
    const element = ref.current;

    if (!element || !scrubbing) return () => {};

    const unsubscribe = subscribe(() => {
      const fold = foldProgress(element.getBoundingClientRect(), globalThis.innerHeight);

      if (driver === 'js') element.style.setProperty('--fold-scroll', fold.toFixed(4));

      setCut(fold >= 0.5);
    });

    return () => {
      unsubscribe();
      element.style.removeProperty('--fold-scroll');
    };
  }, [driver, scrubbing]);

  const choose = (value: string) => {
    setMode('chosen');
    setCut(value === 'after');
  };

  const scrubStyle = driver === 'css' ? { animationRange: FOLD_RANGE } : {};
  const style = (scrubbing ? scrubStyle : { '--fold': cut ? 1 : 0 }) as CSSProperties;

  return (
    <figure
      ref={ref}
      data-cut={cut}
      data-scrub={scrubbing ? driver : undefined}
      style={style}
      className="take-strip relative mx-auto w-full max-w-4xl overflow-hidden rounded-3xl bg-player-ink p-4 text-player-fg shadow-lg shadow-brand-900/15 ring-1 ring-foreground/10 sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-display text-sm font-semibold uppercase tracking-[0.18em] text-player-fg/70">
          {t(cut ? 'statusAfter' : 'statusBefore', { count: cuts })}
        </p>
        <SegmentedControl
          ariaLabel={t('toggle')}
          value={cut ? 'after' : 'before'}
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

      <div aria-hidden="true" className="mt-6 flex h-32 sm:mt-8 sm:h-40">
        {segments.map((segment, index) => (
          <div
            key={`${index}-${segment.text}`}
            data-filler={segment.filler}
            data-join={index > 0 && segments[index - 1].filler}
            className="take-strip-segment relative flex min-w-0 basis-0 flex-col overflow-hidden"
            style={{ '--weight': segment.weight } as CSSProperties}
          >
            <span
              className={cn(
                'truncate px-1 font-display text-xs font-semibold uppercase tracking-[0.08em] sm:text-sm',
                segment.filler ? 'text-secondary-300' : 'text-player-fg/85'
              )}
            >
              {segment.text}
            </span>
            <svg
              viewBox={`0 0 ${barCount(segment.weight) * 2} 100`}
              preserveAspectRatio="none"
              className={cn('mt-2 w-full flex-1', segment.filler ? 'text-secondary-400' : 'text-player-fg/55')}
            >
              {waveform(segment.text, barCount(segment.weight)).map((height, bar) => (
                <rect
                  key={bar}
                  x={bar * 2 + 0.5}
                  y={50 - height * 50}
                  width={1}
                  height={height * 100}
                  rx={0.5}
                  fill="currentColor"
                />
              ))}
            </svg>
          </div>
        ))}
      </div>

      <figcaption className="mt-6 border-t border-player-fg/10 pt-5 sm:mt-8">
        <p aria-hidden="true" className="text-lg leading-snug text-player-fg sm:text-xl">
          {segments.map((segment, index) => (
            <span
              key={`${index}-${segment.text}`}
              className={cn(segment.filler && 'take-strip-word text-secondary-300')}
            >
              {segment.text}{' '}
            </span>
          ))}
        </p>
        <p aria-live={mode === 'chosen' ? 'polite' : 'off'} className="sr-only">
          {t(cut ? 'after' : 'before')}: {spokenText(segments, cut)}
        </p>
        <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-player-fg/70">
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded-sm bg-secondary-400" />
            {t('legendFiller')}
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-0.5 rounded-full bg-brand-300" />
            {t('legendJoin')}
          </li>
          <li className="text-player-fg/55">{t('illustration')}</li>
        </ul>
      </figcaption>
    </figure>
  );
};
