import { useEffect, useRef, useState } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { mostlyVisible, nextPreview, previewMode, shownPreview } from './use-case-preview.logic';

/** A pointer crossing the grid on its way elsewhere fetches nothing: a card plays once the pointer rests on it. */
const INTENT_MS = 90;
/** Each card in view plays about one loop, then hands over to the next. */
const TURN_MS = 3600;
/** How much of a card must be on screen before it may play. */
const IN_VIEW = 0.75;

type Connection = { saveData?: boolean };

const saveData = (): boolean =>
  typeof navigator !== 'undefined' &&
  (navigator as Navigator & { connection?: Connection }).connection?.saveData === true;

/**
 * Which use-case card is playing its animated preview: at most one. The cards mostly in view take turns on their
 * own, one loop each, so the grid comes alive without a gesture; with a hovering pointer, the card under it (or
 * the one holding keyboard focus) plays instead until the pointer leaves. Nothing
 * plays, and no preview is fetched, under reduced motion or Save-Data. `ids` are the cards that have a preview,
 * in the grid's order; `listRef` goes on their list, each card marked with `data-preview-id`. The home page's use
 * cases and the showcase's library share it.
 */
export const useUseCasePreviews = <T extends HTMLElement = HTMLUListElement>(ids: readonly string[]) => {
  const listRef = useRef<T>(null);
  const intent = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [active, setActive] = useState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const hover = useMediaQuery('(hover: hover) and (pointer: fine)');
  const mode = previewMode({ reducedMotion, saveData: saveData(), hover });
  // The cards as one string, so a caller that rebuilds the same list each render does not restart the turns.
  const order = ids.join('\n');

  useEffect(() => {
    const list = listRef.current;

    if (mode === 'off' || !list || order === '') return () => {};

    const cards = order.split('\n');

    let seen = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        seen = mostlyVisible(
          seen,
          entries.map((entry) => ({
            id: (entry.target as HTMLElement).dataset.previewId ?? '',
            visible: entry.intersectionRatio >= IN_VIEW,
          }))
        );
        setActive((current) => (current !== null && seen.has(current) ? current : nextPreview(cards, seen, current)));
      },
      { threshold: IN_VIEW }
    );

    for (const card of list.querySelectorAll('[data-preview-id]')) observer.observe(card);

    const turn = setInterval(() => {
      if (document.hidden) return;

      setActive((current) => nextPreview(cards, seen, current));
    }, TURN_MS);

    return () => {
      observer.disconnect();
      clearInterval(turn);
      setActive(null);
    };
  }, [mode, order]);

  useEffect(
    () => () => {
      clearTimeout(intent.current);
    },
    []
  );

  const rest = (id: string) => {
    if (mode !== 'pointer') return;

    clearTimeout(intent.current);
    intent.current = setTimeout(() => {
      setHeld(id);
    }, INTENT_MS);
  };

  const leave = () => {
    if (mode !== 'pointer') return;

    clearTimeout(intent.current);
    setHeld(null);
  };

  return { listRef, active: mode === 'off' ? null : shownPreview(held, active), rest, leave };
};
