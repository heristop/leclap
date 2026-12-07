// The scroll reveal behind <Reveal>: a block below the fold waits, hidden, until it meets the viewport, then settles
// in (reveal.css). Scrolling back up until it drops below the fold hides it again, so it replays on the way down; a
// block carried above the viewport stays finished. It is a state the script puts on the element (`data-reveal`), never one the markup ships:
// the static HTML, a browser without IntersectionObserver and a visitor who asked for reduced motion all keep the
// block finished and visible, and so does a block already on screen when the page mounts (no flash).
export interface RevealTarget {
  dataset: Record<string, string | undefined>;
  getBoundingClientRect(): { top: number };
}

interface RevealEntry {
  isIntersecting: boolean;
  boundingClientRect: { top: number };
}

interface RevealObserver {
  observe(target: RevealTarget): void;
  disconnect(): void;
}

export interface RevealEnv {
  innerHeight: number;
  matchMedia?: (query: string) => { matches: boolean };
  IntersectionObserver?: new (
    callback: (entries: RevealEntry[]) => void,
    options?: { rootMargin?: string }
  ) => RevealObserver;
}

/** How far below the fold's edge a block must rise before it counts as seen, so it is not revealed unseen. */
const SEEN_MARGIN = '0px 0px -8% 0px';

/** Where a block counts as already on screen: its top is within this share of the viewport height. */
const ON_SCREEN_SHARE = 0.92;

/** The state a block takes from one observation: shown once seen, hidden again only when it drops below the fold. */
const nextState = (entry: RevealEntry, current: string | undefined): string | undefined => {
  if (entry.isIntersecting) return 'done';

  if (entry.boundingClientRect.top > 0) return 'pending';

  return current;
};

/** Watches `target` and reveals it each time it rises into view. Returns the cleanup, which leaves the block finished. */
export const startReveal = (target: RevealTarget, env: RevealEnv): (() => void) => {
  const noop = () => {};
  const Observer = env.IntersectionObserver;

  if (!Observer) return noop;

  if (env.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return noop;

  if (target.getBoundingClientRect().top >= env.innerHeight * ON_SCREEN_SHARE) target.dataset.reveal = 'pending';

  const observer = new Observer(
    (entries) => {
      const entry = entries.at(-1);

      if (!entry) return;

      const state = nextState(entry, target.dataset.reveal);

      if (state === undefined) return;

      target.dataset.reveal = state;
    },
    { rootMargin: SEEN_MARGIN }
  );

  observer.observe(target);

  return () => {
    observer.disconnect();
    delete target.dataset.reveal;
  };
};
