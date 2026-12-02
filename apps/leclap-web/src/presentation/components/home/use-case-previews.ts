import { useEffect, useRef, useState, type RefObject } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { subscribe } from '@/lib/ticker';
import { centredCard, mostlyVisible, nextPreview, previewMode, shownPreview } from './use-case-preview.logic';

/** A pointer crossing the grid on its way elsewhere fetches nothing: a card plays once the pointer rests on it. */
const INTENT_MS = 90;
/** Each card in view plays about one loop, then hands over to the next. */
const TURN_MS = 3600;
/** How much of a card must be on screen before it may play. */
const IN_VIEW = 0.75;
/** How much of the strip, or of the lead's screen, must be on screen before anything in it plays. */
const HALF_IN_VIEW = 0.5;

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
 *
 * With `strip`, the list is one swipeable row (the home page on a phone) and the turns stop: the card the visitor
 * swiped to the centre is the one that plays, and `centred` names it for the strip's position marks, whether it
 * has a preview or not and whatever the motion setting. Every card of a strip carries `data-card-id`.
 */
export const useUseCasePreviews = <T extends HTMLElement = HTMLUListElement>(
  ids: readonly string[],
  { strip = false }: { strip?: boolean } = {}
) => {
  const listRef = useRef<T>(null);
  const intent = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [active, setActive] = useState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const [centred, setCentred] = useState<string | null>(null);
  const [stripInView, setStripInView] = useState(false);
  const reducedMotion = useReducedMotion();
  const hover = useMediaQuery('(hover: hover) and (pointer: fine)');
  const mode = previewMode({ reducedMotion, saveData: saveData(), hover });
  // The cards as one string, so a caller that rebuilds the same list each render does not restart the turns.
  const order = ids.join('\n');

  useEffect(() => {
    const list = listRef.current;

    if (strip || mode === 'off' || !list || order === '') return () => {};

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
  }, [mode, order, strip]);

  // The strip: read which card sits at the centre on each frame of its scroll, and whether the strip is on screen.
  useEffect(() => {
    const list = listRef.current;

    if (!strip || !list) return () => {};

    let unsubscribe: (() => void) | null = null;

    const read = () => {
      unsubscribe?.();
      unsubscribe = null;

      const { left, width } = list.getBoundingClientRect();
      const cards = [...list.querySelectorAll<HTMLElement>('[data-card-id]')].map((card) => {
        const box = card.getBoundingClientRect();

        return { id: card.dataset.cardId ?? '', left: box.left, width: box.width };
      });

      setCentred(centredCard(cards, { left, width }));
    };
    const onScroll = () => {
      unsubscribe ??= subscribe(read);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStripInView(entry.intersectionRatio >= HALF_IN_VIEW);
      },
      { threshold: HALF_IN_VIEW }
    );

    observer.observe(list);
    list.addEventListener('scroll', onScroll, { passive: true });
    globalThis.addEventListener('resize', onScroll, { passive: true });
    onScroll();

    return () => {
      unsubscribe?.();
      observer.disconnect();
      list.removeEventListener('scroll', onScroll);
      globalThis.removeEventListener('resize', onScroll);
      setCentred(null);
      setStripInView(false);
    };
  }, [strip]);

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

  const front = stripInView && centred !== null && ids.includes(centred) ? centred : null;
  const playing = strip ? front : shownPreview(held, active);

  return { listRef, active: mode === 'off' ? null : playing, centred, rest, leave };
};

/**
 * The lead card's film: it plays while at least half of its screen is in view and pauses the moment it is not, on
 * its own clock rather than in the cards' turns (a twelve-second render cut to one turn would never finish).
 * Nothing is fetched until it first plays, and never under reduced motion or Save-Data. `playing` turns true once
 * frames are on screen, so the film can fade in over its poster.
 */
export const useLeadFilm = (video: RefObject<HTMLVideoElement | null>): boolean => {
  const [playing, setPlaying] = useState(false);
  const reducedMotion = useReducedMotion();
  const still = reducedMotion || saveData();

  useEffect(() => {
    const film = video.current;

    if (still || !film) return () => {};

    const onPlaying = () => {
      setPlaying(true);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < HALF_IN_VIEW) {
          film.pause();

          return;
        }

        // A play() refused (a browser that blocks even muted autoplay) leaves the poster standing.
        film.play().catch(() => {});
      },
      { threshold: HALF_IN_VIEW }
    );

    film.addEventListener('playing', onPlaying);
    observer.observe(film);

    return () => {
      observer.disconnect();
      film.removeEventListener('playing', onPlaying);
      film.pause();
      setPlaying(false);
    };
  }, [still, video]);

  return playing;
};
