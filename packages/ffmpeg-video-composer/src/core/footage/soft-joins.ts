// Which joins of a trimmed take get a short dissolve of the picture (`trimSilence.dissolve`). A cut inside one shot moves
// the speaker by a few pixels in one frame: three blended frames hide it. A step no larger than the ones the clip makes
// by itself needs none, and one as large as a change of camera is a cut the film already has. Pure.

/** A join steps this many times the clip's typical change between two frames before it shows. */
const VISIBLE = 4;
/** Past this the two sides are different shots: a blend would be a ghost of both. */
const OTHER_SHOT = 40;
const DISSOLVE_SECONDS = 0.1;

export interface PictureSteps {
  /** The clip's typical change from a frame to the next one, repeated frames left out. */
  typical: number;
  /** The change at each join. */
  steps: readonly number[];
}

/** The frames blended at each join of `legs` ([first, end) of each kept window), 0 for a hard cut. */
export function dissolveFrames(
  { typical, steps }: PictureSteps,
  legs: ReadonlyArray<readonly [number, number]>,
  fps: number
): number[] {
  const frames = Math.max(2, Math.round(DISSOLVE_SECONDS * fps));
  // A leg gives frames to the joins at both its ends and keeps some of its own.
  const long = legs.map(([first, end]) => end - first > 2 * frames);

  return steps.map((step, join) => {
    const jump = step / typical;

    return jump >= VISIBLE && jump <= OTHER_SHOT && long[join] && long[join + 1] ? frames : 0;
  });
}
