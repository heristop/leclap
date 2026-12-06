// The built-in cursor skins as compile-time sprites (`cursor:` URLs): the arrow and its light, bold and sketched
// variants, a pointing hand, a text I-beam and a touch dot (plus the click ripple's ring, drawn the same way so it
// reads on light and dark UI alike), each
// a signed-distance silhouette rendered at its exact on-screen size with a rim and a soft drop shadow baked in. Plain
// arithmetic into a Uint8Array, like fx-sprites.ts, computed at compile time from the same inputs on Node, Hermes and
// WASM, and no blur or outline filter runs in FFmpeg. (The sketch skin's pen strokes use sin and hypot, which a
// platform's maths library may round differently in the last bit: coverage is quantised to 8 bits, so a flipped byte is rare.)
//
// Colour convention: straight alpha, and where the sprite is fully transparent its RGB is the outermost layer's colour
// (the shadow's black, else the rim's), so scaling it for the press never pulls a foreign fringe in.

import { fnv1a32 } from '../../core/determinism/hash';
import { parseColor, rgbToHex } from '../../core/color-contrast';
import { fmt } from '../../core/motion/hermite';
import { encodePng, type PngImage } from './png-encode';

export type CursorSkin = 'arrow' | 'arrow-light' | 'arrow-bold' | 'arrow-sketch' | 'hand' | 'dot' | 'ibeam' | 'ring';

export interface CursorSpriteSpec {
  skin: CursorSkin;
  /** Design pixels to sprite pixels: 1 draws the arrow about 24 px tall. */
  scale: number;
  /** Body and rim colours, 6-hex without `#`. */
  color: string;
  outline: string;
  shadow: boolean;
  /**
   * Supersampled (2 or 4): the sprite is drawn at `scale` (already that many times its on-screen size) with a fully
   * transparent margin of two grid cells and sides a multiple of two cells, so a leg can crop it by up to two cells
   * and scale it down by the grid to place it between pixels (layout-cursor-subpixel.ts).
   */
  grid?: number;
}

/** The sprite's size and its hotspot (the pixel that points), in sprite pixels. */
export interface CursorSpriteLayout {
  w: number;
  h: number;
  hx: number;
  hy: number;
}

type Point = [number, number];

interface Skin {
  /** Signed distance (design px) to the body: negative inside. */
  distance: (x: number, y: number) => number;
  bounds: { x0: number; y0: number; x1: number; y1: number };
  hotspot: Point;
  /**
   * A line, not a body: `distance` is to its centre line and it is drawn this many design px either side, but never
   * wider than `max` sprite px, with a rim of at most `rim` px; so a ring scaled up stays a fine line.
   */
  stroke?: { half: number; max: number; rim: number };
  /** The rim's width in design px (RIM by default). */
  rim?: number;
  /**
   * Hand-drawn ink instead of a rim: the signed distance in sprite px (design point, scale) to its strokes, drawn over
   * the body.
   */
  ink?: (x: number, y: number, scale: number) => number;
}

const SCHEME = 'cursor:';
const SKINS: readonly CursorSkin[] = [
  'arrow',
  'arrow-light',
  'arrow-bold',
  'arrow-sketch',
  'hand',
  'dot',
  'ibeam',
  'ring',
];
const RIM = 1.5;
const SHADOW_ALPHA = 0.32;
const SHADOW_OFFSET = 1.5;
const SHADOW_SOFT = 1.6;
const MIN_SCALE = 0.25;
const MAX_SCALE = 8;
/**
 * The ring goes larger: the ripple around the largest cursor (192 px, layout-walkthrough-cursor.ts) is 24× its design,
 * and drawing it at that size keeps its stroke a fine line where scaling a smaller sprite up would thicken it.
 */
export const RING_MAX_SCALE = 24;
const HEX = /^[0-9a-f]{6}$/;
const GRIDS = [2, 4];

/** Each skin's body and rim when the template names neither: dark on white, or white on a dark rim for the light ones. */
export const CURSOR_SKIN_COLORS: Record<Exclude<CursorSkin, 'ring'>, { color: string; outline: string }> = {
  arrow: { color: '#111111', outline: '#ffffff' },
  'arrow-light': { color: '#ffffff', outline: '#111111' },
  'arrow-bold': { color: '#ffffff', outline: '#111111' },
  'arrow-sketch': { color: '#ffffff', outline: '#1d1d1f' },
  hand: { color: '#111111', outline: '#ffffff' },
  dot: { color: '#111111', outline: '#ffffff' },
  ibeam: { color: '#111111', outline: '#ffffff' },
};

// The classic pointer: tip at the origin, the left edge straight down, the tail out to the lower right.
const ARROW: Point[] = [
  [0, 0],
  [0, 17],
  [4.1, 13.2],
  [6.9, 19.8],
  [9.7, 18.6],
  [6.9, 12.2],
  [12.3, 12.2],
];

// The accessibility arrow: the same outline, a third larger.
const BOLD = 1.3;
const ARROW_BOLD: Point[] = ARROW.map(([x, y]) => [x * BOLD, y * BOLD]);

// The sketched arrow: one pen stroke per edge of the outline, each a little past its corners and a little off the
// edge, its width swelling and thinning along it. Fixed numbers, no randomness: every render draws the same pixels.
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
    const [a, b] = [ARROW[i], ARROW[(i + 1) % ARROW.length]];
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

function polygonDistance(points: readonly Point[], x: number, y: number): number {
  let best = Infinity;
  let inside = false;

  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[j];
    const [bx, by] = points[i];
    const [ex, ey] = [bx - ax, by - ay];
    const p = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));

    best = Math.min(best, Math.hypot(x - ax - ex * p, y - ay - ey * p));

    if (ay > y !== by > y && x < ax + ((y - ay) * ex) / ey) inside = !inside;
  }

  return inside ? -best : best;
}

function capsule(a: Point, b: Point, r: number, x: number, y: number): number {
  const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
  const p = Math.min(1, Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey)));

  return Math.hypot(x - a[0] - ex * p, y - a[1] - ey * p) - r;
}

interface Box {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  r: number;
}

function roundedBox({ cx, cy, hw, hh, r }: Box, x: number, y: number): number {
  const qx = Math.abs(x - cx) - (hw - r);
  const qy = Math.abs(y - cy) - (hh - r);

  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// A pointing hand: the index finger up (its tip is the hotspot), three knuckles, the palm and the thumb.
function handDistance(x: number, y: number): number {
  return Math.min(
    capsule([6.5, 2.2], [6.5, 11], 2.2, x, y),
    capsule([10.3, 8.6], [10.3, 12], 2, x, y),
    capsule([13.8, 9.6], [13.8, 13], 1.9, x, y),
    capsule([16.9, 10.9], [16.9, 14], 1.7, x, y),
    roundedBox({ cx: 11.4, cy: 16.3, hw: 6.9, hh: 4.7, r: 3.4 }, x, y),
    capsule([2.4, 12.4], [5.6, 16.6], 2, x, y)
  );
}

// A text I-beam: a stem and a pair of flared serifs at each end; its hotspot is the middle of the stem.
function ibeamDistance(x: number, y: number): number {
  return Math.min(
    capsule([5, 2], [5, 18], 0.65, x, y),
    capsule([2.9, 1], [5, 1.9], 0.55, x, y),
    capsule([5, 1.9], [7.1, 1], 0.55, x, y),
    capsule([2.9, 19], [5, 18.1], 0.55, x, y),
    capsule([5, 18.1], [7.1, 19], 0.55, x, y)
  );
}

const ARROW_BOUNDS = { x0: 0, y0: 0, x1: 12.3, y1: 19.8 };

const SKIN_SHAPES: Record<CursorSkin, Skin> = {
  arrow: {
    distance: (x, y) => polygonDistance(ARROW, x, y),
    bounds: ARROW_BOUNDS,
    hotspot: [0, 0],
  },
  // Light on dark interfaces: the white body carries it, a finer dark rim keeps its edge on light ones.
  'arrow-light': { distance: (x, y) => polygonDistance(ARROW, x, y), bounds: ARROW_BOUNDS, hotspot: [0, 0], rim: 1.3 },
  'arrow-bold': {
    distance: (x, y) => polygonDistance(ARROW_BOLD, x, y),
    bounds: { x0: 0, y0: 0, x1: 12.3 * BOLD, y1: 19.8 * BOLD },
    hotspot: [0, 0],
    rim: 3.2,
  },
  'arrow-sketch': {
    distance: (x, y) => polygonDistance(ARROW, x, y),
    bounds: { x0: -1.2, y0: -1.2, x1: 13.4, y1: 21 },
    hotspot: [0, 0],
    rim: 0.9,
    ink: sketchInk,
  },
  ibeam: { distance: ibeamDistance, bounds: { x0: 2.3, y0: 0.4, x1: 7.7, y1: 19.6 }, hotspot: [5, 10] },
  hand: { distance: handDistance, bounds: { x0: 0.4, y0: 0, x1: 18.6, y1: 21 }, hotspot: [6.5, 0] },
  dot: { distance: (x, y) => Math.hypot(x - 6, y - 6) - 6, bounds: { x0: 0, y0: 0, x1: 12, y1: 12 }, hotspot: [6, 6] },
  // The ripple: a circle of radius 12 centred on the hotspot, a fine line at any scale (1.5 design px, 2.5 px at most).
  ring: {
    distance: (x, y) => Math.abs(Math.hypot(x - 13, y - 13) - 12),
    bounds: { x0: 0, y0: 0, x1: 26, y1: 26 },
    hotspot: [13, 13],
    stroke: { half: 0.75, max: 1.25, rim: 1 },
  },
};

interface Metrics {
  rim: number;
  offset: number;
  soft: number;
  pad: number;
}

function metricsOf(spec: CursorSpriteSpec): Metrics {
  const skin = SKIN_SHAPES[spec.skin];
  const rim = Math.min(skin.stroke?.rim ?? Number.POSITIVE_INFINITY, Math.max(1, (skin.rim ?? RIM) * spec.scale));
  const offset = spec.shadow ? SHADOW_OFFSET * spec.scale : 0;
  const soft = spec.shadow ? SHADOW_SOFT * spec.scale : 0;

  return { rim, offset, soft, pad: Math.ceil(rim + offset + 2 * soft + 1) };
}

function roundUp(value: number, step: number): number {
  return step * Math.ceil(value / step);
}

export function cursorSpriteLayout(spec: CursorSpriteSpec): CursorSpriteLayout {
  const { bounds, hotspot } = SKIN_SHAPES[spec.skin];
  const grid = spec.grid ?? 1;
  // A gridded sprite keeps two clear cells on every side, which a sub-pixel crop may take off.
  const pad = metricsOf(spec).pad + (grid > 1 ? 2 * grid : 0);

  return {
    w: roundUp((bounds.x1 - bounds.x0) * spec.scale + 2 * pad, 2 * grid),
    h: roundUp((bounds.y1 - bounds.y0) * spec.scale + 2 * pad, 2 * grid),
    hx: pad + (hotspot[0] - bounds.x0) * spec.scale,
    hy: pad + (hotspot[1] - bounds.y0) * spec.scale,
  };
}

function hexRgb(hex: string): [number, number, number] {
  return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}

function coverage(distance: number): number {
  return Math.min(1, Math.max(0, 0.5 - distance));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const p = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));

  return p * p * (3 - 2 * p);
}

// Sprite pixels to design pixels around the hotspot; distances back in sprite pixels, less a stroke's half width.
function spriteDistance(skin: Skin, layout: CursorSpriteLayout, scale: number): (x: number, y: number) => number {
  const half = skin.stroke ? Math.min(skin.stroke.half * scale, skin.stroke.max) : 0;

  return (x, y) =>
    skin.distance(skin.hotspot[0] + (x - layout.hx) / scale, skin.hotspot[1] + (y - layout.hy) / scale) * scale - half;
}

// The weights of the body, its rim and the shadow: body over rim over shadow, premultiplied.
function rimUnder(d: number, rim: number, as: number): [number, number, number] {
  const af = coverage(d);
  const ao = coverage(d - rim);

  return [af, ao * (1 - af), as * (1 - ao) * (1 - af)];
}

// The sketch's: its ink over the body over the shadow.
function inkOver(d: number, ink: number, as: number): [number, number, number] {
  const ai = coverage(ink);
  const af = coverage(d) * (1 - ai);

  return [af, ai, as * (1 - ai) * (1 - coverage(d))];
}

// The sketch's ink at a sprite pixel, in sprite px; null for a skin with a plain rim.
function inkOf(skin: Skin, layout: CursorSpriteLayout, scale: number): ((x: number, y: number) => number) | null {
  const ink = skin.ink;

  if (!ink) return null;

  return (x, y) => ink(skin.hotspot[0] + (x - layout.hx) / scale, skin.hotspot[1] + (y - layout.hy) / scale, scale);
}

/** The sprite's RGBA pixels (straight alpha). */
export function cursorSpriteImage(spec: CursorSpriteSpec): PngImage {
  const skin = SKIN_SHAPES[spec.skin];
  const layout = cursorSpriteLayout(spec);
  const { rim, offset, soft } = metricsOf(spec);
  const [fill, edge] = [hexRgb(spec.color), hexRgb(spec.outline)];
  const ground: [number, number, number] = spec.shadow ? [0, 0, 0] : edge;
  const data = new Uint8Array(layout.w * layout.h * 4);
  const distanceAt = spriteDistance(skin, layout, spec.scale);
  const inkAt = inkOf(skin, layout, spec.scale);

  for (let py = 0; py < layout.h; py++) {
    for (let px = 0; px < layout.w; px++) {
      const [x, y] = [px + 0.5, py + 0.5];
      const d = distanceAt(x, y);
      const as = spec.shadow ? SHADOW_ALPHA * (1 - smoothstep(-soft, soft, distanceAt(x, y - offset) - rim)) : 0;
      const [af, wo, ws] = inkAt ? inkOver(d, inkAt(x, y), as) : rimUnder(d, rim, as);
      const alpha = af + wo + ws;
      const rgb = alpha > 0 ? [0, 1, 2].map((c) => (fill[c] * af + edge[c] * wo) / alpha) : ground;

      data.set([...rgb.map((c) => Math.round(c)), Math.round(255 * alpha)], (py * layout.w + px) * 4);
    }
  }

  return { width: layout.w, height: layout.h, channels: 4, data };
}

export function cursorSpritePng(spec: CursorSpriteSpec): Uint8Array {
  return encodePng(cursorSpriteImage(spec));
}

/** The canonical `cursor:` URL of a spec (scale to 3 decimals), so equal specs share a file. */
export function cursorSpriteUrl(spec: CursorSpriteSpec): string {
  const scale = Number(spec.scale.toFixed(3));

  const grid = spec.grid && spec.grid > 1 ? `,g=${spec.grid}` : '';

  return `${SCHEME}skin=${spec.skin},s=${scale},c=${spec.color},o=${spec.outline},sh=${spec.shadow ? 1 : 0}${grid}`;
}

/** The spec of a `cursor:` URL; null for any other string or an invalid spec. */
export function parseCursorSpriteUrl(url: string): CursorSpriteSpec | null {
  if (!url.startsWith(SCHEME)) return null;

  const pairs = new Map(
    url
      .slice(SCHEME.length)
      .split(',')
      .map((part) => part.split('=') as [string, string])
  );
  const skin = pairs.get('skin') as CursorSkin;
  const scale = Number(pairs.get('s'));
  const [color, outline, shadow] = [pairs.get('c') ?? '', pairs.get('o') ?? '', pairs.get('sh') ?? ''];

  const grid = pairs.has('g') ? Number(pairs.get('g')) : 1;

  if (!SKINS.includes(skin) || !validScale(scale, skin, grid) || !validColors(color, outline, shadow)) return null;

  return { skin, scale, color, outline, shadow: shadow === '1', ...(grid > 1 && { grid }) };
}

// A gridded sprite is that many times larger: the cap grows with it (a 192 px cursor at grid 4 is 768 px tall).
function validScale(scale: number, skin: CursorSkin, grid: number): boolean {
  if (grid !== 1 && (skin === 'ring' || !GRIDS.includes(grid))) return false;

  return scale >= MIN_SCALE && scale <= (skin === 'ring' ? RING_MAX_SCALE : MAX_SCALE * grid);
}

function validColors(color: string, outline: string, shadow: string): boolean {
  return HEX.test(color) && HEX.test(outline) && ['0', '1'].includes(shadow);
}

/** A deterministic file name for a spec, e.g. `cursor-arrow-1a2b3c4d.png`. */
export function cursorSpriteFileName(spec: CursorSpriteSpec): string {
  return `cursor-${spec.skin}-${fnv1a32(cursorSpriteUrl(spec)).toString(16).padStart(8, '0')}.png`;
}

/** A colour as the 6-hex sprite colour (no `#`), or null when it does not parse. */
export function cursorHex(color: string | undefined): string | null {
  const paint = color ? parseColor(color) : null;

  return paint ? rgbToHex(paint.rgb).slice(1).toLowerCase() : null;
}

/** An even, at least 2 px size expression: `base` px times the per-frame `factor` expression. */
export function evenSize(base: number, factor: string): string {
  return `max(2,2*trunc(${fmt(base / 2)}*(${factor})+0.5))`;
}
