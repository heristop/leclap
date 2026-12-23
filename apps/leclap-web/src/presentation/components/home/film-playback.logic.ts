// What a framed film does after a render: pause it, leave it as it is, or play it.
export type FilmPlayback = 'pause' | 'rest' | 'play';

export interface FilmPlaybackState {
  /** Whether enough of the frame is on screen. */
  inView: boolean;
  /** The visitor paused it, it ended, or a requested film is still waiting for its request. */
  held: boolean;
  /** The page set it aside: a film under a dialog, or a dialog's film on its way out. */
  suspended: boolean;
  /** Reduced motion: nothing plays by itself. */
  reduced: boolean;
  /** The visitor asked for this film. */
  requested: boolean;
  /** The tab is in the background. */
  hidden: boolean;
}

export function filmPlayback({ inView, held, suspended, reduced, requested, hidden }: FilmPlaybackState): FilmPlayback {
  if (!inView || held || suspended) return 'pause';

  if ((reduced && !requested) || hidden) return 'rest';

  return 'play';
}

/**
 * Whether the film is waiting on the visitor, and so shows the centre play button over its poster: they hold it
 * (their pause, its end, a request not made yet), or reduced motion keeps it from starting by itself.
 */
export function awaitsVisitor({
  held,
  reduced,
  requested,
}: Pick<FilmPlaybackState, 'held' | 'reduced' | 'requested'>): boolean {
  return held || (reduced && !requested);
}

/**
 * Whether pressing play also turns the sound on: only for a film about its sound, and only until it has been heard,
 * so a visitor who mutes it afterwards stays muted.
 */
export const pressTurnsSoundOn = ({
  audible,
  muted,
  heard,
}: {
  audible: boolean;
  muted: boolean;
  heard: boolean;
}): boolean => audible && muted && !heard;
