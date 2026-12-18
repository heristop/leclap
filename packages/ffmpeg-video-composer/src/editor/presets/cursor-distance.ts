// What the cursor silhouettes are built from (cursor-shapes.ts, cursor-hands.ts): signed distances in design pixels,
// negative inside, and the ways to join them.

export type Point = [number, number];

/** Signed distance (design px) to a shape: negative inside. */
export type Distance = (x: number, y: number) => number;

export interface CursorShape {
  distance: Distance;
  bounds: { x0: number; y0: number; x1: number; y1: number };
  /** The design point that points. */
  hotspot: Point;
  /**
   * A line, not a body: `distance` is to its centre line and it is drawn this many design px either side, but never
   * wider than `max` sprite px, with a rim of at most `rim` px; so a ring scaled up stays a fine line.
   */
  stroke?: { half: number; max: number; rim: number };
  /** The rim's width in design px (cursor-sprite.ts RIM by default). */
  rim?: number;
  /** Lines in the rim's colour over the body (the creases between fingers). */
  crease?: Distance;
  /** A translucent body: its opacity at a signed distance from the edge (design px, negative inside). */
  glass?: (distance: number) => number;
  /**
   * Hand-drawn ink instead of a rim: the signed distance in sprite px (design point, scale) to its strokes, drawn over
   * the body.
   */
  ink?: (x: number, y: number, scale: number) => number;
}

const ROUNDING_STEPS = 4;

// A polygon with each corner replaced by a curve that starts `radius` px before it and ends `radius` px after it.
export function rounded(corners: ReadonlyArray<[number, number, number]>): Point[] {
  return corners.flatMap(([x, y, radius], i) => {
    const before = corners[(i + corners.length - 1) % corners.length];
    const after = corners[(i + 1) % corners.length];

    function along([nx, ny]: readonly number[]): Point {
      const reach = radius / Math.hypot(nx - x, ny - y);

      return [x + (nx - x) * reach, y + (ny - y) * reach];
    }

    const [from, to] = [along(before), along(after)];

    return Array.from({ length: ROUNDING_STEPS + 1 }, (_, step): Point => {
      const p = step / ROUNDING_STEPS;
      const [a, b, c] = [(1 - p) * (1 - p), 2 * p * (1 - p), p * p];

      return [a * from[0] + b * x + c * to[0], a * from[1] + b * y + c * to[1]];
    });
  });
}

export function polygon(points: readonly Point[]): Distance {
  return (x, y) => {
    let best = Infinity;
    let inside = false;

    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[j];
      const [bx, by] = points[i];
      const [ex, ey] = [bx - ax, by - ay];
      const p = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
      const [dx, dy] = [x - ax - ex * p, y - ay - ey * p];

      best = Math.min(best, dx * dx + dy * dy);

      if (ay > y !== by > y && x < ax + ((y - ay) * ex) / ey) inside = !inside;
    }

    return inside ? -Math.sqrt(best) : Math.sqrt(best);
  };
}

export function capsule(a: Point, b: Point, r: number): Distance {
  const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
  const square = ex * ex + ey * ey;

  return (x, y) => {
    const p = Math.min(1, Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey) / square));

    return Math.hypot(x - a[0] - ex * p, y - a[1] - ey * p) - r;
  };
}

export function circle(cx: number, cy: number, r: number): Distance {
  return (x, y) => Math.hypot(x - cx, y - cy) - r;
}

export function union(...shapes: Distance[]): Distance {
  return (x, y) => shapes.reduce((best, shape) => Math.min(best, shape(x, y)), Infinity);
}

// A union whose joints are filleted over `k` px.
export function blend(k: number, a: Distance, b: Distance): Distance {
  return (x, y) => {
    const [da, db] = [a(x, y), b(x, y)];
    const h = Math.max(0, k - Math.abs(da - db)) / k;

    return Math.min(da, db) - (h * h * k) / 4;
  };
}

// A limb through its joints, each with its radius: a finger thicker at the knuckle than at the tip, a bent thumb. A
// crease is one too, thinning to nothing where the fingers join the palm.
export type Joint = [x: number, y: number, r: number];

export function limb(...joints: Joint[]): Distance {
  const bones = joints.slice(1).map(([bx, by, br], i) => {
    const [ax, ay, ar] = joints[i];
    const [ex, ey] = [bx - ax, by - ay];

    return { ax, ay, ar, ex, ey, er: br - ar, square: ex * ex + ey * ey };
  });

  return (x, y) =>
    bones.reduce((best, { ax, ay, ar, ex, ey, er, square }) => {
      const p = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / square));

      return Math.min(best, Math.hypot(x - ax - ex * p, y - ay - ey * p) - ar - er * p);
    }, Infinity);
}
