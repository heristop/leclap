import type { LayoutEnv } from './layout-env';

/** The host as the cursor reads it: the layout's own, plus who owns the pane (for advisories) and a label prefix. */
export interface CursorEnv extends LayoutEnv {
  /** "walkthrough pane", "comparison pane 1": the advisories name it. */
  owner: string;
  /** Prefixes every filter label and extra input of the cursor, so two panes never share one. */
  prefix: string;
  /** The time of the frame a later hold freezes (a comparison pane's): no motion-blur trail is drawn on it. */
  freezeAt?: number;
  /**
   * Where the drawn clip starts in the section, seconds, once per time it plays (default: once, at 0); `held`: that
   * play ends where a hold freezes it (`freezeAt`).
   */
  /** Section seconds in which the pane shows (a wipe's before is covered after its sweep, its after unseen before it). */
  shownDuring?: { from: number; until: number };
  playsAt?: ReadonlyArray<{ start: number; held: boolean }>;
}
