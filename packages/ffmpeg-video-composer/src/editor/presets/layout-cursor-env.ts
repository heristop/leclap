import type { LayoutEnv } from './layout-env';

/** The host as the cursor reads it: the layout's own, plus who owns the pane (for advisories) and a label prefix. */
export interface CursorEnv extends LayoutEnv {
  /** "walkthrough pane", "comparison pane 1": the advisories name it. */
  owner: string;
  /** Prefixes every filter label and extra input of the cursor, so two panes never share one. */
  prefix: string;
  /** The time of the frame a later hold freezes (a comparison pane's): no motion-blur trail is drawn on it. */
  freezeAt?: number;
}
