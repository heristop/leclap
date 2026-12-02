import { useEffect, useRef, useState, type ComponentType } from 'react';
import { cn } from '@/lib/utils';
import { useInView } from '@/hooks/useInView';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { Clappy, clappyHeight } from '@/presentation/components/clappy';
import { RUN_CADENCE, runnerFrame } from '@/presentation/components/clappy/clappy.logic';
import { railLeft } from '@/presentation/components/clappy/clappy-rail.logic';
import {
  advanceStride,
  bodyFrame,
  facingAfter,
  hopLift,
  laneFills,
  runtimesReached,
  trackProgress,
  type LaneSegment,
} from './render-track.logic';
import './render-track.css';

/** Clappy's width in px: a size up from the loader's runner, since here the run is the whole moment. */
const SIZE = 80;
/** Ground covered per stride, in px: about his own width, so his feet keep pace with the track under them. */
const STRIDE_PX = 88;
/** No scroll for this long and the page has stopped: he stands on the track until it moves again. */
const IDLE_MS = 160;
/** The least of the page's gutter left between him and the screen's edge, in px, when he overhangs the line. */
const EDGE_GAP = 4;
/** He takes off this many px before a gap between two runtimes and lands as far past it. */
const HOP_REACH = SIZE * 0.3;
/** How high he clears a gap, in px: about half his height, enough to read as a leap at a glance. */
const HOP_HEIGHT = SIZE * 0.45;

/** One place the template renders: a stretch of the lane, and the spec line under it. */
export interface TrackRuntime {
  id: string;
  Icon: ComponentType<{ className?: string; 'aria-hidden'?: 'true' }>;
  title: string;
  body: string;
}

interface TrackFrame {
  /** How far the render has come, 0..1. */
  progress: number;
  /** Clappy's offset along the lane, and the lane's width, in px; no width until the page has been read. */
  x: number;
  width: number;
  /** How full each runtime's stretch of the lane is, 0..1. */
  fills: readonly number[];
  /** The run cycle, in turns. */
  stride: number;
  /** 1 facing the finish, -1 running back up the page. */
  facing: 1 | -1;
  idle: boolean;
  /** How high he is over a gap between two runtimes, 0..1. */
  lift: number;
}

/** Before the page is read (the prerender, no script), the render is simply done: every runtime reached. */
const ARRIVED: TrackFrame = { progress: 1, x: 0, width: 0, fills: [], stride: 0, facing: 1, idle: true, lift: 0 };

const sameFrame = (a: TrackFrame, b: TrackFrame): boolean =>
  a.progress === b.progress &&
  a.x === b.x &&
  a.width === b.width &&
  a.stride === b.stride &&
  a.facing === b.facing &&
  a.idle === b.idle &&
  a.lift === b.lift;

const segmentsOf = (lane: HTMLElement): LaneSegment[] =>
  Array.from(lane.children, (child) => {
    const { offsetLeft, offsetWidth } = child as HTMLElement;

    return { left: offsetLeft, width: offsetWidth };
  });

// One template, carried across the places it renders: the render loader's own lane (ClappyRunner,
// ProgressDisplay), cut into one stretch per runtime and driven by the scroll instead of a compile. As the
// group rises through the viewport (render-track.logic.ts) the lavender→pink fill crosses Node.js, the browser
// and the phone in turn, Clappy runs along it with his legs keeping pace with the ground he covers, and each
// runtime's spec line lights as he reaches it; the page stopping stands him still, and scrolling back up turns
// him round and dims them again. Between two runtimes he leaps the gap, the jump following the scroll too. He throws his arms up over the last one, the phone, which is the section the
// page goes into next. The page is read once a frame (one layout read, while the group is near), and only
// this group re-renders. The copy is always readable: a runtime not reached yet is quieter, never hidden.
// Before any script runs and under reduced motion nothing follows the scroll: every runtime is lit, the lane
// full, Clappy arrived.
export const RuntimeTrack = ({ runtimes }: { runtimes: readonly TrackRuntime[] }) => {
  const reduced = useReducedMotion();
  const [nearRef, near] = useInView({ once: false, threshold: 0, rootMargin: '200px 0px' });
  const laneRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<TrackFrame>(ARRIVED);

  useEffect(() => {
    if (reduced || !near) return () => {};

    let frameId = 0;
    let idleTimer: ReturnType<typeof globalThis.setTimeout> | undefined;

    const paint = (idle: boolean) => {
      const lane = laneRef.current;
      const group = lane?.parentElement;

      if (!lane || !group) return;

      const rect = group.getBoundingClientRect();
      const segments = segmentsOf(lane);
      const progress = trackProgress(rect.top, globalThis.innerHeight, rect.height);
      // On a phone the lane starts at the page's gutter: he overhangs the line by no more than that.
      const x = Math.max(railLeft(progress, rect.width, SIZE), EDGE_GAP - rect.left);
      const onTheTrack = progress > 0 && progress < 1;

      setFrame((previous) => {
        // The first reading places him; it is not ground he ran.
        const dx = previous.width > 0 ? x - previous.x : 0;
        const next: TrackFrame = {
          progress,
          x,
          width: rect.width,
          fills: laneFills(progress * rect.width, segments),
          stride: advanceStride(previous.stride, dx, STRIDE_PX),
          // Off the track, at either end, he faces the finish.
          facing: onTheTrack ? facingAfter(previous.facing, dx) : 1,
          idle,
          // His feet sit on the frame's centre line (railLeft): that is the point that leaves the lane.
          lift: hopLift(x + SIZE / 2, segments, HOP_REACH),
        };

        return sameFrame(previous, next) ? previous : next;
      });
    };

    const onScroll = () => {
      if (!frameId) {
        frameId = globalThis.requestAnimationFrame(() => {
          frameId = 0;
          paint(false);
        });
      }

      globalThis.clearTimeout(idleTimer);
      idleTimer = globalThis.setTimeout(() => {
        paint(true);
      }, IDLE_MS);
    };

    paint(true);
    globalThis.addEventListener('scroll', onScroll, { passive: true });
    globalThis.addEventListener('resize', onScroll, { passive: true });

    return () => {
      globalThis.removeEventListener('scroll', onScroll);
      globalThis.removeEventListener('resize', onScroll);
      globalThis.cancelAnimationFrame(frameId);
      globalThis.clearTimeout(idleTimer);
    };
  }, [reduced, near]);

  // Parked at the finish until the page has been read, and for good under reduced motion.
  const parked = reduced || frame.width === 0;
  const progress = parked ? 1 : frame.progress;
  const done = progress >= 1;
  const reached = runtimesReached(progress, runtimes.length);
  // The stride comes from the ground covered, not the clock: runnerFrame reads it back as seconds of a run.
  const run = runnerFrame(frame.stride / RUN_CADENCE, { done, still: frame.idle || progress <= 0 });
  // Over a gap between two runtimes he leaps it.
  const { pose, rise, lean, squash } = bodyFrame(run, parked ? 0 : frame.lift, HOP_HEIGHT, SIZE / 12);

  return (
    <div ref={nearRef}>
      <div aria-hidden="true" className="pointer-events-none relative" style={{ height: clappyHeight(SIZE) }}>
        {/* He stands on the fill's leading edge, as in the loader (clappy-rail.logic.ts): his back half behind
            the line at the start, pulled up inside the lane at the finish. */}
        <div
          className={cn('absolute bottom-0 will-change-transform', parked ? 'right-0' : 'left-0')}
          style={{ width: SIZE, transform: parked ? undefined : `translateX(${frame.x}px)` }}
        >
          <div style={{ transform: `scaleX(${frame.facing})` }}>
            {pose.stride !== undefined && <Dust stride={pose.stride} />}
            {/* The lean and the bob pivot from his feet, as in the loader. */}
            <div
              style={{
                transform: `translateY(${-rise}px) rotate(${lean}deg) scale(${1 + squash}, ${1 - squash})`,
                transformOrigin: '50% 92%',
              }}
            >
              {/* His eyes follow the pointer only once he has arrived, as in the studio's loader: mid-run
                  they stay on the track. */}
              <Clappy size={SIZE} followPointer={done} {...pose} />
            </div>
          </div>
        </div>
      </div>

      {/* The loader's bar, one stretch per runtime, on the columns' own grid so each sits over its spec line.
          A stretch's fill slides in from the left behind a rounded leading edge while its gradient stays put
          (two opposite transforms), so the three read as one lavender→pink run. */}
      <div ref={laneRef} aria-hidden="true" className="grid grid-cols-3 gap-x-1.5 sm:gap-x-10">
        {runtimes.map(({ id }, index) => {
          const hidden = (1 - (parked ? 1 : (frame.fills[index] ?? 0))) * 100;

          return (
            <div key={id} className="relative h-2 overflow-hidden rounded-full bg-brand-500/15">
              <div
                className="absolute inset-0 overflow-hidden rounded-full"
                style={{ transform: `translateX(${-hidden}%)` }}
              >
                <div
                  className="render-track-fill absolute inset-0"
                  style={{
                    transform: `translateX(${hidden}%)`,
                    backgroundPosition: `${(index / Math.max(1, runtimes.length - 1)) * 100}% 0`,
                    backgroundSize: `${runtimes.length * 100}% 100%`,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <ul className="mt-7 grid gap-y-6 sm:grid-cols-3 sm:gap-x-10">
        {runtimes.map(({ id, Icon, title, body }, index) => (
          <li
            key={id}
            data-reached={index < reached}
            className="render-track-runtime border-divider max-sm:[&:not(:first-child)]:border-t max-sm:[&:not(:first-child)]:pt-6"
          >
            <div className="flex items-center gap-3 sm:block">
              <Icon aria-hidden="true" className="render-track-icon size-6 shrink-0" />
              <h3 className="render-track-title font-display text-xl font-bold uppercase leading-tight tracking-[0.02em] sm:mt-5">
                {title}
              </h3>
            </div>
            <p className="mt-2 leading-relaxed text-gray-400 text-pretty">{body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
};
/** Three puffs kicked up behind him, each drifting back and fading over one stride (as in ClappyRunner). */
const Dust = ({ stride }: { stride: number }) => {
  // The film's puffs were sized for a 120 px runner.
  const scale = SIZE / 120;

  return (
    <>
      {[0, 1, 2].map((index) => {
        const age = (stride + index / 3) % 1;
        const puff = (10 + age * 16) * scale;

        return (
          <span
            key={index}
            className="absolute rounded-full bg-brand-300 blur-[1px]"
            style={{
              left: (18 - age * 46) * scale,
              bottom: (8 + age * 14) * scale,
              width: puff,
              height: puff,
              opacity: (1 - age) * 0.6,
            }}
          />
        );
      })}
    </>
  );
};
