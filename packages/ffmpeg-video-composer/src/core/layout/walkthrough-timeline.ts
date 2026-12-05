import type { WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import type { Rect } from './comparison-geometry';

// The multi-window camera of a walkthrough focus. Pure. Each step opens a transition from the previous step's
// region to its own (null: the whole capture, before the first step or for a step that names no region); the
// region then holds until the next step, or the end of the clip. Every focus style lowers this one timeline.

export interface FocusTransition {
  /** When the step starts, in section seconds. */
  at: number;
  /** The next step's `at`, or the section duration. */
  until: number;
  from: Rect | null;
  to: Rect | null;
}

/** The focus steps in time order, as transitions from one region to the next. */
export function walkthroughFocusTransitions(layout: WalkthroughLayout, duration: number): FocusTransition[] {
  const steps = [...(layout.focus?.steps ?? [])].sort((a, b) => a.at - b.at);

  return steps.map((step, index) => ({
    at: step.at,
    until: steps[index + 1]?.at ?? duration,
    from: steps[index - 1]?.rect ?? null,
    to: step.rect ?? null,
  }));
}
