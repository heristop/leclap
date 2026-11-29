import { useEffect, useState, type RefObject } from 'react';
import { useInView } from '@/hooks/useInView';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { subscribe } from '@/lib/ticker';
import { Clappy } from '@/presentation/components/clappy';
import { RUN_CADENCE, runnerFrame } from '@/presentation/components/clappy/clappy.logic';
import { HERO_RUNNER_START, nextHeroRunner } from './hero-clappy.logic';
import { SCRUB_RESOLUTION } from './use-hero-playhead';

/** His width in px: small enough to read as the playhead, big enough to read as Clappy. */
const SIZE = 44;

/**
 * Clappy as the hero scrubber's playhead: he stands where the range's thumb is (the thumb itself is hidden,
 * index.css `.hero-scrub-runner`, while the input keeps every interaction) and runs as the film plays, legs
 * paced by the ground he covers; dragged back he turns round, and he stops when the playhead does. One frame
 * read per tick, only while the scrubber is on screen. Decorative: the range input is what assistive tech and
 * the keyboard use. Under reduced motion he stands at the playhead without running.
 */
export const HeroClappy = ({ scrubRef }: { scrubRef: RefObject<HTMLInputElement | null> }) => {
  const reduced = useReducedMotion();
  const [viewRef, inView] = useInView({ once: false, threshold: 0 });
  const [runner, setRunner] = useState(HERO_RUNNER_START);

  useEffect(() => {
    if (!inView) return () => {};

    return subscribe((now) => {
      const range = scrubRef.current;

      if (!range) return;

      const width = range.offsetWidth;
      const x = (range.valueAsNumber / SCRUB_RESOLUTION) * width;

      setRunner((previous) => nextHeroRunner(previous, x, width, now));
    });
  }, [inView, scrubRef]);

  const { pose, bob, lean } = runnerFrame(runner.stride / RUN_CADENCE, { done: false, still: reduced || runner.still });

  return (
    <div
      ref={viewRef}
      aria-hidden="true"
      className="hero-clappy pointer-events-none absolute bottom-[1.05rem] left-0 will-change-transform"
      style={{ width: SIZE, transform: `translateX(${runner.x - SIZE / 2}px)` }}
    >
      <div style={{ transform: `scaleX(${runner.facing})` }}>
        <div
          style={{
            transform: `translateY(${-bob * (SIZE / 12)}px) rotate(${lean}deg)`,
            transformOrigin: '50% 92%',
          }}
        >
          <Clappy size={SIZE} {...pose} />
        </div>
      </div>
    </div>
  );
};
