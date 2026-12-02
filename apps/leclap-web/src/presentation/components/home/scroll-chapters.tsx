import { useEffect, useState, type RefObject } from 'react';
import { subscribe } from '@/lib/ticker';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { chapterAt, chapterProgress, chapterScrollTop } from './scroll-chapters.logic';

// The phone tour tells its story in chapters that swap beside (or under) a pinned device, the way a product
// page keeps a device on screen while its display changes. A track of invisible rows, one per chapter, scrolls
// behind the pinned stage and sets the pace (scroll-chapters.logic.ts).

export interface Chapter {
  key: string;
  title: string;
  body: string;
}

/**
 * Which chapter is on show, from the scroll: each frame the page scrolls, the rows are read once, the tour's
 * progress goes to the root as `--p` (the stage timeline fills with it) and React re-renders only when the
 * chapter changes. On the landing's one frame loop, subscribed for the frame after a scroll and no longer.
 * `seek` scrolls the page to a chapter, so a press on the timeline is a scroll: one source of truth, and a
 * reload's restored position or a hash link lands on the right chapter by the same reading.
 */
export const useChapterTrack = ({
  root,
  rows,
  count,
}: {
  /** Takes `--p`. */
  root: RefObject<HTMLElement | null>;
  /** The chapters' rows, whose box is the track. */
  rows: RefObject<HTMLElement | null>;
  count: number;
}): { active: number; seek: (index: number) => void } => {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);

  useEffect(() => {
    const element = root.current;
    const track = rows.current;

    if (!element || !track) return () => {};

    let unsubscribe: (() => void) | null = null;

    const tick = () => {
      unsubscribe?.();
      unsubscribe = null;

      const progress = chapterProgress(track.getBoundingClientRect(), globalThis.innerHeight);

      element.style.setProperty('--p', progress.toFixed(4));
      setActive(chapterAt(progress, count));
    };

    const onScroll = () => {
      unsubscribe ??= subscribe(tick);
    };

    globalThis.addEventListener('scroll', onScroll, { passive: true });
    globalThis.addEventListener('resize', onScroll, { passive: true });
    onScroll();

    return () => {
      unsubscribe?.();
      globalThis.removeEventListener('scroll', onScroll);
      globalThis.removeEventListener('resize', onScroll);
      element.style.removeProperty('--p');
    };
  }, [root, rows, count]);

  const seek = (index: number) => {
    const track = rows.current;

    if (!track) return;

    const box = track.getBoundingClientRect();
    const top = chapterScrollTop(
      index,
      count,
      { top: box.top + globalThis.scrollY, height: box.height },
      globalThis.innerHeight
    );

    globalThis.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
  };

  return { active, seek };
};

/**
 * A chapter's number, title and body (sized in mobile-deep-dive.css). The number is the step of a sequence, in
 * the slates' tabular figures. Solid leading in English; the other languages open it so a wrapped line's
 * accented capitals (É, Ä, Ñ…) clear the letters above (see SectionHeading).
 */
export const ChapterText = ({ index, count, chapter }: { index: number; count: number; chapter: Chapter }) => (
  <>
    <p className="phone-tour-step font-display font-bold tabular-nums tracking-[0.2em] text-brand-700 dark:text-brand-300">
      {String(index + 1).padStart(2, '0')}
      <span aria-hidden="true" className="text-gray-500">
        {' / '}
        {String(count).padStart(2, '0')}
      </span>
    </p>
    <h4 className="phone-tour-title font-display font-bold uppercase leading-none tracking-[-0.01em] text-balance [&:not(:lang(en))]:leading-[1.16]">
      {chapter.title}
    </h4>
    <p className="phone-tour-body leading-relaxed text-gray-400 text-pretty">{chapter.body}</p>
  </>
);
