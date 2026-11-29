// The arithmetic of authored pixels that is not about which key holds one: the centring offset of an authored
// frame fitted inside another (state for the one synchronous walk in resolution-pixels.ts), rounding, and the
// coordinates of an SVG path.

/** The centring offset of the authored frame inside the output frame, in output px. */
export interface PixelOffset {
  x: number;
  y: number;
}

// Set for the duration of one walk: the offset added to every absolute position, else undefined.
let offset: PixelOffset | undefined;

export const X_KEYS = new Set(['x', 'cx']);
export const Y_KEYS = new Set(['y', 'cy']);

/** Runs `walk` with `shift` as the offset of absolute positions (none when it is zero). */
export function withOffset<T>(shift: PixelOffset | undefined, walk: () => T): T {
  offset = shift !== undefined && (shift.x !== 0 || shift.y !== 0) ? shift : undefined;

  try {
    return walk();
  } finally {
    offset = undefined;
  }
}

/** What an absolute position under `key` moves by (an x or a y), 0 for any other key. */
export function delta(key: string): number {
  if (offset === undefined) return 0;

  if (X_KEYS.has(key)) return offset.x;

  return Y_KEYS.has(key) ? offset.y : 0;
}

export function scaleNumber(value: number, factor: number): number {
  const scaled = value * factor;

  return Number.isInteger(value) ? Math.round(scaled) : Math.round(scaled * 100) / 100;
}

// How many numbers each SVG path command takes, and which of them are x (0), y (1) or both in turn (-1).
const PATH_ARGS: Partial<Record<string, readonly number[]>> = {
  M: [0, 1],
  L: [0, 1],
  H: [0],
  V: [1],
  C: [0, 1, 0, 1, 0, 1],
  Q: [0, 1, 0, 1],
};

// An SVG path of M L H V C Q Z with absolute or relative numbers: every number is a coordinate or a length.
// Absolute (upper-case) coordinates also take the centring offset; relative ones only scale.
export function scalePathData(d: string, factor: number): string {
  let command = '';
  let index = 0;

  return d.replace(/[MLHVCQZmlhvcqz]|-?\d+(?:\.\d+)?/g, (token) => {
    if (/[A-Za-z]/.test(token)) {
      command = token;
      index = 0;

      return token;
    }

    const axes = PATH_ARGS[command];
    const axis = axes === undefined ? undefined : axes[index++ % axes.length];
    const shift = axis === undefined ? 0 : delta(axis === 0 ? 'x' : 'y');

    const value = Number(token);

    if (shift === 0) return String(scaleNumber(value, factor));

    const moved = value * factor + shift;

    return String(Number.isInteger(value) ? Math.round(moved) : Math.round(moved * 100) / 100);
  });
}
