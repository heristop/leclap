// The silhouettes of the built-in cursor skins (cursor-sprite.ts rasterises them): signed distances in design pixels,
// negative inside, where the arrow is about 24 px tall with its rim. Original drawings, corners rounded the way a
// current desktop pointer's are, the fingers of the hands told apart by creases in the rim's colour.

import {
  capsule,
  circle,
  polygon,
  rounded,
  union,
  type CursorShape,
  type Distance,
  type Point,
} from './cursor-distance';
import { GRAB, GRABBING, HAND } from './cursor-hands';

export type { CursorShape };

// The pointer: tip at the origin, the left edge straight down, the tail out to the lower right.
const ARROW: Distance = polygon(
  rounded([
    [0, 0, 0.9],
    [0, 17.2, 1.5],
    [4.2, 13.3, 0.5],
    [6.9, 19.8, 1.3],
    [10, 18.5, 1.3],
    [7.3, 12.2, 0.5],
    [12.9, 12.2, 1.5],
  ])
);
const ARROW_BOUNDS = { x0: 0, y0: 0, x1: 12.3, y1: 19.8 };

// The accessibility arrow: the same outline, a third larger.
const BOLD = 1.3;

// The tailless pointer of design tools: a plump dart, its back notched.
const DART: Distance = polygon(
  rounded([
    [0, 0, 2.2],
    [5.6, 18.6, 2.6],
    [8.7, 10.1, 2.4],
    [17.6, 6.8, 2.6],
  ])
);

// The sketched arrow keeps its own sharp outline: its pen strokes run along these edges.
const SKETCH: Point[] = [
  [0, 0],
  [0, 17],
  [4.1, 13.2],
  [6.9, 19.8],
  [9.7, 18.6],
  [6.9, 12.2],
  [12.3, 12.2],
];

// One pen stroke per edge of the outline, each a little past its corners and a little off the edge, its width swelling
// and thinning along it. Fixed numbers, no randomness: every render draws the same pixels.
// Per edge: [overshoot at the start, at the end, offset across, phase of the width].
const SKETCH_STROKES: ReadonlyArray<[number, number, number, number]> = [
  [0.9, 0.5, 0.18, 0.4],
  [0.3, 0.8, -0.15, 2.1],
  [0.7, 0.4, 0.2, 4.0],
  [0.5, 0.9, -0.12, 1.2],
  [0.8, 0.3, 0.16, 3.3],
  [0.4, 0.7, -0.2, 5.1],
  [0.6, 1.0, 0.14, 0.9],
];
const INK_HALF = 0.6;
const INK_SWELL = 0.28;
/** The thinnest half-stroke in sprite px, so the smallest sketch stays a line. */
const INK_MIN = 0.55;

function sketchInk(x: number, y: number, scale: number): number {
  let best = Infinity;

  for (const [i, [before, after, across, phase]] of SKETCH_STROKES.entries()) {
    const [a, b] = [SKETCH[i], SKETCH[(i + 1) % SKETCH.length]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const [sx, sy] = [a[0] - ux * before - uy * across, a[1] - uy * before + ux * across];
    const span = length + before + after;
    const p = Math.min(1, Math.max(0, ((x - sx) * ux + (y - sy) * uy) / span));
    // Thinner where the pen lands and lifts: the ends taper instead of beading.
    const taper = 0.4 + 0.6 * Math.sqrt(Math.sin(Math.PI * p));
    const half = Math.max(INK_MIN, (INK_HALF + INK_SWELL * Math.sin(Math.PI * 1.3 * p + phase)) * scale * taper);

    best = Math.min(best, Math.hypot(x - sx - ux * span * p, y - sy - uy * span * p) * scale - half);
  }

  return best;
}

// A text I-beam: a stem that opens into a curved serif on each side, top and bottom; its hotspot is its middle.
const SERIF = 0.75;
const IBEAM: Distance = union(
  capsule([5, 3], [5, 17], SERIF),
  ...[-1, 1].flatMap((side) =>
    [0, 20].flatMap((end) => {
      const inward = end === 0 ? 1 : -1;

      return [
        capsule([5, end + 3 * inward], [5 + side * 0.9, end + 1.4 * inward], SERIF),
        capsule([5 + side * 0.9, end + 1.4 * inward], [5 + side * 2.6, end + 0.9 * inward], SERIF),
      ];
    })
  )
);

// A crosshair: two fine lines that stop short of the centre, where a dot marks the point.
const CROSSHAIR: Distance = union(
  capsule([11, 1], [11, 7.2], 0.8),
  capsule([11, 14.8], [11, 21], 0.8),
  capsule([1, 11], [7.2, 11], 0.8),
  capsule([14.8, 11], [21, 11], 0.8),
  circle(11, 11, 1.1)
);

// A barred circle: what the page refuses.
const BARRED: Distance = union(
  (x, y) => Math.abs(Math.hypot(x - 10, y - 10) - 8.2) - 1.5,
  capsule([4.3, 4.3], [15.7, 15.7], 1.4)
);

// A two-headed arrow along x, its centre at (11, 6); the vertical one swaps the axes.
const RESIZE: Distance = union(
  polygon(
    rounded([
      [0, 6, 0.9],
      [6.2, 0.4, 1],
      [6.2, 11.6, 1],
    ])
  ),
  polygon(
    rounded([
      [22, 6, 0.9],
      [15.8, 11.6, 1],
      [15.8, 0.4, 1],
    ])
  ),
  capsule([5, 6], [17, 6], 1.3)
);

/** A fingertip, not a pointer: about 42 px across at size 1, the touch target of a phone. */
const TOUCH_RADIUS = 18;

// A fingertip on glass: clearer in the middle, denser towards its bright rim.
function touchGlass(distance: number): number {
  const p = Math.min(1, Math.max(0, 1 + distance / TOUCH_RADIUS));

  return 0.34 + 0.24 * p * p * p;
}

export const CURSOR_SHAPES = {
  arrow: { distance: ARROW, bounds: ARROW_BOUNDS, hotspot: [0, 0] },
  // Light on dark interfaces: the white body carries it, a finer dark rim keeps its edge on light ones.
  'arrow-light': { distance: ARROW, bounds: ARROW_BOUNDS, hotspot: [0, 0], rim: 1.3 },
  'arrow-bold': {
    distance: (x, y) => ARROW(x / BOLD, y / BOLD) * BOLD,
    bounds: { x0: 0, y0: 0, x1: 12.3 * BOLD, y1: 19.8 * BOLD },
    hotspot: [0, 0],
    rim: 2.8,
  },
  'arrow-round': { distance: DART, bounds: { x0: 0.4, y0: 0.4, x1: 16.6, y1: 17.6 }, hotspot: [0.9, 0.9], rim: 1.7 },
  'arrow-sketch': {
    distance: polygon(SKETCH),
    bounds: { x0: -1.2, y0: -1.2, x1: 13.4, y1: 21 },
    hotspot: [0, 0],
    rim: 0.9,
    ink: sketchInk,
  },
  hand: HAND,
  grab: GRAB,
  grabbing: GRABBING,
  dot: { distance: circle(6, 6, 6), bounds: { x0: 0, y0: 0, x1: 12, y1: 12 }, hotspot: [6, 6] },
  touch: {
    distance: circle(TOUCH_RADIUS, TOUCH_RADIUS, TOUCH_RADIUS),
    bounds: { x0: 0, y0: 0, x1: 2 * TOUCH_RADIUS, y1: 2 * TOUCH_RADIUS },
    hotspot: [TOUCH_RADIUS, TOUCH_RADIUS],
    rim: 1.4,
    glass: touchGlass,
  },
  ibeam: { distance: IBEAM, bounds: { x0: 1, y0: 0, x1: 9, y1: 20 }, hotspot: [5, 10], rim: 1.3 },
  crosshair: { distance: CROSSHAIR, bounds: { x0: 0.2, y0: 0.2, x1: 21.8, y1: 21.8 }, hotspot: [11, 11], rim: 1.2 },
  'not-allowed': { distance: BARRED, bounds: { x0: 0.3, y0: 0.3, x1: 19.7, y1: 19.7 }, hotspot: [10, 10], rim: 1.3 },
  'resize-x': { distance: RESIZE, bounds: { x0: 0, y0: 0.4, x1: 22, y1: 11.6 }, hotspot: [11, 6] },
  'resize-y': {
    distance: (x, y) => RESIZE(y, x),
    bounds: { x0: 0.4, y0: 0, x1: 11.6, y1: 22 },
    hotspot: [6, 11],
  },
  // The ripple: a circle of radius 12 centred on the hotspot, a fine line at any scale (1.5 design px, 2.5 px at most).
  ring: {
    distance: (x, y) => Math.abs(Math.hypot(x - 13, y - 13) - 12),
    bounds: { x0: 0, y0: 0, x1: 26, y1: 26 },
    hotspot: [13, 13],
    stroke: { half: 0.75, max: 1.25, rim: 1 },
  },
} satisfies Record<string, CursorShape>;

export type CursorSkin = keyof typeof CURSOR_SHAPES;
