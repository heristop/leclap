import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { notchSpan, type Notch } from './stage-timeline.logic';
import './stage-timeline.css';

/**
 * A pinned stage's timeline, drawn like the player's film strip: one segment per beat, a hairline notch where each
 * starts, the played part in the brand gradient. It reads the stage's `--p` (absent at rest, so it stands full),
 * and each segment is a 44 px button that asks the stage to go to its beat: on a touch screen it is the cue that
 * the scroll drives what is above it, and for everyone it is a way to step or skip the stage.
 */
export const StageTimeline = ({
  notches,
  current,
  onSeek,
  label,
  className,
}: {
  notches: readonly Notch[];
  current: string;
  onSeek: (id: string) => void;
  label: string;
  className?: string;
}) => (
  <nav aria-label={label} className={cn('stage-timeline', className)}>
    <ol className="stage-timeline-row">
      {notches.map((notch, index) => {
        const { from, to } = notchSpan(notches, index);
        const isCurrent = notch.id === current;

        return (
          <li
            key={notch.id}
            className="stage-timeline-cell"
            style={{ '--from': from, '--span': to - from, flexGrow: to - from } as CSSProperties}
          >
            <button
              type="button"
              aria-label={notch.label}
              aria-current={isCurrent ? 'step' : undefined}
              data-notch={notch.id}
              onClick={() => {
                onSeek(notch.id);
              }}
              className="stage-timeline-notch"
            >
              <span aria-hidden="true" className="stage-timeline-track">
                <span className="stage-timeline-played brand-gradient" />
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  </nav>
);
