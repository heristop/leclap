import { startTransition, useEffect, type KeyboardEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { cn } from '@/lib/utils';
import type { LineProps } from '@/presentation/components/home/code-block';
import type { SectionSync } from './use-section-sync';

/** Where to scroll so rows `top`..`bottom` (px from the scroll area's content top) are in view, or none if they are. */
export function scrollTarget(view: { scrollTop: number; height: number }, top: number, bottom: number): number | null {
  const room = Math.min(48, view.height / 8);

  if (top - room >= view.scrollTop && bottom + room <= view.scrollTop + view.height) return null;

  // A section taller than the window shows its head; a shorter one sits in the middle of it.
  const tall = bottom - top > view.height - room * 2;

  return Math.max(0, tall ? top - room : top - (view.height - (bottom - top)) / 2);
}

/**
 * Where to scroll so rows `top`..`bottom` sit a third of the way down the window, the line above them in view, on
 * every call (a stage that follows its lit lines, rather than a film that only scrolls when they leave). A block
 * that fits stays whole on screen; one taller than the window shows its head. Never past either end.
 */
export function anchoredScrollTarget(
  view: { height: number; scrollHeight: number; line: number },
  top: number,
  bottom: number
): number {
  const limit = Math.max(0, view.scrollHeight - view.height);
  const clamp = (value: number) => Math.min(limit, Math.max(0, value));

  if (bottom - top + view.line > view.height) return clamp(top - view.line);

  return clamp(Math.max(top - view.height / 3, bottom - view.height + view.line));
}

type Aim = (
  view: { scrollTop: number; height: number; scrollHeight: number; line: number },
  top: number,
  bottom: number
) => number | null;

const showcaseAim: Aim = (view, top, bottom) => scrollTarget(view, top, bottom);

/** Scrolls rows `first`..`last` into view, aimed by `aim` (the showcase's by default); whether it had to. */
export function scrollToRows(
  region: HTMLElement,
  first: number,
  last: number,
  smooth: boolean,
  aim: Aim = showcaseAim
): boolean {
  const rows = region.getElementsByTagName('code').item(0)?.children;

  if (!rows) return false;

  const head = rows.item(first);
  const tail = rows.item(Math.min(last, rows.length - 1));

  if (!head || !tail) return false;

  const origin = region.getBoundingClientRect().top - region.scrollTop;
  const top = head.getBoundingClientRect().top - origin;
  const bottom = tail.getBoundingClientRect().bottom - origin;
  const target = aim(
    {
      scrollTop: region.scrollTop,
      height: region.clientHeight,
      scrollHeight: region.scrollHeight,
      line: head.getBoundingClientRect().height,
    },
    top,
    bottom
  );

  if (target === null || Math.abs(target - region.scrollTop) < 2) return false;

  region.scrollTo({ top: target, behavior: smooth ? 'smooth' : 'auto' });

  return true;
}

// Lines far from the window are laid out at an estimated height (template-source.css) until they scroll near, so
// the first aim can fall short; after the scroll settles it is checked again, a few times at most.
const SETTLE_MS = 420;
const AIMS = 3;

const sectionAt = (sync: SectionSync, line: number): number | null => {
  for (const [section, range] of sync.ranges.entries()) {
    if (sync.seekable.has(section) && line >= range.start && line <= range.end) return section;
  }

  return null;
};

function sectionLineProps(
  sync: SectionSync | null | undefined,
  t: (key: string, options: { label: string | number }) => string,
  line: number
): LineProps {
  const section = sync ? sectionAt(sync, line) : null;

  if (!sync || section === null) return {};

  const isLit = section === sync.active;
  const press = () => {
    // Selecting code to copy it is not a request to seek.
    if (window.getSelection()?.toString()) return;

    sync.seek(section);
  };
  const base = { className: cn('template-source-line-seek', isLit && 'template-source-line-lit'), onClick: press };

  if (!isLit || sync.ranges[section].start !== line) return base;

  return {
    ...base,
    role: 'button',
    tabIndex: 0,
    'aria-label': t('seekToSection', { label: sync.names[section] ?? section + 1 }),
    onKeyDown: (event: KeyboardEvent<HTMLSpanElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;

      event.preventDefault();
      sync.seek(section);
    },
  };
}

/**
 * The film's section on the code screen. Its lines are kept in view inside the code's own scroll area, never the
 * page's, and a section past the folded head unfolds the file first (the scroll follows once those lines are laid
 * out). Every line of a seekable section answers a press by playing from that section; the lit one's first line is
 * the keyboard's way in, with a label naming the section, so the file is not a hundred tab stops. Focus never moves.
 */
export function useSectionFollow({
  sync,
  regionRef,
  folded,
  previewLines,
  expanded,
  unfold,
}: {
  sync: SectionSync | null | undefined;
  regionRef: RefObject<HTMLElement | null>;
  folded: boolean;
  previewLines: number;
  expanded: boolean;
  unfold: () => void;
}): (index: number) => LineProps {
  const { t } = useTranslation('showcase');
  const reducedMotion = useReducedMotion();
  const lit = sync?.active === undefined ? undefined : sync.ranges[sync.active];
  const litStart = lit?.start;
  const litEnd = lit?.end;
  const mustUnfold = folded && litEnd !== undefined && litEnd >= previewLines;

  useEffect(() => {
    if (mustUnfold) {
      startTransition(unfold);

      return () => {};
    }

    const region = regionRef.current;

    if (!region || litStart === undefined || litEnd === undefined) return () => {};

    let timer = 0;
    let aims = 0;
    const aim = () => {
      aims += 1;

      if (!scrollToRows(region, litStart, litEnd, !reducedMotion) || aims >= AIMS) return;

      timer = window.setTimeout(aim, reducedMotion ? 0 : SETTLE_MS);
    };
    const frame = requestAnimationFrame(aim);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [litStart, litEnd, mustUnfold, expanded, reducedMotion, regionRef, unfold]);

  return (index) => sectionLineProps(sync, t, index);
}
