import { useSyncExternalStore } from 'react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { STAGE_WIDE } from './stage-queries';

/** Wide and tall enough to hold the evidence pull request pinned under the header: it is taller than the landing's stages. */
export const PINNED_QUERY = `${STAGE_WIDE} and (min-height: 44rem)`;
/** The header's height: a pinned stage sticks under it. */
export const STICKY_TOP = 64;

export type ScrollDriver = 'css' | 'js';

const never = () => () => {};

/** The prerender has no driver: the finished composition. */
const serverDriver = (): ScrollDriver | null => null;

const detectDriver = (): ScrollDriver =>
  typeof CSS !== 'undefined' && CSS.supports('animation-timeline: view()') ? 'css' : 'js';

/**
 * Which driver runs the landing's scroll-linked motion, or none: CSS where view timelines exist, the landing's one
 * frame loop (lib/ticker.ts) elsewhere, nothing on the server, in the prerender or under reduced motion (the
 * finished state stands).
 */
export const useScrollDriver = (): ScrollDriver | null => {
  const reduced = useReducedMotion();
  const driver = useSyncExternalStore<ScrollDriver | null>(never, detectDriver, serverDriver);

  return reduced ? null : driver;
};
