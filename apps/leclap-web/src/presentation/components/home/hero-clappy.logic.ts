// Clappy on the hero's scrubber, pure so it unit-tests without a page: where he stands, how far his legs have
// run, which way he faces, and whether he has stopped. The playhead moves him; nothing else does.
import { advanceStride, facingAfter } from './render-track.logic';

/** Ground covered per stride, in px: about his width, so his feet keep pace with the track under them. */
const STRIDE_PX = 40;
/** No playhead movement for this long (ms) and he stands still. */
const IDLE_MS = 180;
/** A jump of more than this share of the track in one frame is the film looping (or a click), not a run. */
const CUT_SHARE = 0.4;

export interface HeroRunner {
  /** His centre along the track, in px. */
  x: number;
  /** The run cycle, in turns. */
  stride: number;
  /** 1 running towards the end, -1 dragged back. */
  facing: 1 | -1;
  still: boolean;
  /** When the playhead last moved, on the frame clock (ms). */
  movedAt: number;
}

export const HERO_RUNNER_START: HeroRunner = { x: 0, stride: 0, facing: 1, still: true, movedAt: 0 };

const same = (a: HeroRunner, b: HeroRunner) =>
  a.x === b.x && a.stride === b.stride && a.facing === b.facing && a.still === b.still && a.movedAt === b.movedAt;

/** His next frame, for the playhead now at `x` px on a `width` px track, at `now` ms. */
export const nextHeroRunner = (previous: HeroRunner, x: number, width: number, now: number): HeroRunner => {
  const dx = x - previous.x;

  if (dx === 0) {
    const still = now - previous.movedAt > IDLE_MS;

    return still === previous.still ? previous : { ...previous, still };
  }

  // A cut: the loop back to the start, or a click far along the track. He is simply there, facing the end.
  if (Math.abs(dx) > width * CUT_SHARE) {
    const next: HeroRunner = { ...previous, x, facing: 1, still: false, movedAt: now };

    return same(previous, next) ? previous : next;
  }

  return {
    x,
    stride: advanceStride(previous.stride, dx, STRIDE_PX),
    facing: facingAfter(previous.facing, dx),
    still: false,
    movedAt: now,
  };
};
