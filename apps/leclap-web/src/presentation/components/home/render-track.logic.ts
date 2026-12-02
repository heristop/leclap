// The render track's scroll maths, pure so it unit-tests without a page: how far the scroll has taken the
// render, how far Clappy's legs have run, and which way he faces.
import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';
import type { ClappyPose, RunnerFrame } from '@/presentation/components/clappy/clappy.logic';

/** Where the track's top sits, as a share of the viewport's height, when the run starts and when it ends. */
const START = 0.85;
const END = 0.4;

/** The most of a stride one frame may take, so a fling blurs into a sprint instead of strobing the legs. */
const MAX_STRIDE_STEP = 0.1;

/** Under this many pixels a move is jitter, not a change of direction. */
const TURN_THRESHOLD = 0.5;

/** The group (lane and runtimes) has finished once its bottom clears this share of the viewport's height. */
const FIT = 0.92;

/** The group's top never has to climb above this many px to finish: the header, and a breath under it. */
const HEADER_CLEARANCE = 80;

/**
 * How far the render has come, 0..1: 0 while the group's top is below 85% of the viewport, 1 from 40%. A group
 * too tall for that (the runtimes stacked on a phone) finishes later, once the whole of it is in view, so
 * the last runtime lights on screen and not above it; never later than its top reaching the header.
 */
export const trackProgress = (top: number, viewportHeight: number, groupHeight = 0): number => {
  if (viewportHeight <= 0) return 0;

  const start = START * viewportHeight;
  const end = Math.max(HEADER_CLEARANCE, Math.min(END * viewportHeight, FIT * viewportHeight - groupHeight));

  if (end >= start) return top <= start ? 1 : 0;

  return clamp01((start - top) / (start - end));
};

/** One runtime's stretch of the lane, in px from the lane's left end. */
export interface LaneSegment {
  left: number;
  width: number;
}

/** How full each runtime's stretch is, 0..1, with the fill's leading edge `edge` px along the lane. */
export const laneFills = (edge: number, segments: readonly LaneSegment[]): number[] =>
  segments.map(({ left, width }) => (width > 0 ? clamp01((edge - left) / width) : 0));

/** How many of `count` runtimes the render has entered: none at the line, then one more per equal share. */
export const runtimesReached = (progress: number, count: number): number => {
  if (progress <= 0) return 0;

  return Math.min(count, Math.floor(clamp01(progress) * count) + 1);
};

/** The run cycle after he covers `dx` px of ground either way: one stride per `strideLength`, capped per frame. */
export const advanceStride = (stride: number, dx: number, strideLength: number): number =>
  stride + Math.min(Math.abs(dx) / strideLength, MAX_STRIDE_STEP);

/** Which way he faces after moving `dx` px: the way he runs, or as before through a sub-pixel jitter. */
export const facingAfter = (facing: 1 | -1, dx: number): 1 | -1 => {
  if (dx > TURN_THRESHOLD) return 1;

  if (dx < -TURN_THRESHOLD) return -1;

  return facing;
};

/**
 * How high he is off the lane, 0..1, standing at `x` px along it: a hop over each gap between two stretches,
 * taking off `reach` px before it and landing `reach` px past it, highest over the gap's middle. Scroll-driven
 * like the rest of the run, so scrolling back up hops him back over.
 */
export const hopLift = (x: number, segments: readonly LaneSegment[], reach: number): number => {
  for (let index = 1; index < segments.length; index++) {
    const previous = segments[index - 1];
    const start = previous.left + previous.width - reach;
    const end = segments[index].left + reach;

    if (x > start && x < end) {
      const t = (x - start) / (end - start);

      return 4 * t * (1 - t);
    }
  }

  return 0;
};

/** How his body sits this frame: the pose, how far up he is (px), how much he leans and squashes. */
export interface BodyFrame {
  pose: ClappyPose;
  rise: number;
  lean: number;
  squash: number;
}

/**
 * His body for a frame of the run, `lift` (hopLift) of the way up a leap `hopHeight` px high. On the ground
 * it is the runner's own frame, bobbing `bobHeight` px a stride; over a gap he leaps: arms flung up, clapper
 * wide, feet together, stretched tall at the top with half the lean.
 */
export const bodyFrame = (
  { pose, bob, lean }: RunnerFrame,
  lift: number,
  hopHeight: number,
  bobHeight: number
): BodyFrame => {
  if (lift <= 0) return { pose, rise: bob * bobHeight, lean, squash: bob * 0.03 };

  return {
    pose: { ...pose, armL: 140, armR: 140, angle: -40, stride: undefined },
    rise: lift * hopHeight,
    lean: lean / 2,
    squash: -lift * 0.06,
  };
};
