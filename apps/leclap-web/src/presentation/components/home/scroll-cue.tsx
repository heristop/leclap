import { cn } from '@/lib/utils';
import './scroll-cue.css';

// Says the scroll plays what is on screen, from the viewport's right margin so it never sits over the animation
// it points at: a small capsule in the page's own ink, inverted (dark on the light page, light on the dark one), so
// it is tiny yet unmistakable. A mouse rolls its wheel; under it a gauge fills with the animation's progress in the
// brand gradient. It slides in as the animation starts and out as it finishes. Two placements:
// - `pinned`: inside a pinned stage (the concept and evidence moments), reading the stage's --p; it only shows
//   while the stage is pinned and scrubbed.
// - `track`: the first child of a section whose animations follow the scroll without pinning it (the runs, the
//   phone's chapters, the trust proofs). The section takes the `scroll-cue-track` class and names a view timeline;
//   the cue holds at mid-screen while the section crosses it and fills with that timeline.
// Both assume a horizontally centred container, which every landing section is. Neither shows in the prerender,
// under reduced motion or without view timelines, and screen readers skip it.

export const SCROLL_CUE_TRACK = 'scroll-cue-track';

export const ScrollCue = ({ variant = 'pinned', className }: { variant?: 'pinned' | 'track'; className?: string }) => (
  <div aria-hidden="true" data-variant={variant} className={cn('scroll-cue', className)}>
    <span className="scroll-cue-body">
      <span className="scroll-cue-rail">
        <span className="scroll-cue-mouse">
          <span className="scroll-cue-wheel" />
        </span>
        <span className="scroll-cue-gauge">
          <span className="scroll-cue-fill" />
        </span>
      </span>
    </span>
  </div>
);
