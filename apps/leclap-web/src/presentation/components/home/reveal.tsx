import { useLayoutEffect, useRef, type CSSProperties, type HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { startReveal, type RevealEnv, type RevealTarget } from './reveal.logic';
import './reveal.css';

/**
 * A block that fades in with a short rise, once, the first time it scrolls into view (reveal.css). Settle is the
 * landing's scrubbed reveal, tied to the scroll in both directions; this one is time-based and plays once, for
 * items that arrive together and want a stagger. `step` delays it by 50 ms per step; left out, a class or a parent may set `--reveal-step` instead. The markup ships finished: the
 * hidden state is put on the element by reveal.logic.ts after mount, only below the fold, so the prerender, a
 * browser without IntersectionObserver and reduced motion all show the block as it is.
 */
export const Reveal = ({ step, className, style, ...props }: HTMLAttributes<HTMLDivElement> & { step?: number }) => {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!ref.current) return;

    return startReveal(ref.current as RevealTarget, window as unknown as RevealEnv);
  }, []);

  return (
    <div
      ref={ref}
      className={cn('reveal', className)}
      style={(step === undefined ? style : { '--reveal-step': step, ...style }) as CSSProperties}
      {...props}
    />
  );
};
