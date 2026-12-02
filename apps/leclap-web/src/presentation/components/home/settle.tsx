import type { CSSProperties, HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import './settle.css';

/**
 * The landing's one scroll reveal: a block settles into place as it rises into view, a short rise from a little
 * under full opacity, scrubbed by the scroll in both directions (settle.css). It replaces a time-based reveal that
 * hid content until an observer fired: this one never starts invisible, needs no script, and stands finished in
 * the prerender, under reduced motion and where a browser has no view timelines. `step` offsets blocks that enter
 * side by side (a grid's columns) by a few rem of scroll each.
 */
export const Settle = ({
  step = 0,
  className,
  style,
  ...props
}: HTMLAttributes<HTMLDivElement> & { step?: number }) => (
  <div className={cn('settle', className)} style={{ '--settle-step': step, ...style } as CSSProperties} {...props} />
);
